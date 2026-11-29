import React, { useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Download,
  Flag,
  RotateCcw,
  Server,
  Share2,
  Upload,
  Globe,
} from 'lucide-react';
import type { FlagOverride, ProxyStateSnapshot } from '../types';

interface FlagsTabProps {
  state: ProxyStateSnapshot;
  selectedSession: string;
  sessionOverrides: Record<string, FlagOverride>;
  totalOverridesCount: number;
  postApi: (path: string, body?: Record<string, unknown>) => Promise<unknown>;
  onToast: (msg: string) => void;
}

export function FlagsTab({
  state,
  selectedSession,
  sessionOverrides,
  totalOverridesCount,
  postApi,
  onToast,
}: FlagsTabProps) {
  const [customValues, setCustomValues] = useState<Record<string, string>>({});
  const [showSnippets, setShowSnippets] = useState(false);
  const [snippetLang, setSnippetLang] = useState<'js' | 'node' | 'python'>('js');
  const [copied, setCopied] = useState(false);
  const [pushModal, setPushModal] = useState<{
    flagName: string;
    upstreamEnabled: boolean;
    upstreamValue: unknown;
    enabled: boolean;
    value: string | number | boolean | null;
  } | null>(null);
  const [pushing, setPushing] = useState(false);

  const origin = window.location.origin;
  const snippets: Record<'js' | 'node' | 'python', string> = {
    js: `import flagsmith from '@flagsmith/flagsmith';

await flagsmith.init({
  environmentID: '${state.seedEnvKey || '<YOUR_CLIENT_ENV_KEY>'}',
  api: '${origin}/api/v1/',
  identity: 'visitor_123',
});`,
    node: `import { Flagsmith } from '@flagsmith/nodejs';

const flagsmith = new Flagsmith({
  environmentKey: process.env.FLAGSMITH_SERVER_KEY,
  apiUrl: '${origin}/api/v1/',
  enableLocalEvaluation: true,
  environmentRefreshIntervalSeconds: 5,
});`,
    python: `from flagsmith import Flagsmith

flagsmith = Flagsmith(
    environment_key=os.environ["FLAGSMITH_SERVER_KEY"],
    api_url="${origin}/api/v1/",
    enable_local_evaluation=True,
    environment_refresh_interval_seconds=5,
)`,
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(state.overrides, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'devproxy-overrides.json';
    a.click();
    URL.revokeObjectURL(url);
    onToast('Exported devproxy-overrides.json');
  };

  const handleShareLink = () => {
    const payload = Object.keys(sessionOverrides).length > 0
      ? { [selectedSession]: sessionOverrides }
      : state.overrides;
    const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
    const shareUrl = `${window.location.origin}/_inspector/?import=${encodeURIComponent(encoded)}`;
    void navigator.clipboard.writeText(shareUrl);
    onToast('Copied shareable override URL — teammates can open it to load these exact flags.');
  };

  const handlePushConfirm = async () => {
    if (!pushModal) return;
    setPushing(true);
    try {
      const res = (await postApi('/_devproxy/api/push', {
        environmentName: 'Development',
        flagName: pushModal.flagName,
        enabled: pushModal.enabled,
        value: pushModal.value,
      })) as { ok?: boolean; error?: string };
      if (res.ok) {
        await postApi('/_devproxy/api/overrides/clear', {
          sessionId: selectedSession,
          flagName: pushModal.flagName,
        });
        onToast(`Committed "${pushModal.flagName}" to self-hosted Flagsmith (Development).`);
        setPushModal(null);
      } else {
        onToast(`Push failed: ${res.error || 'Unknown error'}`);
      }
    } finally {
      setPushing(false);
    }
  };

  return (
    <section className="space-y-4">
      <div className="bg-slate-900/60 border border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-50">
              Auto-Discovered Flagsmith Flags ({state.discoveredFlags.length})
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Overrides apply only to <span className="font-mono text-indigo-300">{selectedSession}</span> — self-hosted Flagsmith stays untouched until you click <strong>Push</strong>.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setShowSnippets((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 text-slate-200 border border-slate-700 hover:bg-slate-700 cursor-pointer"
            >
              <Code2 className="w-3.5 h-3.5 text-indigo-400" /> SDK Snippets
            </button>
            {totalOverridesCount > 0 && (
              <button
                onClick={handleShareLink}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium hover:text-white cursor-pointer bg-slate-900 hover:bg-[var(--wb-hover)] text-slate-50 border border-slate-700"
              >
                <Share2 className="w-3.5 h-3.5" /> Share Link
              </button>
            )}
            <button
              onClick={handleExportJson}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 text-slate-200 border border-slate-700 hover:bg-slate-700 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Export JSON
            </button>
            {Object.keys(sessionOverrides).length > 0 && (
              <button
                onClick={() => postApi('/_devproxy/api/overrides/clear', { sessionId: selectedSession })}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer bg-slate-900 hover:bg-[var(--wb-hover)] text-slate-50 border border-slate-700"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset Session
              </button>
            )}
            {totalOverridesCount > 0 && (
              <button
                onClick={() => postApi('/_devproxy/api/overrides/clear', { all: true })}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 text-slate-300 border border-slate-700 hover:bg-slate-700 cursor-pointer"
              >
                Clear All
              </button>
            )}
          </div>
        </div>

        {showSnippets && (
          <div className="p-4 bg-slate-950/90 border-b border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex gap-1.5">
                {(
                  [
                    { id: 'js', label: 'JS / React (Remote)' },
                    { id: 'node', label: 'Node.js (Local Eval)' },
                    { id: 'python', label: 'Python (Local Eval)' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setSnippetLang(t.id)}
                    className={`px-2.5 py-1 rounded text-xs font-medium cursor-pointer ${
                      snippetLang === t.id
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-800 text-slate-400 hover:text-slate-50'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <button
                onClick={() => {
                  void navigator.clipboard.writeText(snippets[snippetLang]);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1800);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
            <pre className="p-3 rounded-md bg-slate-900 border border-slate-800 text-xs font-mono text-indigo-200 overflow-x-auto">
              {snippets[snippetLang]}
            </pre>
          </div>
        )}

        {state.discoveredFlags.length === 0 ? (
          <div className="p-12 text-center">
            <Flag className="w-10 h-10 text-slate-700 mx-auto mb-3" />
            <p className="text-sm font-medium text-slate-300">No flags discovered yet</p>
            <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
              Open the{' '}
              <a href="/demo/" target="_blank" rel="noreferrer" className="text-indigo-400 underline">
                CloudScale Demo App
              </a>{' '}
              or click <strong>Split-Screen A/B Preview</strong> above to trigger live Remote &amp; Local Evaluation SDK traffic.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-800/80">
            {state.discoveredFlags.map((flag) => {
              const ov = sessionOverrides[flag.name];
              const isOv = Boolean(ov);
              const effEnabled = ov?.enabled !== undefined ? ov.enabled : flag.upstreamEnabled;
              const effValue = ov?.value !== undefined ? ov.value : flag.upstreamValue;
              const draftVal =
                customValues[flag.name] !== undefined
                  ? customValues[flag.name]
                  : effValue === null || effValue === undefined
                    ? ''
                    : String(effValue);

              return (
                <div
                  key={flag.name}
                  className={`p-4 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 transition ${
                    isOv ? 'bg-amber-500/[0.06]' : 'hover:bg-slate-800/30'
                  }`}
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-slate-50">
                        {flag.name}
                      </span>
                      <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                        {flag.type}
                      </span>
                      {(flag.seenModes || []).includes('remote') && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
                          <Globe className="w-2.5 h-2.5" /> Client Remote
                        </span>
                      )}
                      {(flag.seenModes || []).includes('local-eval') && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/30">
                          <Server className="w-2.5 h-2.5" /> Server Local Eval
                        </span>
                      )}
                      {isOv && (
                        <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40">
                          Overridden
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
                      <span>
                        Upstream:{' '}
                        <strong className={flag.upstreamEnabled ? 'text-emerald-400' : 'text-slate-400'}>
                          {flag.upstreamEnabled ? 'ON' : 'OFF'}
                        </strong>
                        {flag.upstreamValue !== null && (
                          <>
                            {' '}
                            · <code className="text-slate-300">{String(flag.upstreamValue)}</code>
                          </>
                        )}
                      </span>
                      <span className="text-slate-700">|</span>
                      <span>{flag.evaluationCount} evals</span>
                    </div>

                    {flag.seenValues.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <span className="text-[11px] text-slate-500">Pin variant:</span>
                        {flag.seenValues.map((v) => {
                          const sv = String(v);
                          const active = String(effValue) === sv && isOv;
                          return (
                            <button
                              key={sv}
                              onClick={() => {
                                setCustomValues((prev) => ({ ...prev, [flag.name]: sv }));
                                void postApi('/_devproxy/api/overrides', {
                                  sessionId: selectedSession,
                                  flagName: flag.name,
                                  enabled: true,
                                  value: v,
                                });
                              }}
                              className={`px-2 py-0.5 rounded text-[11px] font-mono border transition cursor-pointer ${
                                active
                                  ? 'bg-amber-500 text-slate-950 border-amber-400 font-bold'
                                  : 'bg-slate-800/80 text-slate-300 border-slate-700 hover:border-indigo-500'
                              }`}
                            >
                              {sv}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={draftVal}
                        onChange={(e) =>
                          setCustomValues((prev) => ({ ...prev, [flag.name]: e.target.value }))
                        }
                        placeholder="Remote value..."
                        className="w-40 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
                      />
                      <button
                        onClick={() =>
                          postApi('/_devproxy/api/overrides', {
                            sessionId: selectedSession,
                            flagName: flag.name,
                            value: draftVal,
                          })
                        }
                        className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-indigo-600 text-slate-200 hover:text-white border border-slate-700 transition cursor-pointer"
                      >
                        Set
                      </button>
                    </div>

                    <button
                      onClick={() =>
                        postApi('/_devproxy/api/overrides', {
                          sessionId: selectedSession,
                          flagName: flag.name,
                          enabled: !effEnabled,
                        })
                      }
                      className={`w-14 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                        effEnabled
                          ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                          : 'bg-slate-700 text-slate-200 hover:bg-slate-600'
                      }`}
                    >
                      {effEnabled ? 'ON' : 'OFF'}
                    </button>

                    {isOv && state.managementConnected && (
                      <button
                        onClick={() =>
                          setPushModal({
                            flagName: flag.name,
                            upstreamEnabled: flag.upstreamEnabled,
                            upstreamValue: flag.upstreamValue,
                            enabled: effEnabled,
                            value: effValue,
                          })
                        }
                        title="Commit verified override to self-hosted Flagsmith Development environment"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold hover:text-white transition cursor-pointer bg-slate-900 hover:bg-[var(--wb-hover)] text-slate-50 border border-slate-700"
                      >
                        <Upload className="w-3.5 h-3.5" /> Push
                      </button>
                    )}

                    {isOv && (
                      <button
                        onClick={() => {
                          setCustomValues((prev) => {
                            const next = { ...prev };
                            delete next[flag.name];
                            return next;
                          });
                          void postApi('/_devproxy/api/overrides/clear', {
                            sessionId: selectedSession,
                            flagName: flag.name,
                          });
                        }}
                        title="Reset override"
                        className="p-1.5 rounded-lg cursor-pointer bg-slate-900 hover:bg-[var(--wb-hover)] text-slate-50 border border-slate-700"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Confirmation Diff Modal for Push to Flagsmith */}
      {pushModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-lg p-6 space-y-4 shadow-2xl">
            <h3 className="text-base font-bold text-slate-50">
              Commit Override to Self-Hosted Flagsmith
            </h3>
            <p className="text-xs text-slate-400">
              This will update <code className="text-indigo-300">{pushModal.flagName}</code> in
              Flagsmith&apos;s <strong>Development</strong> environment via the Management API.
            </p>
            <div className="grid grid-cols-2 gap-3 text-xs font-mono">
              <div className="p-3 rounded-md bg-slate-950 border border-slate-800">
                <div className="text-[10px] uppercase text-slate-500 mb-1">Before (Upstream)</div>
                <div>enabled: {String(pushModal.upstreamEnabled)}</div>
                <div>value: {String(pushModal.upstreamValue)}</div>
              </div>
              <div className="p-3 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-emerald-200">
                <div className="text-[10px] uppercase text-emerald-400 mb-1">After (Commit)</div>
                <div>enabled: {String(pushModal.enabled)}</div>
                <div>value: {String(pushModal.value)}</div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setPushModal(null)}
                className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-800 text-slate-300 hover:bg-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => void handlePushConfirm()}
                disabled={pushing}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer disabled:opacity-50"
              >
                {pushing ? 'Pushing...' : 'Confirm & Commit'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
