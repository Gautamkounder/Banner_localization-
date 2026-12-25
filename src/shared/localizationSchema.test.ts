import test from 'node:test';
import assert from 'node:assert/strict';
import type { TextBlock } from './bannerSchema.ts';
import {
  checkSpanishAccents,
  doesOcrMatch,
  extractProtectedTokens,
  extractSourcePhrases,
  ocrSimilarity,
  validateTargetScriptPurity,
  validateTranslationResponse,
} from './localizationSchema.ts';

const SAMPLE_BLOCKS: TextBlock[] = [
  {
    id: 'blk_1',
    text: 'NORTHSTAR',
    bbox: { x: 60, y: 50, width: 170, height: 30 },
    role: 'logo',
    color: '#FFFFFF',
    weight: 'bold',
    alignment: 'left',
    shadowOrOutline: { type: 'none', color: '#000000', description: 'None' },
    translate: false,
    source: 'detected',
  },
  {
    id: 'blk_2',
    text: 'Save 35% with NORTHSTAR',
    bbox: { x: 60, y: 150, width: 420, height: 60 },
    role: 'headline',
    color: '#FFFFFF',
    weight: 'bold',
    alignment: 'left',
    shadowOrOutline: { type: 'none', color: '#000000', description: 'None' },
    translate: true,
    source: 'detected',
  },
];

test('extractProtectedTokens extracts numbers, percentages, and brand names', () => {
  const tokens = extractProtectedTokens('Save 35% on NORTHSTAR packs for 24 hours', [
    'NORTHSTAR',
    'OtherBrand',
  ]);
  assert.deepEqual(tokens, ['35%', '24', 'NORTHSTAR']);
});

test('validateTranslationResponse keeps logos untouched and validates 3 variants', () => {
  const payload = {
    translations: [
      {
        id: 'blk_2',
        full: 'Ahorra 35% con NORTHSTAR',
        short: '35% menos en NORTHSTAR',
        shortest: 'NORTHSTAR -35%',
      },
    ],
  };

  const res = validateTranslationResponse(payload, SAMPLE_BLOCKS, ['NORTHSTAR'], 'Spanish');
  assert.equal(res.valid, true);
  assert.equal(res.errors.length, 0);
  assert.equal(res.scriptErrors.length, 0);
  assert.equal(res.translations.length, 2);
  assert.equal(res.translations[0].translate, false);
  assert.equal(res.translations[0].full, 'NORTHSTAR');
  assert.equal(res.translations[1].tokenWarnings.length, 0);
});

test('validateTranslationResponse flags missing numbers or brand names as warnings and missing blocks as errors', () => {
  const badPayload = {
    translations: [
      {
        id: 'blk_2',
        full: 'Ahorra mucho hoy',
        short: 'Ahorra hoy',
        shortest: 'Oferta',
      },
    ],
  };
  const res = validateTranslationResponse(badPayload, SAMPLE_BLOCKS, ['NORTHSTAR'], 'Spanish');
  assert.equal(res.valid, true);
  assert.equal(res.translations[1].tokenWarnings.length, 3);

  const missingPayload = { translations: [] };
  const missingRes = validateTranslationResponse(missingPayload, SAMPLE_BLOCKS, ['NORTHSTAR']);
  assert.equal(missingRes.valid, false);
  assert.equal(missingRes.errors.length, 1);
});

test('validateTargetScriptPurity catches mixed scripts and allows preserved tokens', () => {
  // Pure Tamil with preserved brand and number passes
  const pureTamil = validateTargetScriptPurity(
    'NORTHSTAR மூலம் 35% சேமிக்கவும்',
    'Tamil',
    ['NORTHSTAR', '35%']
  );
  assert.equal(pureTamil.valid, true);
  assert.deepEqual(pureTamil.detectedForeignScripts, []);

  // Tamil contaminated with Japanese Kana/Kanji fails
  const mixedJapanese = validateTargetScriptPurity(
    'குளிர்காலத் 日本語 சலுகை',
    'Tamil',
    []
  );
  assert.equal(mixedJapanese.valid, false);
  assert.ok(mixedJapanese.detectedForeignScripts.includes('CJK Han/Kanji'));

  const mixedKana = validateTargetScriptPurity(
    'இப்போது வாங்கவும் セール',
    'Tamil',
    []
  );
  assert.equal(mixedKana.valid, false);
  assert.ok(mixedKana.detectedForeignScripts.includes('Japanese Kana'));

  // Tamil contaminated with Devanagari or untranslated English fails
  const mixedDevanagari = validateTargetScriptPurity('தமிழ் सेल', 'Tamil', []);
  assert.equal(mixedDevanagari.valid, false);
  assert.ok(mixedDevanagari.detectedForeignScripts.includes('Devanagari'));

  const mixedEnglish = validateTargetScriptPurity('குளிர்கால Winter Sale 35%', 'Tamil', ['35%']);
  assert.equal(mixedEnglish.valid, false);
  assert.ok(mixedEnglish.detectedForeignScripts.includes('Untranslated English/Latin'));

  // Tamil contaminated with archaic Brahmi or replacement symbols fails
  const mixedBrahmi = validateTargetScriptPurity('ஞாயிறு நள்ளிரவு வரை 𑀘𑀵𑀲𑀴 மீது 35%', 'Tamil', ['35%']);
  assert.equal(mixedBrahmi.valid, false);
  assert.ok(mixedBrahmi.detectedForeignScripts.includes('Brahmi'));

  const mixedReplacement = validateTargetScriptPurity('வாங்க \uFFFD', 'Tamil', []);
  assert.equal(mixedReplacement.valid, false);
  assert.ok(mixedReplacement.detectedForeignScripts.includes('Replacement Symbol'));

  // Chinese (Simplified) rejects Japanese Kana
  const zhWithKana = validateTargetScriptPurity('冬季のセール', 'zh-CN', []);
  assert.equal(zhWithKana.valid, false);
  assert.ok(zhWithKana.detectedForeignScripts.includes('Japanese Kana'));

  // Spanish accepts native accents and rejects Tamil/Japanese mixing
  assert.equal(validateTargetScriptPurity('Liquidación de invierno 35% NORTHSTAR', 'Spanish', ['NORTHSTAR', '35%']).valid, true);
  assert.equal(validateTargetScriptPurity('Liquidación தமிழ்', 'Spanish', []).valid, false);

  // validateTranslationResponse reports scriptErrors when targetLanguage is Tamil
  const contaminatedResp = validateTranslationResponse(
    {
      translations: [
        {
          id: 'blk_2',
          full: 'NORTHSTAR உடன் 35% தள்ளுபடி セール',
          short: 'NORTHSTAR 35% சேமிப்பு',
          shortest: '35% NORTHSTAR சேமி',
        },
      ],
    },
    SAMPLE_BLOCKS,
    ['NORTHSTAR'],
    'Tamil'
  );
  assert.equal(contaminatedResp.valid, true);
  assert.equal(contaminatedResp.scriptErrors.length, 1);
  assert.match(contaminatedResp.scriptErrors[0], /blk_2 \(full\)/);
});

