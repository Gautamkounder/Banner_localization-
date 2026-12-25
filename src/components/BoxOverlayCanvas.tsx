import React, { useEffect, useRef, useState } from 'react';
import {
  type BoundingBox,
  type ResizeHandle,
  type TextBlock,
  type TextRole,
  clampBbox,
  moveBbox,
  resizeBbox,
} from '../shared/bannerSchema.ts';

export type OverlayToolMode = 'select' | 'draw';

interface BoxOverlayCanvasProps {
  imageDataUrl: string;
  imageWidth: number;
  imageHeight: number;
  blocks: TextBlock[];
  selectedBlockId: string | null;
  toolMode: OverlayToolMode;
  zoomPercent: number;
  onSelectBlock: (id: string | null) => void;
  onUpdateBbox: (id: string, bbox: BoundingBox) => void;
  onCreateBox: (bbox: BoundingBox) => void;
  onDeleteBlock: (id: string) => void;
}

const ROLE_STYLES: Record<
  TextRole,
  { border: string; fill: string; labelBg: string; labelText: string; label: string }
> = {
  headline: {
    border: '#2563EB',
    fill: 'rgba(37, 99, 235, 0.10)',
    labelBg: '#1D4ED8',
    labelText: '#FFFFFF',
    label: 'HEADLINE',
  },
  body: {
    border: '#0D9488',
    fill: 'rgba(13, 148, 136, 0.10)',
    labelBg: '#0F766E',
    labelText: '#FFFFFF',
    label: 'BODY',
  },
  cta: {
    border: '#D97706',
    fill: 'rgba(217, 119, 6, 0.12)',
    labelBg: '#B45309',
    labelText: '#FFFFFF',
    label: 'CTA',
  },
  logo: {
    border: '#475569',
    fill: 'rgba(71, 85, 105, 0.14)',
    labelBg: '#334155',
    labelText: '#FFFFFF',
    label: 'LOGO · LOCKED',
  },
};

const HANDLE_POSITIONS: Array<{
  handle: ResizeHandle;
  style: React.CSSProperties;
  cursor: string;
}> = [
  { handle: 'nw', style: { top: -5, left: -5 }, cursor: 'nwse-resize' },
  { handle: 'n', style: { top: -5, left: '50%', transform: 'translateX(-50%)' }, cursor: 'ns-resize' },
  { handle: 'ne', style: { top: -5, right: -5 }, cursor: 'nesw-resize' },
  { handle: 'e', style: { top: '50%', right: -5, transform: 'translateY(-50%)' }, cursor: 'ew-resize' },
  { handle: 'se', style: { bottom: -5, right: -5 }, cursor: 'nwse-resize' },
  { handle: 's', style: { bottom: -5, left: '50%', transform: 'translateX(-50%)' }, cursor: 'ns-resize' },
  { handle: 'sw', style: { bottom: -5, left: -5 }, cursor: 'nesw-resize' },
  { handle: 'w', style: { top: '50%', left: -5, transform: 'translateY(-50%)' }, cursor: 'ew-resize' },
];

type InteractionState =
  | {
      kind: 'move';
      blockId: string;
      startClientX: number;
      startClientY: number;
      initialBbox: BoundingBox;
    }
  | {
      kind: 'resize';
      blockId: string;
      handle: ResizeHandle;
      startClientX: number;
      startClientY: number;
      initialBbox: BoundingBox;
    }
  | {
      kind: 'draw';
      startImageX: number;
      startImageY: number;
      currentImageX: number;
      currentImageY: number;
    };

