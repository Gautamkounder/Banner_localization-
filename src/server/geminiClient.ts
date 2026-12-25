import { GoogleGenAI, ThinkingLevel } from '@google/genai';

export const PRIMARY_GEMINI_MODEL = 'gemini-4-hydrogen';
export const FALLBACK_GEMINI_MODEL = 'gemini-3.5-flash-lite';
const REQUEST_TIMEOUT_MS = 20000;

export class AnalyzeServiceError extends Error {
  status: number;
  details?: unknown;

  constructor(message: string, status = 500, details?: unknown) {
    super(message);
    this.name = 'AnalyzeServiceError';
    this.status = status;
    this.details = details;
  }
}

export function isTransientError(err: unknown): boolean {
  const status = (err as { status?: number })?.status;
  if (
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    status === 429
  ) {
    return true;
  }
  const name = err instanceof Error ? err.name : '';
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    name === 'AbortError' ||
    msg.includes('500') ||
    msg.includes('502') ||
    msg.includes('503') ||
    msg.includes('504') ||
    msg.includes('429') ||
    msg.includes('unavailable') ||
    msg.includes('deadline_exceeded') ||
    msg.includes('deadline expired') ||
    msg.includes('deadline exceeded') ||
    msg.includes('internal') ||
    msg.includes('high demand') ||
    msg.includes('unexpected error') ||
    msg.includes('resource_exhausted') ||
    msg.includes('operation was aborted') ||
    msg.includes('timed out') ||
    msg.includes('fetch failed') ||
    msg.includes('network') ||
    msg.includes('econnreset') ||
    msg.includes('etimedout') ||
    msg.includes('eai_again') ||
    msg.includes('socket') ||
    msg.includes('und_err')
  );
}

export function extractCleanErrorMessage(err: unknown): string {
  const name = err instanceof Error ? err.name : '';
  const raw = err instanceof Error ? err.message : String(err);
  const lowerRaw = raw.toLowerCase();
  if (
    name === 'AbortError' ||
    lowerRaw.includes('operation was aborted') ||
    lowerRaw.includes('timed out') ||
    lowerRaw.includes('deadline expired') ||
    lowerRaw.includes('deadline_exceeded') ||
    lowerRaw.includes('deadline exceeded')
  ) {
    return 'Gemini model request timed out. Please try again.';
  }
  const jsonStart = raw.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(raw.slice(jsonStart)) as {
        error?: { message?: string };
        message?: string;
      };
      if (parsed?.error?.message) return parsed.error.message;
      if (parsed?.message) return parsed.message;
    } catch {
      // ignore parse failures
    }
  }
  return raw;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function generateJsonWithGeminiFallback(params: {
  contents: unknown;
  responseSchema: unknown;
  systemInstruction?: string;
  includeSecondFallbackRetry?: boolean;
  preferFallback?: boolean;
  timeoutMs?: number;
}): Promise<{ model: string; parsed: unknown; fallbackUsed: boolean }> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new AnalyzeServiceError(
      'GEMINI_API_KEY is not configured on the server. Please set it in Settings > Secrets.',
      503
    );
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: { 'User-Agent': 'aistudio-build' },
      timeout: params.timeoutMs ?? REQUEST_TIMEOUT_MS,
    },
  });

  const attempts = params.preferFallback
    ? [
        { model: FALLBACK_GEMINI_MODEL, backoffMs: 0 },
        { model: FALLBACK_GEMINI_MODEL, backoffMs: 700 },
        { model: PRIMARY_GEMINI_MODEL, backoffMs: 1400 },
      ]
    : params.includeSecondFallbackRetry === false
      ? [
          { model: PRIMARY_GEMINI_MODEL, backoffMs: 0 },
          { model: FALLBACK_GEMINI_MODEL, backoffMs: 400 },
        ]
      : [
          { model: PRIMARY_GEMINI_MODEL, backoffMs: 0 },
          { model: FALLBACK_GEMINI_MODEL, backoffMs: 400 },
          { model: FALLBACK_GEMINI_MODEL, backoffMs: 1000 },
          { model: FALLBACK_GEMINI_MODEL, backoffMs: 1800 },
        ];

  let usedModel = PRIMARY_GEMINI_MODEL;
  let parsedOutput: unknown = null;
  let hasParsedOutput = false;
  let lastError: unknown = null;

  for (const attempt of attempts) {
    if (attempt.backoffMs > 0) await delay(attempt.backoffMs);
    try {
      usedModel = attempt.model;
      const config: Record<string, unknown> = {
        responseMimeType: 'application/json',
        responseSchema: params.responseSchema,
      };
      if (params.systemInstruction) {
        config.systemInstruction = params.systemInstruction;
      }
      if (attempt.model === PRIMARY_GEMINI_MODEL) {
        config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
      }
      const response = await ai.models.generateContent({
        model: attempt.model,
        contents: params.contents as Parameters<typeof ai.models.generateContent>[0]['contents'],
        config,
      });
      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        lastError = new AnalyzeServiceError('Gemini returned an empty response.', 502);
        continue;
      }
      try {
        parsedOutput = JSON.parse(rawText);
        hasParsedOutput = true;
        lastError = null;
        break;
      } catch {
        lastError = new AnalyzeServiceError('Gemini output was not valid JSON.', 502, {
          rawText,
        });
        continue;
      }
    } catch (err: unknown) {
      lastError = err;
      if (!isTransientError(err)) {
        const cleanMessage = extractCleanErrorMessage(err);
        const rawMessage = err instanceof Error ? err.message : String(err);
        const status =
          rawMessage.includes('403') || rawMessage.includes('PERMISSION_DENIED')
            ? 403
            : rawMessage.includes('429') || rawMessage.includes('RESOURCE_EXHAUSTED')
              ? 429
              : rawMessage.includes('400') || rawMessage.includes('API_KEY_INVALID')
                ? 400
                : 502;
        throw new AnalyzeServiceError(cleanMessage, status);
      }
    }
  }

  if (lastError instanceof AnalyzeServiceError) {
    throw lastError;
  }
  if (lastError) {
    throw new AnalyzeServiceError(extractCleanErrorMessage(lastError), 503);
  }
  if (!hasParsedOutput) {
    throw new AnalyzeServiceError('Gemini returned an empty response.', 502);
  }

  return {
    model: usedModel,
    parsed: parsedOutput,
    fallbackUsed: usedModel === FALLBACK_GEMINI_MODEL,
  };
}
