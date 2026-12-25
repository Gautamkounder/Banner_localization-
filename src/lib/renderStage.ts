import type { LanguageOption, TextBlock } from '../shared/bannerSchema.ts';
import type { FittedBlockPlan } from '../shared/localizationSchema.ts';
import { buildContrastBoostedBuffer, type PixelBuffer } from './eraseStage.ts';
import { getNotoFontForLanguage, type TextWidthMeasurer } from './textFit.ts';

function defaultSampleTextForLanguage(langOption: LanguageOption): string {
  switch (langOption.code) {
    case 'ta':
      return 'தமிழ் பைகள் விற்பனை Aa01';
    case 'hi':
    case 'mr':
      return 'हिन्दी मराठी बिक्री Aa01';
    case 'bn':
      return 'বাংলা বিক্রয় Aa01';
    case 'ar':
      return 'العربية عروض Aa01';
    case 'he':
      return 'עברית מבצע Aa01';
    case 'ja':
      return '日本語セール冬 Aa01';
    case 'ko':
      return '한국어 세일 Aa01';
    case 'zh-CN':
      return '简体中文优惠 Aa01';
    case 'zh-TW':
      return '繁體中文優惠 Aa01';
    default:
      return 'AaBbCcÁÉÍÓÚÜÑßç 0123';
  }
}

export async function ensureNotoFontsLoaded(
  langOption: LanguageOption,
  extraSampleText = '',
  brandFontFamily?: string | null
): Promise<{ loadedFamilies: string[]; primaryReady: boolean }> {
  if (typeof document === 'undefined' || !('fonts' in document)) {
    return { loadedFamilies: [], primaryReady: false };
  }

  const { primaryFamily } = getNotoFontForLanguage(langOption);
  const familiesToLoad = Array.from(
    new Set(
      brandFontFamily?.trim()
        ? [brandFontFamily.trim(), primaryFamily, 'Noto Sans']
        : [primaryFamily, 'Noto Sans']
    )
  );
  const weights = [400, 500, 600, 700, 800];
  const uniqueExtra = Array.from(new Set(Array.from(extraSampleText))).join('');
  const loadSample = `${defaultSampleTextForLanguage(langOption)} ${uniqueExtra}`.trim();

  const loadPromises: Array<Promise<FontFace[]>> = [];
  for (const fam of familiesToLoad) {
    for (const w of weights) {
      loadPromises.push(
        document.fonts.load(`${w} 24px "${fam}"`, loadSample).catch(() => [])
      );
    }
  }

  await Promise.all(loadPromises);
  await document.fonts.ready;

  const primaryReady =
    document.fonts.check(`400 24px "${primaryFamily}"`, loadSample) ||
    document.fonts.check(`600 24px "${primaryFamily}"`, loadSample) ||
    document.fonts.check(`700 24px "${primaryFamily}"`, loadSample) ||
    (brandFontFamily?.trim()
      ? document.fonts.check(`400 24px "${brandFontFamily.trim()}"`, loadSample)
      : false);

  return {
    loadedFamilies: familiesToLoad,
    primaryReady,
  };
}

export function createCanvasTextMeasurer(): TextWidthMeasurer {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return (text, fontSizePx) => text.length * fontSizePx * 0.55;
  }
  return (text, fontSizePx, fontWeight, fontFamily) => {
    ctx.font = `${fontWeight} ${fontSizePx}px ${fontFamily}`;
    return ctx.measureText(text).width;
  };
}

function rasterizeGlyphSignature(
  ctx: CanvasRenderingContext2D,
  ch: string,
  fontSize: number
): { inkCount: number; data: Uint8ClampedArray } {
  const size = Math.ceil(fontSize * 2.2);
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = '#000000';
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  const drawX = Math.floor(size * 0.35);
  const drawY = Math.floor(size * 0.2);
  ctx.fillText(ch, drawX, drawY);
  const img = ctx.getImageData(0, 0, size, size).data;
  let inkCount = 0;
  for (let i = 3; i < img.length; i += 4) {
    if (img[i] > 16) inkCount += 1;
  }
  return { inkCount, data: img };
}

function buffersIdentical(a: Uint8ClampedArray, b: Uint8ClampedArray): boolean {
  if (a.length !== b.length) return false;
  for (let i = 3; i < a.length; i += 4) {
    if (Math.abs(a[i] - b[i]) > 8) return false;
  }
  return true;
}

