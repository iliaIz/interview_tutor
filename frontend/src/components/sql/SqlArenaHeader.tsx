import React from 'react';
import { SqlChallenge } from '@interview-prep/shared';
import { ArrowLeft, CheckCircle2, Database } from 'lucide-react';
import { ArenaSwitcherMenu } from '../practice/arena/ArenaSwitcherMenu';

export type SqlCompanyScope = 'active' | 'all';

export interface SqlArenaHeaderProps {
  challenges: SqlChallenge[];
  activeChallenge: SqlChallenge | null;
  onSelectChallenge: (challengeId: string) => void;
  solvedIds: Set<string>;
  draftIds?: Set<string>;
  companyId?: string | null;
  companyContextName?: string;
  companyScope: SqlCompanyScope;
  onChangeCompanyScope: (scope: SqlCompanyScope) => void;
  totalCatalogCount: number;
  onBackToCompanyTrack?: () => void;
  dockHeaderSlot?: React.ReactNode;
}

export function formatBankTag(company?: string): string {
  const c = (company || '').toLowerCase();
  if (c.includes('alfa') || c.includes('альфа')) return '🅰️ Альфа';
  if (c.includes('raiff') || c.includes('райфф')) return '🟡 Райфф';
  return '🏢 Bank';
}

export const SqlArenaHeader: React.FC<SqlArenaHeaderProps> = ({
  challenges,
  activeChallenge,
  onSelectChallenge,
  solvedIds,
  draftIds,
  companyId,
  companyContextName,
  companyScope,
  onChangeCompanyScope,
  totalCatalogCount,
  onBackToCompanyTrack,
  dockHeaderSlot
}) => {
  const activeBankShort = companyContextName?.includes('Альфа')
    ? 'Альфа'
    : companyContextName?.includes('Райфф')
    ? 'Райффайзен'
    : companyId?.includes('alfa')
    ? 'Альфа'
    : companyId?.includes('raiff')
    ? 'Райффайзен'
    : '';

  return (
    <header className="h-12 border-b border-pastel-border/80 bg-white/95 backdrop-blur-md px-2.5 sm:px-4 flex items-center justify-between gap-2 shrink-0 shadow-2xs z-20">
      {/* Left Cluster: Back button, Cross-Arena switcher & Title */}
      <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
        {onBackToCompanyTrack && (
          <button
            type="button"
            onClick={onBackToCompanyTrack}
            className="flex items-center gap-1 px-2 py-1 rounded-xl hover:bg-pastel-rose/30 text-pastel-muted hover:text-pastel-accentRoseText text-xs font-bold transition cursor-pointer shrink-0"
            title="Вернуться в профиль компании"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span className="hidden xl:inline">{activeBankShort || 'Компания'}</span>
          </button>
        )}

        <ArenaSwitcherMenu
          onBeforeNavigate={() => {
            onBackToCompanyTrack?.();
            return true;
          }}
        />

        <div className="hidden sm:flex items-center gap-1.5 px-2 py-1 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold shrink-0">
          <Database className="w-3.5 h-3.5 text-emerald-600" />
          <span className="hidden md:inline">PostgreSQL 16</span>
        </div>

        {/* Company Scope Switcher */}
        {activeBankShort && (
          <div className="hidden md:flex items-center bg-slate-100 p-0.5 rounded-xl border border-pastel-border text-[11px] font-bold shrink-0">
            <button
              type="button"
              onClick={() => onChangeCompanyScope('active')}
              className={`px-2 py-0.5 rounded-lg transition cursor-pointer ${
                companyScope === 'active'
                  ? 'bg-white text-pastel-accentRoseText shadow-2xs'
                  : 'text-pastel-muted hover:text-pastel-text'
              }`}
            >
              Только {activeBankShort}
            </button>
            <button
              type="button"
              onClick={() => onChangeCompanyScope('all')}
              className={`px-2 py-0.5 rounded-lg transition cursor-pointer ${
                companyScope === 'all'
                  ? 'bg-white text-pastel-text shadow-2xs'
                  : 'text-pastel-muted hover:text-pastel-text'
              }`}
            >
              Все ({totalCatalogCount})
            </button>
          </div>
        )}
      </div>

      {/* Center: Challenge Selector with bank attribution & solved checkmark */}
      <div className="flex-1 min-w-0 max-w-md flex items-center gap-2">
        <select
          value={activeChallenge?.id || ''}
          onChange={(e) => onSelectChallenge(e.target.value)}
          aria-label="Выбор SQL задачи"
          className="w-full px-2.5 py-1.5 rounded-xl bg-pastel-bg/80 border border-pastel-border text-xs font-bold text-pastel-text focus:outline-hidden focus:border-pastel-accentRose cursor-pointer truncate"
        >
          {challenges.map((ch, idx) => {
            const bank = formatBankTag(ch.companyContext?.company);
            const isSolved = solvedIds.has(ch.id);
            const hasDraft = Boolean(draftIds?.has(ch.id));
            const check = isSolved ? (hasDraft ? '✓✎ ' : '✓ ') : hasDraft ? '✎ ' : '';
            return (
              <option key={ch.id} value={ch.id}>
                {check}{idx + 1}. [{bank}] {ch.title}
              </option>
            );
          })}
        </select>

        {activeChallenge && solvedIds.has(activeChallenge.id) && (
          <span
            className="hidden xl:inline-flex items-center gap-1 px-2 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold shrink-0"
            title="Задача зачтена в Company Readiness Index"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            Зачтена
          </span>
        )}
        {activeChallenge && draftIds?.has(activeChallenge.id) && (
          <span
            className="hidden 2xl:inline-flex items-center px-2 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold shrink-0"
            title="Есть сохранённый незавершённый черновик"
          >
            Черновик
          </span>
        )}
      </div>

      {/* Right Cluster: Copilot / Whiteboard Dock Controls + Stealth Pill */}
      <div className="flex items-center gap-1.5 shrink-0">{dockHeaderSlot}</div>
    </header>
  );
};
