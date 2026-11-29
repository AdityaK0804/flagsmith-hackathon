import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Download,
  GitCompare,
  RefreshCw,
} from 'lucide-react';
import type { MultiEnvDriftReport, MultiEnvFlagRow } from '../types';

interface DriftTabProps {
  onToast?: (msg: string) => void;
}

export function DriftTab({ onToast }: DriftTabProps) {
  const [report, setReport] = useState<MultiEnvDriftReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [onlyDrifted, setOnlyDrifted] = useState(false);
  const [syncModal, setSyncModal] = useState<{
    row: MultiEnvFlagRow;
    sourceEnv: string;
    targetEnv: string;
  } | null>(null);
  const [confirmProd, setConfirmProd] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const loadDrift = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/_devproxy/api/drift');
      if (res.ok) {
        setReport(await res.json());
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDrift();
  }, [loadDrift]);

  const handleSyncConfirm = async () => {
    if (!syncModal) return;
    setSyncing(true);
    try {
      const res = await fetch('/_devproxy/api/drift/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          flagName: syncModal.row.featureName,
          sourceEnv: syncModal.sourceEnv,
          targetEnv: syncModal.targetEnv,
          confirmProduction: confirmProd,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (json.ok) {
        onToast?.(
          `Synced "${syncModal.row.featureName}" from ${syncModal.sourceEnv} → ${syncModal.targetEnv}!`
        );
        setSyncModal(null);
        setConfirmProd(false);
        await loadDrift();
      } else {
        onToast?.(`Sync blocked: ${json.error || 'Unknown error'}`);
      }
    } finally {
      setSyncing(false);
    }
  };

  const rows = (report?.rows || []).filter((r) => (onlyDrifted ? r.hasDrift : true));
  const envs = report?.environmentOrder || [];

  return (
    <section className="space-y-4">
      <div className="bg-slate-900/60 border border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-50 flex items-center gap-2">
              <GitCompare className="w-4 h-4 text-indigo-400" />
              Multi-Environment Drift Matrix
              {report?.projectName && (
                <span className="text-xs font-mono text-slate-400">({report.projectName})</span>
              )}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Compare self-hosted environments side-by-side, sync drifted flags safely with diff confirmation, or export GitOps <code className="text-indigo-300">flags.yaml</code>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs bg-slate-800 border border-slate-700 text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyDrifted}
                onChange={(e) => setOnlyDrifted(e.target.checked)}
                className="accent-indigo-500"
              />
              Drift Only ({report?.driftedFlags ?? 0})
            </label>
            <a
              href="/_devproxy/api/drift/yaml"
              download="flagsmith-flags.yaml"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white"
            >
              <Download className="w-3.5 h-3.5" /> Export flags.yaml
            </a>
            <button
              onClick={() => void loadDrift()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </div>
        </div>

        {report?.error ? (
          <div className="p-8 text-center text-xs text-amber-300">{report.error}</div>
        ) : loading && !report ? (
          <div className="p-12 text-center text-xs text-slate-400">
            Querying self-hosted Flagsmith Management API...
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/60 text-[11px] uppercase tracking-wider text-slate-400">
                  <th className="py-3 px-5">Feature Flag</th>
                  <th className="py-3 px-4">Status</th>
                  {envs.map((env) => (
                    <th key={env} className="py-3 px-4">
                      {env}
                    </th>
                  ))}
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 text-xs">
                {rows.map((row) => (
                  <tr
                    key={row.featureId}
                    className={row.hasDrift ? 'bg-amber-500/[0.04]' : 'hover:bg-slate-800/20'}
                  >
                    <td className="py-3.5 px-5 align-top">
                      <div className="font-mono font-semibold text-slate-50">{row.featureName}</div>
                      <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                        {row.featureType}
                      </div>
                      {row.hasDrift && (
                        <div className="mt-1.5 text-[11px] text-amber-300/90">
                          {row.driftReasons.join(' · ')}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4 align-top">
                      {row.hasDrift ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40">
                          <AlertTriangle className="w-3 h-3" /> DRIFT
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                          <CheckCircle2 className="w-3 h-3" /> SYNCED
                        </span>
                      )}
                    </td>
                    {envs.map((envName) => {
                      const snap = row.environments[envName];
                      if (!snap)
                        return (
                          <td key={envName} className="py-3.5 px-4 text-slate-600">
                            —
                          </td>
                        );
                      const weights = Object.entries(snap.multivariateWeights);
                      return (
                        <td key={envName} className="py-3.5 px-4 align-top font-mono">
                          <span
                            className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${
                              snap.enabled
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'bg-slate-800 text-slate-400'
                            }`}
                          >
                            {snap.enabled ? 'ON' : 'OFF'}
                          </span>
                          {snap.value !== null && (
                            <div className="text-[11px] text-slate-300 mt-1">
                              {String(snap.value)}
                            </div>
                          )}
                          {weights.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1.5">
                              {weights.map(([k, pct]) => (
                                <span
                                  key={k}
                                  className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/30"
                                >
                                  {k}: {pct}%
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                      );
                    })}
                    <td className="py-3.5 px-4 align-top text-right">
                      {row.hasDrift && envs.length >= 2 && (
                        <button
                          onClick={() => {
                            const defaultSrc = envs.includes('Staging') ? 'Staging' : envs[0];
                            const defaultDst = envs.includes('Production')
                              ? 'Production'
                              : envs[envs.length - 1];
                            setConfirmProd(false);
                            setSyncModal({ row, sourceEnv: defaultSrc, targetEnv: defaultDst });
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold hover:text-white cursor-pointer bg-slate-900 hover:bg-[var(--wb-hover)] text-slate-50 border border-slate-700"
                        >
                          <ArrowRightLeft className="w-3 h-3" /> Sync
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Actionable Drift Sync Confirmation Modal */}
      {syncModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-lg p-6 space-y-4 shadow-2xl">
            <h3 className="text-base font-bold text-slate-50">
              Sync Flag Across Self-Hosted Environments
            </h3>
            <p className="text-xs text-slate-400">
              Copy <code className="text-indigo-300">{syncModal.row.featureName}</code> enabled state
              and remote value via Flagsmith&apos;s Management API.
            </p>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="text-[10px] uppercase text-slate-400 font-semibold">Source</label>
                <select
                  value={syncModal.sourceEnv}
                  onChange={(e) => setSyncModal({ ...syncModal, sourceEnv: e.target.value })}
                  className="mt-1 w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100"
                >
                  {envs.map((e) => (
                    <option key={e} value={e}>
                      {e}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[10px] uppercase text-slate-400 font-semibold">Target</label>
                <select
                  value={syncModal.targetEnv}
                  onChange={(e) => {
                    setConfirmProd(false);
                    setSyncModal({ ...syncModal, targetEnv: e.target.value });
                  }}
                  className="mt-1 w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100"
                >
                  {envs.map((e) => (
                    <option key={e} value={e}>
                      {e}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {(() => {
              const srcSnap = syncModal.row.environments[syncModal.sourceEnv];
              const dstSnap = syncModal.row.environments[syncModal.targetEnv];
              return (
                <div className="grid grid-cols-2 gap-3 text-xs font-mono">
                  <div className="p-3 rounded-md bg-slate-950 border border-slate-800">
                    <div className="text-[10px] uppercase text-slate-500 mb-1">
                      Target Before ({syncModal.targetEnv})
                    </div>
                    <div>enabled: {String(dstSnap?.enabled)}</div>
                    <div>value: {String(dstSnap?.value)}</div>
                  </div>
                  <div className="p-3 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-emerald-200">
                    <div className="text-[10px] uppercase text-emerald-400 mb-1">
                      Target After (from {syncModal.sourceEnv})
                    </div>
                    <div>enabled: {String(srcSnap?.enabled)}</div>
                    <div>value: {String(srcSnap?.value)}</div>
                  </div>
                </div>
              );
            })()}

            {syncModal.targetEnv.toLowerCase().includes('prod') && (
              <label className="flex items-start gap-2 p-3 rounded-md text-xs cursor-pointer bg-slate-900 hover:bg-[var(--wb-hover)] text-slate-50 border border-slate-700">
                <input
                  type="checkbox"
                  checked={confirmProd}
                  onChange={(e) => setConfirmProd(e.target.checked)}
                  className="mt-0.5 accent-rose-500"
                />
                <span>
                  I understand this writes directly to <strong>Production</strong> in self-hosted
                  Flagsmith.
                </span>
              </label>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                onClick={() => setSyncModal(null)}
                className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-800 text-slate-300 hover:bg-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => void handleSyncConfirm()}
                disabled={
                  syncing ||
                  syncModal.sourceEnv === syncModal.targetEnv ||
                  (syncModal.targetEnv.toLowerCase().includes('prod') && !confirmProd)
                }
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer disabled:opacity-40"
              >
                {syncing ? 'Syncing...' : 'Confirm & Sync'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