function pickBaseCharForCombiningMark(ch: string): string {
  const cp = ch.codePointAt(0) ?? 0;
  if (cp >= 0x0900 && cp <= 0x097f) return '\u0915';
  if (cp >= 0x0980 && cp <= 0x09ff) return '\u0995';
  if (cp >= 0x0b80 && cp <= 0x0bff) return '\u0B95';
  if (cp >= 0x0600 && cp <= 0x06ff) return '\u0628';
  if (cp >= 0x0590 && cp <= 0x05ff) return '\u05D1';
  return 'a';
}

export function detectMissingGlyphs(
  text: string,
  fontSizePx: number,
  fontWeight: number,
  fontFamily: string
): string[] {
  if (typeof document === 'undefined') return [];
  const canvas = document.createElement('canvas');
  const testSize = Math.max(20, Math.min(36, Math.round(fontSizePx)));
  const boxDim = Math.ceil(testSize * 2.2);
  canvas.width = boxDim;
  canvas.height = boxDim;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [];

  ctx.font = `${fontWeight} ${testSize}px ${fontFamily}`;
  const tofuRef = rasterizeGlyphSignature(ctx, '\uF8FF', testSize);
  const tofuRef2 = rasterizeGlyphSignature(ctx, '\uFFFD', testSize);
  const tofuRef3 = rasterizeGlyphSignature(ctx, '\u0378', testSize);

  const missing: string[] = [];
  const seen = new Set<string>();
  const combiningMarkRegex = /^[\p{Mn}\p{Mc}]$/u;

  for (const ch of Array.from(text)) {
    if (
      /\s/.test(ch) ||
      /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/.test(ch) ||
      seen.has(ch)
    ) {
      continue;
    }
    seen.add(ch);

    if (ch === '\uFFFD') {
      missing.push(ch);
      continue;
    }

    if (combiningMarkRegex.test(ch)) {
      const base = pickBaseCharForCombiningMark(ch);
      const baseOnly = rasterizeGlyphSignature(ctx, base, testSize);
      const composed = rasterizeGlyphSignature(ctx, `${base}${ch}`, testSize);
      const composedDotted = rasterizeGlyphSignature(ctx, `${base}\u25CC`, testSize);
      const composedTofu = rasterizeGlyphSignature(ctx, `${base}\uFFFD`, testSize);
      if (
        composed.inkCount === 0 ||
        buffersIdentical(composed.data, baseOnly.data) ||
        buffersIdentical(composed.data, composedDotted.data) ||
        buffersIdentical(composed.data, composedTofu.data)
      ) {
        missing.push(ch);
      }
      continue;
    }

    const sig = rasterizeGlyphSignature(ctx, ch, testSize);
    if (sig.inkCount === 0) {
      missing.push(ch);
      continue;
    }
    if (
      (tofuRef.inkCount > 0 && buffersIdentical(sig.data, tofuRef.data)) ||
      (tofuRef2.inkCount > 0 && buffersIdentical(sig.data, tofuRef2.data)) ||
      (tofuRef3.inkCount > 0 && buffersIdentical(sig.data, tofuRef3.data))
    ) {
      missing.push(ch);
    }
  }
  return missing;
}

export function mergeLetterMaskIntoEditMask(
  combinedMask: Uint8Array,
  bx: number,
  by: number,
  bw: number,
  bh: number,
  imageWidth: number,
  overlayRgba: Uint8ClampedArray
): number {
  let addedPixels = 0;
  for (let ly = 0; ly < bh; ly++) {
    const py = by + ly;
    for (let lx = 0; lx < bw; lx++) {
      const alpha = overlayRgba[(ly * bw + lx) * 4 + 3];
      if (alpha > 0) {
        const idx = py * imageWidth + (bx + lx);
        if (combinedMask[idx] === 0) {
          combinedMask[idx] = 1;
          addedPixels += 1;
        }
      }
    }
  }
  return addedPixels;
}

export interface RenderStageOutput {
  localizedDataUrl: string;
  localizedBuffer: PixelBuffer;
  combinedEditMask: Uint8Array;
  erasedDataUrl: string;
  maskPreviewDataUrl: string;
  contrastBoostedDataUrl: string;
}

