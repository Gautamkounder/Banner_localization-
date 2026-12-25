import { SUPPORTED_LANGUAGES, type TextBlock } from './bannerSchema.ts';

export type TranslationVersionKey = 'full' | 'short' | 'shortest';

export interface SpellingIssue {
  variant: TranslationVersionKey;
  found: string;
  suggested: string;
  explanation: string;
}

export interface SpellingCheckResult {
  passed: boolean;
  verifierModel?: string;
  issues: SpellingIssue[];
  correctedVariants?: Partial<Record<TranslationVersionKey, string>>;
}

export interface PhraseCompletenessItem {
  sourcePhrase: string;
  matchedInFull: boolean;
  matchedInShort: boolean;
  matchedInShortest: boolean;
  matchedText?: string;
}

export interface PhraseCompletenessResult {
  phrases: PhraseCompletenessItem[];
  allPresentInFull: boolean;
  allPresentInShort: boolean;
  allPresentInShortest: boolean;
  missingInFull: string[];
  missingInShort: string[];
  missingInShortest: string[];
}

export interface TranslationVariants {
  id: string;
  originalText: string;
  translate: boolean;
  full: string;
  short: string;
  shortest: string;
  preservedTokens: string[];
  tokenWarnings: string[];
  spellingCheck?: SpellingCheckResult;
  completeness?: PhraseCompletenessResult;
}

export interface TranslateResponse {
  targetLanguage: string;
  brandNames: string[];
  model: string;
  verifierModel?: string;
  translations: TranslationVariants[];
}

export type BackgroundKind = 'flat' | 'gradient' | 'photo_or_texture';
export type EraseMethod = 'flat-fill' | 'gradient-fit' | 'local-inpaint';

export interface ErasureLeftoverResult {
  pass: boolean;
  edgeDensityPct: number;
  peakEdgeClusterPx: number;
  boostFactor: number;
  summary: string;
}

export interface BlockEraseInfo {
  blockId: string;
  backgroundType: BackgroundKind;
  eraseMethod: EraseMethod;
  maskedPixelCount: number;
  boxPixelCount: number;
  maskCoveragePct: number;
  sampledBgHex: string;
  gradientEndHex?: string;
  dilateRadiusPx?: number;
  isDarkOrGlow?: boolean;
  leftoverCheck?: ErasureLeftoverResult;
}

export interface FittedBlockPlan {
  blockId: string;
  chosenVersion: TranslationVersionKey | 'original_locked';
  text: string;
  fontFamily: string;
  fontWeight: number;
  fontSizePx: number;
  originalFontSizePx: number;
  scaleRatio: number;
  lineHeightPx: number;
  lines: string[];
  alignment: 'left' | 'center' | 'right';
  direction: 'ltr' | 'rtl';
  color: string;
  shadowOrOutline: TextBlock['shadowOrOutline'];
  overflowPx: number;
  fitted: boolean;
  usedBrandFont?: boolean;
  originalStyleSummary?: string;
}

export type QaCheckStatus = 'pass' | 'fail' | 'could_not_run';
export type QaOverallStatus = 'passed' | 'needs_review';

export interface QaCheckDetail {
  status: QaCheckStatus;
  summary: string;
}

export interface RetryAttemptLog {
  attempt: number;
  failedChecks: string[];
  appliedFix: string;
  resolved: boolean;
}

export interface BlockQaReport {
  blockId: string;
  role: TextBlock['role'];
  intendedText: string;
  chosenVersion: TranslationVersionKey | 'original_locked';
  fontSizePx: number;
  scalePct: number;
  retriesUsed: number;
  retryHistory: RetryAttemptLog[];
  checks: {
    maskIsolation: QaCheckDetail;
    noOverflowOrOverlap: QaCheckDetail;
    noMissingGlyphs: QaCheckDetail;
    contrast: QaCheckDetail & {
      measuredRatio: number;
      requiredRatio: number;
      originalRatio: number;
    };
    ocrMatch: QaCheckDetail & {
      recognizedText: string | null;
      similarity: number | null;
    };
    protectedTokens?: QaCheckDetail;
    scriptPurity?: QaCheckDetail;
    accentsAndSpelling?: QaCheckDetail;
    completeness?: QaCheckDetail;
    erasureLeftover?: QaCheckDetail;
  };
  blockStatus: QaOverallStatus;
}

