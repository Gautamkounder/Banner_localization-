import test from 'node:test';
import assert from 'node:assert/strict';
import { SUPPORTED_LANGUAGES } from '../shared/bannerSchema.ts';
import type { BlockQaReport, TranslationVariants } from '../shared/localizationSchema.ts';
import {
  computeOverallQaStatus,
  contrastRatio,
  evaluateAccentsAndSpellingCheck,
  evaluateCompletenessCheck,
  evaluateContrastCheck,
  evaluateProtectedTokensCheck,
  evaluateScriptPurityCheck,
  isLargeText,
} from './qaEngine.ts';
import { mergeLetterMaskIntoEditMask } from './renderStage.ts';

function makeReport(overrides: Partial<BlockQaReport['checks']> = {}): BlockQaReport {
  const checks: BlockQaReport['checks'] = {
    maskIsolation: { status: 'pass', summary: '0 changed' },
    noOverflowOrOverlap: { status: 'pass', summary: 'Fits' },
    noMissingGlyphs: { status: 'pass', summary: 'All glyphs ok' },
    contrast: {
      status: 'pass',
      summary: '12:1',
      measuredRatio: 12,
      requiredRatio: 4.5,
      originalRatio: 12,
    },
    ocrMatch: {
      status: 'pass',
      summary: 'Matched',
      recognizedText: 'Hola',
      similarity: 1,
    },
    ...overrides,
  };
  const allPass = Object.values(checks)
    .filter((c): c is NonNullable<typeof c> => Boolean(c))
    .every((c) => c.status === 'pass');
  return {
    blockId: 'blk_1',
    role: 'headline',
    intendedText: 'Hola',
    chosenVersion: 'full',
    fontSizePx: 32,
    scalePct: 100,
    retriesUsed: 0,
    retryHistory: [],
    checks,
    blockStatus: allPass ? 'passed' : 'needs_review',
  };
}

test('contrastRatio computes accurate WCAG 2.1 contrast values', () => {
  assert.equal(contrastRatio([255, 255, 255], [0, 0, 0]), 21);
  assert.equal(contrastRatio([255, 255, 255], [255, 255, 255]), 1);
  const navyWhite = contrastRatio([255, 255, 255], [15, 23, 42]);
  assert.ok(navyWhite > 16);
});

test('evaluateContrastCheck enforces 3:1 for large text and 4.5:1 for small body text', () => {
  assert.equal(isLargeText('headline', 18, 400), true);
  assert.equal(isLargeText('body', 24, 400), true);
  assert.equal(isLargeText('body', 19, 700), true);
  assert.equal(isLargeText('body', 16, 400), false);

  // Mid-gray on white (~3.54:1) passes 3:1 large headline, fails 4.5:1 small body
  const gray: [number, number, number] = [130, 130, 130];
  const white: [number, number, number] = [255, 255, 255];
  const largeCheck = evaluateContrastCheck('#828282', '#000000', white, 'headline', 28, 700, false);
  const smallCheck = evaluateContrastCheck('#828282', '#000000', white, 'body', 14, 400, false);
  assert.ok(contrastRatio(gray, white) >= 3.0 && contrastRatio(gray, white) < 4.5);
  assert.equal(largeCheck.pass, true);
  assert.equal(smallCheck.pass, false);
});

test('computeOverallQaStatus never reports passed if any check failed or could_not_run', () => {
  assert.equal(computeOverallQaStatus([makeReport()]), 'passed');

  const couldNotRunReport = makeReport({
    ocrMatch: {
      status: 'could_not_run',
      summary: 'OCR unavailable',
      recognizedText: null,
      similarity: null,
    },
  });
  assert.equal(computeOverallQaStatus([makeReport(), couldNotRunReport]), 'needs_review');

  const failedContrast = makeReport({
    contrast: {
      status: 'fail',
      summary: '2.1:1',
      measuredRatio: 2.1,
      requiredRatio: 4.5,
      originalRatio: 10,
    },
  });
  assert.equal(computeOverallQaStatus([failedContrast]), 'needs_review');

  const failedScript = makeReport({
    scriptPurity: {
      status: 'fail',
      summary: 'Mixed/foreign script (Japanese Kana)',
    },
  });
  assert.equal(computeOverallQaStatus([failedScript]), 'needs_review');

  const failedToken = makeReport({
    protectedTokens: {
      status: 'fail',
      summary: 'Missing required brand/number token(s): 35%',
    },
  });
  assert.equal(computeOverallQaStatus([failedToken]), 'needs_review');

  assert.equal(computeOverallQaStatus([]), 'needs_review');
});