export function pixelBufferToDataUrl(buffer: PixelBuffer): string {
  const canvas = document.createElement('canvas');
  canvas.width = buffer.width;
  canvas.height = buffer.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const imgData = new ImageData(
    new Uint8ClampedArray(buffer.data),
    buffer.width,
    buffer.height
  );
  ctx.putImageData(imgData, 0, 0);
  return canvas.toDataURL('image/png');
}

export function buildMaskPreviewDataUrl(
  original: PixelBuffer,
  editMask: Uint8Array,
  blocks: TextBlock[]
): string {
  const canvas = document.createElement('canvas');
  canvas.width = original.width;
  canvas.height = original.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const previewData = new Uint8ClampedArray(original.data);
  const total = original.width * original.height;
  for (let i = 0; i < total; i++) {
    const off = i * 4;
    if (editMask[i] === 1) {
      // Highlight exact letter-shaped erase mask in crisp amber/cyan tint
      previewData[off] = Math.min(255, Math.round(previewData[off] * 0.35 + 245 * 0.65));
      previewData[off + 1] = Math.min(255, Math.round(previewData[off + 1] * 0.35 + 158 * 0.65));
      previewData[off + 2] = Math.min(255, Math.round(previewData[off + 2] * 0.35 + 11 * 0.65));
    } else {
      // Dim unmasked preserved pixels slightly so mask stands out clearly
      previewData[off] = Math.round(previewData[off] * 0.68);
      previewData[off + 1] = Math.round(previewData[off + 1] * 0.68);
      previewData[off + 2] = Math.round(previewData[off + 2] * 0.68);
    }
  }

  ctx.putImageData(
    new ImageData(previewData, original.width, original.height),
    0,
    0
  );

  // Draw crisp box outlines
  ctx.lineWidth = 1.5;
  for (const b of blocks) {
    ctx.strokeStyle = b.translate && b.role !== 'logo' ? '#38BDF8' : '#94A3B8';
    ctx.strokeRect(b.bbox.x, b.bbox.y, b.bbox.width, b.bbox.height);
  }

  return canvas.toDataURL('image/png');
}