export interface FullQaReport {
  status: QaOverallStatus;
  changedPixelsOutsideMask: number;
  totalBlocks: number;
  passedBlocks: number;
  needsReviewBlocks: number;
  overlappingPairs: Array<[string, string]>;
  ocrEngineAvailable: boolean;
  blockReports: BlockQaReport[];
}

export function extractProtectedTokens(text: string, brandNames: string[]): string[] {
  const tokens: string[] = [];
  const seen = new Set<string>();

  const numberMatches = text.match(/\d+(?:[.,]\d+)?%?/g) ?? [];
  for (const num of numberMatches) {
    if (!seen.has(num)) {
      seen.add(num);
      tokens.push(num);
    }
  }

  const lowerText = text.toLowerCase();
  for (const brand of brandNames) {
    const clean = brand.trim();
    if (!clean) continue;
    if (lowerText.includes(clean.toLowerCase()) && !seen.has(clean)) {
      seen.add(clean);
      tokens.push(clean);
    }
  }

  return tokens;
}

export function findMissingProtectedTokens(
  translatedText: string,
  requiredTokens: string[]
): string[] {
  const lower = translatedText.toLowerCase();
  return requiredTokens.filter((token) => !lower.includes(token.toLowerCase()));
}

const SPANISH_MISSING_ACCENT_MAP: Record<string, string> = {
  liquidacion: 'liquidación',
  promocion: 'promoción',
  coleccion: 'colección',
  edicion: 'edición',
  envio: 'envío',
  envios: 'envíos',
  informacion: 'información',
  suscripcion: 'suscripción',
  accion: 'acción',
  atencion: 'atención',
  configuracion: 'configuración',
  navegacion: 'navegación',
  aplicacion: 'aplicación',
  proteccion: 'protección',
  reduccion: 'reducción',
  seleccion: 'selección',
  solucion: 'solución',
  innovacion: 'innovación',
  ubicacion: 'ubicación',
  reservacion: 'reservación',
  inscripcion: 'inscripción',
  renovacion: 'renovación',
  cancelacion: 'cancelación',
  actualizacion: 'actualización',
  duracion: 'duración',
  descripcion: 'descripción',
  condicion: 'condición',
  opcion: 'opción',
  version: 'versión',
  seccion: 'sección',
  sesion: 'sesión',
  mision: 'misión',
  vision: 'visión',
  decision: 'decisión',
  inversion: 'inversión',
  comision: 'comisión',
  terminacion: 'terminación',
  expiracion: 'expiración',
  temporada: 'temporada',
  espanol: 'español',
  ano: 'año',
  anos: 'años',
  manana: 'mañana',
  nino: 'niño',
  ninos: 'niños',
  nina: 'niña',
  ninas: 'niñas',
  pequeno: 'pequeño',
  pequena: 'pequeña',
  campana: 'campaña',
  diseno: 'diseño',
  disenos: 'diseños',
  sueno: 'sueño',
  tamano: 'tamaño',
  tamanos: 'tamaños',
  resena: 'reseña',
  resenas: 'reseñas',
  compania: 'compañía',
  garantia: 'garantía',
  categoria: 'categoría',
  tecnologia: 'tecnología',
  energia: 'energía',
  bateria: 'batería',
  galeria: 'galería',
  guia: 'guía',
  linea: 'línea',
  area: 'área',
  dia: 'día',
  dias: 'días',
  unico: 'único',
  unica: 'única',
  unicos: 'únicos',
  unicas: 'únicas',
  rapido: 'rápido',
  rapida: 'rápida',
  rapidos: 'rápidos',
  rapidas: 'rápidas',
  facil: 'fácil',
  faciles: 'fáciles',
  util: 'útil',
  utiles: 'útiles',
  numero: 'número',
  numeros: 'números',
  pagina: 'página',
  paginas: 'páginas',
  musica: 'música',
  electronico: 'electrónico',
  electronica: 'electrónica',
  clasico: 'clásico',
  clasica: 'clásica',
  basico: 'básico',
  basica: 'básica',
  fantastico: 'fantástico',
  fantastica: 'fantástica',
  automatico: 'automático',
  automatica: 'automática',
  economico: 'económico',
  economica: 'económica',
  publico: 'público',
  publica: 'pública',
  tecnico: 'técnico',
  tecnica: 'técnica',
  codigo: 'código',
  credito: 'crédito',
  debito: 'débito',
  telefono: 'teléfono',
  articulo: 'artículo',
  articulos: 'artículos',
  catalogo: 'catálogo',
  tambien: 'también',
  despues: 'después',
  ademas: 'además',
  aqui: 'aquí',
  alli: 'allí',
  asi: 'así',
  ultimo: 'último',
  ultima: 'última',
  ultimos: 'últimos',
  ultimas: 'últimas',
  proximo: 'próximo',
  proxima: 'próxima',
  proximos: 'próximos',
  proximas: 'próximas',
  maximo: 'máximo',
  maxima: 'máxima',
  minimo: 'mínimo',
  minima: 'mínima',
  valido: 'válido',
  valida: 'válida',
  terminos: 'términos',
  descubrira: 'descubrirá',
  ahorrara: 'ahorrará',
  recibira: 'recibirá',
  tendras: 'tendrás',
  podras: 'podrás',
  estara: 'estará',
  sera: 'será',
  montana: 'montaña',
  montanas: 'montañas',
  otono: 'otoño',
  alpinas: 'alpinas',
};

