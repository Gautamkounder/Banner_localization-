import { Type } from '@google/genai';
import { SUPPORTED_LANGUAGES, type TextBlock } from '../shared/bannerSchema.ts';
import {
  checkSpanishAccents,
  extractSourcePhrases,
  type PhraseCompletenessItem,
  type PhraseCompletenessResult,
  type SpellingCheckResult,
  type SpellingIssue,
  type TranslateResponse,
  type TranslationVariants,
  type TranslationVersionKey,
  validateTargetScriptPurity,
  validateTranslationResponse,
} from '../shared/localizationSchema.ts';
import {
  AnalyzeServiceError,
  FALLBACK_GEMINI_MODEL,
  generateJsonWithGeminiFallback,
} from './geminiClient.ts';

export interface TranslateBannerInput {
  blocks: TextBlock[];
  targetLanguage: string;
  brandNames: string[];
}

function hasForeignNonLatinScriptError(
  translations: TranslateResponse['translations'],
  targetLanguage: string
): string[] {
  const issues: string[] = [];
  for (const t of translations) {
    if (!t.translate) continue;
    for (const v of ['full', 'short', 'shortest'] as const) {
      const purity = validateTargetScriptPurity(t[v], targetLanguage, t.preservedTokens);
      const foreignNonLatin = purity.detectedForeignScripts.filter(
        (s) => s !== 'Untranslated English/Latin'
      );
      if (foreignNonLatin.length > 0) {
        issues.push(`${t.id}.${v}: ${purity.reason ?? foreignNonLatin.join(', ')}`);
      }
    }
  }
  return issues;
}

function isSpanishTarget(targetLanguage: string): boolean {
  const clean = targetLanguage.trim().toLowerCase();
  return clean === 'spanish' || clean === 'es' || clean === 'español';
}

function buildCompletenessResult(
  rawPhrases: Array<{
    sourcePhrase?: unknown;
    matchedInFull?: unknown;
    matchedInShort?: unknown;
    matchedInShortest?: unknown;
    matchedText?: unknown;
  }>,
  fallbackSourceText: string
): PhraseCompletenessResult {
  const phrases: PhraseCompletenessItem[] = [];
  for (const rp of rawPhrases) {
    const sp = typeof rp.sourcePhrase === 'string' ? rp.sourcePhrase.trim() : '';
    if (!sp) continue;
    phrases.push({
      sourcePhrase: sp,
      matchedInFull: Boolean(rp.matchedInFull),
      matchedInShort: Boolean(rp.matchedInShort),
      matchedInShortest: Boolean(rp.matchedInShortest),
      matchedText:
        typeof rp.matchedText === 'string' && rp.matchedText.trim()
          ? rp.matchedText.trim()
          : undefined,
    });
  }

  // Fallback if model returned empty phrase array for a non-empty block
  if (phrases.length === 0 && fallbackSourceText.trim()) {
    for (const sp of extractSourcePhrases(fallbackSourceText)) {
      phrases.push({
        sourcePhrase: sp,
        matchedInFull: false,
        matchedInShort: false,
        matchedInShortest: false,
      });
    }
  }

  const missingInFull = phrases.filter((p) => !p.matchedInFull).map((p) => p.sourcePhrase);
  const missingInShort = phrases.filter((p) => !p.matchedInShort).map((p) => p.sourcePhrase);
  const missingInShortest = phrases.filter((p) => !p.matchedInShortest).map((p) => p.sourcePhrase);

  return {
    phrases,
    allPresentInFull: missingInFull.length === 0,
    allPresentInShort: missingInShort.length === 0,
    allPresentInShortest: missingInShortest.length === 0,
    missingInFull,
    missingInShort,
    missingInShortest,
  };
}

