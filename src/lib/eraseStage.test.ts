import test from 'node:test';
import assert from 'node:assert/strict';
import type { TextBlock } from '../shared/bannerSchema.ts';
import {
  buildContrastBoostedBuffer,
  countChangedPixelsOutsideMask,
  eraseTextBlocks,
  evaluateErasureLeftover,
  type PixelBuffer,
} from './eraseStage.ts';

function makeBuffer(width: number, height: number, fillFn: (x: number, y: number) => [number, number, number]): PixelBuffer {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = fillFn(x, y);
      const off = (y * width + x) * 4;
      data[off] = r;
      data[off + 1] = g;
      data[off + 2] = b;
      data[off + 3] = 255;
    }
  }
  return { width, height, data };
}

test('erases white text on flat navy background with zero changed pixels outside letter mask', () => {
  const original = makeBuffer(120, 80, (x, y) => {
    // Draw a letter-like white bar inside [20..80, 25..45]
    if (x >= 30 && x <= 70 && y >= 32 && y <= 38) {
      return [255, 255, 255];
    }
    return [15, 23, 42];
  });

  const blocks: TextBlock[] = [
    {
      id: 'blk_1',
      text: 'SALE',
      bbox: { x: 20, y: 25, width: 60, height: 22 },
      role: 'headline',
      color: '#FFFFFF',
      weight: 'bold',
      alignment: 'left',
      shadowOrOutline: { type: 'none', color: '#000000', description: 'None' },
      translate: true,
      source: 'detected',
    },
  ];

  const res = eraseTextBlocks(original, blocks);
  assert.equal(res.changedPixelsOutsideMask, 0);
  assert.equal(res.blockInfos.length, 1);
  assert.equal(res.blockInfos[0].backgroundType, 'flat');
  assert.equal(res.blockInfos[0].eraseMethod, 'flat-fill');

  // Verify the previously white center pixel is now flat navy [15, 23, 42]
  const centerOff = (35 * 120 + 50) * 4;
  assert.equal(res.erasedBuffer.data[centerOff], 15);
  assert.equal(res.erasedBuffer.data[centerOff + 1], 23);
  assert.equal(res.erasedBuffer.data[centerOff + 2], 42);
});

test('fits 2D gradient when erasing text on a smooth gradient background', () => {
  const original = makeBuffer(160, 100, (x, y) => {
    if (x >= 45 && x <= 115 && y >= 42 && y <= 52) {
      return [255, 255, 255];
    }
    return [Math.round(20 + x * 0.8), Math.round(40 + y * 0.6), 120];
  });

  const blocks: TextBlock[] = [
    {
      id: 'blk_1',
      text: 'EVENT',
      bbox: { x: 35, y: 32, width: 90, height: 32 },
      role: 'headline',
      color: '#FFFFFF',
      weight: 'bold',
      alignment: 'left',
      shadowOrOutline: { type: 'none', color: '#000000', description: 'None' },
      translate: true,
      source: 'detected',
    },
  ];

  const res = eraseTextBlocks(original, blocks);
  assert.equal(res.changedPixelsOutsideMask, 0);
  assert.equal(res.blockInfos[0].backgroundType, 'gradient');
  assert.equal(res.blockInfos[0].eraseMethod, 'gradient-fit');

  const sampleOff = (47 * 160 + 80) * 4;
  // Expected background at (80, 47): [20 + 64 = 84, 40 + 28 = 68, 120]
  assert.ok(Math.abs(res.erasedBuffer.data[sampleOff] - 84) <= 2);
  assert.ok(Math.abs(res.erasedBuffer.data[sampleOff + 1] - 68) <= 2);
});

