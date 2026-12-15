import React from 'react';
import { Eye, RefreshCw, ShieldAlert } from 'lucide-react';

export interface WhiteboardSpoilerOverlayProps {
  similarityPercent: number;
  reason?: string;
  onReveal: () => void;
  onRegenerate?: () => void;
}

export const WhiteboardSpoilerOverlay: React.FC<WhiteboardSpoilerOverlayProps> = ({
  similarityPercent,
  reason,
  onReveal,
  onRegenerate
}) => {
  const safePercent = Math.max(0, Math.min(100, Math.round(similarityPercent || 0)));

  return (
    <div
      data-testid="whiteboard-spoiler-overlay"
      className="absolute inset-0 z-10 flex items-center justify-center p-4 bg-[#0B0C10]/75 backdrop-blur-md rounded-xl border border-rose-500/35"
    >
      <div className="max-w-md w-full rounded-2xl bg-[#161928]/95 border border-rose-400/30 shadow-2xl p-4 sm:p-5 text-center space-y-3">
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-500/15 border border-rose-400/40 text-rose-200 text-[11px] font-bold">
          <ShieldAlert className="w-3.5 h-3.5 text-rose-400 shrink-0" />
          <span data-testid="spoiler-similarity-badge">
            Возможный спойлер ({safePercent}% совпадения с эталоном)
          </span>
        </div>

        <p className="text-xs text-slate-200 leading-relaxed">
          {reason?.trim()
            ? reason
            : 'Фрагмент на доске слишком близок к эталонному решению. Откройте его осознанно или попросите ИИ переделать в виде безопасной аналогии.'}
        </p>

        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          <button
            type="button"
            data-testid="spoiler-reveal-btn"
            onClick={onReveal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-600/80 text-xs font-bold transition cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5 text-purple-300" />
            <span>Открыть</span>
          </button>

          {onRegenerate && (
            <button
              type="button"
              data-testid="spoiler-regen-btn"
              onClick={onRegenerate}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#B5433E] hover:bg-[#9B3B36] text-white border border-rose-400/30 text-xs font-bold shadow-sm transition cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Переделать без спойлера</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default WhiteboardSpoilerOverlay;
