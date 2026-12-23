import React from 'react';
import { Activity, AlertTriangle, ShieldCheck } from 'lucide-react';
import type { MutationExecutionResponse } from '../../types/practice';
import { buildMutationSemanticView } from './mutationRadarView';

interface MutationSemanticDiagnosticsProps {
  report: MutationExecutionResponse;
}

/**
 * Spec 78 §4.2 / §6.2: renders optional semantic_v2 telemetry verbatim from the server.
 * Legacy payloads without semantic fields render nothing (minimal radar preserved).
 * Probe telemetry is strictly observe-only and never alters the displayed Gate 3 score.
 */
export const MutationSemanticDiagnostics: React.FC<MutationSemanticDiagnosticsProps> = ({ report }) => {
  const view = buildMutationSemanticView(report);
  if (view.isLegacyMinimal) {
    return null;
  }

  return (
    <div className="flex flex-col gap-3" data-testid="mutation-semantic-diagnostics">
      {view.contractBadge && (
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-slate-900/60 border border-slate-700/70 text-xs">
          <div className="flex items-center gap-2 text-slate-300 font-semibold">
            <ShieldCheck className="w-4 h-4 text-fuchsia-300" />
            <span>Контракт оценки</span>
          </div>
          <span
            data-testid="mutation-contract-badge"
            className={`px-2.5 py-0.5 rounded-full border font-mono font-semibold ${view.contractBadge.toneClass}`}
          >
            {view.contractBadge.label}
          </span>
        </div>
      )}

      {view.explicitCrashSplit && (
        <div className="grid grid-cols-2 gap-3">
          {view.explicitCrashSplit.explicitKills !== undefined && (
            <div
              data-testid="mutation-explicit-kills"
              className="p-3 rounded-xl bg-emerald-950/20 border border-emerald-500/25 flex flex-col"
            >
              <span className="text-xs text-emerald-300 font-medium">Explicit assertion kills</span>
              <span className="text-xl font-bold text-emerald-300 mt-1">
                {view.explicitCrashSplit.explicitKills}
              </span>
            </div>
          )}
          {view.explicitCrashSplit.crashKills !== undefined && (
            <div
              data-testid="mutation-crash-kills"
              className="p-3 rounded-xl bg-amber-950/20 border border-amber-500/25 flex flex-col"
            >
              <span className="text-xs text-amber-300 font-medium">Crash-only kills</span>
              <span className="text-xl font-bold text-amber-300 mt-1">
                {view.explicitCrashSplit.crashKills}
              </span>
            </div>
          )}
        </div>
      )}

      {view.diagnostics.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {view.diagnostics.map((item) => (
            <div
              key={item.id}
              data-testid={`mutation-diag-${item.id}`}
              className="p-3 rounded-xl bg-slate-800/40 border border-slate-700/50 flex flex-col"
            >
              <span className="text-xs text-slate-400 font-medium">{item.label}</span>
              <span className="text-base font-bold text-slate-100 mt-1 font-mono">{item.value}</span>
            </div>
          ))}
        </div>
      )}

      {view.qualityFindingSummary && (
        <div className="flex flex-col gap-2 p-3.5 rounded-xl bg-rose-950/25 border border-rose-500/30 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold text-rose-200">
              <AlertTriangle className="w-4 h-4 text-rose-300" />
              <span>Quality Findings (TestQualityFinding)</span>
            </div>
            <span className="font-mono text-rose-200">
              {view.qualityFindingSummary.total} · ERROR {view.qualityFindingSummary.errors} · WARNING{' '}
              {view.qualityFindingSummary.warnings}
            </span>
          </div>
          <ul className="list-disc list-inside space-y-1 text-slate-300 pl-1">
            {view.qualityFindingSummary.items.map((finding, idx) => (
              <li key={`${finding.rule}-${finding.file}-${finding.lineNumber}-${idx}`}>
                <span className={`font-semibold ${finding.severity === 'ERROR' ? 'text-rose-300' : 'text-amber-300'}`}>
                  [{finding.severity}] {finding.rule}
                </span>{' '}
                {finding.message} ({finding.file}:{finding.lineNumber})
              </li>
            ))}
          </ul>
        </div>
      )}

      {view.probes.length > 0 && (
        <div className="flex flex-col gap-2 p-3.5 rounded-xl bg-sky-950/25 border border-sky-500/30 text-xs">
          <div className="flex items-center gap-2 font-semibold text-sky-200">
            <Activity className="w-4 h-4 text-sky-300" />
            <span>Probe Telemetry · observe-only (не влияет на Gate 3 score)</span>
          </div>
          <ul className="space-y-1 text-slate-200">
            {view.probes.map((probe) => (
              <li key={probe.id} data-testid={`mutation-probe-${probe.id}`} className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-300">{probe.label}</span>
                <span className="font-mono text-sky-200">
                  {probe.value} <span className="text-[10px] uppercase text-sky-300/80">observe-only</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};