test('evaluateProtectedTokensCheck and evaluateScriptPurityCheck guard brands, numbers, and script purity', () => {
  const tokenOk = evaluateProtectedTokensCheck('NORTHSTAR 35% சேமிப்பு', ['NORTHSTAR', '35%'], false);
  assert.equal(tokenOk?.status, 'pass');

  const tokenFail = evaluateProtectedTokensCheck('NORTHSTAR சேமிப்பு', ['NORTHSTAR', '35%'], false);
  assert.equal(tokenFail?.status, 'fail');
  assert.match(tokenFail?.summary ?? '', /35%/);

  const purityPass = evaluateScriptPurityCheck(
    'NORTHSTAR குளிர்கால 35% சலுகை',
    'NORTHSTAR குளிர்கால 35% சலுகை',
    'Tamil',
    ['NORTHSTAR', '35%'],
    false
  );
  assert.equal(purityPass?.status, 'pass');

  const purityFailIntended = evaluateScriptPurityCheck(
    'குளிர்காலத் セール',
    'குளிர்காலத் セール',
    'Tamil',
    [],
    false
  );
  assert.equal(purityFailIntended?.status, 'fail');

  const purityFailOcr = evaluateScriptPurityCheck(
    'குளிர்காலத் சலுகை',
    'குளிர்காலத் 日本語',
    'Tamil',
    [],
    false
  );
  assert.equal(purityFailOcr?.status, 'fail');
  assert.match(purityFailOcr?.summary ?? '', /CJK Han\/Kanji/);
});

test('mergeLetterMaskIntoEditMask marks strictly rendered glyph pixels instead of full bounding box', () => {
  const imageWidth = 10;
  const imageHeight = 10;
  const combinedMask = new Uint8Array(imageWidth * imageHeight);
  // 4x4 box starting at (2, 2), with only 2 non-transparent glyph pixels at (1, 1) and (2, 2) local coords
  const bw = 4;
  const bh = 4;
  const overlayRgba = new Uint8ClampedArray(bw * bh * 4);
  overlayRgba[(1 * bw + 1) * 4 + 3] = 255;
  overlayRgba[(2 * bw + 2) * 4 + 3] = 180;

  const added = mergeLetterMaskIntoEditMask(combinedMask, 2, 2, bw, bh, imageWidth, overlayRgba);
  assert.equal(added, 2);
  // Unrendered corners inside the bounding box remain 0
  assert.equal(combinedMask[2 * imageWidth + 2], 0);
  assert.equal(combinedMask[5 * imageWidth + 5], 0);
  // Rendered pixels are marked 1
  assert.equal(combinedMask[3 * imageWidth + 3], 1);
  assert.equal(combinedMask[4 * imageWidth + 4], 1);
});

test('evaluateContrastCheck only credits outline when outline color actually contrasts', () => {
  const whiteBg: [number, number, number] = [255, 255, 255];
  // Light gray text on white with a useless white outline should FAIL
  const badOutline = evaluateContrastCheck(
    '#CCCCCC',
    '#000000',
    whiteBg,
    'body',
    16,
    400,
    true,
    '#FFFFFF'
  );
  assert.equal(badOutline.pass, false);

  // Light gray text on white with a dark slate outline (#0F172A) provides legibility and should PASS
  const goodOutline = evaluateContrastCheck(
    '#CCCCCC',
    '#000000',
    whiteBg,
    'body',
    16,
    400,
    true,
    '#0F172A'
  );
  assert.equal(goodOutline.pass, true);
});

