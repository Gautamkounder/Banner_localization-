import type { LanguageOption, TextBlock, TextWeight } from '../shared/bannerSchema.ts';
import {
  checkSpanishAccents,
  findMissingProtectedTokens,
  validateTargetScriptPurity,
  type FittedBlockPlan,
  type TranslationVariants,
  type TranslationVersionKey,
} from '../shared/localizationSchema.ts';

export type TextWidthMeasurer = (
  text: string,
  fontSizePx: number,
  fontWeight: number,
  fontFamily: string
) => number;

export function weightToNumeric(weight: TextWeight): number {
  switch (weight) {
    case 'normal':
      return 400;
    case 'medium':
      return 500;
    case 'semibold':
      return 600;
    case 'bold':
      return 700;
    case 'extrabold':
      return 800;
  }
}

export function getNotoFontForLanguage(
  langOption: LanguageOption,
  brandFontFamily?: string | null
): {
  primaryFamily: string;
  fontStack: string;
  usedBrandFont: boolean;
} {
  let notoFamily = 'Noto Sans';
  switch (langOption.code) {
    case 'ar':
      notoFamily = 'Noto Sans Arabic';
      break;
    case 'he':
      notoFamily = 'Noto Sans Hebrew';
      break;
    case 'hi':
    case 'mr':
      notoFamily = 'Noto Sans Devanagari';
      break;
    case 'ta':
      notoFamily = 'Noto Sans Tamil';
      break;
    case 'bn':
      notoFamily = 'Noto Sans Bengali';
      break;
    case 'ja':
      notoFamily = 'Noto Sans JP';
      break;
    case 'ko':
      notoFamily = 'Noto Sans KR';
      break;
    case 'zh-CN':
      notoFamily = 'Noto Sans SC';
      break;
    case 'zh-TW':
      notoFamily = 'Noto Sans TC';
      break;
    default:
      notoFamily = 'Noto Sans';
  }

  const notoStack =
    notoFamily === 'Noto Sans'
      ? '"Noto Sans", sans-serif'
      : `"${notoFamily}", "Noto Sans", sans-serif`;

  const cleanBrand = brandFontFamily?.trim();
  if (cleanBrand) {
    return {
      primaryFamily: cleanBrand,
      fontStack: `"${cleanBrand}", ${notoStack}`,
      usedBrandFont: true,
    };
  }

  return { primaryFamily: notoFamily, fontStack: notoStack, usedBrandFont: false };
}

function hasCjkOrNoSpaceRun(text: string): boolean {
  return /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/.test(text);
}

export function wrapTextLines(
  text: string,
  maxWidth: number,
  fontSizePx: number,
  fontWeight: number,
  fontFamily: string,
  measureWidth: TextWidthMeasurer
): { lines: string[]; maxLineWidth: number } {
  const paragraphs = text.split(/\r?\n/);
  const lines: string[] = [];
  let maxLineWidth = 0;

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      lines.push('');
      continue;
    }

    if (hasCjkOrNoSpaceRun(trimmed) && !trimmed.includes(' ')) {
      let current = '';
      for (const ch of Array.from(trimmed)) {
        const candidate = current + ch;
        const w = measureWidth(candidate, fontSizePx, fontWeight, fontFamily);
        if (current && w > maxWidth) {
          lines.push(current);
          maxLineWidth = Math.max(
            maxLineWidth,
            measureWidth(current, fontSizePx, fontWeight, fontFamily)
          );
          current = ch;
        } else {
          current = candidate;
        }
      }
      if (current) {
        lines.push(current);
        maxLineWidth = Math.max(
          maxLineWidth,
          measureWidth(current, fontSizePx, fontWeight, fontFamily)
        );
      }
      continue;
    }

    const words = trimmed.split(/\s+/);
    let currentLine = '';

    for (const word of words) {
      const candidate = currentLine ? `${currentLine} ${word}` : word;
      const candidateWidth = measureWidth(
        candidate,
        fontSizePx,
        fontWeight,
        fontFamily
      );

      if (currentLine && candidateWidth > maxWidth) {
        lines.push(currentLine);
        maxLineWidth = Math.max(
          maxLineWidth,
          measureWidth(currentLine, fontSizePx, fontWeight, fontFamily)
        );
        // Check if single word itself overflows
        const singleW = measureWidth(word, fontSizePx, fontWeight, fontFamily);
        if (singleW > maxWidth && hasCjkOrNoSpaceRun(word)) {
          let chunk = '';
          for (const ch of Array.from(word)) {
            const c = chunk + ch;
            if (chunk && measureWidth(c, fontSizePx, fontWeight, fontFamily) > maxWidth) {
              lines.push(chunk);
              maxLineWidth = Math.max(
                maxLineWidth,
                measureWidth(chunk, fontSizePx, fontWeight, fontFamily)
              );
              chunk = ch;
            } else {
              chunk = c;
            }
          }
          currentLine = chunk;
        } else {
          currentLine = word;
        }
      } else {
        currentLine = candidate;
      }
    }

    if (currentLine) {
      lines.push(currentLine);
      maxLineWidth = Math.max(
        maxLineWidth,
        measureWidth(currentLine, fontSizePx, fontWeight, fontFamily)
      );
    }
  }

  return { lines, maxLineWidth };
}

