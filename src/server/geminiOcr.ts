import { Type } from '@google/genai';
import {
  AnalyzeServiceError,
  generateJsonWithGeminiFallback,
} from './geminiClient.ts';

export interface OcrCropInput {
  id: string;
  cropDataUrl: string;
  targetLanguage: string;
}

export interface OcrCropResult {
  id: string;
  recognizedText: string;
}

export async function runOcrOnCrops(
  crops: OcrCropInput[]
): Promise<{ model: string; results: OcrCropResult[] }> {
  if (crops.length === 0) {
    return { model: 'none', results: [] };
  }

  const parts: Array<
    { text: string } | { inlineData: { mimeType: string; data: string } }
  > = [
    {
      text: 'Perform strict verbatim OCR transcription on each image crop below. Return the exact visible characters in each crop in the same order, without translating or correcting spelling. If text is unreadable or missing, return an empty string.',
    },
  ];

  for (const crop of crops) {
    const markerIdx = crop.cropDataUrl.indexOf(';base64,');
    if (!crop.cropDataUrl.startsWith('data:') || markerIdx === -1) {
      throw new AnalyzeServiceError(`Invalid cropDataUrl for block ${crop.id}`, 400);
    }
    const mimeType =
      crop.cropDataUrl.slice(5, markerIdx).split(';')[0] || 'image/png';
    const data = crop.cropDataUrl.slice(markerIdx + 8);
    parts.push({
      text: `Block ID: ${crop.id} (expected script/language: ${crop.targetLanguage})`,
    });
    parts.push({ inlineData: { mimeType, data } });
  }

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      results: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING },
            recognizedText: { type: Type.STRING },
          },
          required: ['id', 'recognizedText'],
        },
      },
    },
    required: ['results'],
  };

  const { model: usedModel, parsed } = await generateJsonWithGeminiFallback({
    contents: { parts },
    responseSchema,
    includeSecondFallbackRetry: true,
  });

  const typed = parsed as {
    results?: Array<{ id?: unknown; recognizedText?: unknown }>;
  };

  const byId = new Map<string, string>();
  for (const item of typed.results ?? []) {
    if (typeof item.id === 'string' && typeof item.recognizedText === 'string') {
      byId.set(item.id, item.recognizedText.trim());
    }
  }

  return {
    model: usedModel,
    results: crops.map((c) => ({
      id: c.id,
      recognizedText: byId.get(c.id) ?? '',
    })),
  };
}
