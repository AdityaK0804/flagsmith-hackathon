import { createFlagsmithInstance } from '@flagsmith/flagsmith';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bug,
  Check,
  ExternalLink,
  Layers,
  Play,
  RefreshCw,
  Scale,
  Server,
  ShieldCheck,
  Sparkles,
  Tag,
  WifiOff,
  ZapOff,
} from 'lucide-react';

declare global {
  interface Window {
    __FLAGSMITH_DEVPROXY_SESSION__?: string;
  }
}

interface EvaluatedFlag {
  enabled: boolean;
  value: string | number | boolean | null;
}

type FlagMap = Record<string, EvaluatedFlag>;

interface BackendQuote {
  ready: boolean;
  sdk: string;
  pollWarning?: string | null;
  evaluatedFlags?: {
    api_priority_queue?: { enabled: boolean; value: string };
    checkout_discount_banner?: { enabled: boolean; value: string | null };
    enterprise_concierge_banner?: { enabled: boolean };
  };
  quote?: {
    slaTier: string;
    discountApplied: string;
    promoCode: string | null;
  };
}

const DEFAULT_FLAGS: FlagMap = {
  pricing_cta_experiment: { enabled: true, value: 'control' },
  hero_headline_experiment: { enabled: true, value: 'ship_faster' },
  enterprise_concierge_banner: { enabled: false, value: null },
  checkout_discount_banner: { enabled: false, value: null },
};

