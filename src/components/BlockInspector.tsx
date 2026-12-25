import React, { useState } from 'react';
import { AlertCircle, Check, Loader2, Lock, Plus, Trash2 } from 'lucide-react';
import {
  type AnalyzeResponse,
  type BoundingBox,
  SHADOW_OUTLINE_TYPES,
  type ShadowOutlineType,
  TEXT_ALIGNMENTS,
  TEXT_ROLES,
  TEXT_WEIGHTS,
  type TextAlignment,
  type TextBlock,
  type TextRole,
  type TextWeight,
  clampBbox,
  isBrandMatch,
  normalizeHexColor,
} from '../shared/bannerSchema.ts';

interface BlockInspectorProps {
  blocks: TextBlock[];
  selectedBlockId: string | null;
  imageWidth: number;
  imageHeight: number;
  brandNames: string[];
  analysisMeta: AnalyzeResponse;
  isApproved: boolean;
  activeTab?: 'boxes' | 'stage1';
  isTranslating?: boolean;
  translateError?: string | null;
  onTabChange?: (tab: 'boxes' | 'stage1') => void;
  onSelectBlock: (id: string) => void;
  onUpdateBlock: (id: string, patch: Partial<TextBlock>) => void;
  onUpdateBbox: (id: string, bbox: BoundingBox) => void;
  onDeleteBlock: (id: string) => void;
  onAddQuickBox: () => void;
  onApproveBoxes: () => void;
}

const ROLE_SWATCH: Record<TextRole, string> = {
  headline: 'bg-blue-600',
  body: 'bg-teal-600',
  cta: 'bg-amber-600',
  logo: 'bg-slate-600',
};