export function renderLocalizedBanner(
  originalBuffer: PixelBuffer,
  erasedBuffer: PixelBuffer,
  eraseMask: Uint8Array,
  blocks: TextBlock[],
  plans: Map<string, FittedBlockPlan>
): RenderStageOutput {
  const { width, height } = originalBuffer;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Could not acquire 2D context for Stage 5 Render.');
  }

  ctx.putImageData(
    new ImageData(new Uint8ClampedArray(erasedBuffer.data), width, height),
    0,
    0
  );

  const textCanvas = document.createElement('canvas');
  textCanvas.width = width;
  textCanvas.height = height;
  const textCtx = textCanvas.getContext('2d', { willReadFrequently: true });
  if (!textCtx) {
    throw new Error('Could not acquire 2D text overlay context for Stage 5 Render.');
  }

  const combinedMask = new Uint8Array(eraseMask);

  for (const block of blocks) {
    if (!block.translate || block.role === 'logo') continue;
    const plan = plans.get(block.id);
    if (!plan) continue;

    const bx = Math.max(0, Math.floor(block.bbox.x));
    const by = Math.max(0, Math.floor(block.bbox.y));
    const bw = Math.min(width - bx, Math.ceil(block.bbox.width));
    const bh = Math.min(height - by, Math.ceil(block.bbox.height));
    if (bw <= 0 || bh <= 0) continue;

    textCtx.clearRect(0, 0, width, height);
    textCtx.save();
    textCtx.beginPath();
    textCtx.rect(bx, by, bw, bh);
    textCtx.clip();

    textCtx.font = `${plan.fontWeight} ${plan.fontSizePx}px ${plan.fontFamily}`;
    textCtx.direction = plan.direction;
    textCtx.textAlign = plan.alignment;
    textCtx.textBaseline = 'middle';

    const totalTextHeight = plan.lines.length * plan.lineHeightPx;
    const startY =
      block.role === 'cta' || totalTextHeight <= bh
        ? by + (bh - totalTextHeight) / 2 + plan.lineHeightPx / 2
        : by + plan.lineHeightPx / 2;

    const anchorX =
      plan.alignment === 'center'
        ? bx + bw / 2
        : plan.alignment === 'right'
          ? bx + bw - 2
          : bx + 2;

    if (
      plan.shadowOrOutline.type === 'shadow' ||
      plan.shadowOrOutline.type === 'both'
    ) {
      textCtx.shadowColor = plan.shadowOrOutline.color || 'rgba(0,0,0,0.65)';
      textCtx.shadowBlur = Math.max(3, Math.round(plan.fontSizePx * 0.12));
      textCtx.shadowOffsetX = 0;
      textCtx.shadowOffsetY = Math.max(1, Math.round(plan.fontSizePx * 0.05));
    } else {
      textCtx.shadowColor = 'transparent';
      textCtx.shadowBlur = 0;
      textCtx.shadowOffsetX = 0;
      textCtx.shadowOffsetY = 0;
    }

    plan.lines.forEach((line, idx) => {
      const yPos = startY + idx * plan.lineHeightPx;
      if (
        plan.shadowOrOutline.type === 'outline' ||
        plan.shadowOrOutline.type === 'both'
      ) {
        textCtx.strokeStyle = plan.shadowOrOutline.color || '#0F172A';
        textCtx.lineWidth = Math.max(2, Math.round(plan.fontSizePx * 0.08));
        textCtx.lineJoin = 'round';
        textCtx.strokeText(line, anchorX, yPos);
      }
      textCtx.fillStyle = plan.color;
      textCtx.fillText(line, anchorX, yPos);
    });

    textCtx.restore();

    const overlayData = textCtx.getImageData(bx, by, bw, bh).data;
    mergeLetterMaskIntoEditMask(combinedMask, bx, by, bw, bh, width, overlayData);
    ctx.drawImage(textCanvas, bx, by, bw, bh, bx, by, bw, bh);
  }

  // Enforce strict mask isolation: zero changed pixels outside combinedMask
  const renderedImg = ctx.getImageData(0, 0, width, height);
  const totalPixels = width * height;
  for (let i = 0; i < totalPixels; i++) {
    if (combinedMask[i] === 0) {
      const off = i * 4;
      renderedImg.data[off] = originalBuffer.data[off];
      renderedImg.data[off + 1] = originalBuffer.data[off + 1];
      renderedImg.data[off + 2] = originalBuffer.data[off + 2];
      renderedImg.data[off + 3] = originalBuffer.data[off + 3];
    }
  }
  ctx.putImageData(renderedImg, 0, 0);

  return {
    localizedDataUrl: canvas.toDataURL('image/png'),
    localizedBuffer: {
      width,
      height,
      data: new Uint8ClampedArray(renderedImg.data),
    },
    combinedEditMask: combinedMask,
    erasedDataUrl: pixelBufferToDataUrl(erasedBuffer),
    maskPreviewDataUrl: buildMaskPreviewDataUrl(originalBuffer, eraseMask, blocks),
    contrastBoostedDataUrl: pixelBufferToDataUrl(
      buildContrastBoostedBuffer(erasedBuffer, eraseMask, blocks, 5)
    ),
  };
}

export function extractBlockCropDataUrl(
  buffer: PixelBuffer,
  block: TextBlock,
  paddingPx = 10
): string {
  const x0 = Math.max(0, Math.floor(block.bbox.x - paddingPx));
  const y0 = Math.max(0, Math.floor(block.bbox.y - paddingPx));
  const x1 = Math.min(buffer.width, Math.ceil(block.bbox.x + block.bbox.width + paddingPx));
  const y1 = Math.min(buffer.height, Math.ceil(block.bbox.y + block.bbox.height + paddingPx));
  const cw = Math.max(1, x1 - x0);
  const ch = Math.max(1, y1 - y0);

  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const cropData = new Uint8ClampedArray(cw * ch * 4);
  for (let row = 0; row < ch; row++) {
    const srcStart = ((y0 + row) * buffer.width + x0) * 4;
    const dstStart = row * cw * 4;
    cropData.set(buffer.data.subarray(srcStart, srcStart + cw * 4), dstStart);
  }
  ctx.putImageData(new ImageData(cropData, cw, ch), 0, 0);
  return canvas.toDataURL('image/png');
}