export function estimateOriginalFontSize(
  block: TextBlock,
  fontFamily: string,
  measureWidth: TextWidthMeasurer
): number {
  const numWeight = weightToNumeric(block.weight);
  const rawLines = block.text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const lineCount = Math.max(1, rawLines.length);

  let size =
    block.originalStyle?.fontSizePx && block.originalStyle.fontSizePx >= 10
      ? Math.min(
          Math.max(12, block.originalStyle.fontSizePx),
          Math.max(12, Math.floor(block.bbox.height / (lineCount * 1.04)))
        )
      : Math.max(12, Math.floor(block.bbox.height / (lineCount * 1.16)));
  if (block.role === 'cta' && lineCount === 1 && block.bbox.height >= 44) {
    size = Math.min(size, Math.max(14, Math.floor(block.bbox.height * 0.56)));
  }

  const measureBoxW = Math.max(12, block.bbox.width - 4);
  while (size > 12) {
    const wrapped = wrapTextLines(
      block.text,
      measureBoxW,
      size,
      numWeight,
      fontFamily,
      measureWidth
    );
    const totalH = wrapped.lines.length * size * 1.18;
    if (
      wrapped.maxLineWidth <= measureBoxW + 1 &&
      totalH <= block.bbox.height + 2
    ) {
      break;
    }
    size -= 1;
  }
  return size;
}

export interface FitOptions {
  startVersion?: TranslationVersionKey;
  lineHeightFactor?: number;
  insetPx?: number;
  overrideColor?: string;
  overrideShadow?: TextBlock['shadowOrOutline'];
  brandFontFamily?: string | null;
}

