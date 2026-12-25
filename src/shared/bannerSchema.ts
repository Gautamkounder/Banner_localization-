export type TextRole = 'headline' | 'body' | 'cta' | 'logo';
export type TextWeight = 'normal' | 'medium' | 'semibold' | 'bold' | 'extrabold';
export type TextAlignment = 'left' | 'center' | 'right';
export type ShadowOutlineType = 'none' | 'shadow' | 'outline' | 'both';
export type ResizeHandle = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw';

export interface ShadowOrOutline {
  type: ShadowOutlineType;
  color: string;
  description: string;
}

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type StyleRole = 'label' | 'value' | 'title' | 'body' | 'cta' | 'logo';

export interface OriginalBlockStyle {
  fontSizePx: number;
  weight: TextWeight;
  color: string;
  fontFamilyGuess: string;
  cardGroupId?: string;
  styleRole?: StyleRole;
}

export interface TextBlock {
  id: string;
  text: string;
  bbox: BoundingBox;
  role: TextRole;
  color: string;
  weight: TextWeight;
  alignment: TextAlignment;
  shadowOrOutline: ShadowOrOutline;
  originalStyle?: OriginalBlockStyle;
  translate: boolean;
  source: 'detected' | 'manual';
}

export interface SchemaValidationResult {
  valid: boolean;
  blocks: TextBlock[];
  errors: string[];
  warnings: string[];
  rawBlockCount: number;
  validBlockCount: number;
}

export interface AnalyzeResponse {
  imageWidth: number;
  imageHeight: number;
  targetLanguage: string;
  brandNames: string[];
  model: string;
  schemaValidation: SchemaValidationResult;
  blocks: TextBlock[];
  rawModelOutput: unknown;
}

export interface LanguageOption {
  code: string;
  name: string;
  nativeName: string;
  script: 'Latin' | 'RTL' | 'Indic' | 'CJK' | 'Cyrillic';
  dir: 'ltr' | 'rtl';
}

export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  { code: 'es', name: 'Spanish', nativeName: 'Español', script: 'Latin', dir: 'ltr' },
  { code: 'fr', name: 'French', nativeName: 'Français', script: 'Latin', dir: 'ltr' },
  { code: 'de', name: 'German', nativeName: 'Deutsch', script: 'Latin', dir: 'ltr' },
  { code: 'pt-BR', name: 'Portuguese (Brazil)', nativeName: 'Português', script: 'Latin', dir: 'ltr' },
  { code: 'ja', name: 'Japanese', nativeName: '日本語', script: 'CJK', dir: 'ltr' },
  { code: 'ko', name: 'Korean', nativeName: '한국어', script: 'CJK', dir: 'ltr' },
  { code: 'zh-CN', name: 'Chinese (Simplified)', nativeName: '简体中文', script: 'CJK', dir: 'ltr' },
  { code: 'zh-TW', name: 'Chinese (Traditional)', nativeName: '繁體中文', script: 'CJK', dir: 'ltr' },
  { code: 'ar', name: 'Arabic', nativeName: 'العربية', script: 'RTL', dir: 'rtl' },
  { code: 'he', name: 'Hebrew', nativeName: 'עברית', script: 'RTL', dir: 'rtl' },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', script: 'Indic', dir: 'ltr' },
  { code: 'ta', name: 'Tamil', nativeName: 'தமிழ்', script: 'Indic', dir: 'ltr' },
  { code: 'bn', name: 'Bengali', nativeName: 'বাংলা', script: 'Indic', dir: 'ltr' },
  { code: 'mr', name: 'Marathi', nativeName: 'मराठी', script: 'Indic', dir: 'ltr' },
];

export const TEXT_ROLES: readonly TextRole[] = ['headline', 'body', 'cta', 'logo'];
export const TEXT_WEIGHTS: readonly TextWeight[] = ['normal', 'medium', 'semibold', 'bold', 'extrabold'];
export const TEXT_ALIGNMENTS: readonly TextAlignment[] = ['left', 'center', 'right'];
export const SHADOW_OUTLINE_TYPES: readonly ShadowOutlineType[] = ['none', 'shadow', 'outline', 'both'];
export const STYLE_ROLES: readonly StyleRole[] = ['label', 'value', 'title', 'body', 'cta', 'logo'];

