# Banner Localizer

An AI-powered 6-stage marketing banner localization studio that detects text blocks with multimodal Gemini Vision, locks logos and brand tokens, generates multi-variant translations with a secondary LLM-as-a-judge audit, erases source glyphs inside letter-shaped masks, re-renders with custom brand fonts or Noto script fallbacks, and verifies output quality with automated pixel and OCR evaluations.

## Why This Project Stands Out (LLM & Evaluation Engineering)

- **Structured Multimodal Outputs**: Uses `@google/genai` with strict `responseMimeType: "application/json"` and typed `responseSchema` definitions across analysis, translation, verification, and OCR crop verification routes (`/api/analyze`, `/api/translate`, `/api/ocr`).
- **Context Engineering Across 6 Stages**: Preserves per-block bounding boxes, semantic roles (`headline`, `body`, `cta`, `logo`), visual style estimates (`fontSizePx`, `fontFamilyGuess`, `cardGroupId`, `styleRole`), target script/direction (`LTR` / `RTL`), and user-defined protected brand names end to end.
- **Multi-Variant Generation & LLM-as-a-Judge Auditing**: Generates `full`, `short`, and `shortest` localized variants to fit tight banner bounds, then runs a **second Gemini verification pass** (`gemini-3.5-flash-lite`) to audit spelling/diacritics and verify source phrase completeness (e.g. confirming phrases like `"at midnight"` are not dropped).
- **Resilient Model Routing**: Primary-to-fallback routing (`gemini-4-hydrogen` with low-thinking config → `gemini-3.5-flash-lite`) with transient error classification (including `Deadline expired` / timeouts), bounded retries, and honest `could_not_run` QA gating whenever a verifier call is unavailable.
- **Hybrid Deterministic + Vision Evaluations**:
  - Unicode script-purity validation (prevents mixed-language output such as unintended CJK/Latin leaks)
  - Deterministic Spanish diacritic and inverted punctuation checks (`á é í ó ú ü ñ ¿ ¡`)
  - Protected token preservation (brands, numbers, percentages)
  - Source phrase completeness tracking (`F / S / XS`)
  - Mask-isolation check (verifies `0 px` delta outside letter-shaped edit masks)
  - 5× contrast-boosted leftover edge scan after erasure on dark/glow backgrounds
  - WCAG 2.1 contrast check (`>= 3:1` large text, `>= 4.5:1` body text)
  - Card value/label hierarchy enforcement and OCR round-trip verification
  - **47 automated unit tests** via `node:test` (`tsx --test`)

## Architecture & Pipeline

1. **Upload & Analyze (Stage 1)** — Upload a PNG/JPG banner (or load the built-in sample), pick a target language (14 languages across Latin, CJK, Indic, and RTL scripts), add protected brand names, and optionally upload a brand font (`.ttf`, `.otf`, `.woff`, `.woff2`).
2. **Review Bounding Boxes (Stage 2)** — Drag, resize, draw, edit style metadata, or lock logo/brand boxes on the interactive artboard before translating.
3. **Translate & Audit (Stage 3)** — Edit `full` / `short` / `shortest` variants, review script-purity warnings, apply one-click LLM spelling fixes, and inspect per-phrase completeness.
4. **Masked Erasure (Stage 4)** — Builds letter-shaped edit masks with adaptive dilation on dark/glow surfaces, samples surrounding backgrounds, and flags leftover edges with a 5× contrast-boosted preview.
5. **Brand-Safe Rendering (Stage 5)** — Renders localized copy using an uploaded brand font or Noto script fallback while preserving original hierarchy and RTL/LTR direction.
6. **Fit & Automated QA (Stage 6)** — Selects the best-fitting variant within bounding boxes, runs all deterministic + OCR checks, and lets you download the verified localized PNG.

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons, HTML Canvas
- **Backend**: Node.js, Express, TypeScript (`server.ts` proxying all Gemini calls server-side)
- **AI SDK**: `@google/genai` (`gemini-4-hydrogen`, `gemini-3.5-flash-lite`)
- **Testing**: `node:test` executed with `tsx --test`

## Project Structure

```text
├── server.ts                          # Express server & /api/analyze, /api/translate, /api/ocr routes
├── src/
│   ├── server/
│   │   ├── geminiClient.ts            # Fallback routing, timeouts, transient retry classification
│   │   ├── geminiAnalyze.ts           # Stage 1 structured vision layout & style detection
│   │   ├── geminiTranslate.ts         # Stage 3 multi-variant translation + LLM verification pass
│   │   └── geminiOcr.ts               # Stage 6 crop-based OCR verification
│   ├── lib/
│   │   ├── eraseStage.ts              # Letter-shaped mask dilation & 5× leftover edge check
│   │   ├── renderStage.ts             # Canvas rendering with brand font & Noto fallback
│   │   ├── textFit.ts                 # Variant fitting, wrapping, RTL/CJK & card hierarchy rules
│   │   ├── boxRefine.ts               # Bounding box refinement utilities
│   │   └── qaEngine.ts                # Automated QA orchestration & retry history
│   ├── shared/
│   │   ├── bannerSchema.ts            # Text block types, roles, validation & brand locks
│   │   └── localizationSchema.ts      # Translation, script-purity, diacritics & completeness rules
│   └── components/                    # React UI for all 6 pipeline stages
```

## Getting Started Locally

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure environment variables**
   Copy `.env.example` to `.env` and set your Gemini API key:
   ```bash
   cp .env.example .env
   ```
   ```env
   GEMINI_API_KEY="your_gemini_api_key"
   ```

3. **Run the development server**
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000`.

4. **Run checks & unit tests**
   ```bash
   npm run lint
   npm run build
   npx tsx --test src/server/geminiClient.test.ts src/shared/bannerSchema.test.ts src/shared/localizationSchema.test.ts src/lib/eraseStage.test.ts src/lib/boxRefine.test.ts src/lib/textFit.test.ts src/lib/qaEngine.test.ts
   ```

## Security Notes

- `GEMINI_API_KEY` is read strictly on the server inside Express API routes and is never exposed to the browser bundle.
- `.env*` files (except `.env.example`) are excluded via `.gitignore`.