export function fitTranslationInBox(
  block: TextBlock,
  translation: TranslationVariants,
  langOption: LanguageOption,
  measureWidth: TextWidthMeasurer,
  options: FitOptions = {}
): FittedBlockPlan {
  const { fontStack, usedBrandFont } = getNotoFontForLanguage(
    langOption,
    options.brandFontFamily
  );
  const fontWeight = weightToNumeric(block.weight);
  const lineHeightFactor = options.lineHeightFactor ?? 1.18;
  const insetPx = options.insetPx ?? 0;

  const effectiveAlignment: 'left' | 'center' | 'right' =
    langOption.dir === 'rtl' && block.alignment === 'left'
      ? 'right'
      : block.alignment;

  const originalFontSizePx = estimateOriginalFontSize(
    block,
    fontStack,
    measureWidth
  );

  if (!block.translate || block.role === 'logo') {
    const wrapped = wrapTextLines(
      block.text,
      block.bbox.width,
      originalFontSizePx,
      fontWeight,
      fontStack,
      measureWidth
    );
    return {
      blockId: block.id,
      chosenVersion: 'original_locked',
      text: block.text,
      fontFamily: fontStack,
      fontWeight,
      fontSizePx: originalFontSizePx,
      originalFontSizePx,
      scaleRatio: 1,
      lineHeightPx: originalFontSizePx * lineHeightFactor,
      lines: wrapped.lines,
      alignment: block.alignment,
      direction: 'ltr',
      color: block.color,
      shadowOrOutline: block.shadowOrOutline,
      overflowPx: 0,
      fitted: true,
    };
  }

  const usableWidth = Math.max(12, block.bbox.width - insetPx * 2 - 4);
  const usableHeight = Math.max(12, block.bbox.height - insetPx * 2);
  const minFontSizePx = Math.max(8, Math.ceil(originalFontSizePx * 0.8));

  const allVersions: TranslationVersionKey[] = ['full', 'short', 'shortest'];
  const startIdx = options.startVersion
    ? Math.max(0, allVersions.indexOf(options.startVersion))
    : 0;
  const slicedVersions = allVersions.slice(startIdx);
  const requiredTokens = translation.preservedTokens ?? [];

  const originalStyleSummary = block.originalStyle
    ? `${block.originalStyle.fontSizePx}px · ${block.originalStyle.weight} · ${block.originalStyle.color} · ${block.originalStyle.fontFamilyGuess}${block.originalStyle.cardGroupId ? ` · ${block.originalStyle.cardGroupId}:${block.originalStyle.styleRole ?? 'item'}` : ''}`
    : undefined;

  const isSpanish = langOption.code === 'es';
  const scoreVariant = (v: TranslationVersionKey): number => {
    const textVal = translation[v];
    const hasTokens = findMissingProtectedTokens(textVal, requiredTokens).length === 0;
    const isScriptPure = validateTargetScriptPurity(
      textVal,
      langOption.code,
      requiredTokens
    ).valid;
    const accentsOk = !isSpanish || checkSpanishAccents(textVal, requiredTokens).valid;
    const completeOk =
      !translation.completeness ||
      translation.completeness.phrases.length === 0 ||
      (v === 'full'
        ? translation.completeness.allPresentInFull
        : v === 'short'
          ? translation.completeness.allPresentInShort
          : translation.completeness.allPresentInShortest);
    let penalty = 0;
    if (!isScriptPure) penalty += 10;
    if (!hasTokens) penalty += 6;
    if (!accentsOk) penalty += 4;
    if (!completeOk) penalty += 3;
    return penalty;
  };
  const versionsToTry = [...slicedVersions].sort(
    (a, b) => scoreVariant(a) - scoreVariant(b)
  );

  for (const version of versionsToTry) {
    const candidateText = translation[version];
    for (let fontSize = originalFontSizePx; fontSize >= minFontSizePx; fontSize--) {
      const { lines, maxLineWidth } = wrapTextLines(
        candidateText,
        usableWidth,
        fontSize,
        fontWeight,
        fontStack,
        measureWidth
      );
      const lineHeightPx = fontSize * lineHeightFactor;
      const totalHeight = lines.length * lineHeightPx;

      if (maxLineWidth <= usableWidth && totalHeight <= usableHeight + 0.5) {
        return {
          blockId: block.id,
          chosenVersion: version,
          text: candidateText,
          fontFamily: fontStack,
          fontWeight,
          fontSizePx: fontSize,
          originalFontSizePx,
          scaleRatio: Math.round((fontSize / originalFontSizePx) * 1000) / 1000,
          lineHeightPx,
          lines,
          alignment: effectiveAlignment,
          direction: langOption.dir,
          color: options.overrideColor ?? block.color,
          shadowOrOutline: options.overrideShadow ?? block.shadowOrOutline,
          overflowPx: 0,
          fitted: true,
          usedBrandFont,
          originalStyleSummary,
        };
      }
    }
  }

  // Still overflows even on shortest at 80% font size -> mark fitted: false (needs_review)
  const fallbackText = translation.shortest;
  const { lines, maxLineWidth } = wrapTextLines(
    fallbackText,
    usableWidth,
    minFontSizePx,
    fontWeight,
    fontStack,
    measureWidth
  );
  const lineHeightPx = minFontSizePx * lineHeightFactor;
  const totalHeight = lines.length * lineHeightPx;
  const overflowX = Math.max(0, maxLineWidth - usableWidth);
  const overflowY = Math.max(0, totalHeight - usableHeight);

  return {
    blockId: block.id,
    chosenVersion: 'shortest',
    text: fallbackText,
    fontFamily: fontStack,
    fontWeight,
    fontSizePx: minFontSizePx,
    originalFontSizePx,
    scaleRatio: Math.round((minFontSizePx / originalFontSizePx) * 1000) / 1000,
    lineHeightPx,
    lines,
    alignment: effectiveAlignment,
    direction: langOption.dir,
    color: options.overrideColor ?? block.color,
    shadowOrOutline: options.overrideShadow ?? block.shadowOrOutline,
    overflowPx: Math.round(Math.max(overflowX, overflowY)),
    fitted: false,
    usedBrandFont,
    originalStyleSummary,
  };
}

