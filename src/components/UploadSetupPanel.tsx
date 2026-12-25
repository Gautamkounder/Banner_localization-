import React, { useRef, useState } from 'react';
import { AlertCircle, ImagePlus, Loader2, Plus, Sparkles, Type as TypeIcon, X } from 'lucide-react';
import { SUPPORTED_LANGUAGES } from '../shared/bannerSchema.ts';

export interface UploadedBanner {
  dataUrl: string;
  fileName: string;
  fileSizeBytes: number;
  width: number;
  height: number;
  mimeType: 'image/png' | 'image/jpeg';
}

export interface BrandFontAsset {
  fileName: string;
  familyName: string;
  sizeBytes: number;
  format: string;
}

interface UploadSetupPanelProps {
  banner: UploadedBanner | null;
  targetLanguage: string;
  brandNames: string[];
  brandFont: BrandFontAsset | null;
  isAnalyzing: boolean;
  analyzeError: string | null;
  hasAnalysis: boolean;
  onBannerSelected: (banner: UploadedBanner) => void;
  onLoadSample: () => void;
  onTargetLanguageChange: (language: string) => void;
  onBrandNamesChange: (brands: string[]) => void;
  onBrandFontChange: (font: BrandFontAsset | null) => void;
  onAnalyze: () => void;
  onGoToReview: () => void;
}

