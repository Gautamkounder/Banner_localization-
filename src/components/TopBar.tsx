import React from 'react';

export type WorkspaceView = 'setup' | 'review' | 'translate' | 'qa';

interface TopBarProps {
  activeView: WorkspaceView;
  hasAnalysis: boolean;
  hasTranslations: boolean;
  hasPipelineResult: boolean;
  isApproved: boolean;
  onSelectView: (view: WorkspaceView) => void;
  onResetAll: () => void;
  onLoadSample: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeView,
  hasAnalysis,
  hasTranslations,
  hasPipelineResult,
  isApproved,
  onSelectView,
  onResetAll,
  onLoadSample,
}) => {
  const navBtnClass = (enabled: boolean, isActive: boolean) =>
    `whitespace-nowrap shrink-0 text-[13px] font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#988BFA] ${
      !enabled
        ? 'text-[#6A6385] cursor-not-allowed'
        : isActive
          ? 'text-white font-semibold underline decoration-[#988BFA] decoration-2 underline-offset-8'
          : 'text-[#C8C0DE] hover:text-white'
    }`;

  return (
    <header className="w-full sticky top-0 z-40 bg-[#03010E]/85 backdrop-blur-md border-b border-violet-300/12 px-6 py-3.5">
      <div className="max-w-[1440px] mx-auto flex items-center justify-between gap-8">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            onSelectView('setup');
          }}
          className="font-display text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#988BFA]"
        >
          Banner Localizer
        </a>

        <nav
          aria-label="Localization pipeline stages"
          className="hidden md:flex items-center gap-6 px-5 py-2 rounded-full bg-[#120E28]/80 border border-violet-300/15"
        >
          <button
            type="button"
            onClick={() => onSelectView('setup')}
            className={navBtnClass(true, activeView === 'setup')}
          >
            1. Upload &amp; Analyze
          </button>

          <button
            type="button"
            disabled={!hasAnalysis}
            onClick={() => hasAnalysis && onSelectView('review')}
            className={navBtnClass(hasAnalysis, activeView === 'review')}
          >
            2. Review Boxes{isApproved ? ' (Approved)' : ''}
          </button>

          <button
            type="button"
            disabled={!hasTranslations}
            onClick={() => hasTranslations && onSelectView('translate')}
            className={navBtnClass(hasTranslations, activeView === 'translate')}
          >
            3. Translate
          </button>

          <button
            type="button"
            disabled={!hasPipelineResult}
            onClick={() => hasPipelineResult && onSelectView('qa')}
            className={navBtnClass(hasPipelineResult, activeView === 'qa')}
          >
            4–6. Erase, Render &amp; QA
          </button>
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          {hasAnalysis ? (
            <button
              type="button"
              onClick={onResetAll}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#171230] border border-violet-300/25 rounded-full hover:bg-[#221B44] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#988BFA]"
            >
              New Banner
            </button>
          ) : (
            <button
              type="button"
              onClick={onLoadSample}
              className="automark-cta px-5 py-2 text-xs font-semibold text-white rounded-full transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#988BFA]"
            >
              Load Sample Banner
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