export const BoxOverlayCanvas: React.FC<BoxOverlayCanvasProps> = ({
  imageDataUrl,
  imageWidth,
  imageHeight,
  blocks,
  selectedBlockId,
  toolMode,
  zoomPercent,
  onSelectBlock,
  onUpdateBbox,
  onCreateBox,
  onDeleteBlock,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [interaction, setInteraction] = useState<InteractionState | null>(null);

  const getScale = (): { scaleX: number; scaleY: number; rect: DOMRect | null } => {
    const el = stageRef.current;
    if (!el) return { scaleX: 1, scaleY: 1, rect: null };
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return { scaleX: 1, scaleY: 1, rect };
    }
    return {
      scaleX: imageWidth / rect.width,
      scaleY: imageHeight / rect.height,
      rect,
    };
  };

  useEffect(() => {
    if (!interaction) return;

    const handlePointerMove = (e: PointerEvent) => {
      const { scaleX, scaleY, rect } = getScale();
      if (interaction.kind === 'move') {
        const dx = (e.clientX - interaction.startClientX) * scaleX;
        const dy = (e.clientY - interaction.startClientY) * scaleY;
        const next = moveBbox(
          interaction.initialBbox,
          dx,
          dy,
          imageWidth,
          imageHeight
        );
        onUpdateBbox(interaction.blockId, next);
      } else if (interaction.kind === 'resize') {
        const dx = (e.clientX - interaction.startClientX) * scaleX;
        const dy = (e.clientY - interaction.startClientY) * scaleY;
        const next = resizeBbox(
          interaction.initialBbox,
          interaction.handle,
          dx,
          dy,
          imageWidth,
          imageHeight
        );
        onUpdateBbox(interaction.blockId, next);
      } else if (interaction.kind === 'draw' && rect) {
        const x = Math.max(
          0,
          Math.min(imageWidth, (e.clientX - rect.left) * scaleX)
        );
        const y = Math.max(
          0,
          Math.min(imageHeight, (e.clientY - rect.top) * scaleY)
        );
        setInteraction((prev) =>
          prev && prev.kind === 'draw'
            ? { ...prev, currentImageX: x, currentImageY: y }
            : prev
        );
      }
    };

    const handlePointerUp = () => {
      if (interaction.kind === 'draw') {
        const x = Math.min(interaction.startImageX, interaction.currentImageX);
        const y = Math.min(interaction.startImageY, interaction.currentImageY);
        const width = Math.abs(
          interaction.currentImageX - interaction.startImageX
        );
        const height = Math.abs(
          interaction.currentImageY - interaction.startImageY
        );
        if (width >= 16 && height >= 16) {
          onCreateBox(
            clampBbox({ x, y, width, height }, imageWidth, imageHeight, 16)
          );
        }
      }
      setInteraction(null);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [interaction, imageWidth, imageHeight, onUpdateBbox, onCreateBox]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!selectedBlockId) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }

      const selected = blocks.find((b) => b.id === selectedBlockId);
      if (!selected) return;

      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        onDeleteBlock(selectedBlockId);
        return;
      }

      const step = e.shiftKey ? 10 : 1;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        onUpdateBbox(
          selectedBlockId,
          moveBbox(selected.bbox, -step, 0, imageWidth, imageHeight)
        );
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        onUpdateBbox(
          selectedBlockId,
          moveBbox(selected.bbox, step, 0, imageWidth, imageHeight)
        );
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        onUpdateBbox(
          selectedBlockId,
          moveBbox(selected.bbox, 0, -step, imageWidth, imageHeight)
        );
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        onUpdateBbox(
          selectedBlockId,
          moveBbox(selected.bbox, 0, step, imageWidth, imageHeight)
        );
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedBlockId, blocks, imageWidth, imageHeight, onUpdateBbox, onDeleteBlock]);

  const draftRect =
    interaction && interaction.kind === 'draw'
      ? {
          left: `${(Math.min(interaction.startImageX, interaction.currentImageX) / imageWidth) * 100}%`,
          top: `${(Math.min(interaction.startImageY, interaction.currentImageY) / imageHeight) * 100}%`,
          width: `${(Math.abs(interaction.currentImageX - interaction.startImageX) / imageWidth) * 100}%`,
          height: `${(Math.abs(interaction.currentImageY - interaction.startImageY) / imageHeight) * 100}%`,
        }
      : null;

  return (
    <div
      className="flex-1 studio-grid-bg overflow-auto p-4 sm:p-6 flex items-center justify-center min-h-[220px] lg:min-h-[460px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onSelectBlock(null);
        }
      }}
    >
      <div
        ref={stageRef}
        data-testid="box-overlay-stage"
        onPointerDown={(e) => {
          if (toolMode !== 'draw') {
            if (e.target === e.currentTarget) {
              onSelectBlock(null);
            }
            return;
          }
          e.preventDefault();
          const { scaleX, scaleY, rect } = getScale();
          if (!rect) return;
          const x = Math.max(
            0,
            Math.min(imageWidth, (e.clientX - rect.left) * scaleX)
          );
          const y = Math.max(
            0,
            Math.min(imageHeight, (e.clientY - rect.top) * scaleY)
          );
          setInteraction({
            kind: 'draw',
            startImageX: x,
            startImageY: y,
            currentImageX: x,
            currentImageY: y,
          });
        }}
        style={{
          width: zoomPercent === 0 ? '100%' : `${(imageWidth * zoomPercent) / 100}px`,
          maxWidth: zoomPercent === 0 ? `${imageWidth}px` : 'none',
          aspectRatio: `${imageWidth} / ${imageHeight}`,
          cursor: toolMode === 'draw' ? 'crosshair' : 'default',
        }}
        className="relative select-none shadow-2xl shadow-black/60 border border-violet-300/25 bg-[#0C091C] shrink-0"
      >
        <img
          src={imageDataUrl}
          alt="Banner under bounding box review"
          draggable={false}
          className="w-full h-full block object-contain pointer-events-none select-none"
        />

        {blocks.map((block) => {
          const isSelected = block.id === selectedBlockId;
          const roleMeta = ROLE_STYLES[block.role];
          const leftPct = (block.bbox.x / imageWidth) * 100;
          const topPct = (block.bbox.y / imageHeight) * 100;
          const widthPct = (block.bbox.width / imageWidth) * 100;
          const heightPct = (block.bbox.height / imageHeight) * 100;

          return (
            <div
              key={block.id}
              data-testid={`bbox-${block.id}`}
              role="button"
              tabIndex={0}
              aria-label={`${block.role} block: ${block.text}`}
              aria-pressed={isSelected}
              onClick={(e) => {
                e.stopPropagation();
                onSelectBlock(block.id);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectBlock(block.id);
                }
              }}
              onPointerDown={(e) => {
                if (toolMode === 'draw') return;
                e.stopPropagation();
                e.preventDefault();
                onSelectBlock(block.id);
                setInteraction({
                  kind: 'move',
                  blockId: block.id,
                  startClientX: e.clientX,
                  startClientY: e.clientY,
                  initialBbox: { ...block.bbox },
                });
              }}
              style={{
                left: `${leftPct}%`,
                top: `${topPct}%`,
                width: `${widthPct}%`,
                height: `${heightPct}%`,
                borderColor: roleMeta.border,
                backgroundColor: isSelected ? roleMeta.fill : 'rgba(255,255,255,0.03)',
                borderStyle: block.role === 'logo' || !block.translate ? 'dashed' : 'solid',
                borderWidth: isSelected ? '2px' : '1.5px',
                cursor: toolMode === 'draw' ? 'crosshair' : 'move',
                zIndex: isSelected ? 20 : 10,
              }}
              className="absolute box-border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#988BFA]"
            >
              <span
                style={{
                  backgroundColor: roleMeta.labelBg,
                  color: roleMeta.labelText,
                }}
                className="absolute -top-4 sm:-top-5 left-0 px-1 sm:px-1.5 py-0.5 text-[9px] sm:text-[10px] font-mono font-semibold leading-none rounded-xs whitespace-nowrap pointer-events-none"
              >
                {block.id} · {roleMeta.label}
              </span>

              {isSelected &&
                toolMode === 'select' &&
                HANDLE_POSITIONS.map(({ handle, style, cursor }) => (
                  <button
                    key={handle}
                    type="button"
                    aria-label={`Resize ${handle} handle of ${block.id}`}
                    data-testid={`resize-${block.id}-${handle}`}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      e.preventDefault();
                      setInteraction({
                        kind: 'resize',
                        blockId: block.id,
                        handle,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        initialBbox: { ...block.bbox },
                      });
                    }}
                    style={{
                      ...style,
                      cursor,
                      borderColor: roleMeta.border,
                    }}
                    className="absolute w-2.5 h-2.5 bg-white border-2 rounded-xs z-30 p-0"
                  />
                ))}
            </div>
          );
        })}

        {draftRect && (
          <div
            style={draftRect}
            className="absolute border-2 border-dashed border-[#988BFA] bg-[#6E5AE6]/20 pointer-events-none z-30"
          />
        )}
      </div>
    </div>
  );
};
