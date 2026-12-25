import type { LanguageOption, TextBlock } from '../shared/bannerSchema.ts';
import {
  checkSpanishAccents,
  doesOcrMatch,
  findMissingProtectedTokens,
  ocrSimilarity,
  validateTargetScriptPurity,
  type BlockEraseInfo,
  type BlockQaReport,
  type FittedBlockPlan,
  type FullQaReport,
  type QaCheckDetail,
  type QaOverallStatus,
  type RetryAttemptLog,
  type TranslationVariants,
  type TranslationVersionKey,
} from '../shared/localizationSchema.ts';
import {
  countChangedPixelsOutsideMask,
  type PixelBuffer,
} from './eraseStage.ts';
import {
  enforceCardLabelNumberHierarchy,
  findOverlappingBoxPairs,
  fitTranslationInBox,
  type TextWidthMeasurer,
} from './textFit.ts';
import {
  detectMissingGlyphs,
  extractBlockCropDataUrl,
  renderLocalizedBanner,
  type RenderStageOutput,
} from './renderStage.ts';

export function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 0,
      parseInt(clean[1] + clean[1], 16) || 0,
      parseInt(clean[2] + clean[2], 16) || 0,
    ];
  }
  if (clean.length >= 6) {
    return [
      parseInt(clean.slice(0, 2), 16) || 0,
      parseInt(clean.slice(2, 4), 16) || 0,
      parseInt(clean.slice(4, 6), 16) || 0,
    ];
  }
  return [255, 255, 255];
}