test('never erases locked logo blocks', () => {
  const original = makeBuffer(100, 60, (x, y) =>
    x >= 20 && x <= 50 && y >= 20 && y <= 30 ? [255, 255, 255] : [10, 10, 10]
  );

  const logoBlock: TextBlock = {
    id: 'blk_logo',
    text: 'ACME',
    bbox: { x: 15, y: 15, width: 45, height: 22 },
    role: 'logo',
    color: '#FFFFFF',
    weight: 'bold',
    alignment: 'left',
    shadowOrOutline: { type: 'none', color: '#000000', description: 'None' },
    translate: false,
    source: 'detected',
  };

  const res = eraseTextBlocks(original, [logoBlock]);
  assert.equal(res.blockInfos.length, 0);
  assert.equal(countChangedPixelsOutsideMask(original, res.erasedBuffer, new Uint8Array(6000)), 0);
});

test('preserves solid CTA button background when bounding box encloses the button container', () => {
  // 200x100 dark navy banner with a solid blue CTA button [40..160, 30..70]
  // and white text bar [65..135, 46..54] inside it
  const original = makeBuffer(200, 100, (x, y) => {
    if (x >= 65 && x <= 135 && y >= 46 && y <= 54) {
      return [255, 255, 255];
    }
    if (x >= 40 && x <= 160 && y >= 30 && y <= 70) {
      return [37, 99, 235]; // #2563EB CTA button
    }
    return [15, 23, 42]; // #0F172A outer navy
  });

  const ctaBoxCoveringWholeButton: TextBlock = {
    id: 'blk_cta',
    text: 'Shop Now',
    bbox: { x: 40, y: 30, width: 120, height: 40 },
    role: 'cta',
    color: '#FFFFFF',
    weight: 'bold',
    alignment: 'center',
    shadowOrOutline: { type: 'none', color: '#000000', description: 'None' },
    translate: true,
    source: 'detected',
  };

  const res = eraseTextBlocks(original, [ctaBoxCoveringWholeButton]);
  assert.equal(res.changedPixelsOutsideMask, 0);
  assert.equal(res.blockInfos[0].eraseMethod, 'flat-fill');
  assert.equal(res.blockInfos[0].sampledBgHex, '#2563EB');

  // Text center must now be blue button fill [37, 99, 235], NOT outer navy [15, 23, 42]
  const textCenter = (50 * 200 + 100) * 4;
  assert.equal(res.erasedBuffer.data[textCenter], 37);
  assert.equal(res.erasedBuffer.data[textCenter + 1], 99);
  assert.equal(res.erasedBuffer.data[textCenter + 2], 235);

  // Unmasked button corner must also remain blue [37, 99, 235]
  const buttonCorner = (33 * 200 + 44) * 4;
  assert.equal(res.erasedBuffer.data[buttonCorner], 37);
  assert.equal(res.erasedBuffer.data[buttonCorner + 1], 99);
  assert.equal(res.erasedBuffer.data[buttonCorner + 2], 235);
});

test('masks and erases drop shadow strokes along with foreground glyphs', () => {
  // Sunset textured-like backdrop [180, 110, 80] with subtle variation,
  // dark drop shadow [18, 12, 10] offset +2,+2 under white glyph [255, 255, 255]
  const original = makeBuffer(140, 90, (x, y) => {
    if (x >= 40 && x <= 100 && y >= 34 && y <= 44) {
      return [255, 255, 255];
    }
    if (x >= 42 && x <= 102 && y >= 36 && y <= 46) {
      return [18, 12, 10];
    }
    return [180 + (x % 5), 110 + (y % 5), 80];
  });

  const block: TextBlock = {
    id: 'blk_shadow',
    text: 'TRAIL RUN',
    bbox: { x: 34, y: 28, width: 74, height: 24 },
    role: 'headline',
    color: '#FFFFFF',
    weight: 'bold',
    alignment: 'left',
    shadowOrOutline: { type: 'shadow', color: '#000000', description: 'Drop shadow' },
    translate: true,
    source: 'detected',
  };

  const res = eraseTextBlocks(original, [block]);
  assert.equal(res.changedPixelsOutsideMask, 0);

  // Shadow pixels at bottom edge (x=70, y=45) must be restored to warm background (>140 red), not dark ghost
  const shadowOff = (45 * 140 + 70) * 4;
  assert.ok(res.erasedBuffer.data[shadowOff] > 140, `Expected shadow pixel erased, got R=${res.erasedBuffer.data[shadowOff]}`);
});