/**
 * Ensures card label/number size hierarchy is preserved: whenever two blocks belong to
 * the same cardGroupId (or a label sits directly adjacent to a numeric value block),
 * the label font size is capped strictly below the numeric value font size (keeping
 * at least the original proportion when possible).
 */
export function enforceCardLabelNumberHierarchy(
  blocks: TextBlock[],
  plans: Map<string, FittedBlockPlan>,
  measureWidth: TextWidthMeasurer
): Array<{ groupId: string; valueBlockId: string; labelBlockId: string; ratio: number }> {
  const adjusted: Array<{
    groupId: string;
    valueBlockId: string;
    labelBlockId: string;
    ratio: number;
  }> = [];

  const groups = new Map<string, TextBlock[]>();
  for (const b of blocks) {
    const gid = b.originalStyle?.cardGroupId?.trim();
    if (!gid) continue;
    const list = groups.get(gid) ?? [];
    list.push(b);
    groups.set(gid, list);
  }

  for (const [groupId, members] of groups.entries()) {
    const values = members.filter(
      (m) =>
        m.originalStyle?.styleRole === 'value' ||
        /^\s*[$€£¥₹+\-]?\d[\d.,/%\s]*(?:[a-zA-Z]{0,3})?\s*$/.test(m.text)
    );
    const labels = members.filter((m) => m.originalStyle?.styleRole === 'label');
    if (values.length === 0 || labels.length === 0) continue;

    for (const valBlock of values) {
      const valPlan = plans.get(valBlock.id);
      if (!valPlan) continue;
      for (const lblBlock of labels) {
        const lblPlan = plans.get(lblBlock.id);
        if (!lblPlan || !lblBlock.translate || lblBlock.role === 'logo') continue;

        const origValSize = valBlock.originalStyle?.fontSizePx ?? valPlan.originalFontSizePx;
        const origLblSize = lblBlock.originalStyle?.fontSizePx ?? lblPlan.originalFontSizePx;
        const targetRatio = origValSize > origLblSize ? Math.min(0.72, origLblSize / origValSize) : 0.65;
        const maxLabelPx = Math.max(10, Math.floor(valPlan.fontSizePx * targetRatio));

        if (lblPlan.fontSizePx > maxLabelPx) {
          const usableW = Math.max(12, lblBlock.bbox.width - 4);
          const wrapped = wrapTextLines(
            lblPlan.text,
            usableW,
            maxLabelPx,
            lblPlan.fontWeight,
            lblPlan.fontFamily,
            measureWidth
          );
          const lineHeightFactor = lblPlan.lineHeightPx / Math.max(1, lblPlan.fontSizePx);
          const lineHeightPx = maxLabelPx * lineHeightFactor;
          const totalH = wrapped.lines.length * lineHeightPx;
          const overflowPx = Math.max(
            0,
            Math.round(Math.max(wrapped.maxLineWidth - usableW, totalH - lblBlock.bbox.height))
          );

          plans.set(lblBlock.id, {
            ...lblPlan,
            fontSizePx: maxLabelPx,
            scaleRatio: Math.round((maxLabelPx / lblPlan.originalFontSizePx) * 1000) / 1000,
            lineHeightPx,
            lines: wrapped.lines,
            overflowPx,
            fitted: overflowPx === 0,
          });
          adjusted.push({
            groupId,
            valueBlockId: valBlock.id,
            labelBlockId: lblBlock.id,
            ratio: Math.round((maxLabelPx / valPlan.fontSizePx) * 100) / 100,
          });
        }
      }
    }
  }

  return adjusted;
}

export function findOverlappingBoxPairs(blocks: TextBlock[]): Array<[string, string]> {
  const pairs: Array<[string, string]> = [];
  for (let i = 0; i < blocks.length; i++) {
    for (let j = i + 1; j < blocks.length; j++) {
      const a = blocks[i].bbox;
      const b = blocks[j].bbox;
      const overlapX = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
      const overlapY = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
      if (overlapX > 2 && overlapY > 2) {
        pairs.push([blocks[i].id, blocks[j].id]);
      }
    }
  }
  return pairs;
}