export function isValidHexColor(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(value.trim());
}

export function normalizeHexColor(value: unknown, fallback = '#0F172A'): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  if (/^#[0-9a-fA-F]{8}$/.test(trimmed)) {
    return trimmed.slice(0, 7).toUpperCase();
  }
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return fallback;
}

export function isBrandMatch(text: string, brandNames: string[]): boolean {
  const normalizedText = text.trim().toLowerCase();
  if (!normalizedText) return false;
  return brandNames.some((brand) => {
    const cleanBrand = brand.trim().toLowerCase();
    if (!cleanBrand) return false;
    return normalizedText === cleanBrand;
  });
}

export function shouldTranslateBlock(role: TextRole, text: string, brandNames: string[]): boolean {
  if (role === 'logo') return false;
  if (isBrandMatch(text, brandNames)) return false;
  return true;
}

export function clampBbox(
  bbox: BoundingBox,
  imageWidth: number,
  imageHeight: number,
  minSize = 12
): BoundingBox {
  const safeMinW = Math.min(minSize, Math.max(1, imageWidth));
  const safeMinH = Math.min(minSize, Math.max(1, imageHeight));

  let width = Math.round(Math.max(safeMinW, bbox.width));
  let height = Math.round(Math.max(safeMinH, bbox.height));
  width = Math.min(width, imageWidth);
  height = Math.min(height, imageHeight);

  let x = Math.round(bbox.x);
  let y = Math.round(bbox.y);
  x = Math.max(0, Math.min(x, imageWidth - width));
  y = Math.max(0, Math.min(y, imageHeight - height));

  return { x, y, width, height };
}

export function moveBbox(
  bbox: BoundingBox,
  dx: number,
  dy: number,
  imageWidth: number,
  imageHeight: number
): BoundingBox {
  return clampBbox(
    {
      x: bbox.x + dx,
      y: bbox.y + dy,
      width: bbox.width,
      height: bbox.height,
    },
    imageWidth,
    imageHeight
  );
}

export function resizeBbox(
  bbox: BoundingBox,
  handle: ResizeHandle,
  dx: number,
  dy: number,
  imageWidth: number,
  imageHeight: number,
  minSize = 16
): BoundingBox {
  let left = bbox.x;
  let top = bbox.y;
  let right = bbox.x + bbox.width;
  let bottom = bbox.y + bbox.height;

  if (handle.includes('w')) {
    left = Math.max(0, Math.min(left + dx, right - minSize));
  }
  if (handle.includes('e')) {
    right = Math.min(imageWidth, Math.max(right + dx, left + minSize));
  }
  if (handle.includes('n')) {
    top = Math.max(0, Math.min(top + dy, bottom - minSize));
  }
  if (handle.includes('s')) {
    bottom = Math.min(imageHeight, Math.max(bottom + dy, top + minSize));
  }

  return clampBbox(
    {
      x: left,
      y: top,
      width: right - left,
      height: bottom - top,
    },
    imageWidth,
    imageHeight,
    minSize
  );
}

export function box2dToPixelBbox(
  box2d: unknown,
  imageWidth: number,
  imageHeight: number
): { bbox: BoundingBox | null; clamped: boolean; error?: string } {
  if (!Array.isArray(box2d) || box2d.length !== 4) {
    return { bbox: null, clamped: false, error: 'box_2d must be a 4-element [ymin, xmin, ymax, xmax] array' };
  }
  const nums = box2d.map((v) => Number(v));
  if (nums.some((n) => !Number.isFinite(n))) {
    return { bbox: null, clamped: false, error: 'box_2d coordinates must be finite numbers' };
  }

  const [ymin, xmin, ymax, xmax] = nums;
  if (ymin >= ymax || xmin >= xmax) {
    return { bbox: null, clamped: false, error: 'box_2d has inverted or zero-area coordinates' };
  }

  const outOfRange = ymin < 0 || xmin < 0 || ymax > 1000 || xmax > 1000;
  const clampedYmin = Math.max(0, Math.min(1000, ymin));
  const clampedXmin = Math.max(0, Math.min(1000, xmin));
  const clampedYmax = Math.max(0, Math.min(1000, ymax));
  const clampedXmax = Math.max(0, Math.min(1000, xmax));

  const x = (clampedXmin / 1000) * imageWidth;
  const y = (clampedYmin / 1000) * imageHeight;
  const width = ((clampedXmax - clampedXmin) / 1000) * imageWidth;
  const height = ((clampedYmax - clampedYmin) / 1000) * imageHeight;

  return {
    bbox: clampBbox({ x, y, width, height }, imageWidth, imageHeight),
    clamped: outOfRange,
  };
}