test('recovers slightly clipped descenders and CTA edges without touching white outer banner', () => {
  // White outer banner [255, 255, 255], blue CTA button [40..180, 25..75], white text inside [50..168, 45..55]
  // Box cuts off 5px on left and right of text (bbox x: 55..160), while still inside button
  // Plus a second normal block with descender extending 4px below bbox
  const original = makeBuffer(220, 140, (x, y) => {
    // Descender bar under headline (bbox ends y=24, descender reaches y=28)
    if (x >= 70 && x <= 80 && y >= 14 && y <= 28) {
      return [255, 255, 255];
    }
    // CTA text inside blue button extending from x=50..165 (bbox covers x=55..160)
    if (x >= 50 && x <= 165 && y >= 47 && y <= 53) {
      return [255, 255, 255];
    }
    if (x >= 40 && x <= 180 && y >= 32 && y <= 70) {
      return [37, 99, 235]; // Blue button
    }
    if (y < 30) {
      return [15, 23, 42]; // Dark top header behind headline
    }
    return [255, 255, 255]; // White outer banner around button
  });

  const blocks: TextBlock[] = [
    {
      id: 'blk_head',
      text: 'Spring',
      bbox: { x: 60, y: 10, width: 35, height: 14 }, // clips descender at y=25..28
      role: 'headline',
      color: '#FFFFFF',
      weight: 'bold',
      alignment: 'left',
      shadowOrOutline: { type: 'none', color: '#000000', description: 'None' },
      translate: true,
      source: 'detected',
    },
    {
      id: 'blk_cta',
      text: 'Start Free Trial',
      bbox: { x: 40, y: 32, width: 120, height: 38 }, // x ends at 160, clips x=161..165 inside button
      role: 'cta',
      color: '#FFFFFF',
      weight: 'bold',
      alignment: 'center',
      shadowOrOutline: { type: 'none', color: '#000000', description: 'None' },
      translate: true,
      source: 'detected',
    },
  ];

  const res = eraseTextBlocks(original, blocks);
  assert.equal(res.changedPixelsOutsideMask, 0);

  // Clipped descender at (75, 27) should be erased to dark header [15, 23, 42]
  const descOff = (27 * 220 + 75) * 4;
  assert.equal(res.erasedBuffer.data[descOff], 15);

  // Clipped CTA end at (163, 50) inside button should be erased to blue [37, 99, 235]
  const ctaEdgeOff = (50 * 220 + 163) * 4;
  assert.equal(res.erasedBuffer.data[ctaEdgeOff], 37);
  assert.equal(res.erasedBuffer.data[ctaEdgeOff + 2], 235);

  // Outer white banner right next to button left edge (37, 50) must stay untouched white [255, 255, 255]
  const outerOff = (50 * 220 + 37) * 4;
  assert.equal(res.erasedBuffer.data[outerOff], 255);
  assert.equal(res.erasedBuffer.data[outerOff + 1], 255);
  assert.equal(res.erasedBuffer.data[outerOff + 2], 255);
});

