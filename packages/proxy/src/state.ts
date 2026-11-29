import { ExperimentAuditor } from './auditor.js';
import type {
  ChaosConfig,
  DiscoveredFlag,
  FlagOverride,
  FlagsmithFlagState,
  PersonaPreset,
  ProxyStateSnapshot,
  SessionInfo,
  TrafficEntry,
} from './types.js';

const DEFAULT_PERSONAS: PersonaPreset[] = [
  {
    id: 'enterprise-in',
    name: 'Enterprise User (India)',
    description: 'High-value enterprise customer — matches real Flagsmith enterprise_customers segment',
    identifier: 'persona_enterprise_priya',
    traits: [
      { trait_key: 'plan', trait_value: 'enterprise' },
      { trait_key: 'country', trait_value: 'IN' },
      { trait_key: 'beta_opt_in', trait_value: true },
    ],
  },
  {
    id: 'startup-us',
    name: 'Pro Startup Founder (US)',
    description: 'Pro tier user evaluating annual plan savings',
    identifier: 'persona_pro_alex',
    traits: [
      { trait_key: 'plan', trait_value: 'pro' },
      { trait_key: 'country', trait_value: 'US' },
      { trait_key: 'beta_opt_in', trait_value: false },
    ],
  },
  {
    id: 'free-newbie',
    name: 'Free Tier New Visitor',
    description: 'Brand-new free tier signup candidate',
    identifier: 'persona_free_sam',
    traits: [
      { trait_key: 'plan', trait_value: 'free' },
      { trait_key: 'country', trait_value: 'GB' },
      { trait_key: 'beta_opt_in', trait_value: false },
    ],
  },
  {
    id: 'qa-beta',
    name: 'Internal QA Tester',
    description: 'Internal team member opted into all beta features',
    identifier: 'persona_qa_internal',
    traits: [
      { trait_key: 'plan', trait_value: 'internal' },
      { trait_key: 'beta_opt_in', trait_value: true },
      { trait_key: 'is_staff', trait_value: true },
    ],
  },
];

type StateListener = (snapshot: ProxyStateSnapshot) => void;

export class ProxyState {
  public readonly upstreamUrl: string;
  public upstreamReachable = false;
  public managementConnected = false;
  public seedEnvKey: string | null = null;
  public hasLocalEvalBackend = false;
  public readonly auditor = new ExperimentAuditor();
  /**
   * Sessions whose pinned overrides deliberately model a production bug (e.g. the
   * built-in SRM skew simulator). Their forced traffic is counted in experiment
   * statistics; every other override is treated as developer QA and excluded.
   */
  public readonly statsCountedSessions = new Set<string>();

  private discoveredFlags = new Map<string, DiscoveredFlag>();
  private overrides = new Map<string, Map<string, FlagOverride>>();
  private activePersonas = new Map<string, string | null>();
  private personas: PersonaPreset[] = [...DEFAULT_PERSONAS];
  private sessions = new Map<string, { lastSeenAt: string; requestCount: number }>();
  private traffic: TrafficEntry[] = [];
  private chaos: ChaosConfig = {
    enabled: false,
    mode: 'offline',
    latencyMs: 1200,
    failureRate: 0.5,
    target: 'all',
  };

  private listeners = new Set<StateListener>();
  private maxTrafficEntries = 180;

  constructor(upstreamUrl: string, seedEnvKey: string | null = null) {
    this.upstreamUrl = upstreamUrl.replace(/\/+$/, '');
    this.seedEnvKey = seedEnvKey;
    this.sessions.set('default', {
      lastSeenAt: new Date().toISOString(),
      requestCount: 0,
    });
  }

  public subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notifyTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * Coalesces bursts of state changes (every proxied request records traffic)
   * into at most one WebSocket broadcast per 250ms.
   */
  public notify(): void {
    if (this.notifyTimer) return;
    this.notifyTimer = setTimeout(() => {
      this.notifyTimer = null;
      this.broadcastNow();
    }, 250);
  }

