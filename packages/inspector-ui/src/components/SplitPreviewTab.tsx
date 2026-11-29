import React, { useEffect } from 'react';
import { Columns2, RotateCcw, Sparkles } from 'lucide-react';
import type { ProxyStateSnapshot } from '../types';

interface SplitPreviewTabProps {
  state: ProxyStateSnapshot;
  postApi: (path: string, body?: Record<string, unknown>) => Promise<unknown>;
}

export function SplitPreviewTab({ state, postApi }: SplitPreviewTabProps) {
  // Initialize clean A vs B contrast on first visit if neither pane has overrides yet
  useEffect(() => {
    const hasA = Object.keys(state.overrides['preview-A'] || {}).length > 0;
    const hasB = Object.keys(state.overrides['preview-B'] || {}).length > 0;
    if (!hasA && !hasB) {
      void postApi('/_devproxy/api/overrides', {
        sessionId: 'preview-A',
        flagName: 'pricing_cta_experiment',
        enabled: true,
        value: 'annual_first',
      });
      void postApi('/_devproxy/api/overrides', {
        sessionId: 'preview-B',
        flagName: 'pricing_cta_experiment',
        enabled: true,
        value: 'monthly_first',
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const panes = [
    { sessionId: 'preview-A', label: 'Tab A (Isolated Session: preview-A)', accent: 'border-indigo-500/40' },
    { sessionId: 'preview-B', label: 'Tab B (Isolated Session: preview-B)', accent: 'border-emerald-500/40' },
  ];

  return (
    <section className="space-y-4">
      <div className="bg-slate-900/60 border border-slate-800 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-50 flex items-center gap-2">
            <Columns2 className="w-4 h-4 text-indigo-400" />
            Live Split-Screen A/B &amp; Segment Comparison
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Both panes load the exact same app from self-hosted Flagsmith, isolated via{' '}
            <code className="text-indigo-300">X-DevProxy-Session</code> — flip variants or Enterprise personas independently.
          </p>
        </div>

        <button
          onClick={() => {
            void postApi('/_devproxy/api/overrides/clear', { sessionId: 'preview-A' });
            void postApi('/_devproxy/api/overrides/clear', { sessionId: 'preview-B' });
            void postApi('/_devproxy/api/persona', { sessionId: 'preview-A', personaId: null });
            void postApi('/_devproxy/api/persona', { sessionId: 'preview-B', personaId: null });
          }}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" /> Reset Both Panes
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {panes.map((pane) => {
          const ov = state.overrides[pane.sessionId] || {};
          const pricingVal = String(ov.pricing_cta_experiment?.value || 'upstream');
          const heroVal = String(ov.hero_headline_experiment?.value || 'upstream');
          const personaId = state.activePersonas[pane.sessionId] || '';

          return (
            <div
              key={pane.sessionId}
              className={`rounded-lg border ${pane.accent} bg-slate-900/70 overflow-hidden flex flex-col`}
            >
              {/* Per-pane live override toolbar */}
              <div className="p-3 bg-slate-900 border-b border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-50">{pane.label}</span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                    {Object.keys(ov).length} overrides
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <select
                    value={pricingVal}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === 'upstream') {
                        void postApi('/_devproxy/api/overrides/clear', {
                          sessionId: pane.sessionId,
                          flagName: 'pricing_cta_experiment',
                        });
                      } else {
                        void postApi('/_devproxy/api/overrides', {
                          sessionId: pane.sessionId,
                          flagName: 'pricing_cta_experiment',
                          enabled: true,
                          value: val,
                        });
                      }
                    }}
                    className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-[11px] font-mono text-slate-200"
                  >
                    <option value="upstream">Pricing: Upstream</option>
                    <option value="annual_first">Pricing: annual_first</option>
                    <option value="monthly_first">Pricing: monthly_first</option>
                  </select>

                  <select
                    value={heroVal}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === 'upstream') {
                        void postApi('/_devproxy/api/overrides/clear', {
                          sessionId: pane.sessionId,
                          flagName: 'hero_headline_experiment',
                        });
                      } else {
                        void postApi('/_devproxy/api/overrides', {
                          sessionId: pane.sessionId,
                          flagName: 'hero_headline_experiment',
                          enabled: true,
                          value: val,
                        });
                      }
                    }}
                    className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-[11px] font-mono text-slate-200"
                  >
                    <option value="upstream">Hero: Upstream</option>
                    <option value="ship_faster">Hero: ship_faster</option>
                    <option value="zero_downtime">Hero: zero_downtime</option>
                  </select>

                  <select
                    value={personaId}
                    onChange={(e) =>
                      postApi('/_devproxy/api/persona', {
                        sessionId: pane.sessionId,
                        personaId: e.target.value || null,
                      })
                    }
                    className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-[11px] text-indigo-300"
                  >
                    <option value="">Persona: Real User</option>
                    {state.personas.map((p) => (
                      <option key={p.id} value={p.id}>
                        Persona: {p.name}
                      </option>
                    ))}
                  </select>

                  <button
                    onClick={() =>
                      postApi('/_devproxy/api/persona', {
                        sessionId: pane.sessionId,
                        personaId: personaId === 'enterprise-in' ? null : 'enterprise-in',
                      })
                    }
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                      personaId === 'enterprise-in'
                        ? 'bg-violet-600 text-white'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    <Sparkles className="w-3 h-3" /> Enterprise
                  </button>
                </div>
              </div>

              <iframe
                title={pane.label}
                src={`/demo/?_devproxy_session=${pane.sessionId}&_devproxy_embed=1`}
                className="w-full h-[640px] bg-slate-950 border-0"
              />
            </div>
          );
        })}
      </div>
    </section>
  );
}
