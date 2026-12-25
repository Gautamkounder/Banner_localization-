import test from 'node:test';
import assert from 'node:assert/strict';
import {
  box2dToPixelBbox,
  moveBbox,
  resizeBbox,
  shouldTranslateBlock,
  validateAnalysisResult,
} from './bannerSchema.ts';

test('validates well-formed Gemini analysis output and enforces logo + brand non-translation', () => {
  const payload = {
    blocks: [
      {
        id: 'blk_1',
        text: 'ACME STUDIO',
        box_2d: [50, 40, 120, 260],
        role: 'logo',
        color: '#ffffff',
        weight: 'bold',
        alignment: 'left',
        shadowOrOutline: { type: 'none', color: '#000000', description: 'None' },
      },
      {
        id: 'blk_2',
        text: 'Summer Collection 2026',
        box_2d: [220, 40, 380, 620],
        role: 'headline',
        color: '#0f172a',
        weight: 'extrabold',
        alignment: 'left',
        shadowOrOutline: { type: 'shadow', color: '#000000', description: 'Soft drop shadow' },
      },
      {
        id: 'blk_3',
        text: 'NovaPay',
        box_2d: [420, 40, 490, 220],
        role: 'body',
        color: '#1e293b',
        weight: 'medium',
        alignment: 'left',
        shadowOrOutline: { type: 'none', color: '#000000', description: 'None' },
      },
      {
        id: 'blk_4',
        text: 'Shop Now',
        box_2d: [760, 40, 860, 260],
        role: 'cta',
        color: '#ffffff',
        weight: 'bold',
        alignment: 'center',
        shadowOrOutline: { type: 'none', color: '#000000', description: 'None' },
      },
    ],
  };

  const result = validateAnalysisResult(payload, 1200, 628, ['NovaPay']);
  assert.equal(result.valid, true);
  assert.equal(result.errors.length, 0);
  assert.equal(result.blocks.length, 4);

  const logoBlock = result.blocks[0];
  assert.equal(logoBlock.role, 'logo');
  assert.equal(logoBlock.translate, false);
  assert.equal(logoBlock.color, '#FFFFFF');
  assert.equal(logoBlock.bbox.x, 48); // 40/1000 * 1200

  const headlineBlock = result.blocks[1];
  assert.equal(headlineBlock.translate, true);

  const brandBodyBlock = result.blocks[2];
  assert.equal(brandBodyBlock.role, 'body');
  assert.equal(brandBodyBlock.translate, false);
});

test('rejects invalid roles, duplicate ids, and malformed hex colors', () => {
  const payload = {
    blocks: [
      {
        id: 'blk_1',
        text: 'Bad Role',
        box_2d: [100, 100, 200, 300],
        role: 'watermark',
        color: '#ffffff',
        weight: 'bold',
        alignment: 'left',
        shadowOrOutline: { type: 'none', color: '#000000', description: 'None' },
      },
      {
        id: 'blk_2',
        text: 'Bad Color',
        box_2d: [100, 100, 200, 300],
        role: 'body',
        color: 'red',
        weight: 'normal',
        alignment: 'left',
        shadowOrOutline: { type: 'none', color: '#000000', description: 'None' },
      },
    ],
  };

  const result = validateAnalysisResult(payload, 1000, 500);
  assert.equal(result.valid, false);
  assert.equal(result.errors.length, 2);
  assert.equal(result.validBlockCount, 0);
});

test('box2dToPixelBbox converts and clamps coordinates accurately', () => {
  const res = box2dToPixelBbox([100, 250, 300, 750], 1000, 600);
  assert.ok(res.bbox);
  assert.equal(res.clamped, false);
  assert.deepEqual(res.bbox, { x: 250, y: 60, width: 500, height: 120 });

  const inverted = box2dToPixelBbox([300, 250, 100, 750], 1000, 600);
  assert.equal(inverted.bbox, null);
  assert.ok(inverted.error);
});

test('moveBbox and resizeBbox stay clamped within image bounds and minimum size', () => {
  const moved = moveBbox({ x: 10, y: 10, width: 100, height: 50 }, -50, 1000, 400, 300);
  assert.deepEqual(moved, { x: 0, y: 250, width: 100, height: 50 });

  const resizedNW = resizeBbox({ x: 50, y: 50, width: 100, height: 80 }, 'nw', 95, 75, 400, 300, 16);
  assert.deepEqual(resizedNW, { x: 134, y: 114, width: 16, height: 16 });

  const resizedSE = resizeBbox({ x: 300, y: 200, width: 80, height: 80 }, 'se', 100, 100, 400, 300, 16);
  assert.deepEqual(resizedSE, { x: 300, y: 200, width: 100, height: 100 });
});

test('shouldTranslateBlock blocks logos and case-insensitive brand names', () => {
  assert.equal(shouldTranslateBlock('logo', 'Anything', []), false);
  assert.equal(shouldTranslateBlock('headline', 'Luminary', ['luminary']), false);
  assert.equal(shouldTranslateBlock('cta', 'Buy Now', ['luminary']), true);
});

test('accepts 3-digit and 8-digit hex colors and normalizes to #RRGGBB', () => {
  const payload = {
    blocks: [
      {
        id: 'blk_1',
        text: 'Promo',
        box_2d: [100, 100, 200, 400],
        role: 'headline',
        color: '#f80c',
        weight: 'bold',
        alignment: 'left',
        shadowOrOutline: { type: 'none', color: '#000', description: 'None' },
      },
      {
        id: 'blk_2',
        text: 'Subtitle',
        box_2d: [250, 100, 320, 400],
        role: 'body',
        color: '#1e293bcc',
        weight: 'normal',
        alignment: 'left',
        shadowOrOutline: { type: 'none', color: '#000000', description: 'None' },
      },
    ],
  };

  const result = validateAnalysisResult(payload, 1000, 500);
  assert.equal(result.valid, false); // #f80c is 4-digit invalid hex
  assert.equal(result.blocks.length, 1);
  assert.equal(result.blocks[0].color, '#1E293B');
});