test('validateTargetScriptPurity permits uppercase acronyms in non-Latin targets and validateTranslationResponse skips empty blocks', () => {
  const vipArabic = validateTargetScriptPurity('VIP 24/7', 'Arabic', []);
  assert.equal(vipArabic.valid, true);
  assert.equal(vipArabic.missingTargetScript, false);

  const proTamil = validateTargetScriptPurity('5G PRO சலுகை', 'Tamil', []);
  assert.equal(proTamil.valid, true);
  assert.equal(proTamil.missingTargetScript, false);

  const blocksWithEmpty: TextBlock[] = [
    ...SAMPLE_BLOCKS,
    {
      id: 'blk_3',
      text: '   ',
      bbox: { x: 10, y: 10, width: 50, height: 20 },
      role: 'body',
      color: '#FFFFFF',
      weight: 'normal',
      alignment: 'left',
      shadowOrOutline: { type: 'none', color: '#000000', description: 'None' },
      translate: true,
      source: 'manual',
    },
  ];
  const resp = validateTranslationResponse(
    {
      translations: [
        {
          id: 'blk_2',
          full: 'NORTHSTAR உடன் 35% சேமிக்கவும்',
          short: 'NORTHSTAR 35% சேமிப்பு',
          shortest: '35% NORTHSTAR சேமி',
        },
      ],
    },
    blocksWithEmpty,
    ['NORTHSTAR'],
    'Tamil'
  );
  assert.equal(resp.valid, true);
  assert.equal(resp.errors.length, 0);
  assert.equal(resp.translations.length, 3);
  assert.equal(resp.translations[2].translate, false);
});

test('ocrSimilarity and doesOcrMatch normalize whitespace and punctuation across scripts', () => {
  assert.equal(ocrSimilarity('Evento de Liquidación!', 'Evento de Liquidación'), 1);
  assert.equal(doesOcrMatch('Comprar ahora', 'Comprar  ahora.'), true);
  assert.equal(doesOcrMatch('Winter Clearance', 'Completely Different'), false);
  assert.equal(doesOcrMatch('今すぐ購入', '今すぐ購入'), true);
});

test('checkSpanishAccents catches missing diacritics and inverted punctuation while ignoring brands', () => {
  const missing = checkSpanishAccents('Liquidacion con envio gratis este ano', []);
  assert.equal(missing.valid, false);
  assert.equal(missing.hasDiacritics, false);
  const foundWords = missing.missingAccents.map((m) => m.found.toLowerCase());
  assert.ok(foundWords.includes('liquidacion'));
  assert.ok(foundWords.includes('envio'));
  assert.ok(foundWords.includes('ano'));

  const missingBang = checkSpanishAccents('Oferta especial!', []);
  assert.equal(missingBang.valid, false);
  assert.ok(missingBang.missingPunctuation.includes('¡'));

  const missingQuestion = checkSpanishAccents('Tienes dudas?', []);
  assert.equal(missingQuestion.valid, false);
  assert.ok(missingQuestion.missingPunctuation.includes('¿'));

  // Properly accented Spanish passes
  const good = checkSpanishAccents('¡Liquidación con envío rápido este año en NORTHSTAR!', [
    'NORTHSTAR',
  ]);
  assert.equal(good.valid, true);
  assert.equal(good.hasDiacritics, true);
  assert.equal(good.missingAccents.length, 0);
  assert.equal(good.missingPunctuation.length, 0);

  // Preserved brand token matching a Spanish-like word is ignored
  const brandOnly = checkSpanishAccents('NORTHSTAR envio', ['envio']);
  assert.equal(brandOnly.valid, true);

  // General -cion/-sion rule catches words beyond the hardcoded dictionary
  const ruleCatch = checkSpanishAccents('Gran celebracion final', []);
  assert.equal(ruleCatch.valid, false);
  assert.equal(ruleCatch.missingAccents[0]?.expected, 'celebración');
});

test('extractSourcePhrases splits clauses while preserving key phrases like at midnight', () => {
  const phrases = extractSourcePhrases(
    'Save 35% on alpine packs & shells through Sunday at midnight.'
  );
  assert.ok(phrases.length >= 2);
  assert.ok(
    phrases.some((p) => p.toLowerCase().includes('at midnight')),
    `Expected "at midnight" preserved in phrases: ${JSON.stringify(phrases)}`
  );
  assert.deepEqual(extractSourcePhrases('   '), []);
});

