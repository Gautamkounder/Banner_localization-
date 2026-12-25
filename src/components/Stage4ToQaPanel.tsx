import React, { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  Loader2,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import type { LanguageOption, TextBlock } from '../shared/bannerSchema.ts';
import type {
  BlockEraseInfo,
  QaCheckStatus,
} from '../shared/localizationSchema.ts';
import type { PipelineQaExecutionResult } from '../lib/qaEngine.ts';

type ArtboardViewMode = 'localized' | 'erased' | 'masks' | 'leftover' | 'compare';
type QaInspectorTab = 'qa' | 'stage4' | 'stage5_6';

interface Stage4ToQaPanelProps {
  originalDataUrl: string;
  originalFileName: string;
  imageWidth: number;
  imageHeight: number;
  langOption: LanguageOption;
  blocks: TextBlock[];
  eraseInfos: BlockEraseInfo[];
  qaExecution: PipelineQaExecutionResult;
  isRunningPipeline: boolean;
  pipelineError: string | null;
  onBackToTranslate: () => void;
  onRerunPipeline: () => void;
}

function StatusIcon({ status }: { status: QaCheckStatus }) {
  if (status === 'pass') {
    return (
      <CheckCircle2
        className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5"
        aria-hidden="true"
      />
    );
  }
  if (status === 'could_not_run') {
    return (
      <AlertTriangle
        className="w-4 h-4 text-amber-300 shrink-0 mt-0.5"
        aria-hidden="true"
      />
    );
  }
  return (
    <XCircle
      className="w-4 h-4 text-rose-300 shrink-0 mt-0.5"
      aria-hidden="true"
    />
  );
}

function statusLabelText(status: QaCheckStatus): string {
  if (status === 'pass') return 'Pass';
  if (status === 'could_not_run') return 'Could not run';
  return 'Fail';
}

export const Stage4ToQaPanel: React.FC<Stage4ToQaPanelProps> = ({
  originalDataUrl,
  originalFileName,
  imageWidth,
  imageHeight,
  langOption,
  blocks,
  eraseInfos,
  qaExecution,
  isRunningPipeline,
  pipelineError,
  onBackToTranslate,
  onRerunPipeline,
}) => {
  const [artboardMode, setArtboardMode] = useState<ArtboardViewMode>('localized');
  const [inspectorTab, setInspectorTab] = useState<QaInspectorTab>('qa');

  const { renderOutput, fittedPlans, qaReport } = qaExecution;
  const blockById = new Map(blocks.map((b) => [b.id, b]));

  const baseName = originalFileName.replace(/\.(png|jpe?g)$/i, '') || 'banner';
  const downloadFileName = `${baseName}-${langOption.code}.png`;

  return (
    <div className="flex-1 flex flex-col min-h-0">
      {/* Sub-toolbar */}
      <div className="bg-[#090617] border-b border-violet-300/12 px-6 py-2.5">
        <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#A9A0C4]">
            <span className="font-semibold text-white">
              Stages 4–6 &amp; Automated QA
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {langOption.name} ({langOption.script})
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {imageWidth} × {imageHeight} px
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              Outside-mask delta: {qaReport.changedPixelsOutsideMask} px
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3 max-w-full">
            <div
              role="group"
              aria-label="Canvas preview stage"
              className="flex flex-wrap items-center gap-1 p-1 bg-[#14102B] border border-violet-300/12 rounded-lg max-w-full"
            >
              {(
                [
                  ['localized', 'Localized PNG'],
                  ['erased', 'Erased'],
                  ['masks', 'Masks'],
                  ['leftover', 'Leftover Boost'],
                  ['compare', 'Side-by-Side'],
                ] as const
              ).map(([modeKey, label]) => (
                <button
                  key={modeKey}
                  type="button"
                  onClick={() => setArtboardMode(modeKey)}
                  aria-pressed={artboardMode === modeKey}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    artboardMode === modeKey
                      ? 'bg-[#6E5AE6] text-white shadow-sm'
                      : 'text-[#B5ACD0] hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <a
              href={renderOutput.localizedDataUrl}
              download={downloadFileName}
              data-testid="download-localized-png"
              className="automark-cta px-4 py-1.5 text-xs font-semibold text-white rounded-full transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#988BFA]"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Download PNG</span>
            </a>
          </div>
        </div>
      </div>

      {pipelineError && (
        <div
          role="alert"
          className="bg-rose-500/10 border-b border-rose-400/30 px-6 py-2.5 text-xs text-rose-100 flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 text-rose-300 shrink-0" aria-hidden="true" />
          <span>{pipelineError}</span>
        </div>
      )}

      {/* Split Workbench */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0">
        {/* Left/Center Artboard */}
        <section
          aria-label="Rendered output canvas"
          className="flex-1 min-w-0 min-h-[340px] studio-grid-bg p-6 flex items-center justify-center overflow-auto"
        >
          {artboardMode === 'compare' ? (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 w-full max-w-[1200px]">
              <figure className="automark-panel rounded-2xl p-3 shadow-2xl shadow-black/50 space-y-2">
                <figcaption className="text-xs font-semibold text-[#C8C0DE]">
                  Original Banner
                </figcaption>
                <img
                  src={originalDataUrl}
                  alt="Original input banner"
                  className="w-full h-auto rounded-lg border border-violet-300/20 block"
                />
              </figure>
              <figure className="automark-panel rounded-2xl p-3 shadow-2xl shadow-black/50 space-y-2">
                <figcaption className="text-xs font-semibold text-white">
                  Localized Output ({langOption.name})
                </figcaption>
                <img
                  src={renderOutput.localizedDataUrl}
                  alt={`Localized banner in ${langOption.name}`}
                  data-testid="localized-png-preview"
                  className="w-full h-auto rounded-lg border border-violet-300/20 block"
                />
              </figure>
            </div>
          ) : (
            <div className="automark-panel rounded-2xl p-3 shadow-2xl shadow-black/60 max-w-full max-h-full flex flex-col items-center">
              <img
                src={
                  artboardMode === 'erased'
                    ? renderOutput.erasedDataUrl
                    : artboardMode === 'masks'
                      ? renderOutput.maskPreviewDataUrl
                      : artboardMode === 'leftover'
                        ? renderOutput.contrastBoostedDataUrl
                        : renderOutput.localizedDataUrl
                }
                alt={
                  artboardMode === 'erased'
                    ? 'Stage 4 erased canvas'
                    : artboardMode === 'masks'
                      ? 'Stage 4 letter-shaped edit masks'
                      : artboardMode === 'leftover'
                        ? 'Stage 4 5x contrast-boosted leftover edge scan'
                        : `Localized banner in ${langOption.name}`
                }
                data-testid={
                  artboardMode === 'localized'
                    ? 'localized-png-preview'
                    : 'stage4-preview-image'
                }
                className="max-w-full max-h-[68vh] w-auto h-auto object-contain rounded-lg block"
              />
            </div>
          )}
        </section>

        {/* Right Inspector Sidebar */}
        <aside
          aria-label="Pipeline stage outputs and QA report"
          className="w-full lg:w-[440px] lg:h-full min-h-0 shrink-0 bg-[#0B081A] border-t lg:border-t-0 lg:border-l border-violet-300/15 flex flex-col"
        >
          {/* Overall QA Status Banner */}
          <div
            data-testid="qa-overall-status"
            data-status={qaReport.status}
            className={`px-5 py-4 border-b ${
              qaReport.status === 'passed'
                ? 'bg-emerald-500/12 border-emerald-400/25 text-emerald-100'
                : 'bg-amber-500/12 border-amber-400/25 text-amber-100'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                {qaReport.status === 'passed' ? (
                  <CheckCircle2
                    className="w-5 h-5 text-emerald-300 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                ) : (
                  <AlertTriangle
                    className="w-5 h-5 text-amber-300 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                )}
                <div>
                  <p className="font-display text-sm font-bold tracking-normal">
                    QA Status:{' '}
                    {qaReport.status === 'passed' ? 'PASSED' : 'NEEDS REVIEW'}
                  </p>
                  <p className="text-xs opacity-90 mt-0.5">
                    {qaReport.status === 'passed'
                      ? 'All blocks passed mask, overflow, glyph, contrast, and OCR checks.'
                      : 'At least one QA check failed or could not run.'}
                  </p>
                </div>
              </div>
              <span className="font-mono text-xs font-semibold tabular-nums shrink-0">
                {qaReport.passedBlocks}/{qaReport.totalBlocks}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 mt-3 pt-3 border-t border-white/10 text-[11px] font-mono tabular-nums">
              <div>
                <span className="block opacity-75">Outside Mask</span>
                <span className="font-semibold">
                  {qaReport.changedPixelsOutsideMask} px
                </span>
              </div>
              <div>
                <span className="block opacity-75">Overlaps</span>
                <span className="font-semibold">
                  {qaReport.overlappingPairs.length}
                </span>
              </div>
              <div>
                <span className="block opacity-75">OCR Engine</span>
                <span className="font-semibold">
                  {qaReport.ocrEngineAvailable ? 'Verified' : 'Unavailable'}
                </span>
              </div>
            </div>
          </div>

          {/* Inspector Tabs */}
          <div className="px-4 py-2 border-b border-violet-300/12 bg-[#090617]">
            <div
              role="tablist"
              aria-label="Pipeline stage outputs"
              className="grid grid-cols-3 gap-1 p-1 bg-[#14102B] border border-violet-300/12 rounded-lg"
            >
              {(
                [
                  ['qa', 'QA Report'],
                  ['stage4', '4: Erase'],
                  ['stage5_6', '5–6: Fit'],
                ] as const
              ).map(([tabKey, label]) => (
                <button
                  key={tabKey}
                  type="button"
                  role="tab"
                  aria-selected={inspectorTab === tabKey}
                  onClick={() => setInspectorTab(tabKey)}
                  className={`px-2 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    inspectorTab === tabKey
                      ? 'bg-[#6E5AE6] text-white shadow-sm'
                      : 'text-[#B5ACD0] hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Inspector Tab Content */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {inspectorTab === 'qa' &&
              qaReport.blockReports.map((rep) => (
                <div
                  key={rep.blockId}
                  data-testid={`qa-block-${rep.blockId}`}
                  className="border border-violet-300/15 rounded-xl p-3.5 space-y-2.5 bg-[#120E28]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-mono text-[#A9A0C4]">
                        {rep.blockId} · {rep.role} · {rep.chosenVersion} ·{' '}
                        {rep.fontSizePx}px ({rep.scalePct}%)
                      </p>
                      <p
                        dir={langOption.dir}
                        className="text-sm font-semibold text-white truncate mt-0.5"
                      >
                        {rep.intendedText}
                      </p>
                    </div>
                    <span
                      className={`text-[11px] font-semibold uppercase tracking-wide shrink-0 ${
                        rep.blockStatus === 'passed'
                          ? 'text-emerald-300'
                          : 'text-amber-300'
                      }`}
                    >
                      {rep.blockStatus === 'passed' ? 'Passed' : 'Needs Review'}
                    </span>
                  </div>

                  <ul className="space-y-1.5 pt-2 border-t border-violet-300/10 text-xs">
                    {(
                      [
                        ['Mask Isolation', rep.checks.maskIsolation],
                        ['Overflow / Overlap', rep.checks.noOverflowOrOverlap],
                        ['Noto Glyphs', rep.checks.noMissingGlyphs],
                        ['Contrast', rep.checks.contrast],
                        ['OCR Verification', rep.checks.ocrMatch],
                        ...(rep.checks.protectedTokens
                          ? ([['Protected Tokens', rep.checks.protectedTokens]] as const)
                          : []),
                        ...(rep.checks.scriptPurity
                          ? ([['Script Purity', rep.checks.scriptPurity]] as const)
                          : []),
                        ...(rep.checks.accentsAndSpelling
                          ? ([['Accents & Spelling', rep.checks.accentsAndSpelling]] as const)
                          : []),
                        ...(rep.checks.completeness
                          ? ([['Completeness', rep.checks.completeness]] as const)
                          : []),
                        ...(rep.checks.erasureLeftover
                          ? ([['Erasure Leftover', rep.checks.erasureLeftover]] as const)
                          : []),
                      ] as const
                    ).map(([checkName, detail]) => (
                      <li key={checkName} className="flex items-start gap-2">
                        <StatusIcon status={detail.status} />
                        <div className="min-w-0 flex-1">
                          <span className="font-semibold text-[#EDE9FE]">
                            {checkName}:
                          </span>{' '}
                          <span className="text-[#C8C0DE]">{detail.summary}</span>{' '}
                          <span className="font-mono text-[11px] text-[#9C93B8]">
                            [{statusLabelText(detail.status)}]
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>

                  {rep.retryHistory.length > 0 && (
                    <div className="pt-2 border-t border-violet-300/10 text-[11px] text-[#C8C0DE] space-y-1">
                      <p className="font-semibold text-[#EDE9FE]">
                        Targeted Retries ({rep.retriesUsed}/3):
                      </p>
                      {rep.retryHistory.map((log) => (
                        <p key={log.attempt}>
                          {log.appliedFix} —{' '}
                          <span className="font-semibold">
                            {log.resolved ? 'Resolved' : 'Still flagged'}
                          </span>
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              ))}

            {inspectorTab === 'stage4' && (
              <>
                {eraseInfos.length === 0 ? (
                  <p className="text-xs text-[#A9A0C4]">
                    No blocks required background erasure.
                  </p>
                ) : (
                  eraseInfos.map((info) => (
                    <div
                      key={info.blockId}
                      className="border border-violet-300/15 bg-[#120E28] rounded-xl p-3.5 space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between font-mono">
                        <span className="font-semibold text-white">
                          {info.blockId}
                        </span>
                        <span className="text-[#A9A0C4]">{info.backgroundType}</span>
                      </div>
                      <div className="grid grid-cols-2 gap-2 font-mono tabular-nums text-[#C8C0DE]">
                        <div>Method: {info.eraseMethod}</div>
                        <div>Mask: {info.maskCoveragePct}%</div>
                        <div>Masked px: {info.maskedPixelCount}</div>
                        <div>
                          Growth: {info.dilateRadiusPx ?? 4}px{info.isDarkOrGlow ? ' (dark/glow)' : ''}
                        </div>
                        <div className="flex items-center gap-1.5 col-span-2">
                          <span>Sample:</span>
                          <span
                            className="inline-block w-3 h-3 rounded border border-violet-300/30"
                            style={{ backgroundColor: info.sampledBgHex }}
                          />
                          <span>{info.sampledBgHex}</span>
                        </div>
                      </div>
                      {info.leftoverCheck && (
                        <p
                          className={`text-[11px] pt-1 border-t border-violet-300/10 ${
                            info.leftoverCheck.pass ? 'text-emerald-300' : 'text-rose-300 font-semibold'
                          }`}
                        >
                          {info.leftoverCheck.pass ? '✓ ' : '✗ '}
                          {info.leftoverCheck.summary}
                        </p>
                      )}
                      {info.gradientEndHex && (
                        <div className="font-mono text-[#C8C0DE] flex items-center gap-1.5">
                          <span>Gradient end:</span>
                          <span
                            className="inline-block w-3 h-3 rounded border border-violet-300/30"
                            style={{ backgroundColor: info.gradientEndHex }}
                          />
                          <span>{info.gradientEndHex}</span>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </>
            )}

            {inspectorTab === 'stage5_6' &&
              blocks.map((block) => {
                const plan = fittedPlans.get(block.id);
                const b = blockById.get(block.id);
                if (!plan || !b) return null;
                return (
                  <div
                    key={block.id}
                    className="border border-violet-300/15 bg-[#120E28] rounded-xl p-3.5 space-y-1.5 text-xs"
                  >
                    <div className="flex items-center justify-between font-mono">
                      <span className="font-semibold text-white">
                        {block.id} · {block.role}
                      </span>
                      <span className="text-[#A9A0C4]">
                        {plan.direction.toUpperCase()} · {plan.alignment}
                      </span>
                    </div>
                    <p className="text-[#C8C0DE] font-mono truncate">
                      Font: {plan.fontFamily} ({plan.fontWeight})
                      {plan.usedBrandFont ? ' [Brand]' : ''}
                    </p>
                    {plan.originalStyleSummary && (
                      <p className="text-[11px] text-[#A9A0C4] font-mono truncate">
                        Orig: {plan.originalStyleSummary}
                      </p>
                    )}
                    <p className="text-[#EDE9FE] font-mono tabular-nums">
                      Size: {plan.originalFontSizePx}px → {plan.fontSizePx}px (
                      {Math.round(plan.scaleRatio * 100)}% scale, min 80%) ·{' '}
                      {plan.lines.length} line(s) · overflow {plan.overflowPx}px
                    </p>
                  </div>
                );
              })}
          </div>

          {/* Footer Bar */}
          <div className="p-4 border-t border-violet-300/12 bg-[#090617] flex items-center gap-2">
            <button
              type="button"
              onClick={onBackToTranslate}
              disabled={isRunningPipeline}
              className="px-3 py-2 text-xs font-semibold text-[#EDE9FE] bg-[#161130] border border-violet-300/20 rounded-full hover:bg-[#211A44] transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Edit Copy</span>
            </button>
            <button
              type="button"
              onClick={onRerunPipeline}
              disabled={isRunningPipeline}
              className="automark-cta flex-1 px-4 py-2 text-xs font-semibold text-white rounded-full transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#988BFA]"
            >
              {isRunningPipeline ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  <span>Re-running...</span>
                </>
              ) : (
                <>
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Re-run Stages 4–6 &amp; QA</span>
                </>
              )}
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
};
