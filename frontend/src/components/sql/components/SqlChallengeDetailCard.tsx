import React, { useEffect, useState } from 'react';
import { SqlChallenge } from '@interview-prep/shared';
import { AlertTriangle, CheckCircle2, Eye, EyeOff, Lightbulb } from 'lucide-react';
import { MarkdownRenderer } from '../../MarkdownRenderer';
import { CodeViewer } from '../../CodeViewer';

export interface SqlChallengeDetailCardProps {
  challenge: SqlChallenge;
  isSolved?: boolean;
}

function getBankBadge(company: string): { label: string; badgeClass: string } {
  if (company === 'alfa') {
    return {
      label: '🅰️ Альфа-Банк · Alfa Digital',
      badgeClass: 'bg-rose-50 text-rose-700 border-rose-200'
    };
  }
  if (company === 'raiffeisen') {
    return {
      label: '🟡 Райффайзенбанк · Raiffeisen DGTL',
      badgeClass: 'bg-amber-50 text-amber-800 border-amber-200'
    };
  }
  return {
    label: `🏢 ${company || 'Enterprise SQL'}`,
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200'
  };
}

export const SqlChallengeDetailCard: React.FC<SqlChallengeDetailCardProps> = ({
  challenge,
  isSolved = false
}) => {
  const [showTrapHint, setShowTrapHint] = useState(false);
  const [showSolution, setShowSolution] = useState(false);

  useEffect(() => {
    setShowTrapHint(false);
    setShowSolution(false);
  }, [challenge.id]);

  const bank = getBankBadge(challenge.companyContext?.company || '');
  const trapDesc = challenge.companyContext?.interviewTrapDescription?.trim() || '';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${bank.badgeClass}`}>
          {bank.label}
        </span>
        <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
          {challenge.difficulty === 'senior' ? 'Senior' : 'Middle'} · {challenge.category}
        </span>
        {isSolved && (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
            <CheckCircle2 className="w-3 h-3" />
            Решена
          </span>
        )}
      </div>

      <h3 className="text-base font-extrabold text-pastel-text leading-snug">{challenge.title}</h3>

      {challenge.tags?.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {challenge.tags.map((tag) => (
            <span
              key={tag}
              className="px-2 py-0.5 rounded-md bg-white border border-pastel-border text-[10px] font-semibold text-pastel-muted"
            >
              {tag}
            </span>
          ))}
        </div>
      )}

      <div className="rounded-xl bg-white border border-pastel-border p-3.5">
        <MarkdownRenderer
          content={challenge.instructionsMarkdown}
          compact
          defaultCodeLanguage="sql"
        />
      </div>

      {trapDesc && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowTrapHint((v) => !v)}
            className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-bold text-amber-900 hover:bg-amber-100/50 transition cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
              Подсказка: на что обратить внимание (ловушка интервью)
            </span>
            {showTrapHint ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          </button>
          {showTrapHint && (
            <div className="px-3.5 pb-3 pt-1 text-xs text-amber-900/90 leading-relaxed border-t border-amber-200/70">
              {trapDesc}
            </div>
          )}
        </div>
      )}

      {(challenge.explanationMarkdown || challenge.expectedQuery) && (
        <div className="rounded-xl border border-pastel-border bg-white overflow-hidden">
          <button
            type="button"
            onClick={() => setShowSolution((v) => !v)}
            className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-bold text-pastel-text hover:bg-pastel-bg/60 transition cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <Lightbulb className="w-3.5 h-3.5 text-pastel-accentRose" />
              {showSolution ? 'Скрыть эталон и объяснение' : 'Эталонный SQL и разбор (спойлер)'}
            </span>
            {showSolution ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          </button>
          {showSolution && (
            <div className="p-3.5 border-t border-pastel-border space-y-3 bg-slate-50/60">
              {challenge.explanationMarkdown && (
                <MarkdownRenderer
                  content={challenge.explanationMarkdown}
                  compact
                  defaultCodeLanguage="sql"
                />
              )}
              {challenge.expectedQuery && (
                <CodeViewer
                  code={challenge.expectedQuery}
                  language="sql"
                  title="Эталонный PostgreSQL 16 запрос"
                />
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