export const BlockInspector: React.FC<BlockInspectorProps> = ({
  blocks,
  selectedBlockId,
  imageWidth,
  imageHeight,
  brandNames,
  analysisMeta,
  isApproved,
  activeTab: controlledTab,
  isTranslating = false,
  translateError = null,
  onTabChange,
  onSelectBlock,
  onUpdateBlock,
  onUpdateBbox,
  onDeleteBlock,
  onAddQuickBox,
  onApproveBoxes,
}) => {
  const [internalTab, setInternalTab] = useState<'boxes' | 'stage1'>('boxes');
  const activeTab = controlledTab ?? internalTab;
  const setActiveTab = (next: 'boxes' | 'stage1') => {
    setInternalTab(next);
    onTabChange?.(next);
  };

  const selectedBlock = blocks.find((b) => b.id === selectedBlockId) ?? null;
  const lockedByBrand = selectedBlock
    ? isBrandMatch(selectedBlock.text, brandNames)
    : false;
  const lockedByRole = selectedBlock?.role === 'logo';

  const handleCoordChange = (
    field: keyof BoundingBox,
    rawValue: string
  ) => {
    if (!selectedBlock) return;
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed)) return;
    const next = clampBbox(
      { ...selectedBlock.bbox, [field]: parsed },
      imageWidth,
      imageHeight,
      12
    );
    onUpdateBbox(selectedBlock.id, next);
  };

  return (
    <aside
      aria-label="Block inspector and Stage 1 results"
      className="w-full lg:w-[400px] lg:h-full min-h-0 shrink-0 bg-[#0B081A] border-t lg:border-t-0 lg:border-l border-violet-300/15 flex flex-col"
    >
      {/* Inspector Tab Switcher */}
      <div className="px-4 py-2.5 border-b border-violet-300/12 flex items-center justify-between gap-2 bg-[#090617]">
        <div
          role="tablist"
          aria-label="Inspector view"
          className="flex items-center gap-1 p-1 bg-[#14102B] border border-violet-300/12 rounded-lg"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'boxes'}
            onClick={() => setActiveTab('boxes')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'boxes'
                ? 'bg-[#6E5AE6] text-white shadow-sm'
                : 'text-[#B5ACD0] hover:text-white'
            }`}
          >
            Review Boxes ({blocks.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'stage1'}
            onClick={() => setActiveTab('stage1')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'stage1'
                ? 'bg-[#6E5AE6] text-white shadow-sm'
                : 'text-[#B5ACD0] hover:text-white'
            }`}
          >
            Stage 1 Result
          </button>
        </div>

        <button
          type="button"
          onClick={onAddQuickBox}
          className="px-2.5 py-1.5 text-xs font-semibold text-[#EDE9FE] bg-[#161130] border border-violet-300/20 rounded-md hover:bg-[#211A44] transition-colors flex items-center gap-1 whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5 text-[#A599FF]" aria-hidden="true" />
          <span>Add Box</span>
        </button>
      </div>

      {activeTab === 'boxes' ? (
        <div className="flex-1 flex flex-col min-h-0 overflow-y-auto">
          {/* Block list */}
          <div className="divide-y divide-violet-300/10 border-b border-violet-300/12 max-h-[190px] shrink-0 overflow-y-auto">
            {blocks.length === 0 ? (
              <div className="p-5 text-center space-y-2">
                <p className="text-sm text-[#A9A0C4]">
                  No text boxes on the banner.
                </p>
                <button
                  type="button"
                  onClick={onAddQuickBox}
                  className="px-3.5 py-1.5 text-xs font-semibold text-[#EDE9FE] bg-[#1C163B] border border-violet-300/25 rounded-md hover:bg-[#261F4D]"
                >
                  Add Text Box
                </button>
              </div>
            ) : (
              blocks.map((block) => {
                const isSelected = block.id === selectedBlockId;
                return (
                  <div
                    key={block.id}
                    className={`px-4 py-2.5 flex items-center justify-between gap-2 transition-colors ${
                      isSelected ? 'bg-[#6E5AE6]/18' : 'hover:bg-[#14102B]/70'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectBlock(block.id)}
                      className="flex-1 min-w-0 text-left flex items-start gap-2.5 focus-visible:outline-2 focus-visible:outline-[#988BFA] rounded"
                    >
                      <span
                        aria-hidden="true"
                        className={`w-2.5 h-2.5 rounded-xs mt-1 shrink-0 ${ROLE_SWATCH[block.role]}`}
                      />
                      <span className="min-w-0 flex-1 block">
                        <span className="block text-sm font-medium text-white truncate">
                          {block.text}
                        </span>
                        <span className="block text-xs text-[#A9A0C4] font-mono tabular-nums mt-0.5">
                          {block.id} · {block.role}
                          {!block.translate ? ' · no-translate' : ''} ·{' '}
                          {block.bbox.width}×{block.bbox.height}
                        </span>
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteBlock(block.id)}
                      aria-label={`Delete block '${block.text}'`}
                      className="p-1.5 text-[#9C93B8] hover:text-rose-300 rounded transition-colors shrink-0"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                );
              })
            )}
          </div>

          {/* Selected Block Property Editor */}
          {selectedBlock ? (
            <div className="p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-bold text-white">
                  Block Properties ·{' '}
                  <span className="font-mono text-[#A599FF]">
                    {selectedBlock.id}
                  </span>
                </h2>
                <button
                  type="button"
                  onClick={() => onDeleteBlock(selectedBlock.id)}
                  aria-label={`Delete selected block '${selectedBlock.text}'`}
                  className="text-xs font-medium text-rose-300 hover:underline flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Delete</span>
                </button>
              </div>

              <div>
                <label
                  htmlFor="inspector-text"
                  className="block text-xs font-semibold text-[#C8C0DE] mb-1"
                >
                  Detected Text
                </label>
                <textarea
                  id="inspector-text"
                  rows={2}
                  value={selectedBlock.text}
                  onChange={(e) =>
                    onUpdateBlock(selectedBlock.id, { text: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm text-[#EDE9FE] bg-[#120E28] border border-violet-300/20 rounded-lg focus:outline-2 focus:outline-[#988BFA]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="inspector-role"
                    className="block text-xs font-semibold text-[#C8C0DE] mb-1"
                  >
                    Role
                  </label>
                  <select
                    id="inspector-role"
                    value={selectedBlock.role}
                    onChange={(e) => {
                      const nextRole = e.target.value as TextRole;
                      onUpdateBlock(selectedBlock.id, { role: nextRole });
                    }}
                    className="w-full px-2.5 py-2 text-sm text-[#EDE9FE] bg-[#120E28] border border-violet-300/20 rounded-lg focus:outline-2 focus:outline-[#988BFA]"
                  >
                    {TEXT_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r === 'cta' ? 'CTA' : r.charAt(0).toUpperCase() + r.slice(1)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="inspector-weight"
                    className="block text-xs font-semibold text-[#C8C0DE] mb-1"
                  >
                    Weight
                  </label>
                  <select
                    id="inspector-weight"
                    value={selectedBlock.weight}
                    onChange={(e) =>
                      onUpdateBlock(selectedBlock.id, {
                        weight: e.target.value as TextWeight,
                      })
                    }
                    className="w-full px-2.5 py-2 text-sm text-[#EDE9FE] bg-[#120E28] border border-violet-300/20 rounded-lg focus:outline-2 focus:outline-[#988BFA]"
                  >
                    {TEXT_WEIGHTS.map((w) => (
                      <option key={w} value={w}>
                        {w.charAt(0).toUpperCase() + w.slice(1)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="inspector-color"
                    className="block text-xs font-semibold text-[#C8C0DE] mb-1"
                  >
                    Text Color
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      aria-label="Pick text color"
                      value={normalizeHexColor(selectedBlock.color)}
                      onChange={(e) =>
                        onUpdateBlock(selectedBlock.id, {
                          color: e.target.value.toUpperCase(),
                        })
                      }
                      className="w-9 h-9 p-0.5 bg-[#120E28] border border-violet-300/20 rounded cursor-pointer shrink-0"
                    />
                    <input
                      id="inspector-color"
                      type="text"
                      value={selectedBlock.color}
                      onChange={(e) =>
                        onUpdateBlock(selectedBlock.id, { color: e.target.value })
                      }
                      className="w-full min-w-0 px-2.5 py-2 text-xs font-mono text-[#EDE9FE] bg-[#120E28] border border-violet-300/20 rounded-lg focus:outline-2 focus:outline-[#988BFA]"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="inspector-alignment"
                    className="block text-xs font-semibold text-[#C8C0DE] mb-1"
                  >
                    Alignment
                  </label>
                  <select
                    id="inspector-alignment"
                    value={selectedBlock.alignment}
                    onChange={(e) =>
                      onUpdateBlock(selectedBlock.id, {
                        alignment: e.target.value as TextAlignment,
                      })
                    }
                    className="w-full px-2.5 py-2 text-sm text-[#EDE9FE] bg-[#120E28] border border-violet-300/20 rounded-lg focus:outline-2 focus:outline-[#988BFA]"
                  >
                    {TEXT_ALIGNMENTS.map((a) => (
                      <option key={a} value={a}>
                        {a.charAt(0).toUpperCase() + a.slice(1)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="inspector-shadow-type"
                    className="block text-xs font-semibold text-[#C8C0DE] mb-1"
                  >
                    Shadow / Outline
                  </label>
                  <select
                    id="inspector-shadow-type"
                    value={selectedBlock.shadowOrOutline.type}
                    onChange={(e) =>
                      onUpdateBlock(selectedBlock.id, {
                        shadowOrOutline: {
                          ...selectedBlock.shadowOrOutline,
                          type: e.target.value as ShadowOutlineType,
                        },
                      })
                    }
                    className="w-full px-2.5 py-2 text-sm text-[#EDE9FE] bg-[#120E28] border border-violet-300/20 rounded-lg focus:outline-2 focus:outline-[#988BFA]"
                  >
                    {SHADOW_OUTLINE_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t.charAt(0).toUpperCase() + t.slice(1)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="inspector-shadow-desc"
                    className="block text-xs font-semibold text-[#C8C0DE] mb-1"
                  >
                    Effect Note
                  </label>
                  <input
                    id="inspector-shadow-desc"
                    type="text"
                    value={selectedBlock.shadowOrOutline.description}
                    onChange={(e) =>
                      onUpdateBlock(selectedBlock.id, {
                        shadowOrOutline: {
                          ...selectedBlock.shadowOrOutline,
                          description: e.target.value,
                        },
                      })
                    }
                    className="w-full px-2.5 py-2 text-xs text-[#EDE9FE] bg-[#120E28] border border-violet-300/20 rounded-lg focus:outline-2 focus:outline-[#988BFA]"
                  />
                </div>
              </div>

              {/* Bounding box numeric coords */}
              <div>
                <span className="block text-xs font-semibold text-[#C8C0DE] mb-1.5">
                  Bounding Box (px)
                </span>
                <div className="grid grid-cols-4 gap-2">
                  {(
                    [
                      ['x', 'X'],
                      ['y', 'Y'],
                      ['width', 'W'],
                      ['height', 'H'],
                    ] as const
                  ).map(([field, label]) => (
                    <div key={field}>
                      <label
                        htmlFor={`bbox-input-${field}`}
                        className="block text-[11px] font-mono text-[#A9A0C4] mb-0.5"
                      >
                        {label}
                      </label>
                      <input
                        id={`bbox-input-${field}`}
                        type="number"
                        value={selectedBlock.bbox[field]}
                        onChange={(e) => handleCoordChange(field, e.target.value)}
                        className="w-full px-2 py-1.5 text-xs font-mono tabular-nums text-[#EDE9FE] bg-[#120E28] border border-violet-300/20 rounded-md focus:outline-2 focus:outline-[#988BFA]"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* Original Style Metadata */}
              {selectedBlock.originalStyle && (
                <div className="pt-2 border-t border-violet-300/12 space-y-2.5">
                  <span className="block text-xs font-semibold text-[#C8C0DE]">
                    Original Style Metadata
                  </span>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label
                        htmlFor="inspector-orig-size"
                        className="block text-[11px] text-[#A9A0C4] mb-0.5"
                      >
                        Orig Size (px)
                      </label>
                      <input
                        id="inspector-orig-size"
                        type="number"
                        min={8}
                        max={240}
                        value={selectedBlock.originalStyle.fontSizePx}
                        onChange={(e) => {
                          const n = Number(e.target.value);
                          if (!Number.isFinite(n) || n < 8) return;
                          onUpdateBlock(selectedBlock.id, {
                            originalStyle: {
                              ...selectedBlock.originalStyle!,
                              fontSizePx: Math.round(n),
                            },
                          });
                        }}
                        className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums text-[#EDE9FE] bg-[#120E28] border border-violet-300/20 rounded-md focus:outline-2 focus:outline-[#988BFA]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="inspector-orig-role"
                        className="block text-[11px] text-[#A9A0C4] mb-0.5"
                      >
                        Card / Style Role
                      </label>
                      <select
                        id="inspector-orig-role"
                        value={selectedBlock.originalStyle.styleRole ?? 'body'}
                        onChange={(e) =>
                          onUpdateBlock(selectedBlock.id, {
                            originalStyle: {
                              ...selectedBlock.originalStyle!,
                              styleRole: e.target.value as NonNullable<
                                TextBlock['originalStyle']
                              >['styleRole'],
                            },
                          })
                        }
                        className="w-full px-2 py-1.5 text-xs text-[#EDE9FE] bg-[#120E28] border border-violet-300/20 rounded-md focus:outline-2 focus:outline-[#988BFA]"
                      >
                        <option value="title">Title</option>
                        <option value="body">Body</option>
                        <option value="value">Card Value (Number)</option>
                        <option value="label">Card Label</option>
                        <option value="cta">CTA</option>
                        <option value="logo">Logo</option>
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label
                        htmlFor="inspector-orig-font"
                        className="block text-[11px] text-[#A9A0C4] mb-0.5"
                      >
                        Font Family Guess
                      </label>
                      <input
                        id="inspector-orig-font"
                        type="text"
                        value={selectedBlock.originalStyle.fontFamilyGuess}
                        onChange={(e) =>
                          onUpdateBlock(selectedBlock.id, {
                            originalStyle: {
                              ...selectedBlock.originalStyle!,
                              fontFamilyGuess: e.target.value,
                            },
                          })
                        }
                        className="w-full px-2.5 py-1.5 text-xs text-[#EDE9FE] bg-[#120E28] border border-violet-300/20 rounded-md focus:outline-2 focus:outline-[#988BFA]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="inspector-card-group"
                        className="block text-[11px] text-[#A9A0C4] mb-0.5"
                      >
                        Card Group ID
                      </label>
                      <input
                        id="inspector-card-group"
                        type="text"
                        placeholder="e.g. card_1"
                        value={selectedBlock.originalStyle.cardGroupId ?? ''}
                        onChange={(e) =>
                          onUpdateBlock(selectedBlock.id, {
                            originalStyle: {
                              ...selectedBlock.originalStyle!,
                              cardGroupId: e.target.value.trim() || undefined,
                            },
                          })
                        }
                        className="w-full px-2.5 py-1.5 text-xs font-mono text-[#EDE9FE] placeholder:text-[#787094] bg-[#120E28] border border-violet-300/20 rounded-md focus:outline-2 focus:outline-[#988BFA]"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Translation Lock Rule */}
              <div className="pt-2 border-t border-violet-300/12 flex items-center justify-between gap-3">
                <div className="text-xs text-[#A9A0C4]">
                  {lockedByRole ? (
                    <span className="flex items-center gap-1.5 font-medium text-[#EDE9FE]">
                      <Lock className="w-3.5 h-3.5 text-[#A599FF]" aria-hidden="true" />
                      <span>Logo role · Never translated</span>
                    </span>
                  ) : lockedByBrand ? (
                    <span className="flex items-center gap-1.5 font-medium text-[#EDE9FE]">
                      <Lock className="w-3.5 h-3.5 text-[#A599FF]" aria-hidden="true" />
                      <span>Protected brand name · Never translated</span>
                    </span>
                  ) : (
                    <span>Include this block in Stage 3 translation</span>
                  )}
                </div>

                <label className="inline-flex items-center gap-2 text-xs font-medium text-[#EDE9FE] shrink-0 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedBlock.translate}
                    disabled={lockedByRole || lockedByBrand}
                    onChange={(e) =>
                      onUpdateBlock(selectedBlock.id, {
                        translate: e.target.checked,
                      })
                    }
                    className="w-4 h-4 rounded border-violet-300/30 bg-[#120E28] accent-[#7C6BF0]"
                  />
                  <span>Translate</span>
                </label>
              </div>
            </div>
          ) : (
            <div className="p-6 text-sm text-[#A9A0C4] leading-relaxed">
              Select a box on the banner or in the list above to edit its text,
              role, styling, or exact coordinates. Drag corners to resize or use
              arrow keys to nudge.
            </div>
          )}
        </div>
      ) : (
        /* Stage 1 Output & Schema Validation View */
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between py-1.5 border-b border-violet-300/10">
              <span className="text-[#A9A0C4]">Vision Model</span>
              <span className="font-mono text-white">{analysisMeta.model}</span>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-violet-300/10">
              <span className="text-[#A9A0C4]">Schema Validation</span>
              <span className="font-semibold text-emerald-300">
                {analysisMeta.schemaValidation.valid ? 'Passed' : 'Partial'} (
                {analysisMeta.schemaValidation.validBlockCount}/
                {analysisMeta.schemaValidation.rawBlockCount} blocks)
              </span>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-violet-300/10">
              <span className="text-[#A9A0C4]">Banner Resolution</span>
              <span className="font-mono tabular-nums text-white">
                {analysisMeta.imageWidth} × {analysisMeta.imageHeight} px
              </span>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-violet-300/10">
              <span className="text-[#A9A0C4]">Target Language</span>
              <span className="text-white font-medium">
                {analysisMeta.targetLanguage}
              </span>
            </div>
          </div>

          {analysisMeta.schemaValidation.warnings.length > 0 && (
            <div className="p-3 bg-amber-500/10 border border-amber-400/30 rounded-lg text-xs text-amber-200 space-y-1">
              <p className="font-semibold text-amber-100">Validation Warnings</p>
              {analysisMeta.schemaValidation.warnings.map((w, idx) => (
                <p key={idx}>{w}</p>
              ))}
            </div>
          )}

          <div>
            <p className="text-xs font-semibold text-[#C8C0DE] mb-1.5">
              Validated Stage 1 Blocks JSON
            </p>
            <pre
              data-testid="stage1-json-output"
              className="p-3 bg-[#05030F] border border-violet-300/15 text-[#E6E1F2] rounded-lg text-[11px] font-mono overflow-x-auto max-h-[360px] leading-relaxed"
            >
              {JSON.stringify(analysisMeta.blocks, null, 2)}
            </pre>
          </div>
        </div>
      )}

      {/* Footer Approval Bar */}
      <div className="p-4 border-t border-violet-300/12 bg-[#090617] space-y-2">
        {translateError && (
          <div
            role="alert"
            className="p-2.5 bg-rose-500/10 border border-rose-400/30 rounded-lg text-xs text-rose-200 flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-300" aria-hidden="true" />
            <span>{translateError}</span>
          </div>
        )}
        <button
          type="button"
          onClick={onApproveBoxes}
          disabled={blocks.length === 0 || isTranslating}
          className={`w-full px-4 py-2.5 text-sm font-semibold rounded-full flex items-center justify-center gap-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#988BFA] ${
            blocks.length === 0 || isTranslating
              ? 'bg-[#1D1836] text-[#7F769E] border border-violet-300/12 cursor-not-allowed'
              : isApproved
                ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                : 'automark-cta text-white'
          }`}
        >
          {isTranslating ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              <span>Running Stage 3 Translate...</span>
            </>
          ) : (
            <>
              <Check className="w-4 h-4" aria-hidden="true" />
              <span>Approve &amp; Run Stage 3 (Translate)</span>
            </>
          )}
        </button>
        <p className="text-[11px] text-[#A9A0C4] text-center">
          Generates full, short &amp; shortest variants with brand/number protection.
        </p>
      </div>
    </aside>
  );
};