export interface SpanishAccentCheckResult {
  valid: boolean;
  hasDiacritics: boolean;
  missingAccents: Array<{ found: string; expected: string }>;
  missingPunctuation: string[];
  reason?: string;
}

export function checkSpanishAccents(
  text: string,
  preservedTokens: string[] = []
): SpanishAccentCheckResult {
  let scrubbed = text;
  for (const tok of preservedTokens) {
    const clean = tok.trim();
    if (!clean) continue;
    const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    scrubbed = scrubbed.replace(new RegExp(escaped, 'gi'), ' ');
  }

  const hasDiacritics = /[áéíóúüñÁÉÍÓÚÜÑ¿¡]/.test(scrubbed);
  const missingAccents: Array<{ found: string; expected: string }> = [];
  const seen = new Set<string>();

  const words = scrubbed.match(/\p{L}+/gu) ?? [];
  for (const word of words) {
    const lower = word.toLowerCase();
    if (seen.has(lower)) continue;

    const mapped = SPANISH_MISSING_ACCENT_MAP[lower];
    if (mapped && mapped !== lower) {
      seen.add(lower);
      missingAccents.push({ found: word, expected: mapped });
      continue;
    }

    // General Spanish rule: singular nouns ending in -cion / -sion always take an accent on o
    if (/^[a-z]{3,}(?:cion|sion)$/.test(lower)) {
      const expected = `${lower.slice(0, -2)}ón`;
      seen.add(lower);
      missingAccents.push({ found: word, expected });
    }
  }

  const missingPunctuation: string[] = [];
  const hasLetters = words.length > 0;
  if (hasLetters && text.includes('!') && !text.includes('¡')) {
    missingPunctuation.push('¡');
  }
  if (hasLetters && text.includes('?') && !text.includes('¿')) {
    missingPunctuation.push('¿');
  }

  const valid = missingAccents.length === 0 && missingPunctuation.length === 0;
  const parts: string[] = [];
  if (missingAccents.length > 0) {
    parts.push(
      `Missing Spanish accent(s): ${missingAccents.map((m) => `"${m.found}" → "${m.expected}"`).join(', ')}`
    );
  }
  if (missingPunctuation.length > 0) {
    parts.push(`Missing Spanish punctuation: ${missingPunctuation.join(' ')}`);
  }

  return {
    valid,
    hasDiacritics,
    missingAccents,
    missingPunctuation,
    reason: parts.length > 0 ? parts.join('; ') : undefined,
  };
}

