import React, { useEffect } from 'react';
import { Columns2, RotateCcw } from 'lucide-react';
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
    { sessionId: 'preview-A', label: 'Pane A', letter: 'A', tagClass: 'bg-blue-500', accent: 'border-slate-800' },
    { sessionId: 'preview-B', label: 'Pane B', letter: 'B', tagClass: 'bg-orange-500', accent: 'border-slate-800' },
  ];

  return (
    <section className="space-y-4">
      <div className="bg-slate-900/60 border border-slate-800 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-50 flex items-center gap-2">
            <Columns2 className="w-4 h-4 text-indigo-400" />
            One app, two isolated sessions
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Both panes load the same app from self-hosted Flagsmith. Each sends its own{' '}
            <code className="text-slate-50">X-DevProxy-Session</code> header, so nothing here changes Flagsmith or your teammates.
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
              <div className="bg-slate-900 border-b border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-800">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      aria-hidden="true"
                      className={`inline-flex items-center justify-center w-6 h-6 rounded-md text-xs font-bold text-white ${pane.tagClass}`}
                    >
                      {pane.letter}
                    </span>
                    <span className="text-sm font-semibold text-slate-50">Pane {pane.letter}</span>
                    <code className="text-xs text-slate-500 truncate">session: {pane.sessionId}</code>
                  </div>
                  <span className="text-xs text-slate-400">
                    {Object.keys(ov).length === 0
                      ? 'Following Flagsmith'
                      : `${Object.keys(ov).length} pinned`}
                    {personaId ? ' · persona on' : ''}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 px-4 py-3">
                  <label className="flex flex-col gap-1.5 min-w-0">
                    <span className="text-[11px] font-medium text-slate-500">Pricing layout</span>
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
                      className="h-9 w-full bg-slate-900 border border-slate-700 rounded-md px-2 text-xs font-mono text-slate-50"
                    >
                      <option value="upstream">Not pinned</option>
                      <option value="annual_first">annual_first</option>
                      <option value="monthly_first">monthly_first</option>
                    </select>
                  </label>

                  <label className="flex flex-col gap-1.5 min-w-0">
                    <span className="text-[11px] font-medium text-slate-500">Hero headline</span>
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
                      className="h-9 w-full bg-slate-900 border border-slate-700 rounded-md px-2 text-xs font-mono text-slate-50"
                    >
                      <option value="upstream">Not pinned</option>
                      <option value="ship_faster">ship_faster</option>
                      <option value="zero_downtime">zero_downtime</option>
                    </select>
                  </label>

                  <label className="flex flex-col gap-1.5 min-w-0">
                    <span className="text-[11px] font-medium text-slate-500">Persona</span>
                    <select
                      value={personaId}
                      onChange={(e) =>
                        postApi('/_devproxy/api/persona', {
                          sessionId: pane.sessionId,
                          personaId: e.target.value || null,
                        })
                      }
                      className="h-9 w-full bg-slate-900 border border-slate-700 rounded-md px-2 text-xs text-slate-50"
                    >
                      <option value="">Real visitor</option>
                      {state.personas.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="flex items-center justify-between gap-3 px-4 pb-3">
                  <span className="text-xs text-slate-400">
                    {personaId === 'enterprise-in'
                      ? 'Flagsmith matched the enterprise_customers segment'
                      : 'Quick switch to an Enterprise customer'}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={personaId === 'enterprise-in'}
                    aria-label={`Enterprise persona for pane ${pane.letter}`}
                    onClick={() =>
                      postApi('/_devproxy/api/persona', {
                        sessionId: pane.sessionId,
                        personaId: personaId === 'enterprise-in' ? null : 'enterprise-in',
                      })
                    }
                    className={`relative inline-flex items-center w-11 h-6 p-0.5 rounded-full transition-colors cursor-pointer ${
                      personaId === 'enterprise-in' ? 'bg-slate-50' : 'bg-slate-700'
                    }`}
                  >
                    <span
                      className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
                        personaId === 'enterprise-in' ? 'translate-x-5' : ''
                      }`}
                    />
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