  private broadcastNow(): void {
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      try {
        listener(snap);
      } catch {
        // ignore closed sockets
      }
    }
  }

  public touchSession(sessionId: string): void {
    const existing = this.sessions.get(sessionId);
    this.sessions.set(sessionId, {
      lastSeenAt: new Date().toISOString(),
      requestCount: (existing?.requestCount ?? 0) + 1,
    });
  }

  public recordDiscoveredFlags(
    flags: FlagsmithFlagState[],
    mode: 'remote' | 'local-eval' = 'remote'
  ): void {
    const now = new Date().toISOString();
    for (const f of flags) {
      const name = f.feature?.name;
      if (!name) continue;
      const existing = this.discoveredFlags.get(name);
      const val = f.feature_state_value ?? null;
      const seenValues = existing ? [...existing.seenValues] : [];
      if (val !== null && !seenValues.includes(val)) {
        seenValues.push(val);
      }
      // Also record multivariate option values from environment-document!
      for (const mv of f.multivariate_feature_state_values || []) {
        const mvVal = mv.multivariate_feature_option?.value;
        if (mvVal !== null && mvVal !== undefined && !seenValues.includes(mvVal)) {
          seenValues.push(mvVal);
        }
      }
      const seenModes = existing ? [...existing.seenModes] : [];
      if (!seenModes.includes(mode)) seenModes.push(mode);

      this.discoveredFlags.set(name, {
        name,
        type: f.feature.type || existing?.type || 'STANDARD',
        upstreamEnabled: Boolean(f.enabled),
        upstreamValue: val,
        seenValues,
        seenModes,
        lastSeenAt: now,
        evaluationCount: (existing?.evaluationCount ?? 0) + 1,
      });
    }
  }

  public getSessionOverrides(sessionId: string): Record<string, FlagOverride> {
    const map = this.overrides.get(sessionId);
    return map ? Object.fromEntries(map.entries()) : {};
  }

  public setOverride(
    sessionId: string,
    flagName: string,
    override: { enabled?: boolean; value?: string | number | boolean | null }
  ): void {
    let map = this.overrides.get(sessionId);
    if (!map) {
      map = new Map();
      this.overrides.set(sessionId, map);
    }
    const existing = map.get(flagName);
    map.set(flagName, {
      enabled: override.enabled !== undefined ? override.enabled : existing?.enabled,
      value: override.value !== undefined ? override.value : existing?.value,
      updatedAt: new Date().toISOString(),
    });
    if (!this.sessions.has(sessionId)) {
      this.sessions.set(sessionId, { lastSeenAt: new Date().toISOString(), requestCount: 0 });
    }
    this.notify();
  }

  public importOverrides(payload: Record<string, Record<string, FlagOverride>>): void {
    for (const [sid, flagsMap] of Object.entries(payload)) {
      if (!flagsMap || typeof flagsMap !== 'object') continue;
      let map = this.overrides.get(sid);
      if (!map) {
        map = new Map();
        this.overrides.set(sid, map);
      }
      for (const [flagName, ov] of Object.entries(flagsMap)) {
        map.set(flagName, {
          enabled: ov.enabled,
          value: ov.value,
          updatedAt: new Date().toISOString(),
        });
      }
    }
    this.notify();
  }

  public clearOverride(sessionId: string, flagName?: string): void {
    if (!flagName) {
      this.overrides.delete(sessionId);
    } else {
      const map = this.overrides.get(sessionId);
      map?.delete(flagName);
      if (map && map.size === 0) {
        this.overrides.delete(sessionId);
      }
    }
    this.notify();
  }

  public clearAllOverrides(): void {
    this.overrides.clear();
    this.notify();
  }

  public getActivePersona(sessionId: string): PersonaPreset | null {
    const id = this.activePersonas.get(sessionId) ?? this.activePersonas.get('default') ?? null;
    if (!id) return null;
    return this.personas.find((p) => p.id === id) ?? null;
  }

  public setActivePersona(sessionId: string, personaId: string | null): void {
    this.activePersonas.set(sessionId, personaId);
    if (!this.sessions.has(sessionId)) {
      this.sessions.set(sessionId, { lastSeenAt: new Date().toISOString(), requestCount: 0 });
    }
    this.notify();
  }

  public addCustomPersona(persona: PersonaPreset): void {
    const idx = this.personas.findIndex((p) => p.id === persona.id);
    if (idx >= 0) {
      this.personas[idx] = persona;
    } else {
      this.personas.push(persona);
    }
    this.notify();
  }

  public getChaos(): ChaosConfig {
    return { ...this.chaos };
  }

  public setChaos(patch: Partial<ChaosConfig>): void {
    this.chaos = { ...this.chaos, ...patch };
    this.notify();
  }

  public addTraffic(entry: TrafficEntry): void {
    this.traffic.unshift(entry);
    if (this.traffic.length > this.maxTrafficEntries) {
      this.traffic.length = this.maxTrafficEntries;
    }
    this.notify();
  }

  public clearTraffic(): void {
    this.traffic = [];
    this.notify();
  }

  public resetAudit(): void {
    this.auditor.reset();
    this.notify();
  }

  public getSnapshot(): ProxyStateSnapshot {
    const overridesObj: Record<string, Record<string, FlagOverride>> = {};
    for (const [sid, map] of this.overrides.entries()) {
      overridesObj[sid] = Object.fromEntries(map.entries());
    }

    const activePersonasObj: Record<string, string | null> = {};
    for (const [sid, pid] of this.activePersonas.entries()) {
      activePersonasObj[sid] = pid;
    }

    const sessionsList: SessionInfo[] = Array.from(this.sessions.entries()).map(([sid, info]) => ({
      sessionId: sid,
      lastSeenAt: info.lastSeenAt,
      activePersonaId: this.activePersonas.get(sid) ?? null,
      overrideCount: this.overrides.get(sid)?.size ?? 0,
      requestCount: info.requestCount,
    }));

    return {
      upstreamUrl: this.upstreamUrl,
      upstreamReachable: this.upstreamReachable,
      managementConnected: this.managementConnected,
      seedEnvKey: this.seedEnvKey,
      hasLocalEvalBackend: this.hasLocalEvalBackend,
      sessions: sessionsList.sort((a, b) =>
        a.sessionId === 'default'
          ? -1
          : b.sessionId === 'default'
            ? 1
            : b.lastSeenAt.localeCompare(a.lastSeenAt)
      ),
      discoveredFlags: Array.from(this.discoveredFlags.values()).sort((a, b) =>
        a.name.localeCompare(b.name)
      ),
      overrides: overridesObj,
      personas: this.personas,
      activePersonas: activePersonasObj,
      chaos: this.getChaos(),
      audit: this.auditor.getReport(),
      recentTraffic: this.traffic.slice(0, 80),
    };
  }
}