async function verifyTranslationsWithGemini(params: {
  translations: TranslationVariants[];
  targetLanguage: string;
  languageDescriptor: string;
  brandNames: string[];
  preferFallback: boolean;
}): Promise<{
  verifierModel: string;
  byId: Map<
    string,
    {
      spellingCheck: SpellingCheckResult;
      completeness: PhraseCompletenessResult;
    }
  >;
}> {
  const active = params.translations.filter((t) => t.translate && t.originalText.trim().length > 0);
  const byId = new Map<
    string,
    {
      spellingCheck: SpellingCheckResult;
      completeness: PhraseCompletenessResult;
    }
  >();

  if (active.length === 0) {
    return { verifierModel: 'none', byId };
  }

  const spanishRule = isSpanishTarget(params.targetLanguage)
    ? 'For Spanish, STRICTLY flag ANY missing diacritics or accents (á, é, í, ó, ú, ü, ñ) and missing inverted punctuation (¿, ¡) on questions/exclamations — e.g. "liquidacion" MUST be "liquidación", "envio" MUST be "envío", "ano" MUST be "año", "unico" MUST be "único", "Oferta!" MUST be "¡Oferta!".'
    : `STRICTLY flag ANY missing native diacritics, accents, spelling errors, or wrong-script characters in ${params.languageDescriptor}.`;

  const systemInstruction = [
    'You are a strict linguistic QA proofreader comparing source banner copy against localized translations.',
    'For EVERY block, perform two independent audits:',
    `1. SPELLING & ACCENTS: Inspect "full", "short", and "shortest" character by character. ${spanishRule} Ignore exact preserved brand names (${params.brandNames.join(', ') || 'none'}) and numbers. Provide correctedFull/correctedShort/correctedShortest ONLY when an issue is found.`,
    '2. PHRASE COMPLETENESS: Split the English source text into EVERY meaningful phrase/clause/modifier (including time/date phrases like "at midnight", "through Sunday", "limited time", offers, subjects, actions, and discounts). For each sourcePhrase, check whether its meaning is ACTUALLY present and translated in "full" (matchedInFull), "short" (matchedInShort), and "shortest" (matchedInShortest). Be strict: if "at midnight" is dropped in "full" or "short", mark matchedInFull/matchedInShort false!',
  ].join(' ');

  const verifyPayload = active.map((t) => ({
    id: t.id,
    source: t.originalText,
    full: t.full,
    short: t.short,
    shortest: t.shortest,
    preservedTokens: t.preservedTokens,
  }));

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      reviews: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING },
            spellingPassed: { type: Type.BOOLEAN },
            spellingIssues: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  variant: { type: Type.STRING, enum: ['full', 'short', 'shortest'] },
                  found: { type: Type.STRING },
                  suggested: { type: Type.STRING },
                  explanation: { type: Type.STRING },
                },
                required: ['variant', 'found', 'suggested', 'explanation'],
              },
            },
            correctedFull: { type: Type.STRING },
            correctedShort: { type: Type.STRING },
            correctedShortest: { type: Type.STRING },
            phrases: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  sourcePhrase: { type: Type.STRING },
                  matchedInFull: { type: Type.BOOLEAN },
                  matchedInShort: { type: Type.BOOLEAN },
                  matchedInShortest: { type: Type.BOOLEAN },
                  matchedText: { type: Type.STRING },
                },
                required: [
                  'sourcePhrase',
                  'matchedInFull',
                  'matchedInShort',
                  'matchedInShortest',
                ],
              },
            },
          },
          required: ['id', 'spellingPassed', 'spellingIssues', 'phrases'],
        },
      },
    },
    required: ['reviews'],
  };

  const { model: verifierModel, parsed } = await generateJsonWithGeminiFallback({
    systemInstruction,
    responseSchema,
    includeSecondFallbackRetry: true,
    preferFallback: true,
    timeoutMs: 22000,
    contents: `Audit these ${params.languageDescriptor} banner translations for spelling/accents and complete phrase-by-phrase translation:\n${JSON.stringify(verifyPayload, null, 2)}`,
  });

  const reviews =
    parsed &&
    typeof parsed === 'object' &&
    Array.isArray((parsed as { reviews?: unknown[] }).reviews)
      ? ((parsed as { reviews: Array<Record<string, unknown>> }).reviews ?? [])
      : [];

  const reviewById = new Map<string, Record<string, unknown>>();
  for (const r of reviews) {
    if (typeof r.id === 'string') reviewById.set(r.id.trim(), r);
  }

  for (const t of active) {
    const rev = reviewById.get(t.id);
    const issues: SpellingIssue[] = [];

    if (rev && Array.isArray(rev.spellingIssues)) {
      for (const rawIss of rev.spellingIssues) {
        if (!rawIss || typeof rawIss !== 'object') continue;
        const iss = rawIss as Record<string, unknown>;
        const variant =
          iss.variant === 'full' || iss.variant === 'short' || iss.variant === 'shortest'
            ? (iss.variant as TranslationVersionKey)
            : 'full';
        const found = typeof iss.found === 'string' ? iss.found.trim() : '';
        const suggested = typeof iss.suggested === 'string' ? iss.suggested.trim() : '';
        const explanation =
          typeof iss.explanation === 'string' ? iss.explanation.trim() : 'Spelling or accent issue';
        if (found && suggested && found !== suggested) {
          issues.push({ variant, found, suggested, explanation });
        }
      }
    }

    // Cross-check deterministically for Spanish diacritics on all 3 variants
    if (isSpanishTarget(params.targetLanguage)) {
      for (const variant of ['full', 'short', 'shortest'] as const) {
        const det = checkSpanishAccents(t[variant], t.preservedTokens);
        for (const m of det.missingAccents) {
          if (!issues.some((i) => i.variant === variant && i.found.toLowerCase() === m.found.toLowerCase())) {
            issues.push({
              variant,
              found: m.found,
              suggested: m.expected,
              explanation: 'Missing required Spanish accent/diacritic',
            });
          }
        }
        for (const punc of det.missingPunctuation) {
          issues.push({
            variant,
            found: variant,
            suggested: `Add opening "${punc}"`,
            explanation: `Missing required Spanish opening punctuation "${punc}"`,
          });
        }
      }
    }

    const correctedVariants: Partial<Record<TranslationVersionKey, string>> = {};
    if (rev) {
      if (typeof rev.correctedFull === 'string' && rev.correctedFull.trim() && rev.correctedFull.trim() !== t.full) {
        correctedVariants.full = rev.correctedFull.trim();
      }
      if (typeof rev.correctedShort === 'string' && rev.correctedShort.trim() && rev.correctedShort.trim() !== t.short) {
        correctedVariants.short = rev.correctedShort.trim();
      }
      if (
        typeof rev.correctedShortest === 'string' &&
        rev.correctedShortest.trim() &&
        rev.correctedShortest.trim() !== t.shortest
      ) {
        correctedVariants.shortest = rev.correctedShortest.trim();
      }
    }

    const rawPhrases =
      rev && Array.isArray(rev.phrases)
        ? (rev.phrases as Array<Record<string, unknown>>)
        : [];
    const completeness = buildCompletenessResult(rawPhrases, t.originalText);

    const modelSpellingOk = rev ? rev.spellingPassed !== false : true;
    const spellingCheck: SpellingCheckResult = {
      passed: modelSpellingOk && issues.length === 0,
      verifierModel,
      issues,
      ...(Object.keys(correctedVariants).length > 0 ? { correctedVariants } : {}),
    };

    byId.set(t.id, { spellingCheck, completeness });
  }

  return { verifierModel, byId };
}

