import test from 'node:test';
import assert from 'node:assert/strict';
import type { TextBlock } from '../shared/bannerSchema.ts';
import type { PixelBuffer } from './eraseStage.ts';
import { refineDetectedBoxesFromPixels } from './boxRefine.ts';

function makeBuffer(
  width: number,
  height: number,
  fillFn: (x: number, y: number) => [number, number, number]
): PixelBuffer {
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

test('expands vertically clipped headline bbox without overlapping body block below', () => {
  // 400x160 navy banner; headline strokes occupy y=45..76, body occupies y=105..124
  // Gemini mistakenly gave headline bbox y=44..58 (cutting off bottom 18px of headline)
  const buf = makeBuffer(400, 160, (x, y) => {
    if (x >= 24 && x <= 260 && y >= 46 && y <= 76) return [255, 255, 255];
    if (x >= 24 && x <= 220 && y >= 105 && y <= 124) return [203, 213, 225];
    return [15, 23, 42];
  });

  const blocks: TextBlock[] = [
    {
      id: 'blk_head',
      text: 'Save 25% on Cloud Storage',
      bbox: { x: 20, y: 44, width: 245, height: 14 }, // Clipped bottom!
      role: 'headline',
      color: '#FFFFFF',
      weight: 'bold',
      alignment: 'left',
      shadowOrOutline: { type: 'none', color: '#000000', description: 'None' },
      translate: true,
      source: 'detected',
    },
    {
      id: 'blk_body',
      text: 'Fast global backups',
      bbox: { x: 20, y: 102, width: 210, height: 24 },
      role: 'body',
      color: '#CBD5E1',
      weight: 'normal',
      alignment: 'left',
      shadowOrOutline: { type: 'none', color: '#000000', description: 'None' },
      translate: true,
      source: 'detected',
    },
  ];

  const refined = refineDetectedBoxesFromPixels(buf, blocks);
  assert.ok(refined[0].bbox.y + refined[0].bbox.height >= 77, `Expected bottom >= 77, got ${refined[0].bbox.y + refined[0].bbox.height}`);
  assert.ok(refined[0].bbox.y + refined[0].bbox.height <= 100, 'Must not cross into body block');
});

test('expands CTA label horizontally inside blue button without bleeding onto white outer banner', () => {
  // White outer banner [255,255,255], blue button [200..360, 40..100], white CTA text [215..345, 62..78]
  // Box cut off right side (ends at x=330 instead of 345)
  const buf = makeBuffer(420, 140, (x, y) => {
    if (x >= 215 && x <= 345 && y >= 62 && y <= 78) return [255, 255, 255];
    if (x >= 200 && x <= 360 && y >= 40 && y <= 100) return [37, 99, 235];
    return [255, 255, 255];
  });

  const blocks: TextBlock[] = [
    {
      id: 'blk_cta',
      text: 'Start Free Trial',
      bbox: { x: 210, y: 58, width: 120, height: 24 }, // x: 210..330 (cuts off 331..345)
      role: 'cta',
      color: '#FFFFFF',
      weight: 'bold',
      alignment: 'center',
      shadowOrOutline: { type: 'none', color: '#000000', description: 'None' },
      translate: true,
      source: 'detected',
    },
  ];

  const refined = refineDetectedBoxesFromPixels(buf, blocks);
  assert.ok(refined[0].bbox.x + refined[0].bbox.width >= 346, 'Should recover trailing CTA letters');
  assert.ok(refined[0].bbox.x + refined[0].bbox.width <= 360, 'Must stop inside blue button');
});