export function relativeLuminance(r: number, g: number, b: number): number {
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function contrastRatio(
  rgb1: [number, number, number],
  rgb2: [number, number, number]
): number {
  const l1 = relativeLuminance(rgb1[0], rgb1[1], rgb1[2]);
  const l2 = relativeLuminance(rgb2[0], rgb2[1], rgb2[2]);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100;
}

export function isLargeText(
  role: TextBlock['role'],
  fontSizePx: number,
  fontWeight: number
): boolean {
  if (role === 'headline') return true;
  if (fontSizePx >= 24) return true;
  if (fontSizePx >= 19 && fontWeight >= 700) return true;
  return false;
}

export function sampleBoxBackgroundRgb(
  erasedBuffer: PixelBuffer,
  block: TextBlock
): [number, number, number] {
  const x0 = Math.max(0, Math.floor(block.bbox.x));
  const y0 = Math.max(0, Math.floor(block.bbox.y));
  const x1 = Math.min(erasedBuffer.width, Math.ceil(block.bbox.x + block.bbox.width));
  const y1 = Math.min(erasedBuffer.height, Math.ceil(block.bbox.y + block.bbox.height));

  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let count = 0;
  const stepX = Math.max(1, Math.floor((x1 - x0) / 12));
  const stepY = Math.max(1, Math.floor((y1 - y0) / 8));

  for (let py = y0; py < y1; py += stepY) {
    for (let px = x0; px < x1; px += stepX) {
      const off = (py * erasedBuffer.width + px) * 4;
      sumR += erasedBuffer.data[off];
      sumG += erasedBuffer.data[off + 1];
      sumB += erasedBuffer.data[off + 2];
      count += 1;
    }
  }
  if (count === 0) return [15, 23, 42];
  return [
    Math.round(sumR / count),
    Math.round(sumG / count),
    Math.round(sumB / count),
  ];
}

export function evaluateContrastCheck(
  fgHex: string,
  originalHex: string,
  bgRgb: [number, number, number],
  role: TextBlock['role'],
  fontSizePx: number,
  fontWeight: number,
  hasContrastingOutlineOrShadow: boolean,
  outlineHex?: string
): {
  pass: boolean;
  measuredRatio: number;
  requiredRatio: number;
  originalRatio: number;
} {
  const fgRgb = hexToRgbTuple(fgHex);
  const origRgb = hexToRgbTuple(originalHex);
  const measured = contrastRatio(fgRgb, bgRgb);
  const original = contrastRatio(origRgb, bgRgb);
  const required = isLargeText(role, fontSizePx, fontWeight) ? 3.0 : 4.5;

  let effectiveRatio = measured;
  if (hasContrastingOutlineOrShadow) {
    const outRgb = hexToRgbTuple(outlineHex || '#000000');
    const outlineToFg = contrastRatio(fgRgb, outRgb);
    const outlineToBg = contrastRatio(outRgb, bgRgb);
    // An outline/halo improves readability when the outline contrasts with either text or background
    if (outlineToFg >= required || outlineToBg >= required) {
      effectiveRatio = Math.max(measured, Math.min(outlineToFg, Math.max(measured, outlineToBg, required)));
    }
  }

  const pass = effectiveRatio >= required || effectiveRatio >= original - 0.1;
  return {
    pass,
    measuredRatio: measured,
    requiredRatio: required,
    originalRatio: original,
  };
}

export function evaluateProtectedTokensCheck(
  intendedText: string,
  requiredTokens: string[],
  isLockedLogo: boolean
): QaCheckDetail | undefined {
  if (isLockedLogo || requiredTokens.length === 0) return undefined;
  const missing = findMissingProtectedTokens(intendedText, requiredTokens);
  if (missing.length > 0) {
    return {
      status: 'fail',
      summary: `Missing required brand/number token(s): ${missing.join(', ')}`,
    };
  }
  return {
    status: 'pass',
    summary: `Preserved exact token(s): ${requiredTokens.join(', ')}`,
  };
}

export function evaluateScriptPurityCheck(
  intendedText: string,
  recognizedText: string | null,
  targetLanguage: string,
  requiredTokens: string[],
  isLockedLogo: boolean
): QaCheckDetail | undefined {
  if (isLockedLogo) return undefined;
  const intendedPurity = validateTargetScriptPurity(
    intendedText,
    targetLanguage,
    requiredTokens
  );
  if (!intendedPurity.valid) {
    return {
      status: 'fail',
      summary: intendedPurity.reason ?? `Text does not match ${targetLanguage} script`,
    };
  }
  if (recognizedText) {
    const ocrPurity = validateTargetScriptPurity(
      recognizedText,
      targetLanguage,
      requiredTokens
    );
    const foreignNonLatin = ocrPurity.detectedForeignScripts.filter(
      (s) => s !== 'Untranslated English/Latin'
    );
    if (foreignNonLatin.length > 0) {
      return {
        status: 'fail',
        summary: `Rendered output OCR detected foreign script: ${foreignNonLatin.join(', ')}`,
      };
    }
  }
  return {
    status: 'pass',
    summary: `Pure ${targetLanguage} script (no mixed languages)`,
  };
}

export function evaluateAccentsAndSpellingCheck(
  intendedText: string,
  chosenVersion: TranslationVersionKey | 'original_locked',
  langOption: LanguageOption,
  translation: TranslationVariants | undefined,
  isLockedLogo: boolean
): QaCheckDetail | undefined {
  if (isLockedLogo || chosenVersion === 'original_locked') return undefined;

  const isSpanish = langOption.code === 'es';
  const issues: string[] = [];

  if (isSpanish) {
    const det = checkSpanishAccents(intendedText, translation?.preservedTokens ?? []);
    if (!det.valid && det.reason) {
      issues.push(det.reason);
    }
  }

  const spCheck = translation?.spellingCheck;
  if (spCheck && spCheck.issues.length > 0) {
    const variantIssues = spCheck.issues.filter((i) => i.variant === chosenVersion);
    for (const vi of variantIssues) {
      const msg = `"${vi.found}" → "${vi.suggested}" (${vi.explanation})`;
      if (!issues.some((existing) => existing.includes(vi.found))) {
        issues.push(msg);
      }
    }
  } else if (isSpanish && spCheck && spCheck.verifierModel?.startsWith('unavailable')) {
    return {
      status: 'could_not_run',
      summary: 'Second Gemini spelling verifier could not run (local diacritics checked)',
    };
  }

  if (issues.length > 0) {
    return {
      status: 'fail',
      summary: issues.join('; '),
    };
  }

  return {
    status: 'pass',
    summary: isSpanish
      ? spCheck?.verifierModel && !spCheck.verifierModel.startsWith('unavailable')
        ? `Spanish diacritics & spelling verified (${spCheck.verifierModel})`
        : 'Spanish diacritics verified'
      : spCheck?.verifierModel && !spCheck.verifierModel.startsWith('unavailable')
        ? `Spelling verified by second Gemini check (${spCheck.verifierModel})`
        : 'No spelling issues detected',
  };
}

export function evaluateCompletenessCheck(
  chosenVersion: TranslationVersionKey | 'original_locked',
  translation: TranslationVariants | undefined,
  isLockedLogo: boolean
): QaCheckDetail | undefined {
  if (isLockedLogo || chosenVersion === 'original_locked') return undefined;
  const comp = translation?.completeness;
  if (!comp || comp.phrases.length === 0) {
    return {
      status: 'could_not_run',
      summary: 'Source phrase completeness check could not run',
    };
  }

  const missing =
    chosenVersion === 'full'
      ? comp.missingInFull
      : chosenVersion === 'short'
        ? comp.missingInShort
        : comp.missingInShortest;

  if (missing.length > 0) {
    return {
      status: 'fail',
      summary: `Missing source phrase(s) in "${chosenVersion}": ${missing.map((m) => `"${m}"`).join(', ')}`,
    };
  }

  return {
    status: 'pass',
    summary: `All ${comp.phrases.length} source phrase(s) translated (${comp.phrases.map((p) => `"${p.sourcePhrase}"`).join(', ')})`,
  };
}

export function computeOverallQaStatus(blockReports: BlockQaReport[]): QaOverallStatus {
  if (blockReports.length === 0) return 'needs_review';
  for (const r of blockReports) {
    if (r.blockStatus !== 'passed') return 'needs_review';
    const checkValues = Object.values(r.checks).filter(
      (c): c is QaCheckDetail => Boolean(c)
    );
    if (checkValues.some((c) => c.status !== 'pass')) {
      return 'needs_review';
    }
  }
  return 'passed';
}

export interface PipelineQaExecutionResult {
  renderOutput: RenderStageOutput;
  fittedPlans: Map<string, FittedBlockPlan>;
  qaReport: FullQaReport;
}

export async function runStage5ToQaWithRetries(params: {
  originalBuffer: PixelBuffer;
  erasedBuffer: PixelBuffer;
  eraseMask: Uint8Array;
  eraseInfos?: BlockEraseInfo[];
  blocks: TextBlock[];
  translations: TranslationVariants[];
  langOption: LanguageOption;
  measurer: TextWidthMeasurer;
  fontsReady: boolean;
  brandFontFamily?: string | null;
  ocrFetcher: (
    crops: Array<{ id: string; cropDataUrl: string; targetLanguage: string }>
  ) => Promise<Array<{ id: string; recognizedText: string }>>;
}): Promise<PipelineQaExecutionResult> {
  const {
    originalBuffer,
    erasedBuffer,
    eraseMask,
    eraseInfos = [],
    blocks,
    translations,
    langOption,
    measurer,
    fontsReady,
    brandFontFamily = null,
    ocrFetcher,
  } = params;

  const eraseInfoById = new Map(eraseInfos.map((info) => [info.blockId, info]));
  const translationById = new Map(translations.map((t) => [t.id, t]));
  const overlappingPairs = findOverlappingBoxPairs(blocks);
  const overlappingSet = new Set<string>();
  for (const [a, b] of overlappingPairs) {
    overlappingSet.add(a);
    overlappingSet.add(b);
  }

  const plans = new Map<string, FittedBlockPlan>();
  const retryLogs = new Map<string, RetryAttemptLog[]>();

  // Initial Stage 6 Fit per block
  for (const block of blocks) {
    const tr = translationById.get(block.id) ?? {
      id: block.id,
      originalText: block.text,
      translate: block.translate,
      full: block.text,
      short: block.text,
      shortest: block.text,
      preservedTokens: [],
      tokenWarnings: [],
    };
    plans.set(
      block.id,
      fitTranslationInBox(block, tr, langOption, measurer, { brandFontFamily })
    );
    retryLogs.set(block.id, []);
  }

  enforceCardLabelNumberHierarchy(blocks, plans, measurer);

  const MAX_RETRIES = 3;

  // Pre-OCR layout / glyph / contrast auto-fix retries (up to 3 per block)
  for (const block of blocks) {
    if (!block.translate || block.role === 'logo') continue;
    const tr = translationById.get(block.id);
    if (!tr) continue;

    const bgRgb = sampleBoxBackgroundRgb(erasedBuffer, block);

    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      const plan = plans.get(block.id)!;
      const missingChars = detectMissingGlyphs(
        plan.text,
        plan.fontSizePx,
        plan.fontWeight,
        plan.fontFamily
      );
      const contrastEval = evaluateContrastCheck(
        plan.color,
        block.color,
        bgRgb,
        block.role,
        plan.fontSizePx,
        plan.fontWeight,
        plan.shadowOrOutline.type === 'outline' || plan.shadowOrOutline.type === 'both',
        plan.shadowOrOutline.color
      );

      const missingTokens = findMissingProtectedTokens(
        plan.text,
        tr.preservedTokens ?? []
      );
      const purityCheck = validateTargetScriptPurity(
        plan.text,
        langOption.code,
        tr.preservedTokens ?? []
      );
      const failedChecks: string[] = [];
      if (!plan.fitted || plan.overflowPx > 0) failedChecks.push('overflow');
      if (missingChars.length > 0) failedChecks.push('missing_glyphs');
      if (!contrastEval.pass) failedChecks.push('contrast');
      if (missingTokens.length > 0) failedChecks.push('missing_protected_tokens');
      if (!purityCheck.valid) failedChecks.push('mixed_script');

      if (failedChecks.length === 0) break;

      const nextVersionMap: Record<TranslationVersionKey, TranslationVersionKey> = {
        full: 'short',
        short: 'shortest',
        shortest: 'shortest',
      };

      let appliedFix = '';
      let nextPlan = plan;

      if (failedChecks.includes('overflow')) {
        const nextStart: TranslationVersionKey =
          plan.chosenVersion === 'original_locked'
            ? 'shortest'
            : nextVersionMap[plan.chosenVersion];
        const tightenedLineHeight = attempt >= 2 ? 1.08 : 1.14;
        appliedFix = `Retry ${attempt}: stepped to "${nextStart}" variant with line-height ${tightenedLineHeight}`;
        nextPlan = fitTranslationInBox(block, tr, langOption, measurer, {
          startVersion: nextStart,
          lineHeightFactor: tightenedLineHeight,
          overrideColor: plan.color,
          overrideShadow: plan.shadowOrOutline,
          brandFontFamily,
        });
      } else if (
        failedChecks.includes('missing_protected_tokens') ||
        failedChecks.includes('mixed_script')
      ) {
        const cleanVariant = (['full', 'short', 'shortest'] as const).find(
          (v) =>
            findMissingProtectedTokens(tr[v], tr.preservedTokens ?? []).length === 0 &&
            validateTargetScriptPurity(tr[v], langOption.code, tr.preservedTokens ?? []).valid
        );
        if (cleanVariant && cleanVariant !== plan.chosenVersion) {
          appliedFix = `Retry ${attempt}: switched to "${cleanVariant}" variant satisfying ${langOption.name} script & protected tokens`;
          nextPlan = fitTranslationInBox(block, tr, langOption, measurer, {
            startVersion: cleanVariant,
            lineHeightFactor: 1.08,
            overrideColor: plan.color,
            overrideShadow: plan.shadowOrOutline,
            brandFontFamily,
          });
        } else {
          appliedFix = `Retry ${attempt}: flagged ${purityCheck.reason ?? `missing token(s) ${missingTokens.join(', ')}`} — manual review required`;
        }
      } else if (failedChecks.includes('contrast')) {
        const whiteRatio = contrastRatio([255, 255, 255], bgRgb);
        const darkRatio = contrastRatio([15, 23, 42], bgRgb);
        const betterColor = whiteRatio >= darkRatio ? '#FFFFFF' : '#0F172A';
        const outlineColor = betterColor === '#FFFFFF' ? '#0F172A' : '#FFFFFF';
        appliedFix = `Retry ${attempt}: adjusted text color to ${betterColor} with contrasting outline`;
        nextPlan = {
          ...plan,
          color: attempt >= 2 ? betterColor : plan.color,
          shadowOrOutline: {
            type: 'both',
            color: outlineColor,
            description: 'QA contrast enhancement outline & shadow',
          },
        };
      } else if (failedChecks.includes('missing_glyphs')) {
        const cleanedText = plan.text.replace(/[\u200B-\u200D\uFEFF]/g, '');
        appliedFix = `Retry ${attempt}: normalized zero-width/special characters for Noto glyph coverage`;
        nextPlan = {
          ...plan,
          text: cleanedText,
          fontFamily: `${plan.fontFamily}, "Noto Sans", sans-serif`,
        };
      }

      plans.set(block.id, nextPlan);

      const postMissing = detectMissingGlyphs(
        nextPlan.text,
        nextPlan.fontSizePx,
        nextPlan.fontWeight,
        nextPlan.fontFamily
      );
      const postContrast = evaluateContrastCheck(
        nextPlan.color,
        block.color,
        bgRgb,
        block.role,
        nextPlan.fontSizePx,
        nextPlan.fontWeight,
        nextPlan.shadowOrOutline.type === 'outline' ||
          nextPlan.shadowOrOutline.type === 'both',
        nextPlan.shadowOrOutline.color
      );
      const postMissingTokens = findMissingProtectedTokens(
        nextPlan.text,
        tr.preservedTokens ?? []
      );
      const postPurity = validateTargetScriptPurity(
        nextPlan.text,
        langOption.code,
        tr.preservedTokens ?? []
      );
      const resolved =
        nextPlan.fitted &&
        nextPlan.overflowPx === 0 &&
        postMissing.length === 0 &&
        postContrast.pass &&
        postMissingTokens.length === 0 &&
        postPurity.valid;

      retryLogs.get(block.id)!.push({
        attempt,
        failedChecks,
        appliedFix,
        resolved,
      });
    }
  }

  enforceCardLabelNumberHierarchy(blocks, plans, measurer);

  // Render Stage 5 output
  let renderOutput = renderLocalizedBanner(
    originalBuffer,
    erasedBuffer,
    eraseMask,
    blocks,
    plans
  );

  // Run real OCR on translatable rendered block crops
  const translatableBlocks = blocks.filter(
    (b) => b.translate && b.role !== 'logo'
  );
  const ocrMap = new Map<string, string>();
  let ocrEngineAvailable = true;

  if (translatableBlocks.length > 0) {
    try {
      const crops = translatableBlocks.map((b) => ({
        id: b.id,
        cropDataUrl: extractBlockCropDataUrl(renderOutput.localizedBuffer, b, 10),
        targetLanguage: langOption.name,
      }));
      const ocrResults = await ocrFetcher(crops);
      for (const item of ocrResults) {
        ocrMap.set(item.id, item.recognizedText);
      }

      // If any block failed OCR and still has retry budget (< 3), apply crispness fix & re-OCR once
      const failedOcrBlocks = translatableBlocks.filter((b) => {
        const logs = retryLogs.get(b.id)!;
        if (logs.length >= MAX_RETRIES) return false;
        const plan = plans.get(b.id)!;
        const tr = translationById.get(b.id);
        const rec = ocrMap.get(b.id) ?? '';
        const missingOcrTokens = findMissingProtectedTokens(
          rec,
          tr?.preservedTokens ?? []
        );
        return !doesOcrMatch(plan.text, rec) || missingOcrTokens.length > 0;
      });

      if (failedOcrBlocks.length > 0) {
        for (const fb of failedOcrBlocks) {
          const logs = retryLogs.get(fb.id)!;
          const plan = plans.get(fb.id)!;
          const nextAttempt = logs.length + 1;
          const bgRgb = sampleBoxBackgroundRgb(erasedBuffer, fb);
          const whiteRatio = contrastRatio([255, 255, 255], bgRgb);
          const darkRatio = contrastRatio([15, 23, 42], bgRgb);
          const crispColor = whiteRatio >= darkRatio ? '#FFFFFF' : '#0F172A';
          const outlineColor = crispColor === '#FFFFFF' ? '#0F172A' : '#FFFFFF';
          const plainContrastOk = evaluateContrastCheck(
            crispColor,
            fb.color,
            bgRgb,
            fb.role,
            plan.fontSizePx,
            plan.fontWeight,
            false
          ).pass;

          const nextShadow: TextBlock['shadowOrOutline'] = plainContrastOk
            ? {
                type: 'none',
                color: '#000000',
                description: 'Cleared blur for OCR crispness',
              }
            : {
                type: 'outline',
                color: outlineColor,
                description: 'Crisp non-blurred outline for contrast & OCR',
              };

          const nextPlan: FittedBlockPlan = {
            ...plan,
            color: crispColor,
            shadowOrOutline: nextShadow,
          };
          plans.set(fb.id, nextPlan);
          logs.push({
            attempt: nextAttempt,
            failedChecks: ['ocr_mismatch'],
            appliedFix: plainContrastOk
              ? `Retry ${nextAttempt}: boosted foreground crispness (${crispColor}) and cleared shadow blur for OCR`
              : `Retry ${nextAttempt}: boosted crispness (${crispColor}) with sharp contrast outline for OCR`,
            resolved: false,
          });
        }

        renderOutput = renderLocalizedBanner(
          originalBuffer,
          erasedBuffer,
          eraseMask,
          blocks,
          plans
        );

        const retryCrops = failedOcrBlocks.map((b) => ({
          id: b.id,
          cropDataUrl: extractBlockCropDataUrl(renderOutput.localizedBuffer, b, 12),
          targetLanguage: langOption.name,
        }));
        const retryOcr = await ocrFetcher(retryCrops);
        for (const item of retryOcr) {
          ocrMap.set(item.id, item.recognizedText);
          const plan = plans.get(item.id)!;
          const tr = translationById.get(item.id);
          const logs = retryLogs.get(item.id)!;
          const lastLog = logs[logs.length - 1];
          if (lastLog) {
            const missingOcrTokens = findMissingProtectedTokens(
              item.recognizedText,
              tr?.preservedTokens ?? []
            );
            lastLog.resolved =
              doesOcrMatch(plan.text, item.recognizedText) &&
              missingOcrTokens.length === 0;
          }
        }
      }
    } catch {
      ocrEngineAvailable = false;
    }
  }

  const changedPixelsOutsideMask = countChangedPixelsOutsideMask(
    originalBuffer,
    renderOutput.localizedBuffer,
    renderOutput.combinedEditMask
  );

  // Build final BlockQaReport per block
  const blockReports: BlockQaReport[] = blocks.map((block) => {
    const plan = plans.get(block.id)!;
    const logs = retryLogs.get(block.id) ?? [];
    const bgRgb = sampleBoxBackgroundRgb(erasedBuffer, block);

    const isLockedLogo = !block.translate || block.role === 'logo';
    const hasOverlap = overlappingSet.has(block.id);
    const missingChars = isLockedLogo
      ? []
      : detectMissingGlyphs(
          plan.text,
          plan.fontSizePx,
          plan.fontWeight,
          plan.fontFamily
        );

    const contrastEval = evaluateContrastCheck(
      plan.color,
      block.color,
      bgRgb,
      block.role,
      plan.fontSizePx,
      plan.fontWeight,
      plan.shadowOrOutline.type === 'outline' || plan.shadowOrOutline.type === 'both',
      plan.shadowOrOutline.color
    );

    const tr = translationById.get(block.id);
    const requiredTokens = tr?.preservedTokens ?? [];
    const protectedTokensCheck = evaluateProtectedTokensCheck(
      plan.text,
      requiredTokens,
      isLockedLogo
    );

    const recognized = isLockedLogo ? block.text : (ocrMap.get(block.id) ?? null);
    const scriptPurityCheck = evaluateScriptPurityCheck(
      plan.text,
      recognized,
      langOption.name,
      requiredTokens,
      isLockedLogo
    );
    const accentsAndSpellingCheck = evaluateAccentsAndSpellingCheck(
      plan.text,
      plan.chosenVersion,
      langOption,
      tr,
      isLockedLogo
    );
    const completenessCheck = evaluateCompletenessCheck(
      plan.chosenVersion,
      tr,
      isLockedLogo
    );
    const leftover = eraseInfoById.get(block.id)?.leftoverCheck;
    const erasureLeftoverCheck: QaCheckDetail | undefined = isLockedLogo
      ? undefined
      : leftover
        ? {
            status: leftover.pass ? 'pass' : 'fail',
            summary: leftover.summary,
          }
        : undefined;

    const missingOcrTokens =
      isLockedLogo || !ocrEngineAvailable || recognized === null
        ? []
        : findMissingProtectedTokens(recognized, requiredTokens);
    const similarity =
      isLockedLogo
        ? 1
        : ocrEngineAvailable && recognized !== null
          ? Math.round(ocrSimilarity(plan.text, recognized) * 1000) / 1000
          : null;
    const ocrPassed =
      isLockedLogo ||
      (ocrEngineAvailable &&
        recognized !== null &&
        doesOcrMatch(plan.text, recognized) &&
        missingOcrTokens.length === 0);

    const maskPass = changedPixelsOutsideMask === 0;
    const overflowOverlapPass = plan.fitted && plan.overflowPx === 0 && !hasOverlap;
    const glyphPass = isLockedLogo ? true : fontsReady && missingChars.length === 0;

    const checks: BlockQaReport['checks'] = {
      maskIsolation: {
        status: maskPass ? 'pass' : 'fail',
        summary: maskPass
          ? '0 changed pixels outside edit mask'
          : `${changedPixelsOutsideMask} changed pixels outside mask`,
      },
      noOverflowOrOverlap: {
        status: overflowOverlapPass ? 'pass' : 'fail',
        summary: hasOverlap
          ? 'Bounding box overlaps another block'
          : !plan.fitted || plan.overflowPx > 0
            ? `Overflows box by ~${plan.overflowPx}px even at ${Math.round(plan.scaleRatio * 100)}%`
            : `Fits within box (${Math.round(plan.scaleRatio * 100)}% scale)`,
      },
      noMissingGlyphs: {
        status: glyphPass ? 'pass' : !fontsReady ? 'could_not_run' : 'fail',
        summary: isLockedLogo
          ? 'Original logo preserved untouched'
          : !fontsReady
            ? 'Noto webfont failed to verify readiness'
            : missingChars.length > 0
              ? `Missing glyph(s): ${missingChars.join(', ')}`
              : plan.usedBrandFont
                ? 'All glyphs verified in brand font + Noto fallback'
                : 'All glyphs verified in Noto stack',
      },
      contrast: {
        status: isLockedLogo || contrastEval.pass ? 'pass' : 'fail',
        measuredRatio: contrastEval.measuredRatio,
        requiredRatio: contrastEval.requiredRatio,
        originalRatio: contrastEval.originalRatio,
        summary: isLockedLogo
          ? 'Original logo contrast preserved'
          : `${contrastEval.measuredRatio}:1 (min ${contrastEval.requiredRatio}:1 · orig ${contrastEval.originalRatio}:1)`,
      },
      ocrMatch: {
        status: isLockedLogo
          ? 'pass'
          : !ocrEngineAvailable
            ? 'could_not_run'
            : ocrPassed
              ? 'pass'
              : 'fail',
        recognizedText: recognized,
        similarity,
        summary: isLockedLogo
          ? 'Locked block preserved untouched'
          : !ocrEngineAvailable
            ? 'OCR verification could not run'
            : missingOcrTokens.length > 0
              ? `OCR read "${recognized || '(empty)'}" — missed protected token(s): ${missingOcrTokens.join(', ')}`
              : ocrPassed
                ? `Matched "${recognized}" (${Math.round((similarity ?? 0) * 100)}%)`
                : `OCR read "${recognized || '(empty)'}" vs "${plan.text}"`,
      },
      ...(protectedTokensCheck ? { protectedTokens: protectedTokensCheck } : {}),
      ...(scriptPurityCheck ? { scriptPurity: scriptPurityCheck } : {}),
      ...(accentsAndSpellingCheck ? { accentsAndSpelling: accentsAndSpellingCheck } : {}),
      ...(completenessCheck ? { completeness: completenessCheck } : {}),
      ...(erasureLeftoverCheck ? { erasureLeftover: erasureLeftoverCheck } : {}),
    };

    const allChecksPass =
      checks.maskIsolation.status === 'pass' &&
      checks.noOverflowOrOverlap.status === 'pass' &&
      checks.noMissingGlyphs.status === 'pass' &&
      checks.contrast.status === 'pass' &&
      checks.ocrMatch.status === 'pass' &&
      (!checks.protectedTokens || checks.protectedTokens.status === 'pass') &&
      (!checks.scriptPurity || checks.scriptPurity.status === 'pass') &&
      (!checks.accentsAndSpelling || checks.accentsAndSpelling.status === 'pass') &&
      (!checks.completeness || checks.completeness.status === 'pass') &&
      (!checks.erasureLeftover || checks.erasureLeftover.status === 'pass');

    return {
      blockId: block.id,
      role: block.role,
      intendedText: plan.text,
      chosenVersion: plan.chosenVersion,
      fontSizePx: plan.fontSizePx,
      scalePct: Math.round(plan.scaleRatio * 100),
      retriesUsed: logs.length,
      retryHistory: logs,
      checks,
      blockStatus: allChecksPass ? 'passed' : 'needs_review',
    };
  });

  const passedBlocks = blockReports.filter(
    (r) => r.blockStatus === 'passed'
  ).length;

  return {
    renderOutput,
    fittedPlans: plans,
    qaReport: {
      status: computeOverallQaStatus(blockReports),
      changedPixelsOutsideMask,
      totalBlocks: blockReports.length,
      passedBlocks,
      needsReviewBlocks: blockReports.length - passedBlocks,
      overlappingPairs,
      ocrEngineAvailable,
      blockReports,
    },
  };
}
