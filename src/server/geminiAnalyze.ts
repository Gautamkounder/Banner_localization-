import { Type } from '@google/genai';
import {
  type AnalyzeResponse,
  validateAnalysisResult,
} from '../shared/bannerSchema.ts';
import {
  AnalyzeServiceError,
  generateJsonWithGeminiFallback,
} from './geminiClient.ts';

export { AnalyzeServiceError };

export interface AnalyzeBannerInput {
  mimeType: 'image/png' | 'image/jpeg';
  base64Data: string;
  imageWidth: number;
  imageHeight: number;
  targetLanguage: string;
  brandNames: string[];
}

function buildResponseSchema() {
  return {
    type: Type.OBJECT,
    properties: {
      blocks: {
        type: Type.ARRAY,
        description: 'All detected text blocks in visual reading order.',
        items: {
          type: Type.OBJECT,
          properties: {
            id: {
              type: Type.STRING,
              description: 'Unique sequential block identifier: blk_1, blk_2, blk_3, etc.',
            },
            text: {
              type: Type.STRING,
              description: 'Exact visible text content inside this block.',
            },
            box_2d: {
              type: Type.ARRAY,
              description:
                'Tight bounding box around the text glyphs [ymin, xmin, ymax, xmax] normalized 0 to 1000.',
              items: { type: Type.INTEGER },
            },
            role: {
              type: Type.STRING,
              enum: ['headline', 'body', 'cta', 'logo'],
              description: 'Text role classification.',
            },
            color: {
              type: Type.STRING,
              description: 'Primary text hex color in #RRGGBB format.',
            },
            weight: {
              type: Type.STRING,
              enum: ['normal', 'medium', 'semibold', 'bold', 'extrabold'],
              description: 'Typographic font weight.',
            },
            alignment: {
              type: Type.STRING,
              enum: ['left', 'center', 'right'],
              description: 'Horizontal text alignment inside the box.',
            },
            shadowOrOutline: {
              type: Type.OBJECT,
              properties: {
                type: {
                  type: Type.STRING,
                  enum: ['none', 'shadow', 'outline', 'both'],
                  description: 'Shadow or outline effect type.',
                },
                color: {
                  type: Type.STRING,
                  description: 'Shadow or outline hex color (#RRGGBB). Use #000000 when none.',
                },
                description: {
                  type: Type.STRING,
                  description:
                    'Brief description such as "None" or "Subtle dark drop shadow".',
                },
              },
              required: ['type', 'color', 'description'],
            },
            estimatedFontSizePx: {
              type: Type.INTEGER,
              description:
                'Estimated original glyph height / font size in pixels inside the full-resolution banner image.',
            },
            fontFamilyGuess: {
              type: Type.STRING,
              description:
                'Best guess of the original font family or style (e.g., "Inter", "Montserrat", "Roboto", "Playfair Display", "Impact", "Bold Geometric Sans").',
            },
            cardGroupId: {
              type: Type.STRING,
              description:
                'Optional shared group id (e.g. "card_1", "card_2") when multiple blocks sit together inside the same card/stat/offer tile. Empty string if standalone.',
            },
            styleRole: {
              type: Type.STRING,
              enum: ['label', 'value', 'title', 'body', 'cta', 'logo'],
              description:
                'Use "value" for large numeric/metric/price/discount callouts inside cards, "label" for small caption labels paired with a value, "title" for main headlines, "body" for paragraphs, "cta" for button labels, "logo" for brand marks.',
            },
          },
          required: [
            'id',
            'text',
            'box_2d',
            'role',
            'color',
            'weight',
            'alignment',
            'shadowOrOutline',
            'estimatedFontSizePx',
            'fontFamilyGuess',
            'styleRole',
          ],
        },
      },
    },
    required: ['blocks'],
  };
}

export async function analyzeBannerWithGemini(
  input: AnalyzeBannerInput
): Promise<AnalyzeResponse> {
  const brandHint =
    input.brandNames.length > 0
      ? `Known brand names that should be treated as logos/brand marks when appearing as brand identity: ${input.brandNames.join(', ')}.`
      : 'Identify any brand wordmarks or logotypes as role "logo".';

  const systemInstruction = [
    'You are an expert visual layout and typography analyzer for marketing banner localization.',
    'Detect every distinct visible text block in the banner image, including logos/brand wordmarks, headlines, body/subhead copy, card labels, card numbers/values, and CTA button labels.',
    'Assign unique sequential IDs (blk_1, blk_2, blk_3, ...).',
    'Return tight bounding boxes around the text glyphs in normalized 0..1000 coordinates as [ymin, xmin, ymax, xmax], ensuring full ascenders, descenders (g, p, y), and first/last characters fit inside without clipping. For CTA buttons, box tightly around the label text inside the button, NOT the outer button background container.',
    'Classify each block role strictly as one of: "headline", "body", "cta", "logo".',
    'Estimate the primary fill hex color (#RRGGBB), typographic weight ("normal", "medium", "semibold", "bold", "extrabold"), horizontal alignment ("left", "center", "right"), and shadowOrOutline ("none", "shadow", "outline", "both").',
    'For EACH block, also estimate estimatedFontSizePx (actual font size in pixels at the given image resolution), fontFamilyGuess (best font match or style category), styleRole ("label", "value", "title", "body", "cta", "logo"), and cardGroupId when blocks belong together inside the same card/stat/metric box (so label vs. large number size contrast is preserved).',
    'Keep multiline text within a single logical paragraph or headline grouped as one block with newline characters if needed, rather than splitting every single word unless visually separate.',
    brandHint,
  ].join(' ');

  const prompt = `Analyze this ${input.imageWidth}x${input.imageHeight}px banner image for localization into ${input.targetLanguage}. Extract all visible text blocks with unique sequential ids, exact text, tight [ymin, xmin, ymax, xmax] box_2d (0-1000 scale), role, #RRGGBB color, weight, alignment, shadowOrOutline, estimatedFontSizePx, fontFamilyGuess, styleRole, and cardGroupId.`;

  const { model: usedModel, parsed } = await generateJsonWithGeminiFallback({
    systemInstruction,
    responseSchema: buildResponseSchema(),
    includeSecondFallbackRetry: true,
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: input.mimeType,
            data: input.base64Data,
          },
        },
        { text: prompt },
      ],
    },
  });

  const schemaValidation = validateAnalysisResult(
    parsed,
    input.imageWidth,
    input.imageHeight,
    input.brandNames
  );

  if (!schemaValidation.valid && schemaValidation.blocks.length === 0) {
    throw new AnalyzeServiceError(
      `Schema validation failed: ${schemaValidation.errors.join('; ')}`,
      422,
      { schemaValidation, rawModelOutput: parsed }
    );
  }

  return {
    imageWidth: input.imageWidth,
    imageHeight: input.imageHeight,
    targetLanguage: input.targetLanguage,
    brandNames: input.brandNames,
    model: usedModel,
    schemaValidation,
    blocks: schemaValidation.blocks,
    rawModelOutput: parsed,
  };
}