export async function translateBlocksWithGemini(
  input: TranslateBannerInput
): Promise<TranslateResponse> {
  const translatable = input.blocks.filter(
    (b) => b.translate && b.role !== 'logo' && b.text.trim().length > 0
  );

  if (translatable.length === 0) {
    const validated = validateTranslationResponse(
      { translations: [] },
      input.blocks,
      input.brandNames,
      input.targetLanguage
    );
    return {
      targetLanguage: input.targetLanguage,
      brandNames: input.brandNames,
      model: 'none (all blocks locked)',
      translations: validated.translations,
    };
  }

  const langOpt = SUPPORTED_LANGUAGES.find(
    (l) =>
      l.name.toLowerCase() === input.targetLanguage.trim().toLowerCase() ||
      l.code.toLowerCase() === input.targetLanguage.trim().toLowerCase()
  );
  const languageDescriptor = langOpt
    ? `${langOpt.name} (${langOpt.nativeName}, ${langOpt.script} script ONLY)`
    : input.targetLanguage;

  const brandRule =
    input.brandNames.length > 0
      ? `NEVER translate, alter, or transliterate these brand names: ${input.brandNames.join(', ')}. Keep them exact.`
      : 'Keep any brand names exact.';

  const accentRule = isSpanishTarget(input.targetLanguage)
    ? 'ALWAYS keep all Spanish diacritics and inverted punctuation (á, é, í, ó, ú, ü, ñ, ¿, ¡). Examples: "Liquidación", "Envío", "Edición", "Único", "Año", "Hasta la medianoche", "¡Compra ahora!". Never strip accents.'
    : 'Always use proper modern standard spelling, accents, diacritics, and Unicode script characters (for example, French "Élégant", Hindi/Tamil native vowel signs) — never strip accents or substitute corrupted/archaic symbols.';

  const systemInstruction = [
    'You are an expert marketing copy localizer.',
    `Translate EVERY banner text block 100% into natural, idiomatic ${languageDescriptor}.`,
    `STRICT LANGUAGE & SCRIPT PURITY: Output ONLY ${languageDescriptor}. NEVER mix in any other language or script (for example, NEVER mix Japanese, Chinese, Korean, Hindi, Arabic, archaic Brahmi/Grantha characters, or untranslated words into ${input.targetLanguage}, except listed brand names and exact numbers).`,
    accentRule,
    'COMPLETE PHRASE FIDELITY: In "full", translate EVERY SINGLE phrase, time expression, and modifier from the source text (e.g., never drop "at midnight", "through Sunday", "limited time", or product details). Keep "short" concise while still translating every key phrase whenever possible.',
    'Preserve all numbers, percentages, currencies, and dates exact across ALL THREE variants full, short, and shortest (e.g. "35%", "$99", "2026").',
    brandRule,
    'For every block, return three length variants:',
    '1. "full": complete, natural translation covering EVERY source phrase.',
    '2. "short": concise version ~20% shorter while preserving key offer, numbers, and brands.',
    '3. "shortest": ultra-compact banner-fit version preserving the core callout/CTA and exact numbers/brands.',
    'Do not wrap outputs in quotes or markdown.',
  ].join(' ');

  const payloadForModel = translatable.map((b) => ({
    id: b.id,
    role: b.role,
    text: b.text,
  }));

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      translations: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING },
            full: { type: Type.STRING },
            short: { type: Type.STRING },
            shortest: { type: Type.STRING },
          },
          required: ['id', 'full', 'short', 'shortest'],
        },
      },
    },
    required: ['translations'],
  };

  let attemptPrompt = `Translate these banner blocks strictly into ${languageDescriptor} ONLY, keeping all diacritics/accents and translating every single phrase:\n${JSON.stringify(payloadForModel, null, 2)}`;
  let usedModel = '';
  let preferFallback = false;
  let validated = validateTranslationResponse({ translations: [] }, input.blocks, input.brandNames);

  for (let pass = 1; pass <= 2; pass++) {
    const res = await generateJsonWithGeminiFallback({
      systemInstruction,
      responseSchema,
      includeSecondFallbackRetry: true,
      preferFallback,
      contents: attemptPrompt,
    });
    usedModel = res.model;
    if (res.model === FALLBACK_GEMINI_MODEL) {
      preferFallback = true;
    }
    validated = validateTranslationResponse(
      res.parsed,
      input.blocks,
      input.brandNames,
      input.targetLanguage
    );
    if (!validated.valid) {
      throw new AnalyzeServiceError(
        `Translation schema validation failed: ${validated.errors.join('; ')}`,
        422,
        validated
      );
    }

    const hardScriptIssues = hasForeignNonLatinScriptError(
      validated.translations,
      input.targetLanguage
    );
    const spanishAccentIssues = isSpanishTarget(input.targetLanguage)
      ? validated.translations
          .filter((t) => t.translate)
          .flatMap((t) => {
            const errs: string[] = [];
            for (const v of ['full', 'short', 'shortest'] as const) {
              const det = checkSpanishAccents(t[v], t.preservedTokens);
              if (!det.valid && det.reason) errs.push(`${t.id}.${v}: ${det.reason}`);
            }
            return errs;
          })
      : [];

    if (
      hardScriptIssues.length === 0 &&
      validated.scriptErrors.length === 0 &&
      spanishAccentIssues.length === 0
    ) {
      break;
    }

    if (pass === 1) {
      const issueSummary = [
        ...hardScriptIssues,
        ...validated.scriptErrors,
        ...spanishAccentIssues,
      ].join('; ');
      attemptPrompt = [
        `CORRECTION REQUIRED: Your previous translation had issues (${issueSummary}).`,
        `Re-translate EVERY block strictly and exclusively into ${languageDescriptor}. Keep EVERY required accent/diacritic (á é í ó ú ü ñ ¿ ¡ for Spanish), translate ALL generic words and EVERY source phrase completely, and preserve exact numbers and listed brand names.`,
        JSON.stringify(payloadForModel, null, 2),
      ].join('\n\n');
    } else if (hardScriptIssues.length > 0) {
      throw new AnalyzeServiceError(
        `Translation contained mixed or wrong-script text for ${input.targetLanguage}: ${hardScriptIssues.join('; ')}`,
        422,
        validated
      );
    }
  }

  // Second independent Gemini call: audit spelling/accents and phrase-by-phrase completeness
  let verifierModel: string | undefined;
  let finalTranslations = validated.translations;
  try {
    const audit = await verifyTranslationsWithGemini({
      translations: validated.translations,
      targetLanguage: input.targetLanguage,
      languageDescriptor,
      brandNames: input.brandNames,
      preferFallback: true,
    });
    verifierModel = audit.verifierModel;
    finalTranslations = validated.translations.map((t) => {
      const check = audit.byId.get(t.id);
      if (!check) return t;
      return {
        ...t,
        spellingCheck: check.spellingCheck,
        completeness: check.completeness,
      };
    });
  } catch (err) {
    console.warn('[/api/translate] second verification call failed:', err);
    // Attach deterministic Spanish accent check so accents are always checked even if verifier call fails
    if (isSpanishTarget(input.targetLanguage)) {
      finalTranslations = validated.translations.map((t) => {
        if (!t.translate) return t;
        const issues: SpellingIssue[] = [];
        for (const variant of ['full', 'short', 'shortest'] as const) {
          const det = checkSpanishAccents(t[variant], t.preservedTokens);
          for (const m of det.missingAccents) {
            issues.push({
              variant,
              found: m.found,
              suggested: m.expected,
              explanation: 'Missing required Spanish accent/diacritic',
            });
          }
          for (const punc of det.missingPunctuation) {
            issues.push({
              variant,
              found: variant,
              suggested: `Add opening "${punc}"`,
              explanation: `Missing required Spanish opening punctuation "${punc}"`,
            });
          }
        }
        return {
          ...t,
          spellingCheck: {
            passed: issues.length === 0,
            verifierModel: 'unavailable (local diacritic check only)',
            issues,
          },
          completeness: undefined,
        };
      });
    } else {
      finalTranslations = validated.translations.map((t) =>
        t.translate
          ? {
              ...t,
              spellingCheck: {
                passed: false,
                verifierModel: 'unavailable',
                issues: [],
              },
              completeness: undefined,
            }
          : t
      );
    }
  }

  return {
    targetLanguage: input.targetLanguage,
    brandNames: input.brandNames,
    model: usedModel,
    verifierModel,
    translations: finalTranslations,
  };
}