export function extractSourcePhrases(text: string): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];

  // Split on natural clause/prepositional phrase markers while keeping time/modifier phrases intact
  const rawParts = cleaned
    .split(/(?=[,.!;:]|\s+(?:through|until|at|by|for|with|on|in|from|before|after|during|without|plus|and|&)\s+)/i)
    .map((p) => p.replace(/^[,.;:!\s]+|[,.;:!\s]+$/g, '').trim())
    .filter((p) => p.length >= 2);

  if (rawParts.length <= 1) return [cleaned];
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const part of rawParts) {
    const key = part.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(part);
    }
  }
  return unique;
}

export interface ScriptPurityResult {
  valid: boolean;
  detectedForeignScripts: string[];
  missingTargetScript: boolean;
  reason?: string;
}

const SCRIPT_DETECTORS: Array<{ name: string; regex: RegExp }> = [
  { name: 'Japanese Kana', regex: /[\u3040-\u309F\u30A0-\u30FF\u31F0-\u31FF]/ },
  { name: 'CJK Han/Kanji', regex: /[\u4E00-\u9FFF\u3400-\u4DBF]/ },
  { name: 'Korean Hangul', regex: /[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]/ },
  { name: 'Tamil', regex: /[\u0B80-\u0BFF]/ },
  { name: 'Devanagari', regex: /[\u0900-\u097F]/ },
  { name: 'Bengali', regex: /[\u0980-\u09FF]/ },
  { name: 'Arabic', regex: /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/ },
  { name: 'Hebrew', regex: /[\u0590-\u05FF]/ },
  { name: 'Cyrillic', regex: /[\u0400-\u04FF]/ },
  { name: 'Brahmi', regex: /[\u{11000}-\u{1107F}]/u },
  { name: 'Grantha', regex: /[\u{11300}-\u{1137F}]/u },
  {
    name: 'Other Indic',
    regex: /[\u0A00-\u0A7F\u0A80-\u0AFF\u0B00-\u0B7F\u0C00-\u0C7F\u0C80-\u0CFF\u0D00-\u0D7F]/,
  },
  { name: 'Replacement Symbol', regex: /\uFFFD/ },
];

function isCharInAllowedTargetScript(ch: string, code: string): boolean {
  switch (code) {
    case 'ta':
      return /^[\u0B80-\u0BFF]$/u.test(ch);
    case 'hi':
    case 'mr':
      return /^[\u0900-\u097F]$/u.test(ch);
    case 'bn':
      return /^[\u0980-\u09FF]$/u.test(ch);
    case 'ar':
      return /^[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]$/u.test(ch);
    case 'he':
      return /^[\u0590-\u05FF\uFB1D-\uFB4F]$/u.test(ch);
    case 'ja':
      return /^[\u3040-\u309F\u30A0-\u30FF\u31F0-\u31FF\u4E00-\u9FFF\u3400-\u4DBF\u3000-\u303F\uFF00-\uFFEF]$/u.test(ch);
    case 'ko':
      return /^[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]$/u.test(ch);
    case 'zh-CN':
    case 'zh-TW':
      return /^[\u4E00-\u9FFF\u3400-\u4DBF\uF900-\uFAFF\u3000-\u303F\uFF00-\uFFEF]$/u.test(ch);
    default:
      return /^[\p{Script=Latin}\p{M}]$/u.test(ch);
  }
}

function classifyForeignChar(ch: string): string {
  for (const det of SCRIPT_DETECTORS) {
    if (det.regex.test(ch)) return det.name;
  }
  return 'Foreign/Unsupported Script';
}

