import type { TextBlock } from '../shared/bannerSchema.ts';
import type { PixelBuffer } from './eraseStage.ts';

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

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * Deterministically refines Stage 1 bounding boxes using actual pixel strokes
 * so clipped descenders (g, p, y), split headlines, or clipped trailing chars
 * are recovered before Stage 2 box review, without overlapping other blocks
 * or crossing outside CTA button containers.
 */
export function refineDetectedBoxesFromPixels(
  original: PixelBuffer,
  blocks: TextBlock[]
): TextBlock[] {
  const { width, height, data } = original;

  return blocks.map((block) => {
    if (block.role === 'logo' || !block.translate) {
      return block;
    }

    const bx0 = Math.max(0, Math.floor(block.bbox.x));
    const by0 = Math.max(0, Math.floor(block.bbox.y));
    const bx1 = Math.min(width, Math.ceil(block.bbox.x + block.bbox.width));
    const by1 = Math.min(height, Math.ceil(block.bbox.y + block.bbox.height));
    const boxW = bx1 - bx0;
    const boxH = by1 - by0;
    if (boxW < 6 || boxH < 6) return block;

    const [fgR, fgG, fgB] = parseHexRgb(block.color);

    // Sample local background around or inside the box (ignoring foreground color)
    const bgSamplesR: number[] = [];
    const bgSamplesG: number[] = [];
    const bgSamplesB: number[] = [];
    for (let py = by0; py < by1; py += Math.max(1, Math.floor(boxH / 10))) {
      for (let px = bx0; px < bx1; px += Math.max(1, Math.floor(boxW / 16))) {
        const off = (py * width + px) * 4;
        const r = data[off];
        const g = data[off + 1];
        const b = data[off + 2];
        if (Math.hypot(r - fgR, g - fgG, b - fgB) > 55) {
          bgSamplesR.push(r);
          bgSamplesG.push(g);
          bgSamplesB.push(b);
        }
      }
    }
    if (bgSamplesR.length < 6) {
      const rx0 = Math.max(0, bx0 - 4);
      const ry0 = Math.max(0, by0 - 4);
      const rx1 = Math.min(width - 1, bx1 + 3);
      const ry1 = Math.min(height - 1, by1 + 3);
      for (let py = ry0; py <= ry1; py++) {
        for (let px = rx0; px <= rx1; px++) {
          if (px >= bx0 && px < bx1 && py >= by0 && py < by1) continue;
          const off = (py * width + px) * 4;
          const r = data[off];
          const g = data[off + 1];
          const b = data[off + 2];
          if (Math.hypot(r - fgR, g - fgG, b - fgB) > 55) {
            bgSamplesR.push(r);
            bgSamplesG.push(g);
            bgSamplesB.push(b);
          }
        }
      }
      if (bgSamplesR.length < 6) return block;
    }

    const bgR = median(bgSamplesR);
    const bgG = median(bgSamplesG);
    const bgB = median(bgSamplesB);
    const fgBgSpan = Math.hypot(fgR - bgR, fgG - bgG, fgB - bgB);
    if (fgBgSpan < 40) return block;

    const isFgPixel = (px: number, py: number): boolean => {
      if (px < 0 || px >= width || py < 0 || py >= height) return false;
      const off = (py * width + px) * 4;
      const r = data[off];
      const g = data[off + 1];
      const b = data[off + 2];
      const distFg = Math.hypot(r - fgR, g - fgG, b - fgB);
      const distBg = Math.hypot(r - bgR, g - bgG, b - bgB);
      return distFg <= Math.max(46, fgBgSpan * 0.42) && distBg > Math.max(30, fgBgSpan * 0.25);
    };

    const isLocalBgPixel = (px: number, py: number): boolean => {
      if (px < 0 || px >= width || py < 0 || py >= height) return false;
      const off = (py * width + px) * 4;
      const d = Math.hypot(data[off] - bgR, data[off + 1] - bgG, data[off + 2] - bgB);
      return d <= 36;
    };

    // Determine safe bounds before any other block
    let minAllowedX = 0;
    let maxAllowedX = width;
    let minAllowedY = 0;
    let maxAllowedY = height;

    for (const other of blocks) {
      if (other.id === block.id) continue;
      const ox0 = other.bbox.x;
      const oy0 = other.bbox.y;
      const ox1 = ox0 + other.bbox.width;
      const oy1 = oy0 + other.bbox.height;

      const horizOverlap = ox1 > bx0 - 8 && ox0 < bx1 + 8;
      const vertOverlap = oy1 > by0 - 8 && oy0 < by1 + 8;

      if (horizOverlap) {
        if (oy1 <= by0) minAllowedY = Math.max(minAllowedY, Math.ceil(oy1 + 2));
        if (oy0 >= by1) maxAllowedY = Math.min(maxAllowedY, Math.floor(oy0 - 2));
      }
      if (vertOverlap) {
        if (ox1 <= bx0) minAllowedX = Math.max(minAllowedX, Math.ceil(ox1 + 2));
        if (ox0 >= bx1) maxAllowedX = Math.min(maxAllowedX, Math.floor(ox0 - 2));
      }
    }

    const maxVertExpand = Math.min(28, Math.max(12, Math.round(boxH * 1.6)));
    const maxHorizExpand = Math.min(36, Math.max(14, Math.round(boxH * 1.4)));

    const rowFgCount = (py: number, x0: number, x1: number): { fgCount: number; bgCount: number } => {
      let fgCount = 0;
      let bgCount = 0;
      for (let px = x0; px < x1; px++) {
        if (isFgPixel(px, py)) fgCount += 1;
        else if (isLocalBgPixel(px, py)) bgCount += 1;
      }
      return { fgCount, bgCount };
    };

    const colFgCount = (px: number, y0: number, y1: number): { fgCount: number; bgCount: number } => {
      let fgCount = 0;
      let bgCount = 0;
      for (let py = y0; py < y1; py++) {
        if (isFgPixel(px, py)) fgCount += 1;
        else if (isLocalBgPixel(px, py)) bgCount += 1;
      }
      return { fgCount, bgCount };
    };

    // Expand vertically only if the box edge is actively cutting through foreground strokes
    let newY0 = by0;
    const topEdgeHasFg =
      rowFgCount(by0, bx0, bx1).fgCount >= 2 ||
      (by0 + 1 < by1 && rowFgCount(by0 + 1, bx0, bx1).fgCount >= 2);
    if (topEdgeHasFg) {
      let emptyRun = 0;
      let lastFgY = by0;
      for (let d = 1; d <= maxVertExpand; d++) {
        const py = by0 - d;
        if (py < minAllowedY) break;
        const { fgCount, bgCount } = rowFgCount(py, bx0, bx1);
        if (block.role === 'cta' && fgCount + bgCount < boxW * 0.2) break;
        if (fgCount >= 2 && fgCount <= boxW) {
          lastFgY = py;
          emptyRun = 0;
        } else {
          emptyRun += 1;
          if (emptyRun >= 3) break;
        }
      }
      if (lastFgY < by0) {
        newY0 = Math.max(minAllowedY, lastFgY - 2);
      }
    }

    let newY1 = by1;
    const bottomEdgeHasFg =
      rowFgCount(by1 - 1, bx0, bx1).fgCount >= 2 ||
      (by1 - 2 >= by0 && rowFgCount(by1 - 2, bx0, bx1).fgCount >= 2);
    if (bottomEdgeHasFg) {
      let emptyRun = 0;
      let lastFgY = by1 - 1;
      for (let d = 0; d < maxVertExpand; d++) {
        const py = by1 + d;
        if (py >= maxAllowedY) break;
        const { fgCount, bgCount } = rowFgCount(py, bx0, bx1);
        if (block.role === 'cta' && fgCount + bgCount < boxW * 0.2) break;
        if (fgCount >= 2 && fgCount <= boxW) {
          lastFgY = py;
          emptyRun = 0;
        } else {
          emptyRun += 1;
          if (emptyRun >= 3) break;
        }
      }
      if (lastFgY >= by1) {
        newY1 = Math.min(maxAllowedY, lastFgY + 3);
      }
    }

    // Expand horizontally if left/right edge cuts across glyphs or adjacent clipped chars
    let newX0 = bx0;
    const leftEdgeHasFg =
      colFgCount(bx0, newY0, newY1).fgCount >= 2 ||
      (bx0 + 2 < bx1 && colFgCount(bx0 + 2, newY0, newY1).fgCount >= 2);
    if (leftEdgeHasFg) {
      let emptyRun = 0;
      let lastFgX = bx0;
      const spanH = newY1 - newY0;
      for (let d = 1; d <= maxHorizExpand; d++) {
        const px = bx0 - d;
        if (px < minAllowedX) break;
        const { fgCount, bgCount } = colFgCount(px, newY0, newY1);
        if (block.role === 'cta' && fgCount + bgCount < spanH * 0.25) break;
        if (fgCount >= 2 && fgCount <= spanH * 0.85) {
          lastFgX = px;
          emptyRun = 0;
        } else {
          emptyRun += 1;
          if (emptyRun >= 5) break;
        }
      }
      if (lastFgX < bx0) {
        newX0 = Math.max(minAllowedX, lastFgX - 3);
      }
    }

    let newX1 = bx1;
    const rightEdgeHasFg =
      colFgCount(bx1 - 1, newY0, newY1).fgCount >= 2 ||
      (bx1 - 3 >= bx0 && colFgCount(bx1 - 3, newY0, newY1).fgCount >= 2);
    if (rightEdgeHasFg) {
      let emptyRun = 0;
      let lastFgX = bx1 - 1;
      const spanH = newY1 - newY0;
      for (let d = 0; d < maxHorizExpand; d++) {
        const px = bx1 + d;
        if (px >= maxAllowedX) break;
        const { fgCount, bgCount } = colFgCount(px, newY0, newY1);
        if (block.role === 'cta' && fgCount + bgCount < spanH * 0.25) break;
        if (fgCount >= 2 && fgCount <= spanH * 0.85) {
          lastFgX = px;
          emptyRun = 0;
        } else {
          emptyRun += 1;
          if (emptyRun >= 5) break;
        }
      }
      if (lastFgX >= bx1) {
        newX1 = Math.min(maxAllowedX, lastFgX + 4);
      }
    }

    if (newX0 === bx0 && newY0 === by0 && newX1 === bx1 && newY1 === by1) {
      return block;
    }

    return {
      ...block,
      bbox: {
        x: newX0,
        y: newY0,
        width: Math.max(12, newX1 - newX0),
        height: Math.max(12, newY1 - newY0),
      },
    };
  });
}