function readImageDimensions(
  dataUrl: string
): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => {
      reject(new Error('Could not decode image dimensions.'));
    };
    img.src = dataUrl;
  });
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const UploadSetupPanel: React.FC<UploadSetupPanelProps> = ({
  banner,
  targetLanguage,
  brandNames,
  brandFont,
  isAnalyzing,
  analyzeError,
  hasAnalysis,
  onBannerSelected,
  onLoadSample,
  onTargetLanguageChange,
  onBrandNamesChange,
  onBrandFontChange,
  onAnalyze,
  onGoToReview,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const fontInputRef = useRef<HTMLInputElement | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [fontError, setFontError] = useState<string | null>(null);
  const [isLoadingFont, setIsLoadingFont] = useState(false);
  const [brandDraft, setBrandDraft] = useState('');

  const handleFile = async (file: File) => {
    setFileError(null);
    const isPng = file.type === 'image/png' || file.name.toLowerCase().endsWith('.png');
    const isJpg =
      file.type === 'image/jpeg' ||
      file.name.toLowerCase().endsWith('.jpg') ||
      file.name.toLowerCase().endsWith('.jpeg');

    if (!isPng && !isJpg) {
      setFileError('Please select a PNG or JPG image file.');
      return;
    }

    if (file.size > 15 * 1024 * 1024) {
      setFileError('File exceeds the 15 MB upload limit.');
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const rawResult = typeof reader.result === 'string' ? reader.result : '';
        if (!rawResult) {
          setFileError('Failed to read image file.');
          return;
        }
        const expectedMime: 'image/png' | 'image/jpeg' = isPng
          ? 'image/png'
          : 'image/jpeg';
        const markerIdx = rawResult.indexOf(';base64,');
        const normalizedDataUrl =
          markerIdx !== -1
            ? `data:${expectedMime};base64,${rawResult.slice(markerIdx + 8)}`
            : rawResult;

        const dims = await readImageDimensions(normalizedDataUrl);
        onBannerSelected({
          dataUrl: normalizedDataUrl,
          fileName: file.name,
          fileSizeBytes: file.size,
          width: dims.width,
          height: dims.height,
          mimeType: expectedMime,
        });
      } catch (err) {
        setFileError(
          err instanceof Error ? err.message : 'Unable to load image file.'
        );
      }
    };
    reader.onerror = () => {
      setFileError('Failed to read the selected file.');
    };
    reader.readAsDataURL(file);
  };

  const handleAddBrand = () => {
    const entries = brandDraft
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (entries.length === 0) return;

    const existingLower = new Set(brandNames.map((b) => b.toLowerCase()));
    const next = [...brandNames];
    for (const entry of entries) {
      if (!existingLower.has(entry.toLowerCase())) {
        next.push(entry);
        existingLower.add(entry.toLowerCase());
      }
    }
    onBrandNamesChange(next);
    setBrandDraft('');
  };

  const handleRemoveBrand = (brandToRemove: string) => {
    onBrandNamesChange(brandNames.filter((b) => b !== brandToRemove));
  };

  const handleFontFile = async (file: File) => {
    setFontError(null);
    const lower = file.name.toLowerCase();
    const ext = lower.endsWith('.woff2')
      ? 'woff2'
      : lower.endsWith('.woff')
        ? 'woff'
        : lower.endsWith('.otf')
          ? 'otf'
          : lower.endsWith('.ttf')
            ? 'ttf'
            : '';

    if (!ext) {
      setFontError('Please upload a .ttf, .otf, .woff, or .woff2 font file.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setFontError('Font file exceeds the 10 MB limit.');
      return;
    }

    setIsLoadingFont(true);
    try {
      const arrayBuffer = await file.arrayBuffer();
      const baseClean = file.name
        .replace(/\.(ttf|otf|woff2?)$/i, '')
        .replace(/[^a-zA-Z0-9 _-]/g, ' ')
        .trim() || 'BrandFont';
      const uniqueFamily = `BrandFont_${baseClean.replace(/\s+/g, '_')}`;

      // Remove any prior FontFace with the same family name before adding the new one
      for (const f of Array.from(document.fonts)) {
        if (f.family.replace(/^"|"$/g, '') === uniqueFamily) {
          document.fonts.delete(f);
        }
      }

      const face = new FontFace(uniqueFamily, arrayBuffer, {
        weight: '100 900',
        style: 'normal',
      });
      await face.load();
      document.fonts.add(face);
      await document.fonts.ready;

      onBrandFontChange({
        fileName: file.name,
        familyName: uniqueFamily,
        sizeBytes: file.size,
        format: ext.toUpperCase(),
      });
    } catch (err) {
      setFontError(
        err instanceof Error
          ? `Could not load font: ${err.message}`
          : 'Could not load font file.'
      );
    } finally {
      setIsLoadingFont(false);
    }
  };

  return (
    <div className="automark-hero-bg flex-1 flex flex-col">
      <section className="max-w-[1440px] w-full mx-auto px-6 pt-8 pb-12 sm:pt-10">
        <div className="max-w-3xl mx-auto text-center mb-8">
          <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-white leading-[1.12]">
            Localize Marketing Banners{' '}
            <span className="text-[#A599FF]">With Verified Precision</span>
          </h1>
          <p className="mt-4 text-sm sm:text-base text-[#B5ACD0] max-w-2xl mx-auto leading-relaxed">
            Upload a PNG or JPG marketing banner, choose the target language, and
            list any brand names that must stay untranslated.
          </p>

          {hasAnalysis && (
            <div className="mt-6">
              <button
                type="button"
                onClick={onGoToReview}
                className="px-5 py-2.5 text-sm font-semibold text-[#EDE9FE] bg-[#161130] border border-violet-300/25 rounded-full hover:bg-[#211A44] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#988BFA]"
              >
                Return to Box Review
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Left configuration column */}
          <div className="lg:col-span-5 xl:col-span-4 automark-panel rounded-2xl p-6 flex flex-col gap-6 shadow-2xl shadow-black/40">
            <div>
              <div className="flex items-center justify-between mb-2">
                <label
                  htmlFor="banner-file-input"
                  className="block text-sm font-semibold text-white"
                >
                  Source Banner (PNG or JPG)
                </label>
                <button
                  type="button"
                  onClick={onLoadSample}
                  className="text-xs font-medium text-[#A599FF] hover:text-[#C4BAFF] hover:underline whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#988BFA] rounded"
                >
                  Use sample banner
                </button>
              </div>

              <input
                ref={fileInputRef}
                id="banner-file-input"
                type="file"
                accept="image/png,image/jpeg,.png,.jpg,.jpeg"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleFile(file);
                  e.currentTarget.value = '';
                }}
              />

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingOver(true);
                }}
                onDragLeave={() => setIsDraggingOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDraggingOver(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) void handleFile(file);
                }}
                className={`border border-dashed rounded-xl p-5 transition-colors text-center ${
                  isDraggingOver
                    ? 'border-[#988BFA] bg-[#6E5AE6]/15'
                    : 'border-violet-300/25 bg-[#120E28]/70 hover:border-violet-300/45'
                }`}
              >
                <ImagePlus
                  className="w-6 h-6 text-[#A599FF] mx-auto mb-2"
                  aria-hidden="true"
                />
                {banner ? (
                  <div className="space-y-2">
                    <p className="text-sm font-medium text-white truncate px-2">
                      {banner.fileName}
                    </p>
                    <p className="text-xs text-[#A9A0C4] font-mono tabular-nums">
                      {banner.width} × {banner.height} px ·{' '}
                      {formatBytes(banner.fileSizeBytes)}
                    </p>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="mt-1 px-4 py-2 text-xs font-semibold text-[#EDE9FE] bg-[#1C163B] border border-violet-300/25 rounded-lg hover:bg-[#261F4D] transition-colors"
                    >
                      Replace Image
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <p className="text-sm text-[#D6D0E8]">
                      Drag a banner here or browse from disk
                    </p>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-4 py-2 text-xs font-semibold text-white bg-[#1C163B] border border-violet-300/25 rounded-lg hover:bg-[#261F4D] transition-colors"
                    >
                      Choose PNG or JPG
                    </button>
                  </div>
                )}
              </div>

              {fileError && (
                <p
                  role="alert"
                  className="mt-2 text-xs text-rose-300 flex items-center gap-1.5"
                >
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{fileError}</span>
                </p>
              )}
            </div>

            <div className="border-t border-violet-300/12 pt-5">
              <label
                htmlFor="target-language-select"
                className="block text-sm font-semibold text-white mb-2"
              >
                Target Language
              </label>
              <select
                id="target-language-select"
                value={targetLanguage}
                onChange={(e) => onTargetLanguageChange(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm text-[#EDE9FE] bg-[#120E28] border border-violet-300/20 rounded-lg focus:outline-2 focus:outline-[#988BFA]"
              >
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.name}>
                    {lang.name} ({lang.nativeName}) — {lang.script}
                    {lang.dir === 'rtl' ? ' · RTL' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="border-t border-violet-300/12 pt-5">
              <label
                htmlFor="brand-name-input"
                className="block text-sm font-semibold text-white mb-1"
              >
                Protected Brand Names{' '}
                <span className="font-normal text-[#9C93B8]">(Optional)</span>
              </label>
              <p className="text-xs text-[#A9A0C4] mb-2.5">
                Logos and listed brand names are locked and never translated.
              </p>
              <div className="flex items-center gap-2">
                <input
                  id="brand-name-input"
                  type="text"
                  value={brandDraft}
                  onChange={(e) => setBrandDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddBrand();
                    }
                  }}
                  placeholder="e.g. NORTHSTAR, AcmePay"
                  className="flex-1 min-w-0 px-3 py-2 text-sm text-[#EDE9FE] placeholder:text-[#787094] bg-[#120E28] border border-violet-300/20 rounded-lg focus:outline-2 focus:outline-[#988BFA]"
                />
                <button
                  type="button"
                  onClick={handleAddBrand}
                  aria-label="Add brand name"
                  className="px-3.5 py-2 text-sm font-semibold text-[#EDE9FE] bg-[#1C163B] border border-violet-300/25 rounded-lg hover:bg-[#261F4D] transition-colors flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Add</span>
                </button>
              </div>

              {brandNames.length > 0 && (
                <ul className="mt-3 flex flex-wrap gap-2" aria-label="Protected brand names">
                  {brandNames.map((brand) => (
                    <li
                      key={brand}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-[#EDE9FE] bg-[#1C163B] border border-violet-300/25 rounded-md"
                    >
                      <span>{brand}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveBrand(brand)}
                        aria-label={`Remove brand '${brand}'`}
                        className="text-[#A9A0C4] hover:text-white p-0.5 rounded"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="border-t border-violet-300/12 pt-5">
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor="brand-font-input"
                  className="block text-sm font-semibold text-white"
                >
                  Brand Font{' '}
                  <span className="font-normal text-[#9C93B8]">(Optional)</span>
                </label>
                {brandFont && (
                  <button
                    type="button"
                    onClick={() => onBrandFontChange(null)}
                    className="text-xs font-medium text-rose-300 hover:underline"
                  >
                    Remove
                  </button>
                )}
              </div>
              <p className="text-xs text-[#A9A0C4] mb-2.5">
                Upload a .ttf, .otf, .woff, or .woff2 font to use for all rendered text blocks (falls back to Noto only for missing script glyphs).
              </p>
              <input
                ref={fontInputRef}
                id="brand-font-input"
                type="file"
                accept=".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleFontFile(f);
                  e.currentTarget.value = '';
                }}
              />

              {brandFont ? (
                <div className="p-3 rounded-lg bg-[#120E28] border border-violet-300/20 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white truncate">
                      {brandFont.fileName}
                    </p>
                    <p
                      className="text-xs text-[#C8C0DE] truncate mt-0.5"
                      style={{ fontFamily: `"${brandFont.familyName}", sans-serif` }}
                    >
                      Active preview · AaBbCc 0123 ¡áéíóúñ!
                    </p>
                    <p className="text-[11px] font-mono text-[#9C93B8] mt-0.5">
                      {brandFont.format} · {formatBytes(brandFont.sizeBytes)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => fontInputRef.current?.click()}
                    className="px-2.5 py-1.5 text-xs font-semibold text-[#EDE9FE] bg-[#1C163B] border border-violet-300/25 rounded-md hover:bg-[#261F4D] whitespace-nowrap shrink-0"
                  >
                    Change
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={isLoadingFont}
                  onClick={() => fontInputRef.current?.click()}
                  className="w-full px-3.5 py-2.5 text-xs font-semibold text-[#EDE9FE] bg-[#120E28] border border-violet-300/20 rounded-lg hover:bg-[#1C163B] transition-colors flex items-center justify-center gap-2"
                >
                  {isLoadingFont ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#A599FF]" aria-hidden="true" />
                      <span>Loading font...</span>
                    </>
                  ) : (
                    <>
                      <TypeIcon className="w-3.5 h-3.5 text-[#A599FF]" aria-hidden="true" />
                      <span>Upload Brand Font (.ttf / .otf / .woff2)</span>
                    </>
                  )}
                </button>
              )}

              {fontError && (
                <p role="alert" className="mt-2 text-xs text-rose-300 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{fontError}</span>
                </p>
              )}
            </div>

            {analyzeError && (
              <div
                role="alert"
                className="p-3.5 rounded-lg bg-rose-500/10 border border-rose-400/30 text-xs text-rose-200 flex items-start gap-2"
              >
                <AlertCircle
                  className="w-4 h-4 text-rose-300 shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <div className="space-y-1">
                  <p className="font-semibold text-rose-100">Stage 1 Analysis Failed</p>
                  <p>{analyzeError}</p>
                </div>
              </div>
            )}

            <div className="mt-auto pt-2">
              <button
                type="button"
                disabled={!banner || isAnalyzing}
                onClick={onAnalyze}
                className={`w-full px-5 py-3 text-sm font-semibold rounded-full transition-colors flex items-center justify-center gap-2 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#988BFA] ${
                  !banner || isAnalyzing
                    ? 'bg-[#1D1836] text-[#7F769E] border border-violet-300/12 cursor-not-allowed'
                    : 'automark-cta text-white'
                }`}
              >
                {isAnalyzing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    <span>Analyzing Banner...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" aria-hidden="true" />
                    <span>Analyze Banner (Stage 1)</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Right artboard preview column */}
          <div className="lg:col-span-7 xl:col-span-8 automark-panel rounded-2xl flex flex-col overflow-hidden min-h-[420px] shadow-2xl shadow-black/40">
            <div className="px-5 py-3.5 border-b border-violet-300/12 flex items-center justify-between gap-4">
              <span className="text-sm font-semibold text-white">
                Artboard Preview
              </span>
              {banner ? (
                <span className="text-xs text-[#A9A0C4] font-mono tabular-nums">
                  {banner.width} × {banner.height} px ·{' '}
                  {banner.mimeType === 'image/png' ? 'PNG' : 'JPG'}
                </span>
              ) : (
                <span className="text-xs text-[#9C93B8]">No image loaded</span>
              )}
            </div>

            <div className="flex-1 studio-grid-bg p-6 flex items-center justify-center">
              {banner ? (
                <img
                  src={banner.dataUrl}
                  alt={`Uploaded banner preview: ${banner.fileName}`}
                  className="max-w-full max-h-[520px] w-auto h-auto object-contain rounded-lg shadow-2xl shadow-black/60 border border-violet-300/20 bg-[#0C091C]"
                />
              ) : (
                <div className="max-w-sm text-center space-y-4 py-12">
                  <p className="text-sm text-[#C8C0DE] leading-relaxed">
                    Upload a PNG or JPG banner on the left, or load the sample
                    marketing banner to inspect Stage 1 detection.
                  </p>
                  <button
                    type="button"
                    onClick={onLoadSample}
                    className="px-5 py-2.5 text-xs font-semibold text-white bg-[#1C163B] border border-violet-300/25 rounded-full hover:bg-[#261F4D] transition-colors"
                  >
                    Load Sample Banner
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Pipeline Overview Section */}
      <section
        aria-labelledby="pipeline-overview-heading"
        className="max-w-[1440px] w-full mx-auto px-6 py-16 border-t border-violet-300/10"
      >
        <div className="max-w-2xl mb-10">
          <h2
            id="pipeline-overview-heading"
            className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white"
          >
            How the 6-Stage Pipeline Works
          </h2>
          <p className="mt-2 text-sm text-[#A9A0C4] leading-relaxed">
            Every banner passes through explicit human checkpoints and automated checks before you download the final localized PNG.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[
            {
              step: '01. Detect & Analyze',
              desc: 'Extracts text blocks, bounding boxes, roles, colors, alignment, and font style estimates into a validated schema.',
            },
            {
              step: '02. Review Boxes',
              desc: 'Drag, resize, draw, or lock logo and brand-name boxes on the artboard before sending text to translation.',
            },
            {
              step: '03. Translate & Audit',
              desc: 'Generates full, short, and shortest variants, checks script purity and diacritics, and audits source phrase completeness.',
            },
            {
              step: '04. Masked Erasure',
              desc: 'Grows letter-shaped masks on dark or glow surfaces and runs a 5× contrast-boosted scan for leftover text edges.',
            },
            {
              step: '05. Brand-Safe Rendering',
              desc: 'Renders localized copy with your uploaded brand font or Noto script fallbacks while keeping card value/label hierarchy.',
            },
            {
              step: '06. Fit & Automated QA',
              desc: 'Picks the best-fitting variant within box bounds, checks contrast, overflow, mask isolation, and runs OCR verification.',
            },
          ].map((item) => (
            <div
              key={item.step}
              className="rounded-2xl bg-[#0C091C]/80 border border-violet-300/15 p-6 space-y-2"
            >
              <h3 className="font-display text-base font-semibold text-white">
                {item.step}
              </h3>
              <p className="text-sm text-[#A9A0C4] leading-relaxed">
                {item.desc}
              </p>
            </div>
          ))}
        </div>
      </section>

      <footer className="mt-auto border-t border-violet-300/10 bg-[#03010E] px-6 py-6">
        <div className="max-w-[1440px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#9C93B8]">
          <span className="font-display font-semibold text-[#D6D0E8]">
            Banner Localizer
          </span>
          <span>
            Six-stage marketing banner localization with mask isolation and automated QA.
          </span>
        </div>
      </footer>
    </div>
  );
};