export function validateTargetScriptPurity(
  text: string,
  targetLanguage: string,
  preservedTokens: string[] = []
): ScriptPurityResult {
  const cleanTarget = targetLanguage.trim().toLowerCase();
  const langOpt = SUPPORTED_LANGUAGES.find(
    (l) => l.code.toLowerCase() === cleanTarget || l.name.toLowerCase() === cleanTarget
  );
  if (!langOpt) {
    return { valid: true, detectedForeignScripts: [], missingTargetScript: false };
  }

  let remainder = text;
  const sortedTokens = [...preservedTokens]
    .map((t) => t.trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  for (const tok of sortedTokens) {
    const escaped = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    remainder = remainder.replace(new RegExp(escaped, 'gi'), ' ');
  }

  // Strip digits, punctuation, currency symbols, and whitespace
  remainder = remainder
    .replace(/[0-9\u0660-\u0669\u0966-\u096F\u0BE6-\u0BEF]/g, ' ')
    .replace(/[\s.,!?;:'"“”‘’()[\]{}\-–—·•%$€£¥₹+@#*/\\|~^_=<>]+/g, ' ')
    .trim();

  if (!remainder) {
    return { valid: true, detectedForeignScripts: [], missingTargetScript: false };
  }

  const foreignSet = new Set<string>();
  const isLatinTarget = langOpt.script === 'Latin';
  let hasTargetScriptChars = false;

  for (const ch of Array.from(remainder)) {
    const isLetterOrMark = /\p{L}|\p{M}/u.test(ch) || ch === '\uFFFD';
    if (!isLetterOrMark) continue;

    if (isCharInAllowedTargetScript(ch, langOpt.code)) {
      hasTargetScriptChars = true;
      continue;
    }

    // For non-Latin targets, short uppercase Latin acronyms (e.g. VIP, 3D, UV) are handled at word level below
    if (!isLatinTarget && /^[A-Za-zÀ-ÖØ-öø-ÿ]$/u.test(ch)) {
      continue;
    }

    foreignSet.add(classifyForeignChar(ch));
  }

  let missingTargetScript = false;

  if (!isLatinTarget) {
    const remainderWithoutAcronyms = remainder
      .replace(/\b[A-Z0-9]{1,4}\b/g, ' ')
      .trim();
    const hasAnyNonAcronymLetters = /\p{L}/u.test(remainderWithoutAcronyms);
    if (hasAnyNonAcronymLetters && !hasTargetScriptChars) {
      missingTargetScript = true;
    }
    const latinWords = remainder.match(/[A-Za-zÀ-ÖØ-öø-ÿ]{2,}/g) ?? [];
    const nonAcronymLatin = latinWords.filter(
      (w) => !/^[A-Z0-9]{2,4}$/.test(w) && (w.length >= 4 || /[a-z]/.test(w))
    );
    if (nonAcronymLatin.length > 0) {
      foreignSet.add('Untranslated English/Latin');
    }
  }

  const detectedForeignScripts = Array.from(foreignSet);
  const valid = detectedForeignScripts.length === 0 && !missingTargetScript;
  let reason: string | undefined;
  if (!valid) {
    const parts: string[] = [];
    if (detectedForeignScripts.length > 0) {
      parts.push(`Mixed/foreign script (${detectedForeignScripts.join(', ')})`);
    }
    if (missingTargetScript) {
      parts.push(`Missing expected ${langOpt.name} script`);
    }
    reason = parts.join('; ');
  }

  return {
    valid,
    detectedForeignScripts,
    missingTargetScript,
    reason,
  };
}

export function validateTranslationResponse(
  rawPayload: unknown,
  allBlocks: TextBlock[],
  brandNames: string[],
  targetLanguage?: string
): {
  valid: boolean;
  translations: TranslationVariants[];
  errors: string[];
  scriptErrors: string[];
} {
  const errors: string[] = [];
  const scriptErrors: string[] = [];
  const translatableBlocks = allBlocks.filter(
    (b) => b.translate && b.role !== 'logo' && b.text.trim().length > 0
  );

  const rawItems =
    rawPayload &&
    typeof rawPayload === 'object' &&
    Array.isArray((rawPayload as { translations?: unknown[] }).translations)
      ? (rawPayload as { translations: unknown[] }).translations
      : null;

  if (!rawItems && translatableBlocks.length > 0) {
    return {
      valid: false,
      translations: [],
      errors: ['Translation payload must include a "translations" array.'],
      scriptErrors: [],
    };
  }

  const byId = new Map<string, Record<string, unknown>>();
  for (const item of rawItems ?? []) {
    if (item && typeof item === 'object') {
      const rec = item as Record<string, unknown>;
      if (typeof rec.id === 'string' && rec.id.trim()) {
        byId.set(rec.id.trim(), rec);
      }
    }
  }

  const results: TranslationVariants[] = [];

  for (const block of allBlocks) {
    if (!block.translate || block.role === 'logo' || !block.text.trim()) {
      results.push({
        id: block.id,
        originalText: block.text,
        translate: false,
        full: block.text,
        short: block.text,
        shortest: block.text,
        preservedTokens: extractProtectedTokens(block.text, brandNames),
        tokenWarnings: [],
      });
      continue;
    }

    const rec = byId.get(block.id);
    if (!rec) {
      errors.push(`Missing translation entry for block "${block.id}".`);
      continue;
    }

    const full = typeof rec.full === 'string' ? rec.full.trim() : '';
    const short = typeof rec.short === 'string' ? rec.short.trim() : '';
    const shortest = typeof rec.shortest === 'string' ? rec.shortest.trim() : '';

    if (!full || !short || !shortest) {
      errors.push(
        `Block "${block.id}" must include non-empty full, short, and shortest translations.`
      );
      continue;
    }

    const requiredTokens = extractProtectedTokens(block.text, brandNames);
    const tokenWarnings: string[] = [];
    for (const variantName of ['full', 'short', 'shortest'] as const) {
      const textVal = variantName === 'full' ? full : variantName === 'short' ? short : shortest;
      const missing = findMissingProtectedTokens(textVal, requiredTokens);
      if (missing.length > 0) {
        tokenWarnings.push(
          `${variantName} missing protected token(s): ${missing.join(', ')}`
        );
      }
      if (targetLanguage) {
        const purity = validateTargetScriptPurity(textVal, targetLanguage, requiredTokens);
        if (!purity.valid && purity.reason) {
          scriptErrors.push(`${block.id} (${variantName}): ${purity.reason}`);
        }
      }
    }

    results.push({
      id: block.id,
      originalText: block.text,
      translate: true,
      full,
      short,
      shortest,
      preservedTokens: requiredTokens,
      tokenWarnings,
    });
  }

  return {
    valid: errors.length === 0,
    translations: results,
    errors,
    scriptErrors,
  };
}

export function normalizeForOcrComparison(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\r\n]+/g, ' ')
    .replace(/[.,!?;:'"“”‘’()[\]{}\-–—·•]/g, '')
    .trim();
}

export function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + cost
      );
    }
    [prev, curr] = [curr, prev];
  }
  return prev[n];
}

export function ocrSimilarity(intended: string, recognized: string): number {
  const a = normalizeForOcrComparison(intended);
  const b = normalizeForOcrComparison(recognized);
  if (!a && !b) return 1;
  if (!a || !b) return 0;
  const dist = levenshteinDistance(a, b);
  const maxLen = Math.max(a.length, b.length);
  return Math.max(0, 1 - dist / maxLen);
}

export function doesOcrMatch(intended: string, recognized: string): boolean {
  const sim = ocrSimilarity(intended, recognized);
  const normLen = normalizeForOcrComparison(intended).length;
  const threshold = normLen <= 6 ? 0.85 : 0.80;
  return sim >= threshold;
}
