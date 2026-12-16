import React from 'react';
import { CheckCircle2 } from 'lucide-react';
import type { QueueChallengeMeta } from './practiceQueueNavigation';

export interface PracticeQueuePopoverProps {
  label: string;
  index: number;
  total: number;
  items: QueueChallengeMeta[];
  activeChallengeId?: string | null;
  isSwitching: boolean;
  onClose: () => void;
  onSelectItem: (id: string) => void;
}

export const PracticeQueuePopover: React.FC<PracticeQueuePopoverProps> = ({
  label,
  index,
  total,
  items,
  activeChallengeId,
  isSwitching,
  onClose,
  onSelectItem
}) => {
  return (
    <div
      role="listbox"
      aria-label={label || 'Очередь задач'}
      className="absolute left-0 top-full mt-1.5 w-72 sm:w-80 bg-white border border-pastel-border rounded-2xl shadow-xl p-1.5 z-50"
    >
      <div className="px-2.5 py-1.5 border-b border-pastel-border/60 flex items-center justify-between gap-2 mb-1">
        <span className="text-[11px] font-bold text-pastel-text truncate">
          {label || 'Очередь задач'}
        </span>
        <span className="text-[10px] font-semibold text-pastel-muted shrink-0 tabular-nums">
          {index + 1} / {total}
        </span>
      </div>
      <div className="max-h-72 overflow-y-auto space-y-0.5 custom-scrollbar">
        {items.map((item, idx) => {
          const isCurrent = item.id === activeChallengeId;
          const dotClass =
            item.status === 'COMPLETED'
              ? 'bg-emerald-600'
              : item.status === 'IN_PROGRESS'
              ? 'bg-amber-500'
              : 'bg-slate-300';
          return (
            <button
              key={item.id}
              type="button"
              role="option"
              aria-selected={isCurrent}
              disabled={isSwitching}
              onClick={() => {
                if (isCurrent) {
                  onClose();
                } else {
                  onSelectItem(item.id);
                }
              }}
              className={`w-full text-left px-2.5 py-1.5 rounded-xl text-xs flex items-center gap-2 transition cursor-pointer disabled:opacity-60 ${
                isCurrent
                  ? 'bg-pastel-rose text-pastel-accentRoseText font-bold'
                  : 'text-pastel-text hover:bg-pastel-bg'
              }`}
            >
              <span className={`w-2 h-2 rounded-full shrink-0 ${dotClass}`} title={item.status} />
              <span className="text-[10px] font-mono text-pastel-muted shrink-0 w-5 text-right">
                {idx + 1}.
              </span>
              {item.taskCode && (
                <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 shrink-0">
                  {item.taskCode}
                </span>
              )}
              <span className="truncate flex-1">{item.title}</span>
              {item.status === 'COMPLETED' && (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};
