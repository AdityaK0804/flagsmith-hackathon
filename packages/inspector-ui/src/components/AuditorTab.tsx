import React, { useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bug,
  CheckCircle2,
  Info,
  Play,
  RotateCcw,
  Scale,
  ShieldAlert,
  ZapOff,
} from 'lucide-react';
import type { AuditReport } from '../types';

interface AuditorTabProps {
  audit: AuditReport;
  postApi: (path: string, body?: Record<string, unknown>) => Promise<unknown>;
  onToast?: (msg: string) => void;
}

export function AuditorTab({ audit, postApi, onToast }: AuditorTabProps) {
  const [busy, setBusy] = useState<string | null>(null);

  const runSim = async (scenario: 'healthy' | 'unstable' | 'typo' | 'srm', label: string) => {
    setBusy(scenario);
    try {
      const res = (await postApi('/_devproxy/api/simulate', { scenario })) as {
        flagsmithAcceptedEvents?: number;
      };
      onToast?.(
        res.flagsmithAcceptedEvents
          ? `${label} — Flagsmith Warehouse accepted ${res.flagsmithAcceptedEvents} native event(s)!`
          : `${label} completed!`
      );
    } finally {
      setBusy(null);
    }
  };

  const scoreColor =
    audit.status === 'critical'
      ? 'text-rose-400 bg-rose-500/10 border-rose-500/30'
      : audit.status === 'warning'
        ? 'text-amber-300 bg-amber-500/10 border-amber-500/30'
        : 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30';

  return (
    <section className="space-y-5">
      {/* 1-Click Live Simulator Bar (so users never have to leave the Workbench!) */}
      <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-xs font-bold text-white">1-Click Live Experiment &amp; Wiring Bug Simulator</div>
          <div className="text-[11px] text-slate-400">
            Sends real Flagsmith SDK traffic &amp; native Warehouse events through DevProxy — watch the diagnostics and Bayesian 95% CI update live.
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => void runSim('healthy', 'Simulated 40 healthy users')}
            disabled={Boolean(busy)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer disabled:opacity-50"
          >
            <Play className="w-3.5 h-3.5" />
            {busy === 'healthy' ? 'Simulating...' : 'Simulate 40 Healthy Users'}
          </button>
          <button
            onClick={() => void runSim('unstable', 'Triggered Unstable ID bug')}
            disabled={Boolean(busy)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 border border-rose-500/40 cursor-pointer disabled:opacity-50"
          >
            <Bug className="w-3.5 h-3.5" /> Unstable ID
          </button>
          <button
            onClick={() => void runSim('typo', 'Triggered Event Name Typo + Orphan ID')}
            disabled={Boolean(busy)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 border border-amber-500/40 cursor-pointer disabled:opacity-50"
          >
            <ZapOff className="w-3.5 h-3.5" /> Event Typo
          </button>
          <button
            onClick={() => void runSim('srm', 'Triggered Sample Ratio Mismatch (SRM)')}
            disabled={Boolean(busy)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-fuchsia-600/20 hover:bg-fuchsia-600/30 text-fuchsia-300 border border-fuchsia-500/40 cursor-pointer disabled:opacity-50"
          >
            <Scale className="w-3.5 h-3.5" /> SRM Skew
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className={`p-5 rounded-2xl border ${scoreColor}`}>
          <div className="text-xs font-semibold uppercase tracking-wider opacity-80">
            Experiment Health Score
          </div>
          <div className="text-4xl font-extrabold mt-2 tabular-nums">
            {audit.score}
            <span className="text-lg font-medium opacity-70">/100</span>
          </div>
          <div className="text-xs mt-1 capitalize opacity-80">Status: {audit.status}</div>
        </div>

        <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Flag Exposures
          </div>
          <div className="text-3xl font-bold text-white mt-2 tabular-nums">
            {audit.totalExposures}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Across {audit.uniqueIdentifiers} unique identities
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Conversion Events
          </div>
          <div className="text-3xl font-bold text-indigo-300 mt-2 tabular-nums">
            {audit.totalConversions}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Expected metric:{' '}
            <code className="text-slate-300">
              {audit.configuredExperiments[0]?.expectedEvent || 'checkout_started'}
            </code>
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800 flex flex-col justify-between">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Synced Flagsmith Rules
            </div>
            <p className="text-xs text-slate-500 mt-1">
              {audit.configuredExperiments.length > 0
                ? `Validating against ${audit.configuredExperiments.length} live experiment(s) from Flagsmith.`
                : 'Inspecting live SDK exposures & conversion events.'}
            </p>
          </div>
          <button
            onClick={() => postApi('/_devproxy/api/audit/reset')}
            className="mt-3 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset Telemetry
          </button>
        </div>
      </div>

      {/* Live Wiring Diagnostics */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-5 space-y-3">
        <h2 className="text-sm font-semibold text-white">Live Wiring &amp; Statistical Diagnostics</h2>
        {audit.findings.length === 0 ? (
          <p className="text-xs text-slate-400 py-4">
            Waiting for experiment traffic... Open <strong>Demo App</strong> or{' '}
            <strong>Split-Screen Preview</strong> and run any of the QA Lab simulators!
          </p>
        ) : (
          <div className="space-y-3">
            {audit.findings.map((f) => {
              const styles =
                f.severity === 'critical'
                  ? 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                  : f.severity === 'warning'
                    ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                    : f.severity === 'pass'
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                      : 'bg-sky-500/10 border-sky-500/30 text-sky-200';
              const Icon =
                f.severity === 'critical'
                  ? ShieldAlert
                  : f.severity === 'warning'
                    ? AlertTriangle
                    : f.severity === 'pass'
                      ? CheckCircle2
                      : Info;
              return (
                <div key={f.id} className={`p-4 rounded-xl border ${styles} flex gap-3`}>
                  <Icon className="w-5 h-5 shrink-0 mt-0.5" />
                  <div className="space-y-1 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-sm">{f.title}</span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-black/25">
                        {f.code}
                      </span>
                    </div>
                    <p className="opacity-90 leading-relaxed">{f.description}</p>
                    <p className="pt-1 opacity-80">
                      <strong>Fix:</strong> {f.recommendation}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Bayesian Credible Interval Visualizer */}
      {audit.bayesianSummaries.length > 0 && (
        <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-indigo-400" />
                Bayesian Beta-Binomial Analysis &amp; 95% Credible Intervals
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Never ship on a noisy green number — a variant is only statistically decisive once its 95% credible interval stops crossing 0%.
              </p>
            </div>
          </div>

          {audit.bayesianSummaries.map((exp) => (
            <div
              key={exp.flagName}
              className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-sm font-bold text-white">{exp.flagName}</span>
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                    metric: {exp.metricEvent}
                  </span>
                </div>
                {exp.decisiveWinner ? (
                  <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                    Statistically Decisive Winner: {exp.decisiveWinner}
                  </span>
                ) : (
                  <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                    Inconclusive — Interval Crosses 0% (Collect More Traffic)
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {exp.variants.map((v) => {
                  // Map credible interval [-1.0, +1.5] onto 0..100% bar with 0% at 40%
                  const toPct = (val: number) =>
                    Math.max(2, Math.min(98, ((val + 1.0) / 2.5) * 100));
                  const zeroX = toPct(0);
                  const lowX = v.credibleIntervalLow !== null ? toPct(v.credibleIntervalLow) : zeroX;
                  const highX = v.credibleIntervalHigh !== null ? toPct(v.credibleIntervalHigh) : zeroX;
                  const midX = v.relativeLiftVsControl !== null ? toPct(v.relativeLiftVsControl) : zeroX;

                  return (
                    <div
                      key={v.key}
                      className="p-3.5 rounded-xl bg-slate-900 border border-slate-800 space-y-2.5"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-white">{v.key}</span>
                          {v.isControl && (
                            <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                              Control
                            </span>
                          )}
                        </div>
                        <span className="text-xs font-bold text-indigo-300 tabular-nums">
                          {Math.round(v.winProbability * 100)}% win prob
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-xs text-slate-400">
                        <span>
                          {v.conversions} / {v.exposures} converted
                        </span>
                        <span className="font-mono text-slate-200 font-semibold">
                          {(v.conversionRate * 100).toFixed(1)}% CVR
                        </span>
                      </div>

                      {!v.isControl &&
                        v.credibleIntervalLow !== null &&
                        v.credibleIntervalHigh !== null && (
                          <div className="space-y-1.5 pt-1">
                            <div className="flex justify-between text-[11px] font-mono">
                              <span className="text-slate-400">95% Credible Interval (Lift):</span>
                              <span
                                className={
                                  v.crossesZero ? 'text-amber-300' : 'text-emerald-300 font-bold'
                                }
                              >
                                {v.credibleIntervalLow >= 0 ? '+' : ''}
                                {Math.round(v.credibleIntervalLow * 100)}% to{' '}
                                {v.credibleIntervalHigh >= 0 ? '+' : ''}
                                {Math.round(v.credibleIntervalHigh * 100)}%
                              </span>
                            </div>
                            <div className="relative h-5 rounded-full bg-slate-950 border border-slate-800 overflow-hidden">
                              {/* Zero reference line */}
                              <div
                                className="absolute top-0 bottom-0 w-px bg-slate-500/80 z-10"
                                style={{ left: `${zeroX}%` }}
                              />
                              {/* Interval span */}
                              <div
                                className={`absolute top-1.5 bottom-1.5 rounded-full ${
                                  v.crossesZero ? 'bg-amber-500/60' : 'bg-emerald-500/80'
                                }`}
                                style={{
                                  left: `${Math.min(lowX, highX)}%`,
                                  width: `${Math.max(3, Math.abs(highX - lowX))}%`,
                                }}
                              />
                              {/* Point estimate dot */}
                              <div
                                className="absolute top-1 w-3 h-3 -ml-1.5 rounded-full bg-white shadow z-20"
                                style={{ left: `${midX}%` }}
                              />
                            </div>
                            <div className="flex justify-between text-[10px] text-slate-500 font-mono">
                              <span>-100%</span>
                              <span>0% (No Effect)</span>
                              <span>+150%</span>
                            </div>
                          </div>
                        )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* SRM Pearson Chi-Squared Split Checks */}
      {audit.srmChecks.length > 0 && (
        <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-5 space-y-4">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <Scale className="w-4 h-4 text-indigo-400" />
            Sample Ratio Mismatch (SRM) — Pearson χ² Goodness-of-Fit
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {audit.srmChecks.map((srm) => (
              <div
                key={srm.flagName}
                className={`p-4 rounded-xl border space-y-3 ${
                  srm.isMismatch
                    ? 'bg-rose-500/10 border-rose-500/40'
                    : 'bg-slate-950/70 border-slate-800'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-bold text-white">{srm.flagName}</span>
                  <span
                    className={`text-[11px] font-mono px-2 py-0.5 rounded font-semibold ${
                      srm.isMismatch
                        ? 'bg-rose-500/20 text-rose-300'
                        : 'bg-emerald-500/15 text-emerald-300'
                    }`}
                  >
                    {srm.isMismatch ? 'SRM ALERT' : 'BALANCED'} · p={srm.pValue}
                  </span>
                </div>
                <div className="text-[11px] text-slate-400 font-mono">
                  χ² = {srm.chiSquared} · n = {srm.totalExposures} exposures
                </div>
                <div className="space-y-2">
                  {Object.entries(srm.expectedWeights).map(([k, expectedPct]) => {
                    const obsCount = srm.observedCounts[k] ?? 0;
                    const obsPct = srm.observedShares[k] ?? 0;
                    return (
                      <div key={k} className="space-y-1">
                        <div className="flex justify-between text-xs font-mono">
                          <span className="text-slate-200">{k}</span>
                          <span className="text-slate-400">
                            {obsCount} ({obsPct}% obs vs {expectedPct}% exp)
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              srm.isMismatch
                                ? 'bg-rose-500'
                                : 'bg-gradient-to-r from-indigo-500 to-violet-500'
                            }`}
                            style={{ width: `${obsPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
