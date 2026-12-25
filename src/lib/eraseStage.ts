import type { TextBlock } from '../shared/bannerSchema.ts';
import type {
  BackgroundKind,
  BlockEraseInfo,
  EraseMethod,
  ErasureLeftoverResult,
} from '../shared/localizationSchema.ts';

export interface PixelBuffer {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface EraseStageResult {
  erasedBuffer: PixelBuffer;
  editMask: Uint8Array;
  perBlockMask: Map<string, Uint8Array>;
  blockInfos: BlockEraseInfo[];
  changedPixelsOutsideMask: number;
}

function parseHexRgb(hex: string): [number, number, number] {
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

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, '0')
      .toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

interface LinearPlane {
  a: number;
  b: number;
  c: number;
}

function solve3x3(m: number[][], rhs: number[]): [number, number, number] | null {
  const A = m.map((row, idx) => [...row, rhs[idx]]);
  for (let col = 0; col < 3; col++) {
    let pivot = col;
    for (let r = col + 1; r < 3; r++) {
      if (Math.abs(A[r][col]) > Math.abs(A[pivot][col])) {
        pivot = r;
      }
    }
    if (Math.abs(A[pivot][col]) < 1e-8) return null;
    [A[col], A[pivot]] = [A[pivot], A[col]];

    const div = A[col][col];
    for (let j = col; j < 4; j++) A[col][j] /= div;
    for (let r = 0; r < 3; r++) {
      if (r === col) continue;
      const factor = A[r][col];
      for (let j = col; j < 4; j++) {
        A[r][j] -= factor * A[col][j];
      }
    }
  }
  return [A[0][3], A[1][3], A[2][3]];
}

function fitLinearGradient(
  samples: Array<{ x: number; y: number; r: number; g: number; b: number }>
): {
  rPlane: LinearPlane;
  gPlane: LinearPlane;
  bPlane: LinearPlane;
  rmse: number;
} {
  let sxx = 0;
  let sxy = 0;
  let sx = 0;
  let syy = 0;
  let sy = 0;
  const n = samples.length;

  let sxR = 0;
  let syR = 0;
  let sR = 0;
  let sxG = 0;
  let syG = 0;
  let sG = 0;
  let sxB = 0;
  let syB = 0;
  let sB = 0;

  for (const s of samples) {
    sxx += s.x * s.x;
    sxy += s.x * s.y;
    sx += s.x;
    syy += s.y * s.y;
    sy += s.y;

    sxR += s.x * s.r;
    syR += s.y * s.r;
    sR += s.r;
    sxG += s.x * s.g;
    syG += s.y * s.g;
    sG += s.g;
    sxB += s.x * s.b;
    syB += s.y * s.b;
    sB += s.b;
  }

  const matrix = [
    [sxx, sxy, sx],
    [sxy, syy, sy],
    [sx, sy, n],
  ];

  const avgR = sR / Math.max(1, n);
  const avgG = sG / Math.max(1, n);
  const avgB = sB / Math.max(1, n);

  const rSol = solve3x3(matrix, [sxR, syR, sR]);
  const gSol = solve3x3(matrix, [sxG, syG, sG]);
  const bSol = solve3x3(matrix, [sxB, syB, sB]);

  const rPlane: LinearPlane = rSol
    ? { a: rSol[0], b: rSol[1], c: rSol[2] }
    : { a: 0, b: 0, c: avgR };
  const gPlane: LinearPlane = gSol
    ? { a: gSol[0], b: gSol[1], c: gSol[2] }
    : { a: 0, b: 0, c: avgG };
  const bPlane: LinearPlane = bSol
    ? { a: bSol[0], b: bSol[1], c: bSol[2] }
    : { a: 0, b: 0, c: avgB };

  let errSq = 0;
  for (const s of samples) {
    const pr = rPlane.a * s.x + rPlane.b * s.y + rPlane.c;
    const pg = gPlane.a * s.x + gPlane.b * s.y + gPlane.c;
    const pb = bPlane.a * s.x + bPlane.b * s.y + bPlane.c;
    errSq += (s.r - pr) ** 2 + (s.g - pg) ** 2 + (s.b - pb) ** 2;
  }
  const rmse = Math.sqrt(errSq / Math.max(1, n * 3));

  return { rPlane, gPlane, bPlane, rmse };
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

export function countChangedPixelsOutsideMask(
  before: PixelBuffer,
  after: PixelBuffer,
  mask: Uint8Array
): number {
  const totalPixels = before.width * before.height;
  let changed = 0;
  for (let i = 0; i < totalPixels; i++) {
    if (mask[i] === 1) continue;
    const o = i * 4;
    if (
      before.data[o] !== after.data[o] ||
      before.data[o + 1] !== after.data[o + 1] ||
      before.data[o + 2] !== after.data[o + 2] ||
      before.data[o + 3] !== after.data[o + 3]
    ) {
      changed += 1;
    }
  }
  return changed;
}

export function eraseTextBlocks(
  original: PixelBuffer,
  blocks: TextBlock[]
): EraseStageResult {
  const { width, height } = original;
  const outData = new Uint8ClampedArray(original.data);
  const combinedMask = new Uint8Array(width * height);
  const perBlockMask = new Map<string, Uint8Array>();
  const blockInfos: BlockEraseInfo[] = [];

  for (const block of blocks) {
    if (!block.translate || block.role === 'logo') {
      continue;
    }

    const bx0 = Math.max(0, Math.floor(block.bbox.x));
    const by0 = Math.max(0, Math.floor(block.bbox.y));
    const bx1 = Math.min(width, Math.ceil(block.bbox.x + block.bbox.width));
    const by1 = Math.min(height, Math.ceil(block.bbox.y + block.bbox.height));
    if (bx1 <= bx0 || by1 <= by0) continue;

    const [fgR, fgG, fgB] = parseHexRgb(block.color);
    const [shR, shG, shB] = parseHexRgb(block.shadowOrOutline.color);
    const descLower = (block.shadowOrOutline.description || '').toLowerCase();
    const hasShadowOrOutline = block.shadowOrOutline.type !== 'none';
    const hasGlowDesc = /glow|halo|neon|blur|bloom|aura/.test(descLower);
    const boxW = bx1 - bx0;
    const boxH = by1 - by0;

    // Quick luminance probe of outer pixels so dark/glow banners get wider sampling ring
    const roughRingPad = hasShadowOrOutline || hasGlowDesc ? 16 : 8;
    const roughInnerSkip = hasShadowOrOutline || hasGlowDesc ? 8 : 2;
    const rx0 = Math.max(0, bx0 - roughRingPad);
    const ry0 = Math.max(0, by0 - roughRingPad);
    const rx1 = Math.min(width - 1, bx1 + roughRingPad - 1);
    const ry1 = Math.min(height - 1, by1 + roughRingPad - 1);

    const outerSamples: Array<{ x: number; y: number; r: number; g: number; b: number }> = [];
    for (let py = ry0; py <= ry1; py++) {
      for (let px = rx0; px <= rx1; px++) {
        const insideSkip =
          px >= bx0 - roughInnerSkip &&
          px < bx1 + roughInnerSkip &&
          py >= by0 - roughInnerSkip &&
          py < by1 + roughInnerSkip;
        if (insideSkip) continue;
        const off = (py * width + px) * 4;
        outerSamples.push({
          x: px - bx0,
          y: py - by0,
          r: original.data[off],
          g: original.data[off + 1],
          b: original.data[off + 2],
        });
      }
    }

    // Fallback to box edge pixels if box touches all 4 image edges
    if (outerSamples.length < 8) {
      for (let px = bx0; px < bx1; px++) {
        for (const py of [by0, by1 - 1]) {
          const off = (py * width + px) * 4;
          outerSamples.push({
            x: px - bx0,
            y: py - by0,
            r: original.data[off],
            g: original.data[off + 1],
            b: original.data[off + 2],
          });
        }
      }
    }

    // Also sample interior non-foreground pixels inside the box to handle CTA buttons/pills
    // whose outer perimeter sits on a different banner background color.
    const innerNonFgSamples: Array<{ x: number; y: number; r: number; g: number; b: number }> = [];
    for (let ly = 0; ly < boxH; ly++) {
      const py = by0 + ly;
      for (let lx = 0; lx < boxW; lx++) {
        const px = bx0 + lx;
        const off = (py * width + px) * 4;
        const r = original.data[off];
        const g = original.data[off + 1];
        const b = original.data[off + 2];
        if (Math.hypot(r - fgR, g - fgG, b - fgB) > 55) {
          innerNonFgSamples.push({ x: lx, y: ly, r, g, b });
        }
      }
    }

    const rawOuterMedR = median(outerSamples.map((s) => s.r));
    const rawOuterMedG = median(outerSamples.map((s) => s.g));
    const rawOuterMedB = median(outerSamples.map((s) => s.b));

    let isContainerBox = false;
    let containerSamples: typeof outerSamples | null = null;
    if (innerNonFgSamples.length >= Math.max(24, boxW * boxH * 0.25)) {
      const inMedR = median(innerNonFgSamples.map((s) => s.r));
      const inMedG = median(innerNonFgSamples.map((s) => s.g));
      const inMedB = median(innerNonFgSamples.map((s) => s.b));
      const outerInnerDiff = Math.hypot(
        inMedR - rawOuterMedR,
        inMedG - rawOuterMedG,
        inMedB - rawOuterMedB
      );
      if (outerInnerDiff > 28) {
        let inErr = 0;
        for (const s of innerNonFgSamples) {
          inErr += (s.r - inMedR) ** 2 + (s.g - inMedG) ** 2 + (s.b - inMedB) ** 2;
        }
        const inFlatRmse = Math.sqrt(inErr / (innerNonFgSamples.length * 3));
        if (inFlatRmse <= 18) {
          containerSamples = innerNonFgSamples;
          isContainerBox = true;
        }
      }
    }

    const outerNonFgSamples = outerSamples.filter((s) => {
      if (Math.hypot(s.r - fgR, s.g - fgG, s.b - fgB) <= 50) return false;
      if (hasShadowOrOutline && Math.hypot(s.r - shR, s.g - shG, s.b - shB) <= 45) {
        return false;
      }
      return true;
    });
    const cleanOuterSamples =
      outerNonFgSamples.length >= Math.max(16, Math.floor(outerSamples.length * 0.35))
        ? outerNonFgSamples
        : outerSamples;

    const samples = containerSamples ?? cleanOuterSamples;

    const medR = median(samples.map((s) => s.r));
    const medG = median(samples.map((s) => s.g));
    const medB = median(samples.map((s) => s.b));
    const bgLum = (0.2126 * medR + 0.7152 * medG + 0.0722 * medB) / 255;
    const fgLum = (0.2126 * fgR + 0.7152 * fgG + 0.0722 * fgB) / 255;
    const isDarkBg = bgLum < 0.28;
    const isDarkOrGlow = isDarkBg || hasShadowOrOutline || hasGlowDesc;

    let flatErrSq = 0;
    for (const s of samples) {
      flatErrSq += (s.r - medR) ** 2 + (s.g - medG) ** 2 + (s.b - medB) ** 2;
    }
    const flatRmse = Math.sqrt(flatErrSq / Math.max(1, samples.length * 3));

    const gradFit = fitLinearGradient(samples);

    let backgroundType: BackgroundKind = 'photo_or_texture';
    let eraseMethod: EraseMethod = 'local-inpaint';

    if (flatRmse <= 2.5) {
      backgroundType = 'flat';
      eraseMethod = 'flat-fill';
    } else if (gradFit.rmse <= 14 && gradFit.rmse < flatRmse * 0.85) {
      backgroundType = 'gradient';
      eraseMethod = 'gradient-fit';
    } else if (flatRmse <= 8) {
      backgroundType = 'flat';
      eraseMethod = 'flat-fill';
    }

    const bgPredAt = (lx: number, ly: number): [number, number, number] => {
      if (backgroundType === 'gradient') {
        return [
          Math.max(0, Math.min(255, gradFit.rPlane.a * lx + gradFit.rPlane.b * ly + gradFit.rPlane.c)),
          Math.max(0, Math.min(255, gradFit.gPlane.a * lx + gradFit.gPlane.b * ly + gradFit.gPlane.c)),
          Math.max(0, Math.min(255, gradFit.bPlane.a * lx + gradFit.bPlane.b * ly + gradFit.bPlane.c)),
        ];
      }
      return [medR, medG, medB];
    };

    const baseBgTol =
      backgroundType === 'photo_or_texture'
        ? Math.max(24, flatRmse * 1.2)
        : Math.max(16, (backgroundType === 'flat' ? flatRmse : gradFit.rmse) * 2.0);

    const isOnColorRamp = (
      r: number,
      g: number,
      b: number,
      bgr: number,
      bgg: number,
      bgb: number,
      tr: number,
      tg: number,
      tb: number,
      minT = 0.14
    ) => {
      const vx = tr - bgr;
      const vy = tg - bgg;
      const vz = tb - bgb;
      const spanSq = vx * vx + vy * vy + vz * vz;
      if (spanSq < 400) return false;
      const t = ((r - bgr) * vx + (g - bgg) * vy + (b - bgb) * vz) / spanSq;
      if (t < minT || t > 1.25) return false;
      const pr = bgr + t * vx;
      const pg = bgg + t * vy;
      const pb = bgb + t * vz;
      const perpDist = Math.hypot(r - pr, g - pg, b - pb);
      return perpDist <= Math.max(32, Math.sqrt(spanSq) * 0.28);
    };

    // Bounded margin outside bbox (up to 12px for 4–6px dilation + glow/descender recovery).
    // For container boxes (e.g. CTA buttons), stop strictly at the container border.
    const maxPad = isDarkOrGlow ? 12 : 8;
    let ex0 = Math.max(0, bx0 - maxPad);
    let ey0 = Math.max(0, by0 - maxPad);
    let ex1 = Math.min(width, bx1 + maxPad);
    let ey1 = Math.min(height, by1 + maxPad);

    if (isContainerBox) {
      const colHasContainer = (px: number): boolean => {
        let hits = 0;
        let total = 0;
        const step = Math.max(1, Math.floor(boxH / 10));
        for (let py = by0; py < by1; py += step) {
          const off = (py * width + px) * 4;
          const d = Math.hypot(
            original.data[off] - medR,
            original.data[off + 1] - medG,
            original.data[off + 2] - medB
          );
          if (d <= 32) hits += 1;
          total += 1;
        }
        return total > 0 && hits / total >= 0.45;
      };
      const rowHasContainer = (py: number): boolean => {
        let hits = 0;
        let total = 0;
        const step = Math.max(1, Math.floor(boxW / 12));
        for (let px = bx0; px < bx1; px += step) {
          const off = (py * width + px) * 4;
          const d = Math.hypot(
            original.data[off] - medR,
            original.data[off + 1] - medG,
            original.data[off + 2] - medB
          );
          if (d <= 32) hits += 1;
          total += 1;
        }
        return total > 0 && hits / total >= 0.45;
      };

      ex0 = bx0;
      for (let d = 1; d <= maxPad && bx0 - d >= 0; d++) {
        if (!colHasContainer(bx0 - d)) break;
        ex0 = bx0 - d;
      }
      ex1 = bx1;
      for (let d = 0; d < maxPad && bx1 + d < width; d++) {
        if (!colHasContainer(bx1 + d)) break;
        ex1 = bx1 + d + 1;
      }
      ey0 = by0;
      for (let d = 1; d <= maxPad && by0 - d >= 0; d++) {
        if (!rowHasContainer(by0 - d)) break;
        ey0 = by0 - d;
      }
      ey1 = by1;
      for (let d = 0; d < maxPad && by1 + d < height; d++) {
        if (!rowHasContainer(by1 + d)) break;
        ey1 = by1 + d + 1;
      }
    }

    const extW = ex1 - ex0;
    const extH = ey1 - ey0;
    const rawExtMask = new Uint8Array(extW * extH);

    const insideOtherBlock = (px: number, py: number) => {
      for (const other of blocks) {
        if (other.id === block.id) continue;
        if (
          px >= other.bbox.x - 1 &&
          px < other.bbox.x + other.bbox.width + 1 &&
          py >= other.bbox.y - 1 &&
          py < other.bbox.y + other.bbox.height + 1
        ) {
          return true;
        }
      }
      return false;
    };

    for (let ey = 0; ey < extH; ey++) {
      const py = ey0 + ey;
      const ly = py - by0;
      for (let ex = 0; ex < extW; ex++) {
        const px = ex0 + ex;
        const lx = px - bx0;
        const inCoreBox = px >= bx0 && px < bx1 && py >= by0 && py < by1;
        if (!inCoreBox && insideOtherBlock(px, py)) {
          continue;
        }

        const off = (py * width + px) * 4;
        const r = original.data[off];
        const g = original.data[off + 1];
        const b = original.data[off + 2];

        const [bgr, bgg, bgb] = bgPredAt(lx, ly);
        const distBg = Math.hypot(r - bgr, g - bgg, b - bgb);
        const distFg = Math.hypot(r - fgR, g - fgG, b - fgB);
        const fgBgSpan = Math.hypot(fgR - bgr, fgG - bgg, fgB - bgb);
        const onFgRamp = isOnColorRamp(r, g, b, bgr, bgg, bgb, fgR, fgG, fgB);
        const onShadowRamp =
          hasShadowOrOutline && isOnColorRamp(r, g, b, bgr, bgg, bgb, shR, shG, shB, 0.09);
        const distSh = Math.hypot(r - shR, g - shG, b - shB);

        if (inCoreBox) {
          const isLetterCore =
            distBg > baseBgTol &&
            (onFgRamp ||
              distFg <= distBg ||
              onShadowRamp ||
              (hasShadowOrOutline && distSh <= distBg * 0.95));

          const isSoftShadowHalo =
            hasShadowOrOutline && distBg > 10 && onShadowRamp;

          // On dark or glow backgrounds, faint bright halos around text sit just above bg luminance
          const isDarkGlowHalo =
            isDarkOrGlow &&
            distBg > 10 &&
            ((fgLum > bgLum + 0.2 && onFgRamp) ||
              (hasGlowDesc && distBg > Math.max(12, flatRmse * 1.4)));

          const isStrongTextMatch =
            fgBgSpan > 35 && distFg < Math.max(42, fgBgSpan * 0.45);

          if (isLetterCore || isSoftShadowHalo || isDarkGlowHalo || isStrongTextMatch) {
            rawExtMask[ey * extW + ex] = 1;
          }
        } else {
          // Outside tight bbox: capture clipped glyphs/descenders or glow/shadow fringes
          const matchesClippedFg =
            fgBgSpan > 35 &&
            distBg > baseBgTol * 1.1 &&
            (distFg < Math.max(48, fgBgSpan * 0.42) || onFgRamp);
          const matchesClippedShadow =
            hasShadowOrOutline &&
            distBg > 12 &&
            onShadowRamp;
          const matchesClippedGlow =
            isDarkOrGlow &&
            fgBgSpan > 40 &&
            distBg > 14 &&
            isOnColorRamp(r, g, b, bgr, bgg, bgb, fgR, fgG, fgB, 0.08);
          if (matchesClippedFg || matchesClippedShadow || matchesClippedGlow) {
            rawExtMask[ey * extW + ex] = 1;
          }
        }
      }
    }

    // Grow mask 4–6 px around each original glyph (6 px on dark+glow/shadow, 5 px on dark or glow, 4 px standard)
    const dilatedExtMask = new Uint8Array(extW * extH);
    const dilateRadius =
      isDarkBg && (hasShadowOrOutline || hasGlowDesc)
        ? 6
        : isDarkOrGlow
          ? 5
          : 4;
    for (let ey = 0; ey < extH; ey++) {
      for (let ex = 0; ex < extW; ex++) {
        if (rawExtMask[ey * extW + ex] !== 1) continue;
        const yStart = Math.max(0, ey - dilateRadius);
        const yEnd = Math.min(extH - 1, ey + dilateRadius);
        const xStart = Math.max(0, ex - dilateRadius);
        const xEnd = Math.min(extW - 1, ex + dilateRadius);
        for (let ny = yStart; ny <= yEnd; ny++) {
          const npy = ey0 + ny;
          for (let nx = xStart; nx <= xEnd; nx++) {
            const npx = ex0 + nx;
            const inCoreBox = npx >= bx0 && npx < bx1 && npy >= by0 && npy < by1;
            if (!inCoreBox && insideOtherBlock(npx, npy)) {
              continue;
            }
            dilatedExtMask[ny * extW + nx] = 1;
          }
        }
      }
    }

    const blockMask = new Uint8Array(width * height);
    let maskedPixelCount = 0;
    for (let ey = 0; ey < extH; ey++) {
      const py = ey0 + ey;
      for (let ex = 0; ex < extW; ex++) {
        if (dilatedExtMask[ey * extW + ex] === 1) {
          const px = ex0 + ex;
          const idx = py * width + px;
          blockMask[idx] = 1;
          combinedMask[idx] = 1;
          maskedPixelCount += 1;
        }
      }
    }

    // Apply erase ONLY to pixels where dilatedExtMask === 1
    if (backgroundType === 'flat' || backgroundType === 'gradient') {
      for (let ey = 0; ey < extH; ey++) {
        const py = ey0 + ey;
        const ly = py - by0;
        for (let ex = 0; ex < extW; ex++) {
          if (dilatedExtMask[ey * extW + ex] !== 1) continue;
          const px = ex0 + ex;
          const lx = px - bx0;
          const off = (py * width + px) * 4;
          const [fr, fg, fb] = bgPredAt(lx, ly);
          outData[off] = Math.round(fr);
          outData[off + 1] = Math.round(fg);
          outData[off + 2] = Math.round(fb);
          outData[off + 3] = 255;
        }
      }
    } else {
      // Photo or texture: 4-direction inverse-distance weighted boundary interpolation,
      // writing back ONLY the masked pixels so local gradients and textures blend cleanly.
      const leftBound = new Int32Array(extW * extH);
      const rightBound = new Int32Array(extW * extH);
      const topBound = new Int32Array(extW * extH);
      const botBound = new Int32Array(extW * extH);

      for (let ey = 0; ey < extH; ey++) {
        let lastCleanX = ex0 - 1;
        for (let ex = 0; ex < extW; ex++) {
          if (dilatedExtMask[ey * extW + ex] === 0) lastCleanX = ex0 + ex;
          leftBound[ey * extW + ex] = lastCleanX;
        }
        let nextCleanX = ex1;
        for (let ex = extW - 1; ex >= 0; ex--) {
          if (dilatedExtMask[ey * extW + ex] === 0) nextCleanX = ex0 + ex;
          rightBound[ey * extW + ex] = nextCleanX;
        }
      }

      for (let ex = 0; ex < extW; ex++) {
        let lastCleanY = ey0 - 1;
        for (let ey = 0; ey < extH; ey++) {
          if (dilatedExtMask[ey * extW + ex] === 0) lastCleanY = ey0 + ey;
          topBound[ey * extW + ex] = lastCleanY;
        }
        let nextCleanY = ey1;
        for (let ey = extH - 1; ey >= 0; ey--) {
          if (dilatedExtMask[ey * extW + ex] === 0) nextCleanY = ey0 + ey;
          botBound[ey * extW + ex] = nextCleanY;
        }
      }

      const medShadowDist = Math.hypot(medR - shR, medG - shG, medB - shB);
      const maxCleanStep = hasShadowOrOutline ? 6 : 2;
      const sampleBoundary = (
        spx: number,
        spy: number,
        px: number,
        py: number,
        stepX: number,
        stepY: number
      ) => {
        // Step deeper into unmasked background to clear blurred drop-shadow/outline fringes
        let cx = spx;
        let cy = spy;
        for (let k = 0; k < maxCleanStep; k++) {
          const nx = cx + stepX;
          const ny = cy + stepY;
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) break;
          const nex = nx - ex0;
          const ney = ny - ey0;
          if (nex >= 0 && nex < extW && ney >= 0 && ney < extH && dilatedExtMask[ney * extW + nex] === 1) {
            break;
          }
          cx = nx;
          cy = ny;
        }
        cx = pxClamp(cx, width);
        cy = pxClamp(cy, height);

        // Average 3-pixel perpendicular tap on clean boundary to avoid single-pixel noise
        const perpX = stepY !== 0 ? 1 : 0;
        const perpY = stepX !== 0 ? 1 : 0;
        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        let taps = 0;
        for (let t = -1; t <= 1; t++) {
          const tx = pxClamp(cx + perpX * t, width);
          const ty = pxClamp(cy + perpY * t, height);
          const tex = tx - ex0;
          const tey = ty - ey0;
          if (tex >= 0 && tex < extW && tey >= 0 && tey < extH && dilatedExtMask[tey * extW + tex] === 1) {
            continue;
          }
          const toff = (ty * width + tx) * 4;
          rSum += outData[toff];
          gSum += outData[toff + 1];
          bSum += outData[toff + 2];
          taps += 1;
        }
        const off = (cy * width + cx) * 4;
        const r = taps > 0 ? rSum / taps : outData[off];
        const g = taps > 0 ? gSum / taps : outData[off + 1];
        const b = taps > 0 ? bSum / taps : outData[off + 2];

        const dist = Math.hypot(px - cx, py - cy);
        let w = 1 / (dist * dist + 1);
        if (
          hasShadowOrOutline &&
          medShadowDist > 25 &&
          Math.hypot(r - shR, g - shG, b - shB) < medShadowDist * 0.9
        ) {
          w *= 0.08;
        }
        return { r, g, b, w };
      };

      for (let ey = 0; ey < extH; ey++) {
        const py = ey0 + ey;
        for (let ex = 0; ex < extW; ex++) {
          const idx = ey * extW + ex;
          if (dilatedExtMask[idx] !== 1) continue;
          const px = ex0 + ex;

          const sTop = sampleBoundary(px, topBound[idx], px, py, 0, -1);
          const sBot = sampleBoundary(px, botBound[idx], px, py, 0, 1);
          const sLeft = sampleBoundary(leftBound[idx], py, px, py, -1, 0);
          const sRight = sampleBoundary(rightBound[idx], py, px, py, 1, 0);

          const wSum = sTop.w + sBot.w + sLeft.w + sRight.w;
          const off = (py * width + px) * 4;
          if (wSum > 0) {
            outData[off] = Math.round(
              (sTop.r * sTop.w + sBot.r * sBot.w + sLeft.r * sLeft.w + sRight.r * sRight.w) / wSum
            );
            outData[off + 1] = Math.round(
              (sTop.g * sTop.w + sBot.g * sBot.w + sLeft.g * sLeft.w + sRight.g * sRight.w) / wSum
            );
            outData[off + 2] = Math.round(
              (sTop.b * sTop.w + sBot.b * sBot.w + sLeft.b * sLeft.w + sRight.b * sRight.w) / wSum
            );
          } else {
            outData[off] = Math.round(medR);
            outData[off + 1] = Math.round(medG);
            outData[off + 2] = Math.round(medB);
          }
          outData[off + 3] = 255;
        }
      }
    }

    const endSample = bgPredAt(boxW - 1, boxH - 1);
    perBlockMask.set(block.id, blockMask);
    const erasedSnapshot: PixelBuffer = { width, height, data: outData };
    const leftoverCheck = evaluateErasureLeftover(erasedSnapshot, block, blockMask, 5);
    blockInfos.push({
      blockId: block.id,
      backgroundType,
      eraseMethod,
      maskedPixelCount,
      boxPixelCount: boxW * boxH,
      maskCoveragePct: Math.round((maskedPixelCount / Math.max(1, boxW * boxH)) * 1000) / 10,
      sampledBgHex: rgbToHex(medR, medG, medB),
      gradientEndHex:
        backgroundType === 'gradient'
          ? rgbToHex(endSample[0], endSample[1], endSample[2])
          : undefined,
      dilateRadiusPx: dilateRadius,
      isDarkOrGlow,
      leftoverCheck,
    });
  }

  const erasedBuffer: PixelBuffer = { width, height, data: outData };
  const changedPixelsOutsideMask = countChangedPixelsOutsideMask(
    original,
    erasedBuffer,
    combinedMask
  );

  return {
    erasedBuffer,
    editMask: combinedMask,
    perBlockMask,
    blockInfos,
    changedPixelsOutsideMask,
  };
}

/**
 * Contrast-boosts the erased region inside a block and detects leftover text-like edges
 * using Sobel edge magnitude + connected cluster analysis.
 */
export function evaluateErasureLeftover(
  erasedBuffer: PixelBuffer,
  block: TextBlock,
  blockMask: Uint8Array,
  boostFactor = 5
): ErasureLeftoverResult {
  const { width, height, data } = erasedBuffer;
  const x0 = Math.max(1, Math.floor(block.bbox.x));
  const y0 = Math.max(1, Math.floor(block.bbox.y));
  const x1 = Math.min(width - 1, Math.ceil(block.bbox.x + block.bbox.width));
  const y1 = Math.min(height - 1, Math.ceil(block.bbox.y + block.bbox.height));
  const cw = x1 - x0;
  const ch = y1 - y0;

  if (cw < 4 || ch < 4) {
    return {
      pass: true,
      edgeDensityPct: 0,
      peakEdgeClusterPx: 0,
      boostFactor,
      summary: 'Area too small for leftover edge scan',
    };
  }

  // Build grayscale luminance map over [x0..x1, y0..y1]
  const gray = new Float32Array(cw * ch);
  let sum = 0;
  for (let ly = 0; ly < ch; ly++) {
    const py = y0 + ly;
    for (let lx = 0; lx < cw; lx++) {
      const px = x0 + lx;
      const off = (py * width + px) * 4;
      const lum = 0.2126 * data[off] + 0.7152 * data[off + 1] + 0.0722 * data[off + 2];
      gray[ly * cw + lx] = lum;
      sum += lum;
    }
  }
  const meanLum = sum / (cw * ch);

  // Contrast-boost around local mean luminance
  const boosted = new Uint8ClampedArray(cw * ch);
  for (let i = 0; i < cw * ch; i++) {
    boosted[i] = Math.max(0, Math.min(255, Math.round((gray[i] - meanLum) * boostFactor + 128)));
  }

  // Compute Sobel edges inside the erased region
  const strongEdge = new Uint8Array(cw * ch);
  let maskedPixelsInBox = 0;
  let strongEdgeCount = 0;
  const EDGE_THRESHOLD = 95;

  for (let ly = 1; ly < ch - 1; ly++) {
    const py = y0 + ly;
    for (let lx = 1; lx < cw - 1; lx++) {
      const px = x0 + lx;
      const gIdx = py * width + px;
      const lIdx = ly * cw + lx;
      if (blockMask[gIdx] === 1) {
        maskedPixelsInBox += 1;
      }

      const tl = boosted[(ly - 1) * cw + (lx - 1)];
      const tc = boosted[(ly - 1) * cw + lx];
      const tr = boosted[(ly - 1) * cw + (lx + 1)];
      const ml = boosted[ly * cw + (lx - 1)];
      const mr = boosted[ly * cw + (lx + 1)];
      const bl = boosted[(ly + 1) * cw + (lx - 1)];
      const bc = boosted[(ly + 1) * cw + lx];
      const br = boosted[(ly + 1) * cw + (lx + 1)];

      const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
      const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
      const mag = Math.hypot(gx, gy);

      // Require real unboosted contrast edge as well so tiny +/- 2 quantization steps never trip
      const rawGx =
        -gray[(ly - 1) * cw + (lx - 1)] +
        gray[(ly - 1) * cw + (lx + 1)] -
        2 * gray[ly * cw + (lx - 1)] +
        2 * gray[ly * cw + (lx + 1)] -
        gray[(ly + 1) * cw + (lx - 1)] +
        gray[(ly + 1) * cw + (lx + 1)];
      const rawGy =
        -gray[(ly - 1) * cw + (lx - 1)] -
        2 * gray[(ly - 1) * cw + lx] -
        gray[(ly - 1) * cw + (lx + 1)] +
        gray[(ly + 1) * cw + (lx - 1)] +
        2 * gray[(ly + 1) * cw + lx] +
        gray[(ly + 1) * cw + (lx + 1)];
      const rawMag = Math.hypot(rawGx, rawGy);

      if (mag >= EDGE_THRESHOLD && rawMag >= 36) {
        strongEdge[lIdx] = 1;
        strongEdgeCount += 1;
      }
    }
  }

  // Largest 4-connected edge cluster to separate real leftover glyph outlines from isolated grain
  const visited = new Uint8Array(cw * ch);
  let peakEdgeClusterPx = 0;
  const stack: number[] = [];
  for (let i = 0; i < cw * ch; i++) {
    if (strongEdge[i] !== 1 || visited[i] === 1) continue;
    let size = 0;
    visited[i] = 1;
    stack.push(i);
    while (stack.length > 0) {
      const curr = stack.pop()!;
      size += 1;
      const cx = curr % cw;
      const cy = Math.floor(curr / cw);
      const neighbors = [
        cy > 0 ? curr - cw : -1,
        cy < ch - 1 ? curr + cw : -1,
        cx > 0 ? curr - 1 : -1,
        cx < cw - 1 ? curr + 1 : -1,
      ];
      for (const n of neighbors) {
        if (n >= 0 && strongEdge[n] === 1 && visited[n] === 0) {
          visited[n] = 1;
          stack.push(n);
        }
      }
    }
    if (size > peakEdgeClusterPx) peakEdgeClusterPx = size;
  }

  const denom = Math.max(1, cw * ch);
  const edgeDensityPct = Math.round((strongEdgeCount / denom) * 1000) / 10;
  const pass = !(peakEdgeClusterPx >= 20 || (edgeDensityPct >= 4.5 && peakEdgeClusterPx >= 12));
  const summary = pass
    ? `Clean after ${boostFactor}× contrast boost (${edgeDensityPct}% edge density, max cluster ${peakEdgeClusterPx} px)`
    : `Leftover text-like edge detected at ${boostFactor}× contrast boost (${edgeDensityPct}% edge density, max cluster ${peakEdgeClusterPx} px${maskedPixelsInBox > 0 ? '' : ', unmasked'})`;

  return {
    pass,
    edgeDensityPct,
    peakEdgeClusterPx,
    boostFactor,
    summary,
  };
}

/**
 * Produces a contrast-boosted visualization of the erased banner so leftover ghost
 * halos or glyph edges stand out clearly in the Stage 4 QA inspection view.
 */
export function buildContrastBoostedBuffer(
  erasedBuffer: PixelBuffer,
  editMask: Uint8Array,
  blocks: TextBlock[],
  boostFactor = 5
): PixelBuffer {
  const { width, height, data } = erasedBuffer;
  const out = new Uint8ClampedArray(data.length);

  // Start from dimmed grayscale of the erased image
  const total = width * height;
  for (let i = 0; i < total; i++) {
    const off = i * 4;
    const lum = Math.round(0.2126 * data[off] + 0.7152 * data[off + 1] + 0.0722 * data[off + 2]);
    const dimmed = Math.round(lum * 0.35 + 24);
    out[off] = dimmed;
    out[off + 1] = dimmed;
    out[off + 2] = dimmed;
    out[off + 3] = 255;
  }

  for (const b of blocks) {
    if (!b.translate || b.role === 'logo') continue;
    const x0 = Math.max(0, Math.floor(b.bbox.x));
    const y0 = Math.max(0, Math.floor(b.bbox.y));
    const x1 = Math.min(width, Math.ceil(b.bbox.x + b.bbox.width));
    const y1 = Math.min(height, Math.ceil(b.bbox.y + b.bbox.height));
    if (x1 <= x0 || y1 <= y0) continue;

    let sum = 0;
    let count = 0;
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const off = (py * width + px) * 4;
        sum += 0.2126 * data[off] + 0.7152 * data[off + 1] + 0.0722 * data[off + 2];
        count += 1;
      }
    }
    const meanLum = sum / Math.max(1, count);

    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const idx = py * width + px;
        const off = idx * 4;
        const lum = 0.2126 * data[off] + 0.7152 * data[off + 1] + 0.0722 * data[off + 2];
        const diff = (lum - meanLum) * boostFactor;
        const val = Math.max(0, Math.min(255, Math.round(128 + diff)));
        // Highlight strong residual deviations inside the erased mask in magenta/amber
        if (Math.abs(diff) > 55 && editMask[idx] === 1) {
          out[off] = Math.min(255, Math.round(val * 0.4 + 244 * 0.6));
          out[off + 1] = Math.round(val * 0.25);
          out[off + 2] = Math.min(255, Math.round(val * 0.4 + 63 * 0.6));
        } else {
          out[off] = val;
          out[off + 1] = val;
          out[off + 2] = val;
        }
        out[off + 3] = 255;
      }
    }
  }

  return { width, height, data: out };
}

function pxClamp(val: number, max: number): number {
  return Math.max(0, Math.min(max - 1, val));
}
