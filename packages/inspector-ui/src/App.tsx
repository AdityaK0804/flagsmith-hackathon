import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Columns2,
  ExternalLink,
  Flag,
  Flame,
  GitCompare,
  Radio,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Users,
} from 'lucide-react';
import { AuditorTab } from './components/AuditorTab';
import { DriftTab } from './components/DriftTab';
import { FlagsTab } from './components/FlagsTab';
import { JudgeTourBanner, type WorkbenchTab } from './components/JudgeTourBanner';
import { PersonasChaosTab } from './components/PersonasChaosTab';
import { SplitPreviewTab } from './components/SplitPreviewTab';
import { TrafficTab } from './components/TrafficTab';
import type { ProxyStateSnapshot } from './types';

async function postApi(path: string, body: Record<string, unknown> = {}) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return res.json();
}

export default function App() {
  const [state, setState] = useState<ProxyStateSnapshot | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [activeTab, setActiveTab] = useState<WorkbenchTab>('split');
  const [selectedSession, setSelectedSession] = useState<string>('default');
  const [showTour, setShowTour] = useState(true);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 4000);
  };

  // Support 1-click shareable override links: /_inspector/?import=<base64>
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const imported = params.get('import');
      if (imported) {
        const decoded = JSON.parse(decodeURIComponent(escape(atob(imported))));
        if (decoded && typeof decoded === 'object') {
          void postApi('/_devproxy/api/overrides/import', { overrides: decoded }).then(() => {
            setActiveTab('flags');
            showToast('Imported shared local flag overrides from URL!');
            window.history.replaceState({}, '', window.location.pathname);
          });
        }
      }
    } catch {
      // ignore invalid import param
    }
  }, []);

  useEffect(() => {
    let ws: WebSocket | null = null;
    let timer: number | undefined;

    const loadInitial = async () => {
      try {
        const res = await fetch('/_devproxy/api/state');
        if (res.ok) setState(await res.json());
      } catch {
        // retry via ws
      }
    };

    const connect = () => {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${proto}//${window.location.host}/_devproxy/ws`);
      ws.onopen = () => setWsConnected(true);
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === 'state') setState(msg.payload);
        } catch {
          // ignore
        }
      };
      ws.onclose = () => {
        setWsConnected(false);
        timer = window.setTimeout(connect, 2000);
      };
    };

    void loadInitial();
    connect();

    return () => {
      if (timer) window.clearTimeout(timer);
      ws?.close();
    };
  }, []);

  useEffect(() => {
    if (!state) return;
    const exists = state.sessions.some((s) => s.sessionId === selectedSession);
    if (!exists) setSelectedSession('default');
  }, [state, selectedSession]);

  const sessionOverrides = useMemo(
    () => state?.overrides[selectedSession] ?? {},
    [state, selectedSession]
  );

  const activePersonaId = state?.activePersonas[selectedSession] ?? null;
  const totalOverridesCount = useMemo(() => {
    if (!state) return 0;
    return Object.values(state.overrides).reduce(
      (sum, map) => sum + Object.keys(map).length,
      0
    );
  }, [state]);

  if (!state) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-300">
        <div className="flex items-center gap-3 text-sm">
          <Radio className="w-5 h-5 animate-pulse text-indigo-400" />
          Connecting to Flagsmith DevProxy Workbench...
        </div>
      </div>
    );
  }

  const scoreColor =
    state.audit.status === 'critical'
      ? 'text-rose-400 bg-rose-500/10 border-rose-500/30'
      : state.audit.status === 'warning'
        ? 'text-amber-300 bg-amber-500/10 border-amber-500/30'
        : 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30';

  const issueCount = state.audit.findings.filter(
    (f) => f.severity === 'critical' || f.severity === 'warning'
  ).length;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Unified Header */}
      <header className="border-b border-slate-800/80 bg-slate-900/75 backdrop-blur sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center shadow-lg shadow-indigo-500/20">
              <Flag className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-bold text-base tracking-tight text-white">
                  Flagsmith DevProxy
                </h1>
                <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                  Workbench v3.0
                </span>
              </div>
              <div className="flex items-center gap-3 text-xs text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      state.upstreamReachable ? 'bg-emerald-400' : 'bg-rose-500'
                    }`}
                  />
                  Self-Hosted Flagsmith Connected
                </span>
                <span className="hidden sm:inline-flex items-center gap-1">
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      wsConnected ? 'bg-emerald-400 animate-pulse' : 'bg-slate-600'
                    }`}
                  />
                  {wsConnected ? 'Live' : 'Reconnecting'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {state.chaos.enabled && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-rose-500/20 text-rose-300 border border-rose-500/40 animate-pulse">
                <Flame className="w-3.5 h-3.5" />
                Chaos: {state.chaos.mode.toUpperCase()}
              </span>
            )}

            <button
              onClick={() => setActiveTab('audit')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${scoreColor}`}
            >
              {state.audit.status === 'healthy' ? (
                <ShieldCheck className="w-4 h-4" />
              ) : (
                <ShieldAlert className="w-4 h-4" />
              )}
              Health: {state.audit.score}/100
            </button>

            <a
              href="/demo/"
              target="_blank"
              rel="noreferrer"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition"
            >
              Popout Demo <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-5 flex-1 flex flex-col gap-5">
        {showTour && (
          <JudgeTourBanner
            activeTab={activeTab}
            onSelectTab={setActiveTab}
            onDismiss={() => setShowTour(false)}
          />
        )}

        {/* Nav Tabs + Session Selector */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="flex flex-wrap bg-slate-900 border border-slate-800 rounded-xl p-1 gap-1 self-start">
            {(
              [
                { key: 'split', label: 'Split A/B Preview', icon: Columns2, badge: 0 },
                { key: 'audit', label: 'Experiment Auditor', icon: ShieldCheck, badge: issueCount },
                { key: 'flags', label: 'Flags & Overrides', icon: Sliders, badge: totalOverridesCount },
                { key: 'drift', label: 'Multi-Env Drift', icon: GitCompare, badge: 0 },
                { key: 'personas', label: 'Personas & Chaos', icon: Users, badge: state.chaos.enabled ? 1 : 0 },
                { key: 'traffic', label: 'Live Traffic', icon: Activity, badge: state.recentTraffic.length },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              const active = activeTab === t.key;
              return (
                <button
                  key={t.key}
                  onClick={() => setActiveTab(t.key)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    active
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/70'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                  {t.badge > 0 && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                        active ? 'bg-white/20 text-white' : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {t.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {(activeTab === 'flags' || activeTab === 'personas') && (
            <div className="flex items-center gap-2">
              <label className="text-xs text-slate-400 font-medium">Target Session:</label>
              <select
                value={selectedSession}
                onChange={(e) => setSelectedSession(e.target.value)}
                className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
              >
                {state.sessions.map((s) => (
                  <option key={s.sessionId} value={s.sessionId}>
                    {s.sessionId === 'default'
                      ? 'default (Global + Local Eval)'
                      : `${s.sessionId} (${s.overrideCount} ov · ${s.requestCount} reqs)`}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {activeTab === 'split' && <SplitPreviewTab state={state} postApi={postApi} />}
        {activeTab === 'audit' && (
          <AuditorTab audit={state.audit} postApi={postApi} onToast={showToast} />
        )}
        {activeTab === 'flags' && (
          <FlagsTab
            state={state}
            selectedSession={selectedSession}
            sessionOverrides={sessionOverrides}
            totalOverridesCount={totalOverridesCount}
            postApi={postApi}
            onToast={showToast}
          />
        )}
        {activeTab === 'drift' && <DriftTab onToast={showToast} />}
        {activeTab === 'personas' && (
          <PersonasChaosTab
            state={state}
            selectedSession={selectedSession}
            activePersonaId={activePersonaId}
            postApi={postApi}
            onToast={showToast}
          />
        )}
        {activeTab === 'traffic' && (
          <TrafficTab traffic={state.recentTraffic} postApi={postApi} />
        )}
      </main>

      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl bg-slate-900 border border-indigo-500/50 text-indigo-200 text-xs font-medium shadow-2xl">
          {toast}
        </div>
      )}
    </div>
  );
}
