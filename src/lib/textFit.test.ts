import test from 'node:test';
import assert from 'node:assert/strict';
import { SUPPORTED_LANGUAGES, type TextBlock } from '../shared/bannerSchema.ts';
import type { TranslationVariants } from '../shared/localizationSchema.ts';
import {
  enforceCardLabelNumberHierarchy,
  estimateOriginalFontSize,
  findOverlappingBoxPairs,
  fitTranslationInBox,
  getNotoFontForLanguage,
  wrapTextLines,
  type TextWidthMeasurer,
} from './textFit.ts';

const monospaceMeasurer: TextWidthMeasurer = (text, fontSizePx) =>
  text.length * fontSizePx * 0.56;

const SPANISH = SUPPORTED_LANGUAGES.find((l) => l.code === 'es')!;
const ARABIC = SUPPORTED_LANGUAGES.find((l) => l.code === 'ar')!;
const JAPANESE = SUPPORTED_LANGUAGES.find((l) => l.code === 'ja')!;
const TAMIL = SUPPORTED_LANGUAGES.find((l) => l.code === 'ta')!;

const HEADLINE_BLOCK: TextBlock = {
  id: 'blk_2',
  text: 'Winter Sale',
  bbox: { x: 50, y: 100, width: 280, height: 60 },
  role: 'headline',
  color: '#FFFFFF',
  weight: 'bold',
  alignment: 'left',
  shadowOrOutline: { type: 'none', color: '#000000', description: 'None' },
  translate: true,
  source: 'detected',
};

test('tries full, then short, then shortest, shrinking no lower than 80%', () => {
  const variants: TranslationVariants = {
    id: 'blk_2',
    originalText: 'Winter Sale',
    translate: true,
    full: 'Gran Evento Extraordinario de Liquidacion de Temporada Invernal Completo',
    short: 'Gran Liquidacion de Invierno Especial',
    shortest: 'Rebajas Hoy',
    preservedTokens: [],
    tokenWarnings: [],
  };

  const plan = fitTranslationInBox(
    HEADLINE_BLOCK,
    variants,
    SPANISH,
    monospaceMeasurer
  );

  assert.equal(plan.fitted, true);
  assert.equal(plan.chosenVersion, 'shortest');
  assert.ok(plan.scaleRatio >= 0.8);
  assert.equal(plan.overflowPx, 0);
});

test('marks fitted=false and overflowPx>0 when even shortest overflows at 80% floor', () => {
  const tinyBox: TextBlock = {
    ...HEADLINE_BLOCK,
    bbox: { x: 50, y: 100, width: 120, height: 32 },
  };
  const impossibleVariants: TranslationVariants = {
    id: 'blk_2',
    originalText: 'Sale',
    translate: true,
    full: 'Super Mega Ultra Extraordinary Clearance Celebration Event',
    short: 'Extraordinary Clearance Celebration Event',
    shortest: 'Clearance Celebration Event Extended',
    preservedTokens: [],
    tokenWarnings: [],
  };

  const plan = fitTranslationInBox(
    tinyBox,
    impossibleVariants,
    SPANISH,
    monospaceMeasurer
  );

  assert.equal(plan.fitted, false);
  assert.equal(plan.chosenVersion, 'shortest');
  assert.ok(plan.scaleRatio >= 0.8);
  assert.ok(plan.overflowPx > 0);
});

test('wraps CJK strings cleanly on character boundaries without spaces', () => {
  const wrapped = wrapTextLines(
    '冬のアウトドア用品大セール開催中',
    110,
    20,
    700,
    '"Noto Sans JP", sans-serif',
    monospaceMeasurer
  );
  assert.ok(wrapped.lines.length >= 2);
  assert.ok(wrapped.maxLineWidth <= 110);
});

test('switches direction to rtl and right-aligns left-aligned boxes for Arabic', () => {
  const variants: TranslationVariants = {
    id: 'blk_2',
    originalText: 'Winter Sale',
    translate: true,
    full: 'تخفيضات الشتاء',
    short: 'تخفيضات الشتاء',
    shortest: 'عروض الشتاء',
    preservedTokens: [],
    tokenWarnings: [],
  };

  const plan = fitTranslationInBox(
    HEADLINE_BLOCK,
    variants,
    ARABIC,
    monospaceMeasurer
  );

  assert.equal(plan.direction, 'rtl');
  assert.equal(plan.alignment, 'right');
  assert.ok(plan.fontFamily.includes('Noto Sans Arabic'));
});