function getPersistentVisitorId(): string {
  const params = new URLSearchParams(window.location.search);
  const forcedSession = params.get('_devproxy_session');
  if (forcedSession) return `visitor_${forcedSession}`;
  const key = 'cloudscale_visitor_id';
  let id = localStorage.getItem(key);
  if (!id) {
    id = `visitor_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(key, id);
  }
  return id;
}

function getTabSessionId(): string {
  const params = new URLSearchParams(window.location.search);
  const forced = params.get('_devproxy_session');
  if (forced && forced.trim()) return forced.trim();
  if (window.__FLAGSMITH_DEVPROXY_SESSION__) return window.__FLAGSMITH_DEVPROXY_SESSION__;
  const key = 'flagsmith_devproxy_session';
  let id = sessionStorage.getItem(key);
  if (!id) {
    id = `tab-${Math.random().toString(36).slice(2, 6)}`;
    sessionStorage.setItem(key, id);
  }
  return id;
}

export default function App() {
  const isEmbed = new URLSearchParams(window.location.search).get('_devproxy_embed') === '1';
  const [envKey, setEnvKey] = useState<string>('');
  const [visitorId] = useState<string>(() => getPersistentVisitorId());
  const [sessionId] = useState<string>(() => getTabSessionId());
  const [flags, setFlags] = useState<FlagMap>(DEFAULT_FLAGS);
  const [backendQuote, setBackendQuote] = useState<BackendQuote | null>(null);
  const [fallbackActive, setFallbackActive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const fsClientRef = useRef(createFlagsmithInstance());
  const initializedRef = useRef(false);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 3800);
  };

  // Auto-discover seeded Flagsmith environment key via same-origin bootstrap
  useEffect(() => {
    fetch('/_devproxy/api/bootstrap')
      .then((r) => r.json())
      .then((data) => {
        if (data.environmentKey) {
          setEnvKey(data.environmentKey);
        } else {
          setFallbackActive(true);
          setLoading(false);
        }
      })
      .catch(() => {
        setFallbackActive(true);
        setLoading(false);
      });
  }, []);

  const syncFlagsFromSdk = useCallback(() => {
    const client = fsClientRef.current;
    const all = client.getAllFlags();
    const next: FlagMap = { ...DEFAULT_FLAGS };
    for (const [k, v] of Object.entries(all || {})) {
      next[k] = {
        enabled: Boolean(v.enabled),
        value: (v.value as string | number | boolean | null) ?? null,
      };
    }
    setFlags(next);
  }, []);

  const fetchBackendLocalEval = useCallback(async () => {
    try {
      const res = await fetch(
        `/demo-api/checkout-quote?userId=${encodeURIComponent(visitorId)}&plan=free`
      );
      if (res.ok) {
        setBackendQuote(await res.json());
      }
    } catch {
      // ignore if standalone without backend
    }
  }, [visitorId]);

  const refreshAll = useCallback(async () => {
    if (!envKey) return;
    setLoading(true);
    const client = fsClientRef.current;
    try {
      if (!initializedRef.current) {
        await client.init({
          environmentID: envKey,
          api: `${window.location.origin}/api/v1/`,
          identity: visitorId,
          traits: { plan: 'free' },
          customHeaders: { 'X-DevProxy-Session': sessionId },
          defaultFlags: DEFAULT_FLAGS,
          onChange: () => {
            syncFlagsFromSdk();
          },
          onError: () => {
            setFlags(DEFAULT_FLAGS);
            setFallbackActive(true);
          },
        });
        initializedRef.current = true;
      } else {
        await client.getFlags();
      }
      syncFlagsFromSdk();
      setFallbackActive(false);
    } catch {
      setFlags(DEFAULT_FLAGS);
      setFallbackActive(true);
    } finally {
      void fetchBackendLocalEval();
      setLoading(false);
    }
  }, [envKey, fetchBackendLocalEval, sessionId, syncFlagsFromSdk, visitorId]);

  useEffect(() => {
    if (envKey) void refreshAll();
  }, [envKey, refreshAll]);

  // Auto-refresh whenever DevProxy broadcasts a state/override/persona/chaos change
  useEffect(() => {
    const onChange = () => {
      void refreshAll();
    };
    window.addEventListener('flagsmith-devproxy:change', onChange);

    // Also subscribe directly via WS when embedded without widget pill
    let ws: WebSocket | null = null;
    if (isEmbed) {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${proto}//${window.location.host}/_devproxy/ws`);
      let lastOverrideHash = '';
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === 'state') {
            const p = msg.payload;
            const relevant = JSON.stringify({
              ov: p.overrides?.[sessionId] || {},
              def: p.overrides?.default || {},
              persona: p.activePersonas?.[sessionId] || null,
              chaos: p.chaos,
            });
            if (lastOverrideHash && relevant !== lastOverrideHash) {
              void refreshAll();
            }
            lastOverrideHash = relevant;
          }
        } catch {
          // ignore
        }
      };
    }

    return () => {
      window.removeEventListener('flagsmith-devproxy:change', onChange);
      ws?.close();
    };
  }, [isEmbed, refreshAll, sessionId]);

  const trackConversion = async (eventName: string, plan: string) => {
    if (!envKey) return;
    try {
      await fetch('/api/v1/events/', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Environment-Key': envKey,
          'X-DevProxy-Session': sessionId,
        },
        body: JSON.stringify({
          event_name: eventName,
          identifier: visitorId,
          properties: {
            plan,
            pricing_variant: flags.pricing_cta_experiment?.value ?? 'control',
          },
        }),
      });
      showToast(`Tracked "${eventName}" for ${plan} via DevProxy!`);
    } catch {
      showToast('Event tracking queued (upstream offline)');
    }
  };

  // QA Scenario 1: Healthy 50/50 Traffic with real lift on annual_first (shows Bayesian CI!)
  const simulateHealthyTraffic = async () => {
    if (!envKey || busyAction) return;
    setBusyAction('healthy');
    try {
      for (let i = 1; i <= 60; i++) {
        const uid = `sim_healthy_${Date.now().toString(36)}_${i}`;
        const res = await fetch('/api/v1/identities/', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Environment-Key': envKey,
            'X-DevProxy-Session': `sim-ok-${i}`,
          },
          body: JSON.stringify({ identifier: uid, traits: [] }),
        });
        if (!res.ok) continue;
        const data = await res.json();
        const pricing = (data.flags || []).find(
          (f: { feature?: { name?: string }; feature_state_value?: string }) =>
            f.feature?.name === 'pricing_cta_experiment'
        );
        const variant = pricing?.feature_state_value || 'control';
        // Realistic conversion rates: annual_first ~42%, monthly_first ~18%
        const convertProb = variant === 'annual_first' ? 0.42 : 0.18;
        if (Math.random() < convertProb) {
          await fetch('/api/v1/events/', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Environment-Key': envKey,
              'X-DevProxy-Session': `sim-ok-${i}`,
            },
            body: JSON.stringify({ event_name: 'checkout_started', identifier: uid }),
          });
        }
      }
      showToast('Simulated 60 users! Check Experiment Auditor for Bayesian 95% Credible Intervals.');
    } finally {
      setBusyAction(null);
    }
  };

  // QA Scenario 2: Unstable Identifier Bug
  const triggerUnstableIdBug = async () => {
    if (!envKey || busyAction) return;
    setBusyAction('unstable');
    try {
      for (let i = 0; i < 4; i++) {
        await fetch('/api/v1/identities/', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Environment-Key': envKey,
            'X-DevProxy-Session': sessionId,
          },
          body: JSON.stringify({
            identifier: `broken_rand_${Math.random().toString(36).slice(2, 8)}`,
            traits: [],
          }),
        });
      }
      showToast('Triggered Unstable Identifier bug! Check Experiment Auditor.');
    } finally {
      setBusyAction(null);
    }
  };

  // QA Scenario 3: Metric Event Name Typo Bug (mismatch vs Flagsmith Experiment Metric)
  const triggerEventTypoBug = async () => {
    if (!envKey || busyAction) return;
    setBusyAction('typo');
    try {
      await fetch('/api/v1/events/', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Environment-Key': envKey,
          'X-DevProxy-Session': sessionId,
        },
        body: JSON.stringify({
          event_name: 'checkout_click_typo',
          identifier: 'unexposed_orphan_user_99',
        }),
      });
      showToast('Fired mismatched event "checkout_click_typo" — Auditor caught Event Mismatch + Orphan Conversion!');
    } finally {
      setBusyAction(null);
    }
  };

  // QA Scenario 4: Sample Ratio Mismatch (SRM) via pinned override on 35 sessions
  const triggerSrmBug = async () => {
    if (!envKey || busyAction) return;
    setBusyAction('srm');
    try {
      await fetch('/_devproxy/api/overrides', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: 'srm-skew-sim',
          flagName: 'pricing_cta_experiment',
          enabled: true,
          value: 'annual_first',
        }),
      });
      for (let i = 0; i < 36; i++) {
        await fetch('/api/v1/identities/', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Environment-Key': envKey,
            'X-DevProxy-Session': 'srm-skew-sim',
          },
          body: JSON.stringify({ identifier: `srm_user_${i}`, traits: [] }),
        });
      }
      await fetch('/_devproxy/api/overrides/clear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: 'srm-skew-sim' }),
      });
      showToast('Simulated skewed 85/15 split — check Pearson χ² SRM Alert in Experiment Auditor!');
    } finally {
      setBusyAction(null);
    }
  };

  const pricingVariant = String(flags.pricing_cta_experiment?.value || 'control');
  const heroVariant = String(flags.hero_headline_experiment?.value || 'ship_faster');
  const showEnterpriseBanner = Boolean(flags.enterprise_concierge_banner?.enabled);
  const showDiscount = Boolean(flags.checkout_discount_banner?.enabled);
  const discountCode = String(flags.checkout_discount_banner?.value || 'TOGGLE25');

  const isAnnualFirst = pricingVariant === 'annual_first';
  const isMonthlyFirst = pricingVariant === 'monthly_first';

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Real Flagsmith Enterprise Segment Banner */}
      {showEnterpriseBanner && (
        <div className="bg-gradient-to-r from-indigo-600 via-violet-600 to-fuchsia-600 text-white px-4 py-2 text-center text-xs font-semibold flex items-center justify-center gap-2">
          <Sparkles className="w-4 h-4 shrink-0" />
          <span>
            Enterprise Segment Active:{' '}
            {String(
              flags.enterprise_concierge_banner?.value ||
                'Priority Enterprise Concierge + 99.99% SLA Included'
            )}
          </span>
        </div>
      )}

      {/* Chaos Outage Graceful Fallback Banner */}
      {fallbackActive && (
        <div className="bg-rose-500/15 border-b border-rose-500/30 text-rose-200 px-4 py-2 text-center text-xs font-medium flex items-center justify-center gap-2">
          <WifiOff className="w-4 h-4 text-rose-400 shrink-0" />
          <span>
            <strong>Graceful SDK Fallback Active (defaultFlags):</strong> Flagsmith unreachable / Chaos Mode ON — UI running safely on defaults!
          </span>
        </div>
      )}

      {/* Top Nav */}
      {!isEmbed && (
        <nav className="border-b border-slate-800/80 bg-slate-900/50 backdrop-blur">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 h-15 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-indigo-600 flex items-center justify-center font-black text-white">
                C
              </div>
              <span className="font-bold text-base tracking-tight">CloudScale</span>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-800 text-indigo-300 border border-slate-700">
                @flagsmith/flagsmith v12
              </span>
              <span className="hidden sm:inline text-[11px] font-mono px-2 py-0.5 rounded bg-slate-900 text-slate-400 border border-slate-800">
                {sessionId}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => void refreshAll()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
              <a
                href="/_inspector/"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white"
              >
                Open Workbench <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </nav>
      )}

      <main className={`max-w-5xl mx-auto px-4 sm:px-6 ${isEmbed ? 'py-6' : 'py-10'} flex-1 w-full`}>
        {/* Hero */}
        <div className="text-center max-w-2xl mx-auto space-y-3">
          <div className="inline-flex flex-wrap items-center justify-center gap-1.5 px-3 py-1 rounded-full bg-indigo-500/10 border border-indigo-500/30 text-indigo-300 text-[11px] font-mono">
            <span>hero={heroVariant}</span>
            <span>·</span>
            <span>pricing={pricingVariant}</span>
          </div>

          <h1 className={`${isEmbed ? 'text-2xl sm:text-3xl' : 'text-4xl sm:text-5xl'} font-extrabold tracking-tight text-white`}>
            {heroVariant === 'zero_downtime'
              ? 'Zero-Downtime Releases Backed by Real Data.'
              : 'Ship Features 10x Faster Without Breaking Prod.'}
          </h1>

          <p className="text-slate-400 text-sm sm:text-base">
            {heroVariant === 'zero_downtime'
              ? 'Powered by self-hosted Flagsmith Experimentation with live SRM & Bayesian Credible Interval verification.'
              : 'Toggle features per tab, test Enterprise segments, and audit A/B wiring across Remote & Local Evaluation SDKs.'}
          </p>

          {showDiscount && (
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-semibold">
              <Tag className="w-3.5 h-3.5" />
              Promo Code:{' '}
              <code className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-200 font-mono font-bold">
                {discountCode}
              </code>
            </div>
          )}
        </div>

        {/* Pricing Cards (driven by pricing_cta_experiment multivariate flag) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mt-8">
          {/* Annual Card */}
          <div
            className={`rounded-2xl p-6 border flex flex-col justify-between transition ${
              isAnnualFirst
                ? 'bg-gradient-to-b from-indigo-950/70 to-slate-900 border-indigo-500 shadow-xl shadow-indigo-500/10 md:order-1'
                : 'bg-slate-900/60 border-slate-800 md:order-2'
            }`}
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-bold text-white">Pro Annual</h3>
                {isAnnualFirst && (
                  <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-indigo-500 text-white">
                    Best Value · Save 30%
                  </span>
                )}
              </div>
              <div className="mt-3 flex items-baseline gap-1">
                <span className="text-3xl font-extrabold text-white">$29</span>
                <span className="text-xs text-slate-400">/mo billed yearly</span>
              </div>
              <ul className="mt-5 space-y-2 text-xs text-slate-300">
                <li className="flex items-center gap-2">
                  <Check className="w-3.5 h-3.5 text-emerald-400" /> Unlimited self-hosted feature flags
                </li>
                <li className="flex items-center gap-2">
                  <Check className="w-3.5 h-3.5 text-emerald-400" /> Multivariate Bayesian A/B testing
                </li>
                <li className="flex items-center gap-2">
                  <Check className="w-3.5 h-3.5 text-emerald-400" /> Local Evaluation SDK support
                </li>
              </ul>
            </div>

            <button
              onClick={() => void trackConversion('checkout_started', 'pro_annual')}
              className={`mt-6 w-full py-2.5 rounded-xl font-semibold text-xs transition cursor-pointer ${
                isAnnualFirst
                  ? 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg shadow-indigo-600/25'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700'
              }`}
            >
              {isAnnualFirst ? 'Start Annual Trial & Save 30%' : 'Choose Annual Plan'}
            </button>
          </div>

          {/* Monthly Card */}
          <div
            className={`rounded-2xl p-6 border flex flex-col justify-between transition ${
              isMonthlyFirst
                ? 'bg-gradient-to-b from-emerald-950/60 to-slate-900 border-emerald-500 shadow-xl shadow-emerald-500/10 md:order-1'
                : 'bg-slate-900/60 border-slate-800 md:order-2'
            }`}
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-bold text-white">Pro Monthly</h3>
                {isMonthlyFirst && (
                  <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-emerald-500 text-slate-950">
                    Flexible · No Lock-In
                  </span>
                )}
              </div>
              <div className="mt-3 flex items-baseline gap-1">
                <span className="text-3xl font-extrabold text-white">$42</span>
                <span className="text-xs text-slate-400">/mo billed monthly</span>
              </div>
              <ul className="mt-5 space-y-2 text-xs text-slate-300">
                <li className="flex items-center gap-2">
                  <Check className="w-3.5 h-3.5 text-emerald-400" /> Cancel anytime, zero commitment
                </li>
                <li className="flex items-center gap-2">
                  <Check className="w-3.5 h-3.5 text-emerald-400" /> Full Flagsmith SDK &amp; Segment rules
                </li>
                <li className="flex items-center gap-2">
                  <Check className="w-3.5 h-3.5 text-emerald-400" /> Live DevProxy Experiment Auditor
                </li>
              </ul>
            </div>

            <button
              onClick={() => void trackConversion('checkout_started', 'pro_monthly')}
              className={`mt-6 w-full py-2.5 rounded-xl font-semibold text-xs transition cursor-pointer ${
                isMonthlyFirst
                  ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-lg shadow-emerald-500/20'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700'
              }`}
            >
              {isMonthlyFirst ? 'Start Flexible Monthly Plan' : 'Choose Monthly Plan'}
            </button>
          </div>
        </div>

        {/* Live Backend Server-Side Local Evaluation Proof Card */}
        {backendQuote && (
          <div className="mt-6 p-4 rounded-2xl bg-slate-900/70 border border-violet-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-bold text-violet-300">
                <Server className="w-4 h-4" />
                <span>Backend API: {backendQuote.sdk}</span>
              </div>
              <div className="text-xs text-slate-400">
                Server evaluated <code className="text-slate-200">api_priority_queue</code> via{' '}
                <code className="text-violet-300">/api/v1/environment-document/</code> →{' '}
                <strong className="text-white">{backendQuote.quote?.slaTier}</strong>
              </div>
              {backendQuote.pollWarning && (
                <div className="text-[11px] text-amber-300 font-mono">
                  Note: {backendQuote.pollWarning}
                </div>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold ${
                  backendQuote.evaluatedFlags?.api_priority_queue?.enabled
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                    : 'bg-slate-800 text-slate-300 border border-slate-700'
                }`}
              >
                api_priority_queue:{' '}
                {backendQuote.evaluatedFlags?.api_priority_queue?.enabled ? 'ON' : 'OFF'} (
                {backendQuote.evaluatedFlags?.api_priority_queue?.value || 'null'})
              </span>
            </div>
          </div>
        )}

        {/* Interactive Experimentation & QA Simulator Bar */}
        {!isEmbed && (
          <section className="mt-8 p-5 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-3">
            <div>
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-indigo-400" />
                Interactive Experiment &amp; Bug Simulator
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Simulate real experiment traffic or deliberately inject wiring bugs — then inspect the live diagnosis in the DevProxy Workbench!
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => void simulateHealthyTraffic()}
                disabled={Boolean(busyAction)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" />
                {busyAction === 'healthy' ? 'Simulating 60 users...' : 'Simulate 60 Healthy Users'}
              </button>

              <button
                onClick={() => void triggerUnstableIdBug()}
                disabled={Boolean(busyAction)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 border border-rose-500/40 cursor-pointer disabled:opacity-50"
              >
                <Bug className="w-3.5 h-3.5" />
                Trigger Unstable ID Bug
              </button>

              <button
                onClick={() => void triggerEventTypoBug()}
                disabled={Boolean(busyAction)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 border border-amber-500/40 cursor-pointer disabled:opacity-50"
              >
                <ZapOff className="w-3.5 h-3.5" />
                Trigger Event Typo Bug
              </button>

              <button
                onClick={() => void triggerSrmBug()}
                disabled={Boolean(busyAction)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-fuchsia-600/20 hover:bg-fuchsia-600/30 text-fuchsia-300 border border-fuchsia-500/40 cursor-pointer disabled:opacity-50"
              >
                <Scale className="w-3.5 h-3.5" />
                Trigger SRM Skew Bug
              </button>

              <button
                onClick={() => window.open(window.location.href, '_blank')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
              >
                <Layers className="w-3.5 h-3.5" />
                Open Isolated Tab
              </button>
            </div>
          </section>
        )}

        {toast && (
          <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl bg-slate-900 border border-indigo-500/50 text-indigo-200 text-xs font-medium shadow-2xl flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-indigo-400 shrink-0" />
            {toast}
          </div>
        )}
      </main>
    </div>
  );
}