test('evaluateAccentsAndSpellingCheck enforces Spanish diacritics and second-call spelling issues', () => {
  const spanish = SUPPORTED_LANGUAGES.find((l) => l.code === 'es')!;
  const base: TranslationVariants = {
    id: 'blk_1',
    originalText: 'Winter clearance event',
    translate: true,
    full: 'Liquidacion de invierno',
    short: 'Liquidación de invierno',
    shortest: 'Liquidación',
    preservedTokens: [],
    tokenWarnings: [],
    spellingCheck: {
      passed: false,
      verifierModel: 'gemini-4-hydrogen',
      issues: [
        {
          variant: 'full',
          found: 'Liquidacion',
          suggested: 'Liquidación',
          explanation: 'Missing acute accent on ó',
        },
      ],
    },
  };

  const fail = evaluateAccentsAndSpellingCheck(base.full, 'full', spanish, base, false);
  assert.equal(fail?.status, 'fail');
  assert.match(fail?.summary ?? '', /liquidación/i);

  const verifierOnly: TranslationVariants = {
    ...base,
    full: 'Oferta de invierno',
    spellingCheck: {
      passed: false,
      verifierModel: 'gemini-4-hydrogen',
      issues: [
        {
          variant: 'full',
          found: 'inverno',
          suggested: 'invierno',
          explanation: 'Missing i in invierno',
        },
      ],
    },
  };
  const verifierFail = evaluateAccentsAndSpellingCheck(
    'Oferta de inverno',
    'full',
    spanish,
    verifierOnly,
    false
  );
  assert.equal(verifierFail?.status, 'fail');
  assert.match(verifierFail?.summary ?? '', /invierno/);

  const pass = evaluateAccentsAndSpellingCheck(base.short, 'short', spanish, base, false);
  assert.equal(pass?.status, 'pass');

  const unavail = evaluateAccentsAndSpellingCheck(
    base.short,
    'short',
    spanish,
    { ...base, spellingCheck: { passed: true, verifierModel: 'unavailable (local diacritic check only)', issues: [] } },
    false
  );
  assert.equal(unavail?.status, 'could_not_run');
});

test('evaluateCompletenessCheck fails when phrases like at midnight are missing and gates overall status', () => {
  const tv: TranslationVariants = {
    id: 'blk_1',
    originalText: 'Save 35% through Sunday at midnight.',
    translate: true,
    full: 'Ahorra 35% hasta el domingo a medianoche.',
    short: 'Ahorra 35% hasta el domingo.',
    shortest: 'Ahorra 35%',
    preservedTokens: ['35%'],
    tokenWarnings: [],
    completeness: {
      phrases: [
        { sourcePhrase: 'Save 35%', matchedInFull: true, matchedInShort: true, matchedInShortest: true },
        { sourcePhrase: 'through Sunday', matchedInFull: true, matchedInShort: true, matchedInShortest: false },
        { sourcePhrase: 'at midnight', matchedInFull: true, matchedInShort: false, matchedInShortest: false },
      ],
      allPresentInFull: true,
      allPresentInShort: false,
      allPresentInShortest: false,
      missingInFull: [],
      missingInShort: ['at midnight'],
      missingInShortest: ['through Sunday', 'at midnight'],
    },
  };

  assert.equal(evaluateCompletenessCheck('full', tv, false)?.status, 'pass');
  const shortFail = evaluateCompletenessCheck('short', tv, false);
  assert.equal(shortFail?.status, 'fail');
  assert.match(shortFail?.summary ?? '', /at midnight/);

  const noData = evaluateCompletenessCheck('full', { ...tv, completeness: undefined }, false);
  assert.equal(noData?.status, 'could_not_run');

  assert.equal(
    computeOverallQaStatus([makeReport({ accentsAndSpelling: { status: 'fail', summary: 'Missing accent' } })]),
    'needs_review'
  );
  assert.equal(
    computeOverallQaStatus([makeReport({ completeness: { status: 'fail', summary: 'Missing at midnight' } })]),
    'needs_review'
  );
  assert.equal(
    computeOverallQaStatus([makeReport({ erasureLeftover: { status: 'fail', summary: 'Leftover edge' } })]),
    'needs_review'
  );
});