test('selects Noto Sans JP for Japanese', () => {
  const variants: TranslationVariants = {
    id: 'blk_2',
    originalText: 'Winter Sale',
    translate: true,
    full: '冬のセール',
    short: '冬セール',
    shortest: 'セール',
    preservedTokens: [],
    tokenWarnings: [],
  };
  const plan = fitTranslationInBox(
    HEADLINE_BLOCK,
    variants,
    JAPANESE,
    monospaceMeasurer
  );
  assert.ok(plan.fontFamily.includes('Noto Sans JP'));
});

test('prefers script-pure and token-complete translation variant over contaminated full variant', () => {
  const wideBox: TextBlock = {
    ...HEADLINE_BLOCK,
    text: 'Save 35%',
    bbox: { x: 50, y: 100, width: 460, height: 80 },
  };
  const mixedVariants: TranslationVariants = {
    id: 'blk_2',
    originalText: 'Save 35%',
    translate: true,
    full: '35% தள்ளுபடி セール', // contaminated with Japanese Kana
    short: '35% சேமி', // pure Tamil + 35%
    shortest: 'சேமி', // missing 35%
    preservedTokens: ['35%'],
    tokenWarnings: [],
  };

  const plan = fitTranslationInBox(wideBox, mixedVariants, TAMIL, monospaceMeasurer);
  assert.equal(plan.chosenVersion, 'short');
  assert.equal(plan.text, '35% சேமி');
});

test('caps estimated font size inside tall CTA button containers', () => {
  const tallCta: TextBlock = {
    ...HEADLINE_BLOCK,
    role: 'cta',
    text: 'Shop Now',
    bbox: { x: 50, y: 300, width: 220, height: 56 },
    alignment: 'center',
  };
  const estimated = estimateOriginalFontSize(tallCta, '"Noto Sans", sans-serif', monospaceMeasurer);
  assert.ok(estimated <= 32, `Expected tall CTA font capped <= 32px, got ${estimated}px`);
});

test('findOverlappingBoxPairs detects overlapping boxes and ignores disjoint ones', () => {
  const b1: TextBlock = { ...HEADLINE_BLOCK, id: 'b1', bbox: { x: 10, y: 10, width: 100, height: 40 } };
  const b2: TextBlock = { ...HEADLINE_BLOCK, id: 'b2', bbox: { x: 90, y: 30, width: 100, height: 40 } };
  const b3: TextBlock = { ...HEADLINE_BLOCK, id: 'b3', bbox: { x: 250, y: 10, width: 100, height: 40 } };

  const pairs = findOverlappingBoxPairs([b1, b2, b3]);
  assert.deepEqual(pairs, [['b1', 'b2']]);
});

test('getNotoFontForLanguage prepends uploaded brand font with Noto fallback', () => {
  const withBrand = getNotoFontForLanguage(SPANISH, 'AcmeBrand');
  assert.equal(withBrand.usedBrandFont, true);
  assert.equal(withBrand.primaryFamily, 'AcmeBrand');
  assert.equal(withBrand.fontStack, '"AcmeBrand", "Noto Sans", sans-serif');

  const withBrandJa = getNotoFontForLanguage(JAPANESE, 'AcmeBrand');
  assert.equal(withBrandJa.usedBrandFont, true);
  assert.equal(withBrandJa.fontStack, '"AcmeBrand", "Noto Sans JP", "Noto Sans", sans-serif');

  const withoutBrand = getNotoFontForLanguage(SPANISH, null);
  assert.equal(withoutBrand.usedBrandFont, false);
  assert.equal(withoutBrand.primaryFamily, 'Noto Sans');
});

test('estimateOriginalFontSize honors originalStyle.fontSizePx when provided', () => {
  const styled: TextBlock = {
    ...HEADLINE_BLOCK,
    text: 'SAVE',
    bbox: { x: 10, y: 10, width: 220, height: 80 },
    originalStyle: {
      fontSizePx: 26,
      weight: 'bold',
      color: '#FFFFFF',
      fontFamilyGuess: 'Montserrat',
      styleRole: 'label',
    },
  };
  const estimated = estimateOriginalFontSize(styled, '"Noto Sans", sans-serif', monospaceMeasurer);
  assert.equal(estimated, 26);
});

