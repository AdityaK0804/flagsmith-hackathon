import React, { useState } from 'react';
import { Plus, Users, WifiOff } from 'lucide-react';
import type { ProxyStateSnapshot } from '../types';

interface PersonasChaosTabProps {
  state: ProxyStateSnapshot;
  selectedSession: string;
  activePersonaId: string | null;
  postApi: (path: string, body?: Record<string, unknown>) => Promise<unknown>;
  onToast: (msg: string) => void;
}

export function PersonasChaosTab({
  state,
  selectedSession,
  activePersonaId,
  postApi,
  onToast,
}: PersonasChaosTabProps) {
  const [showAdd, setShowAdd] = useState(false);
  const [pName, setPName] = useState('');
  const [pId, setPId] = useState('');
  const [pTraits, setPTraits] = useState('plan=enterprise, country=IN');

  const handleCreatePersona = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pName.trim() || !pId.trim()) return;
    const traits = pTraits
      .split(',')
      .map((pair) => pair.trim())
      .filter(Boolean)
      .map((pair) => {
        const [k, ...rest] = pair.split('=');
        const raw = rest.join('=').trim();
        const val =
          raw === 'true' ? true : raw === 'false' ? false : Number.isFinite(Number(raw)) && raw !== '' ? Number(raw) : raw;
        return { trait_key: k.trim(), trait_value: val };
      });
    await postApi('/_devproxy/api/personas/custom', {
      name: pName.trim(),
      description: 'Custom developer persona',
      identifier: pId.trim(),
      traits,
    });
    setPName('');
    setPId('');
    setShowAdd(false);
    onToast(`Added custom persona "${pName.trim()}"`);
  };

  return (
    <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* Persona Impersonator */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-50 flex items-center gap-2">
              <Users className="w-4 h-4 text-indigo-400" />
              Identity &amp; Segment Persona Impersonation
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Rewrites <code className="text-indigo-300">/api/v1/identities/</code> for{' '}
              <span className="font-mono text-indigo-300">{selectedSession}</span> so self-hosted Flagsmith evaluates your real segment rules.
            </p>
          </div>
          <button
            onClick={() => setShowAdd((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer shrink-0"
          >
            <Plus className="w-3.5 h-3.5" /> New
          </button>
        </div>

        {showAdd && (
          <form
            onSubmit={(e) => void handleCreatePersona(e)}
            className="p-3.5 rounded-md bg-slate-950 border border-indigo-500/40 space-y-2.5 text-xs"
          >
            <div className="font-semibold text-indigo-300">Create Custom Persona</div>
            <input
              type="text"
              placeholder="Display Name (e.g. VIP Beta Tester)"
              value={pName}
              onChange={(e) => setPName(e.target.value)}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100"
              required
            />
            <input
              type="text"
              placeholder="Flagsmith Identifier (e.g. vip_user_42)"
              value={pId}
              onChange={(e) => setPId(e.target.value)}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 font-mono text-slate-100"
              required
            />
            <input
              type="text"
              placeholder="Traits (comma separated: plan=enterprise, country=IN)"
              value={pTraits}
              onChange={(e) => setPTraits(e.target.value)}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 font-mono text-slate-100"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="px-3 py-1 rounded bg-slate-800 text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3 py-1 rounded bg-indigo-600 text-white font-semibold cursor-pointer"
              >
                Save Persona
              </button>
            </div>
          </form>
        )}

        <div className="space-y-2.5">
          <button
            onClick={() =>
              postApi('/_devproxy/api/persona', {
                sessionId: selectedSession,
                personaId: null,
              })
            }
            className={`w-full text-left p-3.5 rounded-md border transition cursor-pointer ${
              activePersonaId === null
                ? 'bg-indigo-600/20 border-indigo-500 text-slate-50'
                : 'bg-slate-950/60 border-slate-800 text-slate-300 hover:border-slate-700'
            }`}
          >
            <div className="text-xs font-bold">Real User (Passthrough)</div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              Forward the app&apos;s actual identifier &amp; traits untouched.
            </div>
          </button>

          {state.personas.map((p) => {
            const selected = activePersonaId === p.id;
            return (
              <button
                key={p.id}
                onClick={() =>
                  postApi('/_devproxy/api/persona', {
                    sessionId: selectedSession,
                    personaId: p.id,
                  })
                }
                className={`w-full text-left p-3.5 rounded-md border transition cursor-pointer ${
                  selected
                    ? 'bg-indigo-600/20 border-indigo-500 text-slate-50'
                    : 'bg-slate-950/60 border-slate-800 text-slate-300 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold">{p.name}</span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                    {p.identifier}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 mt-1">{p.description}</p>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {p.traits.map((t) => (
                    <span
                      key={t.trait_key}
                      className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800/90 text-indigo-300"
                    >
                      {t.trait_key}={String(t.trait_value)}
                    </span>
                  ))}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Chaos / Resilience Lab */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-lg p-5 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-50 flex items-center gap-2">
              <WifiOff className="w-4 h-4 text-rose-400" />
              Chaos &amp; Outage Resilience Lab
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Simulate self-hosted Flagsmith outages or high latency independently for Frontend Remote SDKs or Backend Local Evaluation.
            </p>
          </div>
          <button
            onClick={() => postApi('/_devproxy/api/chaos', { enabled: !state.chaos.enabled })}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
              state.chaos.enabled
                ? 'bg-rose-500 text-white hover:bg-rose-400'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700 border border-slate-700'
            }`}
          >
            {state.chaos.enabled ? 'ENABLED' : 'DISABLED'}
          </button>
        </div>

        {/* Target selector */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Fault Target
          </div>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'all', label: 'All SDKs' },
                { id: 'client', label: 'Client Remote Only' },
                { id: 'local-eval', label: 'Server Local Eval Only' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                onClick={() => postApi('/_devproxy/api/chaos', { target: t.id })}
                className={`py-2 px-2.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                  state.chaos.target === t.id
                    ? 'bg-indigo-600/20 border-indigo-500 text-slate-50'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          {(
            [
              { id: 'offline', label: 'Offline (503)', desc: '100% outage' },
              { id: 'latency', label: 'High Latency', desc: `${state.chaos.latencyMs}ms delay` },
              { id: 'flaky', label: 'Flaky Network', desc: `${Math.round(state.chaos.failureRate * 100)}% errors` },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              onClick={() => postApi('/_devproxy/api/chaos', { enabled: true, mode: m.id })}
              className={`p-3 rounded-md border text-left transition cursor-pointer ${
                state.chaos.mode === m.id && state.chaos.enabled
                  ? 'bg-rose-500/15 border-rose-500 text-slate-50'
                  : 'bg-slate-950/60 border-slate-800 text-slate-300 hover:border-slate-700'
              }`}
            >
              <div className="text-xs font-bold">{m.label}</div>
              <div className="text-[11px] text-slate-400 mt-0.5">{m.desc}</div>
            </button>
          ))}
        </div>

        <div className="space-y-3 pt-1">
          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-slate-400">Injected Latency</span>
              <span className="font-mono text-slate-200">{state.chaos.latencyMs} ms</span>
            </div>
            <input
              type="range"
              min={200}
              max={5000}
              step={200}
              value={state.chaos.latencyMs}
              onChange={(e) => postApi('/_devproxy/api/chaos', { latencyMs: Number(e.target.value) })}
              className="w-full accent-indigo-500"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-slate-400">Flaky Error Rate</span>
              <span className="font-mono text-slate-200">
                {Math.round(state.chaos.failureRate * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.1}
              value={state.chaos.failureRate}
              onChange={(e) => postApi('/_devproxy/api/chaos', { failureRate: Number(e.target.value) })}
              className="w-full accent-rose-500"
            />
          </div>
        </div>
      </div>
    </section>
  );
}