export function validateAnalysisResult(
  rawPayload: unknown,
  imageWidth: number,
  imageHeight: number,
  brandNames: string[] = []
): SchemaValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const validBlocks: TextBlock[] = [];

  if (!Number.isFinite(imageWidth) || imageWidth <= 0 || !Number.isFinite(imageHeight) || imageHeight <= 0) {
    return {
      valid: false,
      blocks: [],
      errors: ['Image dimensions must be positive numbers'],
      warnings: [],
      rawBlockCount: 0,
      validBlockCount: 0,
    };
  }

  let rawBlocks: unknown[] | null = null;
  if (Array.isArray(rawPayload)) {
    rawBlocks = rawPayload;
  } else if (
    rawPayload &&
    typeof rawPayload === 'object' &&
    Array.isArray((rawPayload as { blocks?: unknown[] }).blocks)
  ) {
    rawBlocks = (rawPayload as { blocks: unknown[] }).blocks;
  }

  if (!rawBlocks) {
    return {
      valid: false,
      blocks: [],
      errors: ['Model response must be an object containing a "blocks" array'],
      warnings: [],
      rawBlockCount: 0,
      validBlockCount: 0,
    };
  }

  const seenIds = new Set<string>();

  rawBlocks.forEach((item, index) => {
    const label = `Block[${index}]`;
    if (!item || typeof item !== 'object') {
      errors.push(`${label}: must be an object`);
      return;
    }

    const rec = item as Record<string, unknown>;

    const id = typeof rec.id === 'string' && rec.id.trim().length > 0 ? rec.id.trim() : '';
    if (!id) {
      errors.push(`${label}: missing non-empty string "id"`);
      return;
    }
    if (seenIds.has(id)) {
      errors.push(`${label}: duplicate id "${id}"`);
      return;
    }

    const text = typeof rec.text === 'string' ? rec.text.trim() : '';
    if (!text) {
      errors.push(`${label} (${id}): missing non-empty string "text"`);
      return;
    }

    const roleRaw = typeof rec.role === 'string' ? rec.role.toLowerCase().trim() : '';
    if (!TEXT_ROLES.includes(roleRaw as TextRole)) {
      errors.push(`${label} (${id}): invalid role "${String(rec.role)}"; expected one of ${TEXT_ROLES.join(', ')}`);
      return;
    }
    const role = roleRaw as TextRole;

    if (!isValidHexColor(rec.color)) {
      errors.push(`${label} (${id}): invalid hex color "${String(rec.color)}"`);
      return;
    }
    const color = normalizeHexColor(rec.color);

    const weightRaw = typeof rec.weight === 'string' ? rec.weight.toLowerCase().trim() : '';
    if (!TEXT_WEIGHTS.includes(weightRaw as TextWeight)) {
      errors.push(`${label} (${id}): invalid weight "${String(rec.weight)}"`);
      return;
    }
    const weight = weightRaw as TextWeight;

    const alignRaw = typeof rec.alignment === 'string' ? rec.alignment.toLowerCase().trim() : '';
    if (!TEXT_ALIGNMENTS.includes(alignRaw as TextAlignment)) {
      errors.push(`${label} (${id}): invalid alignment "${String(rec.alignment)}"`);
      return;
    }
    const alignment = alignRaw as TextAlignment;

    let bbox: BoundingBox | null = null;
    if (rec.box_2d !== undefined) {
      const converted = box2dToPixelBbox(rec.box_2d, imageWidth, imageHeight);
      if (!converted.bbox) {
        errors.push(`${label} (${id}): ${converted.error ?? 'invalid box_2d'}`);
        return;
      }
      if (converted.clamped) {
        warnings.push(`${label} (${id}): box_2d extended beyond 0-1000 and was clamped`);
      }
      bbox = converted.bbox;
    } else if (rec.bbox && typeof rec.bbox === 'object') {
      const b = rec.bbox as Record<string, unknown>;
      const x = Number(b.x);
      const y = Number(b.y);
      const width = Number(b.width);
      const height = Number(b.height);
      if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) {
        errors.push(`${label} (${id}): invalid pixel bbox dimensions`);
        return;
      }
      bbox = clampBbox({ x, y, width, height }, imageWidth, imageHeight);
    } else {
      errors.push(`${label} (${id}): missing "box_2d" or "bbox"`);
      return;
    }

    const rawShadow = rec.shadowOrOutline;
    if (!rawShadow || typeof rawShadow !== 'object') {
      errors.push(`${label} (${id}): missing "shadowOrOutline" object`);
      return;
    }
    const shadowRec = rawShadow as Record<string, unknown>;
    const shadowTypeRaw = typeof shadowRec.type === 'string' ? shadowRec.type.toLowerCase().trim() : '';
    if (!SHADOW_OUTLINE_TYPES.includes(shadowTypeRaw as ShadowOutlineType)) {
      errors.push(`${label} (${id}): invalid shadowOrOutline.type "${String(shadowRec.type)}"`);
      return;
    }
    const shadowType = shadowTypeRaw as ShadowOutlineType;
    const shadowColor =
      shadowType === 'none'
        ? '#000000'
        : isValidHexColor(shadowRec.color)
          ? normalizeHexColor(shadowRec.color)
          : '#000000';
    const shadowDesc =
      typeof shadowRec.description === 'string' && shadowRec.description.trim().length > 0
        ? shadowRec.description.trim()
        : shadowType === 'none'
          ? 'None'
          : `${shadowType} (${shadowColor})`;

    const rawEstimatedSize = Number(rec.estimatedFontSizePx);
    const defaultSizePx = Math.max(
      10,
      Math.round(bbox.height / Math.max(1, text.split(/\r?\n/).filter((l) => l.trim()).length) * 0.82)
    );
    const estimatedFontSizePx =
      Number.isFinite(rawEstimatedSize) && rawEstimatedSize >= 8 && rawEstimatedSize <= 300
        ? Math.round(rawEstimatedSize)
        : defaultSizePx;

    const fontFamilyGuess =
      typeof rec.fontFamilyGuess === 'string' && rec.fontFamilyGuess.trim().length > 0
        ? rec.fontFamilyGuess.trim().slice(0, 64)
        : 'Sans-serif (Inter / Helvetica)';

    const cardGroupId =
      typeof rec.cardGroupId === 'string' && rec.cardGroupId.trim().length > 0
        ? rec.cardGroupId.trim().slice(0, 48)
        : undefined;

    const rawStyleRole =
      typeof rec.styleRole === 'string' ? rec.styleRole.toLowerCase().trim() : '';
    const styleRole = STYLE_ROLES.includes(rawStyleRole as StyleRole)
      ? (rawStyleRole as StyleRole)
      : role === 'headline'
        ? 'title'
        : role === 'cta'
          ? 'cta'
          : role === 'logo'
            ? 'logo'
            : /^\s*[$€£¥₹+\-]?\d[\d.,/%\s]*(?:[a-zA-Z]{0,3})?\s*$/.test(text)
              ? 'value'
              : 'body';

    const originalStyle: OriginalBlockStyle = {
      fontSizePx: estimatedFontSizePx,
      weight,
      color,
      fontFamilyGuess,
      ...(cardGroupId ? { cardGroupId } : {}),
      styleRole,
    };

    seenIds.add(id);
    validBlocks.push({
      id,
      text,
      bbox,
      role,
      color,
      weight,
      alignment,
      shadowOrOutline: {
        type: shadowType,
        color: shadowColor,
        description: shadowDesc,
      },
      originalStyle,
      translate: shouldTranslateBlock(role, text, brandNames),
      source: 'detected',
    });
  });

  return {
    valid: errors.length === 0,
    blocks: validBlocks,
    errors,
    warnings,
    rawBlockCount: rawBlocks.length,
    validBlockCount: validBlocks.length,
  };
}