test('enforceCardLabelNumberHierarchy keeps card label strictly smaller than paired value number', () => {
  const valBlock: TextBlock = {
    ...HEADLINE_BLOCK,
    id: 'blk_val',
    text: '35%',
    bbox: { x: 20, y: 20, width: 140, height: 60 },
    translate: false,
    originalStyle: {
      fontSizePx: 44,
      weight: 'extrabold',
      color: '#FFFFFF',
      fontFamilyGuess: 'Inter',
      cardGroupId: 'card_1',
      styleRole: 'value',
    },
  };
  const lblBlock: TextBlock = {
    ...HEADLINE_BLOCK,
    id: 'blk_lbl',
    role: 'body',
    text: 'OFF',
    bbox: { x: 20, y: 80, width: 140, height: 48 },
    translate: true,
    originalStyle: {
      fontSizePx: 18,
      weight: 'bold',
      color: '#E2E8F0',
      fontFamilyGuess: 'Inter',
      cardGroupId: 'card_1',
      styleRole: 'label',
    },
  };

  const plans = new Map([
    [
      'blk_val',
      {
        blockId: 'blk_val',
        chosenVersion: 'original_locked' as const,
        text: '35%',
        fontFamily: '"Noto Sans", sans-serif',
        fontWeight: 800,
        fontSizePx: 40,
        originalFontSizePx: 44,
        scaleRatio: 0.909,
        lineHeightPx: 46,
        lines: ['35%'],
        alignment: 'center' as const,
        direction: 'ltr' as const,
        color: '#FFFFFF',
        shadowOrOutline: valBlock.shadowOrOutline,
        overflowPx: 0,
        fitted: true,
      },
    ],
    [
      'blk_lbl',
      {
        blockId: 'blk_lbl',
        chosenVersion: 'full' as const,
        text: 'DTO',
        fontFamily: '"Noto Sans", sans-serif',
        fontWeight: 700,
        fontSizePx: 34, // too big relative to 40px value
        originalFontSizePx: 18,
        scaleRatio: 1.889,
        lineHeightPx: 39,
        lines: ['DTO'],
        alignment: 'center' as const,
        direction: 'ltr' as const,
        color: '#E2E8F0',
        shadowOrOutline: lblBlock.shadowOrOutline,
        overflowPx: 0,
        fitted: true,
      },
    ],
  ]);

  const adjusted = enforceCardLabelNumberHierarchy([valBlock, lblBlock], plans, monospaceMeasurer);
  assert.equal(adjusted.length, 1);
  assert.equal(adjusted[0].groupId, 'card_1');
  const nextLabel = plans.get('blk_lbl')!;
  assert.ok(nextLabel.fontSizePx < plans.get('blk_val')!.fontSizePx);
  assert.ok(nextLabel.fontSizePx <= 28);
});

test('fitTranslationInBox prefers accented and phrase-complete Spanish variant', () => {
  const wideBox: TextBlock = {
    ...HEADLINE_BLOCK,
    text: 'Winter clearance until midnight',
    bbox: { x: 20, y: 20, width: 760, height: 100 },
  };
  const variants: TranslationVariants = {
    id: 'blk_2',
    originalText: 'Winter clearance until midnight',
    translate: true,
    full: 'Liquidacion hasta medianoche', // missing accent
    short: 'Liquidación hasta medianoche', // accented + complete
    shortest: 'Liquidación', // missing phrase
    preservedTokens: [],
    tokenWarnings: [],
    completeness: {
      phrases: [
        { sourcePhrase: 'Winter clearance', matchedInFull: true, matchedInShort: true, matchedInShortest: true },
        { sourcePhrase: 'until midnight', matchedInFull: true, matchedInShort: true, matchedInShortest: false },
      ],
      allPresentInFull: true,
      allPresentInShort: true,
      allPresentInShortest: false,
      missingInFull: [],
      missingInShort: [],
      missingInShortest: ['until midnight'],
    },
  };

  const plan = fitTranslationInBox(wideBox, variants, SPANISH, monospaceMeasurer, {
    brandFontFamily: 'AcmeBrand',
  });
  assert.equal(plan.chosenVersion, 'short');
  assert.equal(plan.usedBrandFont, true);
  assert.ok(plan.fontFamily.startsWith('"AcmeBrand"'));
});

