import React, { useCallback, useMemo, useState } from 'react';
import { MousePointer2, RotateCcw, SquareDashedMousePointer } from 'lucide-react';
import { TopBar, type WorkspaceView } from './components/TopBar.tsx';
import {
  UploadSetupPanel,
  type BrandFontAsset,
  type UploadedBanner,
} from './components/UploadSetupPanel.tsx';
import {
  BoxOverlayCanvas,
  type OverlayToolMode,
} from './components/BoxOverlayCanvas.tsx';
import { BlockInspector } from './components/BlockInspector.tsx';
import { Stage3TranslatePanel } from './components/Stage3TranslatePanel.tsx';
import { Stage4ToQaPanel } from './components/Stage4ToQaPanel.tsx';
import {
  SUPPORTED_LANGUAGES,
  type AnalyzeResponse,
  type BoundingBox,
  type LanguageOption,
  type TextBlock,
  shouldTranslateBlock,
} from './shared/bannerSchema.ts';
import {
  findMissingProtectedTokens,
  type BlockEraseInfo,
  type TranslateResponse,
  type TranslationVersionKey,
} from './shared/localizationSchema.ts';
import { eraseTextBlocks, type PixelBuffer } from './lib/eraseStage.ts';
import { refineDetectedBoxesFromPixels } from './lib/boxRefine.ts';
import {
  createCanvasTextMeasurer,
  ensureNotoFontsLoaded,
} from './lib/renderStage.ts';
import {
  runStage5ToQaWithRetries,
  type PipelineQaExecutionResult,
} from './lib/qaEngine.ts';
import { createSampleBannerAsset } from './utils/sampleBanner.ts';

function nextBlockId(blocks: TextBlock[]): string {
  const existing = new Set(blocks.map((b) => b.id));
  let idx = blocks.length + 1;
  while (existing.has(`blk_${idx}`)) {
    idx += 1;
  }
  return `blk_${idx}`;
}

function resolveLanguageOption(languageName: string): LanguageOption {
  const trimmed = languageName.trim().toLowerCase();
  return (
    SUPPORTED_LANGUAGES.find(
      (opt) =>
        opt.name.toLowerCase() === trimmed || opt.code.toLowerCase() === trimmed
    ) ?? {
      code: 'es',
      name: languageName || 'Spanish',
      nativeName: languageName || 'Spanish',
      script: 'Latin',
      dir: 'ltr',
    }
  );
}

async function parseApiJsonResponse<T>(
  response: Response,
  fallbackContext: string
): Promise<T> {
  const raw = await response.text();
  if (!raw.trim()) {
    throw new Error(
      `${fallbackContext} (HTTP ${response.status}: empty server response).`
    );
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    const snippet = raw
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 140);
    throw new Error(
      snippet
        ? `${fallbackContext} (HTTP ${response.status}): ${snippet}`
        : `${fallbackContext} (HTTP ${response.status}).`
    );
  }
}

async function extractOriginalPixelBuffer(
  dataUrl: string,
  width: number,
  height: number
): Promise<PixelBuffer> {
  const img = new Image();
  img.decoding = 'async';
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Failed to decode banner image pixels.'));
    img.src = dataUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Could not acquire 2D canvas context for pixel extraction.');
  }
  ctx.drawImage(img, 0, 0, width, height);
  const imgData = ctx.getImageData(0, 0, width, height);
  return {
    width,
    height,
    data: new Uint8ClampedArray(imgData.data),
  };
}