test('clears wider blurred drop-shadow tail without sampling dark shadow halo back in', () => {
  // Textured sunset gradient backdrop with a white headline and 5px blurred dark shadow falloff below
  const original = makeBuffer(160, 100, (x, y) => {
    const bgR = 195 + (x % 4);
    const bgG = 120 + (y % 4);
    const bgB = 85;
    if (x >= 40 && x <= 120 && y >= 34 && y <= 44) {
      return [255, 255, 255];
    }
    // Soft shadow tail extending 5px below and 4px right of the glyph bar
    if (x >= 42 && x <= 124 && y >= 45 && y <= 49) {
      const dist = y - 44;
      const factor = Math.max(0.25, dist * 0.16);
      return [Math.round(bgR * factor), Math.round(bgG * factor), Math.round(bgB * factor)];
    }
    return [bgR, bgG, bgB];
  });

  const block: TextBlock = {
    id: 'blk_soft_shadow',
    text: 'SUNSET TRAIL',
    bbox: { x: 34, y: 28, width: 94, height: 24 },
    role: 'headline',
    color: '#FFFFFF',
    weight: 'bold',
    alignment: 'left',
    shadowOrOutline: { type: 'shadow', color: '#000000', description: 'Soft drop shadow' },
    translate: true,
    source: 'detected',
  };

  const res = eraseTextBlocks(original, [block]);
  assert.equal(res.changedPixelsOutsideMask, 0);

  // Soft shadow tail pixel at (80, 47) should be cleanly restored close to warm sunset (>=150 R), not darkened
  const tailOff = (47 * 160 + 80) * 4;
  assert.ok(
    res.erasedBuffer.data[tailOff] >= 150,
    `Expected soft shadow tail cleared cleanly, got R=${res.erasedBuffer.data[tailOff]}`
  );
});

test('grows mask 4-6px on dark/glow backgrounds and passes leftover check when clean', () => {
  const original = makeBuffer(140, 80, (x, y) => {
    if (x >= 40 && x <= 100 && y >= 34 && y <= 44) {
      return [255, 255, 255];
    }
    if (x >= 38 && x <= 102 && y >= 32 && y <= 46) {
      return [70, 85, 115]; // faint glow halo
    }
    return [12, 16, 28]; // dark navy backdrop
  });

  const block: TextBlock = {
    id: 'blk_glow',
    text: 'GLOW',
    bbox: { x: 30, y: 24, width: 80, height: 32 },
    role: 'headline',
    color: '#FFFFFF',
    weight: 'bold',
    alignment: 'center',
    shadowOrOutline: { type: 'shadow', color: '#38BDF8', description: 'Soft neon glow halo' },
    translate: true,
    source: 'detected',
  };

  const res = eraseTextBlocks(original, [block]);
  assert.equal(res.changedPixelsOutsideMask, 0);
  const info = res.blockInfos[0];
  assert.ok(info.dilateRadiusPx && info.dilateRadiusPx >= 4 && info.dilateRadiusPx <= 6);
  assert.equal(info.dilateRadiusPx, 6);
  assert.equal(info.isDarkOrGlow, true);
  assert.equal(info.leftoverCheck?.pass, true);
});

test('evaluateErasureLeftover fails when leftover text-like edges remain and buildContrastBoostedBuffer highlights them', () => {
  const width = 120;
  const height = 70;
  const dirty = makeBuffer(width, height, (x, y) => {
    // Remaining bright horizontal glyph stroke inside erased area
    if (x >= 30 && x <= 85 && y >= 30 && y <= 38) {
      return [220, 220, 230];
    }
    return [16, 22, 36];
  });

  const block: TextBlock = {
    id: 'blk_dirty',
    text: 'GHOST',
    bbox: { x: 20, y: 20, width: 80, height: 30 },
    role: 'headline',
    color: '#FFFFFF',
    weight: 'bold',
    alignment: 'left',
    shadowOrOutline: { type: 'none', color: '#000000', description: 'None' },
    translate: true,
    source: 'detected',
  };

  const mask = new Uint8Array(width * height);
  for (let y = 29; y <= 39; y++) {
    for (let x = 29; x <= 86; x++) {
      mask[y * width + x] = 1;
    }
  }

  const check = evaluateErasureLeftover(dirty, block, mask, 5);
  assert.equal(check.pass, false);
  assert.ok(check.peakEdgeClusterPx >= 20);
  assert.ok(check.edgeDensityPct > 0);

  const boosted = buildContrastBoostedBuffer(dirty, mask, [block], 5);
  assert.equal(boosted.width, width);
  assert.equal(boosted.height, height);
  // Highlighted leftover pixel should differ from uniform gray
  const off = (34 * width + 55) * 4;
  assert.ok(boosted.data[off] > boosted.data[off + 1]);
});

