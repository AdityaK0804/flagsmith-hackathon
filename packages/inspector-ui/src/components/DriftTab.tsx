import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  GitCompare,
  RefreshCw,
} from 'lucide-react';
import type { MultiEnvDriftReport } from '../types';

export function DriftTab() {
  const [report, setReport] = useState<MultiEnvDriftReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [onlyDrifted, setOnlyDrifted] = useState(false);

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

  const rows = (report?.rows || []).filter((r) => (onlyDrifted ? r.hasDrift : true));

  return (
    <section className="space-y-4">
      <div className="bg-slate-900/60 border border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <GitCompare className="w-4 h-4 text-indigo-400" />
              Multi-Environment Drift Matrix
              {report?.projectName && (
                <span className="text-xs font-mono text-slate-400">({report.projectName})</span>
              )}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Live comparison across all self-hosted Flagsmith environments — spot 2 AM Staging vs. Production mismatches instantly.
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
                  {(report?.environmentOrder || []).map((env) => (
                    <th key={env} className="py-3 px-4">
                      {env}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 text-xs">
                {rows.map((row) => (
                  <tr
                    key={row.featureId}
                    className={row.hasDrift ? 'bg-amber-500/[0.04]' : 'hover:bg-slate-800/20'}
                  >
                    <td className="py-3.5 px-5 align-top">
                      <div className="font-mono font-semibold text-white">{row.featureName}</div>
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
                    {(report?.environmentOrder || []).map((envName) => {
                      const snap = row.environments[envName];
                      if (!snap) return <td key={envName} className="py-3.5 px-4 text-slate-600">—</td>;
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
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