export default function App() {
  const [banner, setBanner] = useState<UploadedBanner | null>(null);
  const [targetLanguage, setTargetLanguage] = useState<string>('Spanish');
  const [brandNames, setBrandNames] = useState<string[]>([]);
  const [brandFont, setBrandFont] = useState<BrandFontAsset | null>(null);
  const [activeView, setActiveView] = useState<WorkspaceView>('setup');

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [analysisResult, setAnalysisResult] = useState<AnalyzeResponse | null>(null);

  const [blocks, setBlocks] = useState<TextBlock[]>([]);
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [toolMode, setToolMode] = useState<OverlayToolMode>('select');
  const [zoomPercent, setZoomPercent] = useState<number>(0);
  const [isApproved, setIsApproved] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<'boxes' | 'stage1'>('boxes');

  const [isTranslating, setIsTranslating] = useState(false);
  const [translateError, setTranslateError] = useState<string | null>(null);
  const [translationResult, setTranslationResult] =
    useState<TranslateResponse | null>(null);

  const [isRunningPipeline, setIsRunningPipeline] = useState(false);
  const [pipelineError, setPipelineError] = useState<string | null>(null);
  const [pipelineResult, setPipelineResult] = useState<{
    eraseInfos: BlockEraseInfo[];
    qaExecution: PipelineQaExecutionResult;
  } | null>(null);

  const clearDownstreamStages = useCallback(() => {
    setIsApproved(false);
    setTranslationResult(null);
    setTranslateError(null);
    setPipelineResult(null);
    setPipelineError(null);
  }, []);

  const handleLoadSample = useCallback(() => {
    const sample = createSampleBannerAsset();
    const base64Size = Math.round((sample.dataUrl.length * 3) / 4);
    setBanner({
      dataUrl: sample.dataUrl,
      fileName: sample.fileName,
      fileSizeBytes: base64Size,
      width: sample.width,
      height: sample.height,
      mimeType: 'image/png',
    });
    setBrandNames(sample.suggestedBrands);
    setAnalysisResult(null);
    setBlocks([]);
    setSelectedBlockId(null);
    setAnalyzeError(null);
    clearDownstreamStages();
    setActiveView('setup');
  }, [clearDownstreamStages]);

  const handleBannerSelected = useCallback(
    (nextBanner: UploadedBanner) => {
      setBanner(nextBanner);
      setAnalysisResult(null);
      setBlocks([]);
      setSelectedBlockId(null);
      setAnalyzeError(null);
      clearDownstreamStages();
    },
    [clearDownstreamStages]
  );

  const handleTargetLanguageChange = useCallback(
    (nextLanguage: string) => {
      setTargetLanguage(nextLanguage);
      if (
        (translationResult && translationResult.targetLanguage !== nextLanguage) ||
        pipelineResult
      ) {
        clearDownstreamStages();
      }
    },
    [translationResult, pipelineResult, clearDownstreamStages]
  );

  const handleBrandNamesChange = useCallback(
    (nextBrands: string[]) => {
      setBrandNames(nextBrands);
      setBlocks((prev) =>
        prev.map((block) => ({
          ...block,
          translate: shouldTranslateBlock(block.role, block.text, nextBrands),
        }))
      );
      if (translationResult || pipelineResult) {
        clearDownstreamStages();
      }
    },
    [translationResult, pipelineResult, clearDownstreamStages]
  );

  const handleBrandFontChange = useCallback((nextFont: BrandFontAsset | null) => {
    setBrandFont(nextFont);
    setPipelineResult(null);
    setPipelineError(null);
  }, []);

  const handleResetAll = useCallback(() => {
    setBanner(null);
    setBrandFont(null);
    setAnalysisResult(null);
    setBlocks([]);
    setSelectedBlockId(null);
    setAnalyzeError(null);
    clearDownstreamStages();
    setToolMode('select');
    setZoomPercent(0);
    setActiveView('setup');
  }, [clearDownstreamStages]);

  const handleAnalyze = useCallback(async () => {
    if (!banner) return;
    setIsAnalyzing(true);
    setAnalyzeError(null);

    try {
      const response = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageDataUrl: banner.dataUrl,
          imageWidth: banner.width,
          imageHeight: banner.height,
          targetLanguage,
          brandNames,
        }),
      });

      const data = await parseApiJsonResponse<AnalyzeResponse & { error?: string }>(
        response,
        'Banner analysis failed'
      );
      if (!response.ok) {
        throw new Error(data.error || `Server returned HTTP ${response.status}`);
      }

      const originalBuffer = await extractOriginalPixelBuffer(
        banner.dataUrl,
        banner.width,
        banner.height
      );
      const refinedBlocks = refineDetectedBoxesFromPixels(
        originalBuffer,
        data.blocks
      );

      setAnalysisResult({ ...data, blocks: refinedBlocks });
      setBlocks(refinedBlocks);
      setSelectedBlockId(refinedBlocks[0]?.id ?? null);
      clearDownstreamStages();
      setToolMode('select');
      setInspectorTab('boxes');
      setActiveView('review');
    } catch (err) {
      setAnalyzeError(
        err instanceof Error ? err.message : 'Unable to analyze banner.'
      );
    } finally {
      setIsAnalyzing(false);
    }
  }, [banner, targetLanguage, brandNames, clearDownstreamStages]);

  const handleUpdateBbox = useCallback(
    (id: string, bbox: BoundingBox) => {
      clearDownstreamStages();
      setBlocks((prev) =>
        prev.map((block) => (block.id === id ? { ...block, bbox } : block))
      );
    },
    [clearDownstreamStages]
  );

  const handleUpdateBlock = useCallback(
    (id: string, patch: Partial<TextBlock>) => {
      clearDownstreamStages();
      setBlocks((prev) =>
        prev.map((block) => {
          if (block.id !== id) return block;
          const merged: TextBlock = { ...block, ...patch };
          if (patch.role !== undefined || patch.text !== undefined) {
            const mustLock = !shouldTranslateBlock(
              merged.role,
              merged.text,
              brandNames
            );
            if (mustLock) {
              merged.translate = false;
            } else if (patch.role !== undefined && block.role === 'logo') {
              merged.translate = true;
            }
          }
          return merged;
        })
      );
    },
    [brandNames, clearDownstreamStages]
  );

  const handleDeleteBlock = useCallback(
    (id: string) => {
      clearDownstreamStages();
      setBlocks((prev) => {
        const next = prev.filter((b) => b.id !== id);
        if (selectedBlockId === id) {
          setSelectedBlockId(next[0]?.id ?? null);
        }
        return next;
      });
    },
    [selectedBlockId, clearDownstreamStages]
  );

  const handleCreateBox = useCallback(
    (bbox: BoundingBox) => {
      clearDownstreamStages();
      setBlocks((prev) => {
        const id = nextBlockId(prev);
        const created: TextBlock = {
          id,
          text: 'New Text Block',
          bbox,
          role: 'body',
          color: '#FFFFFF',
          weight: 'semibold',
          alignment: 'left',
          shadowOrOutline: {
            type: 'none',
            color: '#000000',
            description: 'None',
          },
          translate: true,
          source: 'manual',
        };
        setSelectedBlockId(id);
        setToolMode('select');
        return [...prev, created];
      });
    },
    [clearDownstreamStages]
  );

  const handleAddQuickBox = useCallback(() => {
    if (!banner) return;
    const width = Math.max(80, Math.round(banner.width * 0.24));
    const height = Math.max(36, Math.round(banner.height * 0.1));
    const x = Math.round((banner.width - width) / 2);
    const y = Math.round((banner.height - height) / 2);
    handleCreateBox({ x, y, width, height });
  }, [banner, handleCreateBox]);

  const handleResetToAiBoxes = useCallback(() => {
    if (!analysisResult) return;
    setBlocks(analysisResult.blocks);
    setSelectedBlockId(analysisResult.blocks[0]?.id ?? null);
    clearDownstreamStages();
  }, [analysisResult, clearDownstreamStages]);

  const handleRunTranslate = useCallback(async () => {
    if (!analysisResult || blocks.length === 0) return;
    setIsTranslating(true);
    setTranslateError(null);

    try {
      const response = await fetch('/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          blocks,
          targetLanguage: targetLanguage || analysisResult.targetLanguage,
          brandNames,
        }),
      });

      const data = await parseApiJsonResponse<TranslateResponse & { error?: string }>(
        response,
        'Translation failed'
      );
      if (!response.ok) {
        throw new Error(data.error || `Translation failed (HTTP ${response.status}).`);
      }

      setIsApproved(true);
      setTranslationResult(data);
      setPipelineResult(null);
      setPipelineError(null);
      setActiveView('translate');
    } catch (err) {
      setTranslateError(
        err instanceof Error ? err.message : 'Unable to translate text blocks.'
      );
    } finally {
      setIsTranslating(false);
    }
  }, [analysisResult, blocks, targetLanguage, brandNames]);

  const handleUpdateVariant = useCallback(
    (blockId: string, variant: TranslationVersionKey, value: string) => {
      setPipelineResult(null);
      setTranslationResult((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          translations: prev.translations.map((item) => {
            if (item.id !== blockId) return item;
            const updated = { ...item, [variant]: value };
            const warnings: string[] = [];
            for (const key of ['full', 'short', 'shortest'] as const) {
              const missing = findMissingProtectedTokens(
                updated[key],
                updated.preservedTokens
              );
              if (missing.length > 0) {
                warnings.push(
                  `${key} missing protected token(s): ${missing.join(', ')}`
                );
              }
            }
            const nextSpellingCheck = item.spellingCheck
              ? (() => {
                  const remainingIssues = item.spellingCheck.issues.filter(
                    (issue) => issue.variant !== variant
                  );
                  return {
                    ...item.spellingCheck,
                    passed: remainingIssues.length === 0,
                    issues: remainingIssues,
                  };
                })()
              : undefined;
            return { ...updated, tokenWarnings: warnings, spellingCheck: nextSpellingCheck };
          }),
        };
      });
    },
    []
  );

  const handleApplySpellingFixes = useCallback(
    (
      blockId: string,
      corrected: Partial<Record<TranslationVersionKey, string>>
    ) => {
      setPipelineResult(null);
      setTranslationResult((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          translations: prev.translations.map((item) => {
            if (item.id !== blockId) return item;
            const nextFull = corrected.full ?? item.full;
            const nextShort = corrected.short ?? item.short;
            const nextShortest = corrected.shortest ?? item.shortest;
            const warnings: string[] = [];
            for (const [k, v] of [
              ['full', nextFull],
              ['short', nextShort],
              ['shortest', nextShortest],
            ] as const) {
              const missing = findMissingProtectedTokens(v, item.preservedTokens);
              if (missing.length > 0) {
                warnings.push(`${k} missing protected token(s): ${missing.join(', ')}`);
              }
            }
            return {
              ...item,
              full: nextFull,
              short: nextShort,
              shortest: nextShortest,
              tokenWarnings: warnings,
              spellingCheck: item.spellingCheck
                ? {
                    ...item.spellingCheck,
                    passed: true,
                    issues: [],
                  }
                : undefined,
            };
          }),
        };
      });
    },
    []
  );

  const handleRunStages4ToQa = useCallback(async () => {
    if (!banner || !translationResult) return;
    setIsRunningPipeline(true);
    setPipelineError(null);

    try {
      const langOption = resolveLanguageOption(translationResult.targetLanguage);
      const originalBuffer = await extractOriginalPixelBuffer(
        banner.dataUrl,
        banner.width,
        banner.height
      );

      const eraseRes = eraseTextBlocks(originalBuffer, blocks);
      const sampleChars = translationResult.translations
        .map((t) => `${t.full}${t.short}${t.shortest}`)
        .join('');
      const fontLoad = await ensureNotoFontsLoaded(
        langOption,
        sampleChars,
        brandFont?.familyName ?? null
      );
      const measurer = createCanvasTextMeasurer();

      const qaExecution = await runStage5ToQaWithRetries({
        originalBuffer,
        erasedBuffer: eraseRes.erasedBuffer,
        eraseMask: eraseRes.editMask,
        eraseInfos: eraseRes.blockInfos,
        blocks,
        translations: translationResult.translations,
        langOption,
        measurer,
        fontsReady: fontLoad.primaryReady,
        brandFontFamily: brandFont?.familyName ?? null,
        ocrFetcher: async (crops) => {
          const resp = await fetch('/api/ocr', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ crops }),
          });
          const payload = await parseApiJsonResponse<{
            results?: Array<{ id: string; recognizedText: string }>;
            error?: string;
          }>(resp, 'OCR verification failed');
          if (!resp.ok || !Array.isArray(payload.results)) {
            throw new Error(
              payload.error || `OCR verification failed (HTTP ${resp.status}).`
            );
          }
          return payload.results;
        },
      });

      setPipelineResult({
        eraseInfos: eraseRes.blockInfos,
        qaExecution,
      });
      setActiveView('qa');
    } catch (err) {
      setPipelineError(
        err instanceof Error
          ? err.message
          : 'Failed to run Erase, Render, Fit & QA pipeline.'
      );
    } finally {
      setIsRunningPipeline(false);
    }
  }, [banner, blocks, translationResult, brandFont]);

  const lockedCount = useMemo(
    () => blocks.filter((b) => !b.translate).length,
    [blocks]
  );

  const activeLangOption = useMemo(
    () =>
      resolveLanguageOption(
        translationResult?.targetLanguage ??
          analysisResult?.targetLanguage ??
          targetLanguage
      ),
    [translationResult, analysisResult, targetLanguage]
  );

  const inSplitWorkbench =
    (activeView === 'review' || activeView === 'qa') &&
    Boolean(banner) &&
    Boolean(analysisResult);

  return (
    <div
      id="top"
      className={`min-h-screen flex flex-col bg-[#03010E] text-[#E6E1F2] ${
        inSplitWorkbench ? 'lg:h-screen lg:overflow-hidden' : ''
      }`}
    >
      <TopBar
        activeView={activeView}
        hasAnalysis={Boolean(analysisResult)}
        hasTranslations={Boolean(translationResult)}
        hasPipelineResult={Boolean(pipelineResult)}
        isApproved={isApproved}
        onSelectView={setActiveView}
        onResetAll={handleResetAll}
        onLoadSample={handleLoadSample}
      />

      <main className="flex-1 flex flex-col min-h-0">
        {activeView === 'setup' || !banner || !analysisResult ? (
          <UploadSetupPanel
            banner={banner}
            targetLanguage={targetLanguage}
            brandNames={brandNames}
            brandFont={brandFont}
            isAnalyzing={isAnalyzing}
            analyzeError={analyzeError}
            hasAnalysis={Boolean(analysisResult)}
            onBannerSelected={handleBannerSelected}
            onLoadSample={handleLoadSample}
            onTargetLanguageChange={handleTargetLanguageChange}
            onBrandNamesChange={handleBrandNamesChange}
            onBrandFontChange={handleBrandFontChange}
            onAnalyze={() => void handleAnalyze()}
            onGoToReview={() => setActiveView('review')}
          />
        ) : activeView === 'translate' && translationResult ? (
          <Stage3TranslatePanel
            translationResult={translationResult}
            blocks={blocks}
            langOption={activeLangOption}
            brandFontName={brandFont?.fileName ?? null}
            isTranslating={isTranslating}
            translateError={translateError}
            isRunningPipeline={isRunningPipeline}
            pipelineError={pipelineError}
            onUpdateVariant={handleUpdateVariant}
            onApplySpellingFixes={handleApplySpellingFixes}
            onRetranslate={() => void handleRunTranslate()}
            onBackToReview={() => setActiveView('review')}
            onRunStages4ToQa={() => void handleRunStages4ToQa()}
          />
        ) : activeView === 'qa' && translationResult && pipelineResult ? (
          <Stage4ToQaPanel
            originalDataUrl={banner.dataUrl}
            originalFileName={banner.fileName}
            imageWidth={banner.width}
            imageHeight={banner.height}
            langOption={activeLangOption}
            blocks={blocks}
            eraseInfos={pipelineResult.eraseInfos}
            qaExecution={pipelineResult.qaExecution}
            isRunningPipeline={isRunningPipeline}
            pipelineError={pipelineError}
            onBackToTranslate={() => setActiveView('translate')}
            onRerunPipeline={() => void handleRunStages4ToQa()}
          />
        ) : (
          <div className="flex-1 flex flex-col min-h-0">
            {/* Stage 2 Workspace Toolbar */}
            <div className="bg-[#090617] border-b border-violet-300/12 px-6 py-2.5">
              <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#A9A0C4]">
                  <span className="font-semibold text-white">
                    Stage 2: Review Bounding Boxes
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>Target: {targetLanguage}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {blocks.length} boxes ({lockedCount} locked)
                  </span>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() =>
                      setInspectorTab((prev) =>
                        prev === 'stage1' ? 'boxes' : 'stage1'
                      )
                    }
                    className="text-[#D6D0E8] hover:text-white hover:underline font-medium"
                  >
                    Stage 1: {analysisResult.schemaValidation.valid ? 'Schema Valid' : 'Partial'} (
                    {analysisResult.model})
                  </button>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => setActiveView('setup')}
                    className="text-[#A599FF] hover:text-[#C4BAFF] hover:underline font-medium"
                  >
                    Edit Input Settings
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  {/* Tool Mode Switcher */}
                  <div
                    role="group"
                    aria-label="Canvas interaction tool"
                    className="flex items-center gap-1 p-1 bg-[#14102B] border border-violet-300/12 rounded-lg"
                  >
                    <button
                      type="button"
                      onClick={() => setToolMode('select')}
                      aria-pressed={toolMode === 'select'}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                        toolMode === 'select'
                          ? 'bg-[#6E5AE6] text-white shadow-sm'
                          : 'text-[#B5ACD0] hover:text-white'
                      }`}
                    >
                      <MousePointer2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Select / Move</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setToolMode('draw')}
                      aria-pressed={toolMode === 'draw'}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                        toolMode === 'draw'
                          ? 'bg-[#6E5AE6] text-white shadow-sm'
                          : 'text-[#B5ACD0] hover:text-white'
                      }`}
                    >
                      <SquareDashedMousePointer
                        className="w-3.5 h-3.5"
                        aria-hidden="true"
                      />
                      <span>Draw Box</span>
                    </button>
                  </div>

                  {/* Zoom Selector */}
                  <div
                    role="group"
                    aria-label="Artboard zoom"
                    className="flex items-center gap-1 p-1 bg-[#14102B] border border-violet-300/12 rounded-lg"
                  >
                    {[
                      { label: 'Fit', value: 0 },
                      { label: '100%', value: 100 },
                      { label: '125%', value: 125 },
                    ].map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setZoomPercent(opt.value)}
                        aria-pressed={zoomPercent === opt.value}
                        className={`px-2.5 py-1.5 text-xs font-mono font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                          zoomPercent === opt.value
                            ? 'bg-[#6E5AE6] text-white shadow-sm'
                            : 'text-[#B5ACD0] hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={handleResetToAiBoxes}
                    className="px-3 py-1.5 text-xs font-semibold text-[#EDE9FE] bg-[#161130] border border-violet-300/20 rounded-lg hover:bg-[#211A44] transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Reset Boxes</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Main Split Workbench */}
            <div className="flex-1 flex flex-col lg:flex-row min-h-0">
              <BoxOverlayCanvas
                imageDataUrl={banner.dataUrl}
                imageWidth={banner.width}
                imageHeight={banner.height}
                blocks={blocks}
                selectedBlockId={selectedBlockId}
                toolMode={toolMode}
                zoomPercent={zoomPercent}
                onSelectBlock={setSelectedBlockId}
                onUpdateBbox={handleUpdateBbox}
                onCreateBox={handleCreateBox}
                onDeleteBlock={handleDeleteBlock}
              />

              <BlockInspector
                blocks={blocks}
                selectedBlockId={selectedBlockId}
                imageWidth={banner.width}
                imageHeight={banner.height}
                brandNames={brandNames}
                analysisMeta={analysisResult}
                isApproved={isApproved}
                activeTab={inspectorTab}
                isTranslating={isTranslating}
                translateError={translateError}
                onTabChange={setInspectorTab}
                onSelectBlock={setSelectedBlockId}
                onUpdateBlock={handleUpdateBlock}
                onUpdateBbox={handleUpdateBbox}
                onDeleteBlock={handleDeleteBlock}
                onAddQuickBox={handleAddQuickBox}
                onApproveBoxes={() => void handleRunTranslate()}
              />
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
