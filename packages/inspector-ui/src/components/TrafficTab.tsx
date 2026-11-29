import React, { useState } from 'react';
import { Trash2, Zap } from 'lucide-react';
import type { TrafficEntry } from '../types';

interface TrafficTabProps {
  traffic: TrafficEntry[];
  postApi: (path: string, body?: Record<string, unknown>) => Promise<unknown>;
}

export function TrafficTab({ traffic, postApi }: TrafficTabProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [kindFilter, setKindFilter] = useState<string>('all');

  const filtered =
    kindFilter === 'all' ? traffic : traffic.filter((t) => t.kind === kindFilter);

  return (
    <section className="bg-slate-900/60 border border-slate-800 rounded-lg overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-50">
            Live Flagsmith API Traffic Stream ({filtered.length})
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Inspect Remote Evaluation, Local Evaluation (<code className="text-indigo-300">/environment-document/</code>), and Experiment Events with Upstream vs. Served diffs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex bg-slate-950 border border-slate-800 rounded-lg p-0.5 text-[11px]">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'identities', label: 'Identities' },
                { id: 'environment-document', label: 'Local Eval' },
                { id: 'events', label: 'Events' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                onClick={() => setKindFilter(f.id)}
                className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                  kindFilter === f.id
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <button
            onClick={() => postApi('/_devproxy/api/traffic/clear')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" /> Clear
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="p-12 text-center text-xs text-slate-500">No matching proxied requests yet.</div>
      ) : (
        <div className="divide-y divide-slate-800/80">
          {filtered.map((entry) => {
            const expanded = expandedId === entry.id;
            const statusOk = entry.status >= 200 && entry.status < 300;
            return (
              <div key={entry.id} className="hover:bg-slate-800/30 transition">
                <button
                  onClick={() => setExpandedId(expanded ? null : entry.id)}
                  className="w-full px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-left cursor-pointer"
                >
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className={`font-mono font-bold px-2 py-0.5 rounded ${
                        statusOk
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-rose-500/15 text-rose-300'
                      }`}
                    >
                      {entry.status}
                    </span>
                    <span className="font-mono text-indigo-300 font-semibold">{entry.method}</span>
                    <span className="font-mono text-slate-200">{entry.path}</span>
                    {entry.kind === 'environment-document' && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-violet-500/20 text-violet-300">
                        LOCAL EVAL
                      </span>
                    )}
                    <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-slate-800 text-slate-400">
                      {entry.sessionId}
                    </span>
                    {entry.identifier && (
                      <span className="font-mono text-[11px] text-slate-400">
                        id={entry.identifier}
                      </span>
                    )}
                    {entry.eventName && (
                      <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded bg-violet-500/20 text-violet-300">
                        <Zap className="w-3 h-3" /> {entry.eventName}
                      </span>
                    )}
                    {entry.overridesApplied > 0 && (
                      <span className="text-[11px] px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-semibold">
                        {entry.overridesApplied} overridden
                      </span>
                    )}
                    {entry.chaosInjected && (
                      <span className="text-[11px] px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 font-semibold">
                        chaos:{entry.chaosInjected}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3 text-[11px] font-mono text-slate-500">
                    <span>{entry.durationMs}ms</span>
                    <span>{new Date(entry.timestamp).toLocaleTimeString()}</span>
                  </div>
                </button>

                {expanded && (
                  <div className="px-5 pb-4 pt-1 bg-slate-950/60 border-t border-slate-800/60 space-y-2">
                    {entry.rawSummary && (
                      <div className="text-xs text-amber-300 font-mono">{entry.rawSummary}</div>
                    )}
                    {entry.flagDiffs && entry.flagDiffs.length > 0 ? (
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 pt-1">
                        {entry.flagDiffs.map((d) => (
                          <div
                            key={d.name}
                            className={`p-2.5 rounded-lg border text-xs font-mono ${
                              d.overridden
                                ? 'bg-amber-500/10 border-amber-500/40'
                                : 'bg-slate-900 border-slate-800'
                            }`}
                          >
                            <div className="font-bold text-slate-50">{d.name}</div>
                            <div className="text-[11px] text-slate-400 mt-1">
                              Upstream: {d.upstreamEnabled ? 'ON' : 'OFF'} ({String(d.upstreamValue)})
                            </div>
                            {d.overridden && (
                              <div className="text-[11px] text-amber-300 mt-0.5">
                                Served: {d.effectiveEnabled ? 'ON' : 'OFF'} ({String(d.effectiveValue)})
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-xs text-slate-500">No flag payload in this request.</div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
