import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Columns2,
  ExternalLink,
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
import type { WorkbenchTab } from './components/JudgeTourBanner';
import { SideNav } from './components/side-nav';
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

function NavLabel({ icon: Icon, text }: { icon: React.ComponentType<{ className?: string }>; text: string }) {
  return (
    <span className="wb-navlabel">
      <Icon className="wb-navicon" aria-hidden="true" />
      {text}
    </span>
  );
}

export default function App() {
  const [state, setState] = useState<ProxyStateSnapshot | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [activeTab, setActiveTab] = useState<WorkbenchTab>('split');
  const [selectedSession, setSelectedSession] = useState<string>('default');
  const [toast, setToast] = useState<string | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    localStorage.getItem('devproxy-theme') === 'dark' ? 'dark' : 'light'
  );

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('devproxy-theme', theme);
  }, [theme]);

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
            showToast('Imported shared local flag overrides from URL.');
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
          <Radio className="w-5 h-5 animate-pulse text-slate-500" aria-hidden="true" />
          Connecting to DevProxy…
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

  const navItems = [
    { key: 'split', label: 'Split preview', icon: Columns2, badge: 0 },
    { key: 'audit', label: 'Experiment auditor', icon: ShieldCheck, badge: issueCount },
    { key: 'flags', label: 'Flags & overrides', icon: Sliders, badge: totalOverridesCount },
    { key: 'drift', label: 'Environment drift', icon: GitCompare, badge: 0 },
    { key: 'personas', label: 'Personas & chaos', icon: Users, badge: state.chaos.enabled ? 1 : 0 },
    { key: 'traffic', label: 'Live traffic', icon: Activity, badge: 0 },
  ] as const;

  const pageTitle = navItems.find((n) => n.key === activeTab)?.label ?? '';

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col md:flex-row">
      {/* Sidebar */}
      <aside className="wb-side md:w-60 md:shrink-0 md:sticky md:top-0 md:h-screen border-b md:border-b-0 md:border-r border-slate-800 px-3.5 py-5 flex flex-col gap-6">
        <a href="/" className="flex items-center gap-2.5 px-2 rounded-md no-underline" aria-label="DevProxy home">
          <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true">
            <rect x="1" y="1" width="30" height="30" rx="8" className="wb-logo-bg" />
            <rect x="6.5" y="11" width="19" height="10" rx="5" fill="none" className="wb-logo-fg" strokeWidth="1.8" />
            <circle cx="20.5" cy="16" r="3" className="wb-logo-dot" />
            <path d="M13 5.5v5M13 21.5v5" className="wb-logo-fg" strokeWidth="1.8" strokeLinecap="round" opacity="0.55" />
            <circle cx="13" cy="16" r="1.4" className="wb-logo-dot" opacity="0.55" />
          </svg>
          <div className="flex flex-col leading-tight">
            <span className="font-semibold text-[15px] tracking-tight text-slate-50">DevProxy</span>
            <span className="text-xs text-slate-500">for self-hosted Flagsmith</span>
          </div>
        </a>

        <SideNav
          label="Workbench"
          current={`#${activeTab}`}
          onNavigate={(href, event) => {
            event.preventDefault();
            setActiveTab(href.slice(1) as WorkbenchTab);
          }}
          groups={[
            {
              title: 'Preview',
              items: [
                { href: '#split', label: <NavLabel icon={Columns2} text="Split preview" /> },
                { href: '#flags', label: <NavLabel icon={Sliders} text="Flags & overrides" />, tag: totalOverridesCount || undefined },
                { href: '#personas', label: <NavLabel icon={Users} text="Personas & chaos" />, tag: state.chaos.enabled ? 'on' : undefined },
              ],
            },
            {
              title: 'Analyse',
              items: [
                { href: '#audit', label: <NavLabel icon={ShieldCheck} text="Experiment auditor" />, tag: issueCount || undefined },
                { href: '#drift', label: <NavLabel icon={GitCompare} text="Environment drift" /> },
                { href: '#traffic', label: <NavLabel icon={Activity} text="Live traffic" /> },
              ],
            },
          ]}
        />

        <div className="hidden md:flex mt-auto border-t border-slate-800 pt-4 px-2.5 flex-col gap-3">
          <div className="flex items-center justify-between gap-2 text-[13px]">
            <span className="font-medium text-slate-300">Dark mode</span>
            <button
              type="button"
              role="switch"
              aria-checked={theme === 'dark'}
              aria-label="Dark mode"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              className={`relative inline-flex items-center w-10 h-[23px] p-[3px] rounded-full transition-colors cursor-pointer ${
                theme === 'dark' ? 'bg-slate-50' : 'bg-slate-700'
              }`}
            >
              <span
                className={`w-[17px] h-[17px] rounded-full bg-slate-950 shadow transition-transform ${
                  theme === 'dark' ? 'translate-x-[17px]' : ''
                }`}
              />
            </button>
          </div>
          <div className="flex items-center gap-2 text-[13px]">
            <span
              aria-hidden="true"
              className={`w-2 h-2 rounded-full ${state.upstreamReachable ? 'bg-emerald-500' : 'bg-rose-500'}`}
            />
            <span className="font-medium text-slate-200">
              {state.upstreamReachable ? 'Upstream connected' : 'Upstream unreachable'}
            </span>
          </div>
          <span className="font-mono text-xs text-slate-500 break-all">
            {state.upstreamUrl.replace(/^https?:\/\//, '')}
            {wsConnected ? ' · live' : ' · reconnecting'}
          </span>
        </div>
      </aside>

      {/* Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="flex flex-wrap items-center justify-between gap-3 px-5 sm:px-8 py-3.5 border-b border-slate-800 bg-slate-900">
          <div className="flex flex-wrap items-center gap-2 text-[13px] text-slate-400">
            <a href="/" className="inline-flex items-center h-8 px-2.5 -ml-2.5 rounded-md text-slate-300 hover:text-slate-50 hover:bg-[var(--wb-hover)] no-underline">
              ← Site
            </a>
            <span aria-hidden="true" className="text-slate-700">|</span>
            <span>CloudScale SaaS</span>
            <span aria-hidden="true" className="text-slate-700">/</span>
            <span className="text-slate-50 font-medium">Development</span>
            {(activeTab === 'flags' || activeTab === 'personas') && (
              <label className="ml-2 inline-flex items-center gap-2">
                <span className="sr-only">Target session</span>
                <select
                  value={selectedSession}
                  onChange={(e) => setSelectedSession(e.target.value)}
                  className="h-8 bg-slate-900 border border-slate-700 rounded-md px-2 text-xs font-mono text-slate-50 focus:outline-none focus:border-slate-50"
                >
                  {state.sessions.map((s) => (
                    <option key={s.sessionId} value={s.sessionId}>
                      {s.sessionId === 'default'
                        ? 'session: default (all tabs)'
                        : `session: ${s.sessionId} (${s.overrideCount} overrides)`}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {state.chaos.enabled && (
              <span className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md text-xs font-semibold bg-rose-500/10 text-rose-400 border border-rose-500/30">
                <Flame className="w-3.5 h-3.5" aria-hidden="true" />
                Chaos on: {state.chaos.mode}
              </span>
            )}
            <button
              onClick={() => setActiveTab('audit')}
              className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-md text-xs font-semibold border transition cursor-pointer ${scoreColor}`}
            >
              {state.audit.status === 'healthy' ? (
                <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              ) : (
                <ShieldAlert className="w-4 h-4" aria-hidden="true" />
              )}
              Health {state.audit.score}/100
            </button>
            <a
              href="/demo/"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-md text-[13px] font-medium bg-slate-50 hover:bg-slate-300 text-slate-950 transition"
            >
              Demo app <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          </div>
        </header>

        <main className="w-full max-w-[1240px] px-5 sm:px-8 pt-7 pb-12 flex-1 flex flex-col gap-5">
          <h1 className="text-[26px] font-semibold tracking-tight text-slate-50 m-0">{pageTitle}</h1>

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
      </div>

      {toast && (
        <div role="status" className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-md bg-slate-50 text-slate-950 text-[13px] font-medium shadow-2xl">
          {toast}
        </div>
      )}
    </div>
  );
}
