import React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Lock,
  Play,
  RefreshCw,
} from 'lucide-react';
import type { LanguageOption, TextBlock } from '../shared/bannerSchema.ts';
import {
  checkSpanishAccents,
  type TranslateResponse,
  type TranslationVariants,
  type TranslationVersionKey,
  validateTargetScriptPurity,
} from '../shared/localizationSchema.ts';

interface Stage3TranslatePanelProps {
  translationResult: TranslateResponse;
  blocks: TextBlock[];
  langOption: LanguageOption;
  brandFontName?: string | null;
  isTranslating: boolean;
  translateError: string | null;
  isRunningPipeline: boolean;
  pipelineError: string | null;
  onUpdateVariant: (
    blockId: string,
    variant: TranslationVersionKey,
    value: string
  ) => void;
  onApplySpellingFixes?: (
    blockId: string,
    corrected: Partial<Record<TranslationVersionKey, string>>
  ) => void;
  onRetranslate: () => void;
  onBackToReview: () => void;
  onRunStages4ToQa: () => void;
}

export const Stage3TranslatePanel: React.FC<Stage3TranslatePanelProps> = ({
  translationResult,
  blocks,
  langOption,
  brandFontName = null,
  isTranslating,
  translateError,
  isRunningPipeline,
  pipelineError,
  onUpdateVariant,
  onApplySpellingFixes,
  onRetranslate,
  onBackToReview,
  onRunStages4ToQa,
}) => {
  const blockById = new Map(blocks.map((b) => [b.id, b]));
  const translatableCount = translationResult.translations.filter(
    (t) => t.translate
  ).length;
  const lockedCount = translationResult.translations.length - translatableCount;

  return (
    <div className="flex-1 overflow-y-auto automark-hero-bg">
      <div className="max-w-[1160px] mx-auto px-6 py-8 space-y-6">
        {/* Stage 3 Header & Summary */}
        <div className="automark-panel rounded-2xl p-6 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4 shadow-2xl shadow-black/40">
          <div className="space-y-1.5 min-w-0">
            <h1 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
              Stage 3: Translation Variants
            </h1>
            <p className="text-sm text-[#B5ACD0]">
              Target:{' '}
              <span className="font-semibold text-white">
                {langOption.name} ({langOption.nativeName})
              </span>{' '}
              <span aria-hidden="true">·</span> Script: {langOption.script} (
              {langOption.dir.toUpperCase()}) <span aria-hidden="true">·</span>{' '}
              Model:{' '}
              <span className="font-mono text-xs text-[#EDE9FE] whitespace-nowrap">
                {translationResult.model}
              </span>
            </p>
            <p className="text-xs text-[#A9A0C4] font-mono tabular-nums">
              {translatableCount} translatable blocks · {lockedCount} locked logo/brand ·{' '}
              Protected brands:{' '}
              {translationResult.brandNames.length > 0
                ? translationResult.brandNames.join(', ')
                : 'None specified'}
              {translationResult.verifierModel ? (
                <>
                  {' '}· Audit:{' '}
                  <span className="whitespace-nowrap">
                    {translationResult.verifierModel}
                  </span>
                </>
              ) : null}
              {brandFontName ? ` · Brand font: ${brandFontName}` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onBackToReview}
              disabled={isRunningPipeline}
              className="px-3.5 py-2 text-xs font-semibold text-[#EDE9FE] bg-[#161130] border border-violet-300/20 rounded-full hover:bg-[#211A44] transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Back to Box Review</span>
            </button>

            <button
              type="button"
              onClick={onRetranslate}
              disabled={isTranslating || isRunningPipeline}
              className="px-3.5 py-2 text-xs font-semibold text-[#EDE9FE] bg-[#161130] border border-violet-300/20 rounded-full hover:bg-[#211A44] transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isTranslating ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Re-translate</span>
            </button>

            <button
              type="button"
              onClick={onRunStages4ToQa}
              disabled={isRunningPipeline || isTranslating}
              className="automark-cta px-5 py-2 text-xs font-semibold text-white rounded-full transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#988BFA]"
            >
              {isRunningPipeline ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Running Erase, Render, Fit &amp; QA...</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4" aria-hidden="true" />
                  <span>Run Erase, Render, Fit &amp; QA (Stages 4–6)</span>
                </>
              )}
            </button>
          </div>
        </div>

        {(translateError || pipelineError) && (
          <div
            role="alert"
            className="p-4 bg-rose-500/10 border border-rose-400/30 rounded-xl text-sm text-rose-100 flex items-start gap-3"
          >
            <AlertCircle
              className="w-5 h-5 text-rose-300 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div>
              <p className="font-semibold">Pipeline Action Failed</p>
              <p className="text-rose-200 mt-0.5">{pipelineError || translateError}</p>
            </div>
          </div>
        )}

        {/* Per-block Translation Table / Cards */}
        <div className="space-y-4">
          {translationResult.translations.map((item: TranslationVariants) => {
            const block = blockById.get(item.id);

            if (!item.translate) {
              return (
                <div
                  key={item.id}
                  data-testid={`translate-block-${item.id}`}
                  className="bg-[#0A0718]/90 border border-violet-300/12 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs font-mono text-[#A9A0C4]">
                      <Lock className="w-3.5 h-3.5 text-[#A599FF]" aria-hidden="true" />
                      <span className="font-semibold text-[#EDE9FE]">{item.id}</span>
                      <span aria-hidden="true">·</span>
                      <span>{block?.role ?? 'logo'}</span>
                      <span aria-hidden="true">·</span>
                      <span>Never translated</span>
                    </div>
                    <p className="text-base font-semibold text-white">
                      {item.originalText}
                    </p>
                  </div>
                  <p className="text-xs text-[#A9A0C4] shrink-0">
                    Original pixels preserved untouched in localized PNG
                  </p>
                </div>
              );
            }

            return (
              <div
                key={item.id}
                data-testid={`translate-block-${item.id}`}
                className="automark-panel rounded-2xl p-5 space-y-4 shadow-xl shadow-black/30"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-violet-300/12">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs font-mono text-[#A9A0C4]">
                      <span className="font-semibold text-white">{item.id}</span>
                      <span aria-hidden="true">·</span>
                      <span>{block?.role ?? 'text'}</span>
                      {block && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {block.bbox.width}×{block.bbox.height} px
                          </span>
                        </>
                      )}
                    </div>
                    <p className="text-sm text-[#C8C0DE]">
                      <span className="text-[#9C93B8]">Source:</span>{' '}
                      <span className="font-medium text-white">
                        {item.originalText}
                      </span>
                    </p>
                  </div>

                  {item.preservedTokens.length > 0 && (
                    <div className="text-xs text-[#A9A0C4] font-mono">
                      Protected tokens: {item.preservedTokens.join(' · ')}
                    </div>
                  )}
                </div>

                {(() => {
                  const scriptWarnings = (['full', 'short', 'shortest'] as const)
                    .map((key) => {
                      const res = validateTargetScriptPurity(
                        item[key],
                        langOption.code,
                        item.preservedTokens
                      );
                      return res.valid || !res.reason ? null : `${key}: ${res.reason}`;
                    })
                    .filter((msg): msg is string => Boolean(msg));
                  const allWarnings = [...item.tokenWarnings, ...scriptWarnings];
                  if (allWarnings.length === 0) return null;
                  return (
                    <div className="p-3 bg-amber-500/10 border border-amber-400/30 rounded-lg text-xs text-amber-200 flex items-start gap-2">
                      <AlertTriangle
                        className="w-4 h-4 text-amber-300 shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <div className="space-y-0.5">
                        {allWarnings.map((warn, idx) => (
                          <p key={idx}>{warn}</p>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {(
                    [
                      ['full', 'Full (Stage 6 tries 1st)'],
                      ['short', 'Short (Fallback 2nd)'],
                      ['shortest', 'Shortest (Fallback 3rd)'],
                    ] as const
                  ).map(([variantKey, label]) => (
                    <div key={variantKey}>
                      <label
                        htmlFor={`tr-${item.id}-${variantKey}`}
                        className="block text-xs font-semibold text-[#C8C0DE] mb-1.5"
                      >
                        {label}
                      </label>
                      <textarea
                        id={`tr-${item.id}-${variantKey}`}
                        rows={2}
                        lang={langOption.code}
                        data-lang={langOption.code}
                        dir={langOption.dir}
                        value={item[variantKey]}
                        onChange={(e) =>
                          onUpdateVariant(item.id, variantKey, e.target.value)
                        }
                        className="w-full px-3 py-2 text-sm text-[#EDE9FE] bg-[#120E28] border border-violet-300/20 rounded-lg focus:outline-2 focus:outline-[#988BFA]"
                      />
                    </div>
                  ))}
                </div>

                {/* Second Gemini Audit: Accents/Spelling & Phrase Completeness */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-3 border-t border-violet-300/12 text-xs">
                  {/* Accents & Spelling */}
                  {(() => {
                    const localEsIssues =
                      langOption.code === 'es'
                        ? (['full', 'short', 'shortest'] as const)
                            .map((k) => {
                              const det = checkSpanishAccents(item[k], item.preservedTokens);
                              return det.valid || !det.reason ? null : `${k}: ${det.reason}`;
                            })
                            .filter((x): x is string => Boolean(x))
                        : [];
                    const sp = item.spellingCheck;
                    const verifierUnavailable = Boolean(
                      sp?.verifierModel?.startsWith('unavailable')
                    );
                    const passed =
                      localEsIssues.length === 0 && (!sp || sp.passed);
                    const cardTone =
                      !passed
                        ? 'bg-amber-500/10 border-amber-400/30 text-amber-100'
                        : verifierUnavailable
                          ? 'bg-[#120E28] border-violet-300/15 text-[#EDE9FE]'
                          : 'bg-emerald-500/10 border-emerald-400/30 text-emerald-100';
                    return (
                      <div className={`p-3 rounded-lg border ${cardTone}`}>
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="font-semibold flex items-center gap-1.5">
                            {passed && !verifierUnavailable ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300" aria-hidden="true" />
                            ) : (
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
                            )}
                            <span>Accents &amp; Spelling Check</span>
                          </span>
                          {sp?.correctedVariants && onApplySpellingFixes && !passed && (
                            <button
                              type="button"
                              onClick={() => onApplySpellingFixes(item.id, sp.correctedVariants!)}
                              className="text-[11px] font-semibold text-[#A599FF] hover:text-[#C4BAFF] hover:underline whitespace-nowrap"
                            >
                              Apply Fix
                            </button>
                          )}
                        </div>
                        {passed && verifierUnavailable ? (
                          <p className="text-[11px] text-[#C8C0DE]">
                            Local diacritic check passed — second Gemini spelling verifier was unavailable (QA will stay Needs Review).
                          </p>
                        ) : passed ? (
                          <p className="text-[11px] text-emerald-200">
                            Verified{sp?.verifierModel ? ` via ${sp.verifierModel}` : ''} — diacritics and spelling look clean.
                          </p>
                        ) : (
                          <ul className="space-y-0.5 text-[11px] text-amber-200">
                            {localEsIssues.map((msg, idx) => (
                              <li key={`es-${idx}`}>{msg}</li>
                            ))}
                            {sp?.issues.map((iss, idx) => (
                              <li key={`sp-${idx}`}>
                                {iss.variant}: &ldquo;{iss.found}&rdquo; → &ldquo;{iss.suggested}&rdquo; ({iss.explanation})
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    );
                  })()}

                  {/* Phrase Completeness */}
                  <div className="p-3 rounded-lg border border-violet-300/15 bg-[#120E28]">
                    <p className="font-semibold text-[#EDE9FE] mb-1.5">
                      Source Phrase Completeness
                    </p>
                    {!item.completeness || item.completeness.phrases.length === 0 ? (
                      <p className="text-[11px] text-[#A9A0C4]">
                        Completeness breakdown unavailable for this block.
                      </p>
                    ) : (
                      <ul className="space-y-1">
                        {item.completeness.phrases.map((ph, idx) => (
                          <li
                            key={idx}
                            className="flex items-start justify-between gap-2 text-[11px]"
                          >
                            <span className="text-[#E6E1F2] font-medium">
                              &ldquo;{ph.sourcePhrase}&rdquo;
                            </span>
                            <span className="font-mono text-[10px] shrink-0 text-[#A9A0C4]">
                              <span className={ph.matchedInFull ? 'text-emerald-300 font-semibold' : 'text-rose-300 font-semibold'}>
                                F:{ph.matchedInFull ? '✓' : '✗'}
                              </span>{' '}
                              <span className={ph.matchedInShort ? 'text-emerald-300 font-semibold' : 'text-amber-300'}>
                                S:{ph.matchedInShort ? '✓' : '✗'}
                              </span>{' '}
                              <span className={ph.matchedInShortest ? 'text-emerald-300 font-semibold' : 'text-[#A9A0C4]'}>
                                XS:{ph.matchedInShortest ? '✓' : '✗'}
                              </span>
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
