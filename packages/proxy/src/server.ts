import cors from 'cors';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { createDemoBackendRouter } from './demo-backend.js';
import { FlagsmithManagementClient } from './management.js';
import { ProxyState } from './state.js';
import {
  applyOverridesToEnvironmentDocument,
  applyOverridesToFlags,
  applyOverridesToIdentityResponse,
  resolveEffectiveOverrides,
} from './transformer.js';
import type {
  FlagsmithEnvironmentDocument,
  FlagsmithFlagState,
  FlagsmithIdentityResponse,
  SeedConfig,
  TrafficEntry,
} from './types.js';
import { buildWidgetScript } from './widget.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface DevProxyOptions {
  port: number;
  upstreamUrl: string;
  publicUrl?: string;
  masterApiKey?: string;
  projectId?: number;
  inspectorDistDir?: string;
  demoDistDir?: string;
  seedConfigPath?: string;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getSessionId(req: Request): string {
  const fromHeader = req.header('x-devproxy-session');
  if (fromHeader && fromHeader.trim()) return fromHeader.trim();
  const fromQuery = typeof req.query._devproxy_session === 'string' ? req.query._devproxy_session : '';
  if (fromQuery.trim()) return fromQuery.trim();
  return 'default';
}

function readSeedConfig(seedConfigPath?: string): SeedConfig | null {
  if (!seedConfigPath) return null;
  try {
    if (!fs.existsSync(seedConfigPath)) return null;
    const raw = fs.readFileSync(seedConfigPath, 'utf-8');
    return JSON.parse(raw) as SeedConfig;
  } catch {
    return null;
  }
}

/**
 * Extracts custom conversion events from Flagsmith's native batched `/api/v1/events/`
 * payload (`{ events: [{ event_type, event, identifier, timestamp }] }`) as well as
 * simple flat payloads, ignoring pure `exposure` events so conversion counts stay exact.
 */
export function extractConversionEvents(body: unknown): Array<{ eventName: string; identifier?: string }> {
  const items: Array<Record<string, unknown>> = Array.isArray(body)
    ? body
    : body && typeof body === 'object' && Array.isArray((body as { events?: unknown }).events)
      ? ((body as { events: Array<Record<string, unknown>> }).events)
      : body && typeof body === 'object'
        ? [body as Record<string, unknown>]
        : [];

  const conversions: Array<{ eventName: string; identifier?: string }> = [];
  for (const item of items) {
    const evType = String(item.event_type || item.type || '').toLowerCase();
    const rawName = String(item.event || item.event_name || item.name || '');
    if (evType === 'exposure' || rawName === 'flag_exposure') continue;
    const eventName = rawName || 'conversion_event';
    const identifier =
      typeof item.identifier === 'string'
        ? item.identifier
        : typeof item.identity === 'string'
          ? item.identity
          : typeof item.user_id === 'string'
            ? item.user_id
            : undefined;
    conversions.push({ eventName, identifier });
  }
  return conversions;
}

export function createDevProxyServer(options: DevProxyOptions) {
  const app = express();
  let seedConfig = readSeedConfig(options.seedConfigPath);
  const state = new ProxyState(options.upstreamUrl, seedConfig?.environmentKey ?? null);
  const publicUrl = options.publicUrl || `http://localhost:${options.port}`;

  const management = new FlagsmithManagementClient({
    upstreamUrl: options.upstreamUrl,
    masterApiKey: options.masterApiKey || seedConfig?.masterApiKey || null,
    adminToken: seedConfig?.adminToken || null,
    projectId: options.projectId ?? seedConfig?.projectId ?? null,
  });

  state.managementConnected = management.isConfigured();
  state.hasLocalEvalBackend = Boolean(seedConfig?.serverSideKey);

  function syncSeedExperiments(cfg: SeedConfig | null) {
    if (cfg?.experimentMeta) {
      state.auditor.setConfiguredExperiments([
        {
          featureName: cfg.experimentMeta.featureName,
          experimentName: 'Pricing Layout Conversion Test',
          expectedEvent: cfg.experimentMeta.expectedEvent,
          expectedWeights: cfg.experimentMeta.expectedWeights,
          experimentId: cfg.experimentMeta.experimentId,
          metricId: cfg.experimentMeta.metricId,
        },
      ]);
    }
  }
  syncSeedExperiments(seedConfig);

  app.use(
    cors({
      origin: true,
      credentials: true,
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-Environment-Key',
        'X-DevProxy-Session',
        'Flagsmith-SDK-User-Agent',
        'X-Flagsmith-SDK-User-Agent',
      ],
      exposedHeaders: ['X-DevProxy-Session', 'X-DevProxy-Overrides'],
    })
  );
  app.use(express.json({ limit: '2mb' }));

  // Embedded Node.js Backend running official @flagsmith/nodejs in Local Evaluation Mode
  const demoBackend = createDemoBackendRouter({
    proxyBaseUrl: `http://127.0.0.1:${options.port}`,
    getServerSideKey: () => seedConfig?.serverSideKey ?? null,
  });
  app.use('/demo-api', demoBackend.router);

  // Automatic health check, experiment sync, and cold-start flag discovery warmup
  let experimentsSynced = false;
  let warmedUp = false;

  async function checkUpstreamHealth() {
    if (!seedConfig && options.seedConfigPath) {
      const fresh = readSeedConfig(options.seedConfigPath);
      if (fresh) {
        seedConfig = fresh;
        state.seedEnvKey = fresh.environmentKey;
        state.hasLocalEvalBackend = Boolean(fresh.serverSideKey);
        management.updateCredentials({
          masterApiKey: options.masterApiKey || fresh.masterApiKey || null,
          adminToken: fresh.adminToken || null,
          projectId: options.projectId ?? fresh.projectId ?? null,
        });
        state.managementConnected = management.isConfigured();
        syncSeedExperiments(fresh);
        state.notify();
      }
    }

    try {
      const res = await fetch(`${state.upstreamUrl}/health/liveness/`, {
        signal: AbortSignal.timeout(2500),
      });
      const ok = res.ok;
      if (ok !== state.upstreamReachable) {
        state.upstreamReachable = ok;
        state.notify();
      }
      if (ok && !experimentsSynced && management.isConfigured() && state.seedEnvKey) {
        const liveExps = await management.fetchConfiguredExperiments(state.seedEnvKey);
        if (liveExps.length > 0) {
          state.auditor.setConfiguredExperiments(liveExps);
          experimentsSynced = true;
          state.notify();
        }
      }
      // Warm up discoveredFlags automatically on cold start so Workbench is immediately populated!
      if (ok && !warmedUp && state.seedEnvKey) {
        warmedUp = true;
        try {
          const flagsRes = await fetch(`${state.upstreamUrl}/api/v1/flags/`, {
            headers: { 'X-Environment-Key': state.seedEnvKey },
            signal: AbortSignal.timeout(3000),
          });
          if (flagsRes.ok) {
            const flags = (await flagsRes.json()) as FlagsmithFlagState[];
            if (Array.isArray(flags)) {
              state.recordDiscoveredFlags(flags, 'remote');
            }
          }
          if (seedConfig?.serverSideKey) {
            const docRes = await fetch(`${state.upstreamUrl}/api/v1/environment-document/`, {
              headers: { 'X-Environment-Key': seedConfig.serverSideKey },
              signal: AbortSignal.timeout(3000),
            });
            if (docRes.ok) {
              const doc = (await docRes.json()) as FlagsmithEnvironmentDocument;
              if (Array.isArray(doc.feature_states)) {
                state.recordDiscoveredFlags(doc.feature_states, 'local-eval');
              }
            }
          }
          state.notify();
        } catch {
          warmedUp = false;
        }
      }
    } catch {
      if (state.upstreamReachable) {
        state.upstreamReachable = false;
        state.notify();
      }
    }
  }
  void checkUpstreamHealth();
  const healthTimer = setInterval(() => void checkUpstreamHealth(), 4000);

  // --- DevProxy Control, Drift, Sync, Simulate & Inspector API ---
  app.get('/_devproxy/health', (_req, res) => {
    res.json({
      ok: true,
      upstreamUrl: state.upstreamUrl,
      upstreamReachable: state.upstreamReachable,
      managementConnected: state.managementConnected,
      hasLocalEvalBackend: state.hasLocalEvalBackend,
    });
  });

  app.get('/_devproxy/api/bootstrap', (_req, res) => {
    if (!seedConfig && options.seedConfigPath) {
      seedConfig = readSeedConfig(options.seedConfigPath);
      if (seedConfig) {
        state.seedEnvKey = seedConfig.environmentKey;
        state.hasLocalEvalBackend = Boolean(seedConfig.serverSideKey);
      }
    }
    res.json({
      environmentKey: state.seedEnvKey,
      hasLocalEvalBackend: state.hasLocalEvalBackend,
      managementConnected: state.managementConnected,
      upstreamUrl: state.upstreamUrl,
      upstreamReachable: state.upstreamReachable,
      environments: seedConfig?.environments ?? [],
      experimentMeta: seedConfig?.experimentMeta ?? null,
    });
  });

  app.get('/_devproxy/api/state', (_req, res) => {
    res.json(state.getSnapshot());
  });

  app.get('/_devproxy/api/drift', async (_req, res) => {
    try {
      const report = await management.fetchMultiEnvDrift();
      res.json(report);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to compute drift',
      });
    }
  });

  app.get('/_devproxy/api/drift/yaml', async (_req, res) => {
    try {
      const report = await management.fetchMultiEnvDrift();
      const yaml = management.exportDeclarativeYaml(report);
      res
        .type('text/yaml')
        .set('Content-Disposition', 'attachment; filename="flagsmith-flags.yaml"')
        .send(yaml);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to export YAML',
      });
    }
  });

  // Actionable Drift Sync: copy flag enabled + value from sourceEnv -> targetEnv via Flagsmith Management API
  app.post('/_devproxy/api/drift/sync', async (req, res) => {
    const { flagName, sourceEnv, targetEnv, confirmProduction } = req.body ?? {};
    if (!flagName || !sourceEnv || !targetEnv) {
      res.status(400).json({ error: 'flagName, sourceEnv, and targetEnv are required' });
      return;
    }
    if (String(targetEnv).toLowerCase().includes('prod') && !confirmProduction) {
      res.status(400).json({
        error: 'Syncing directly into Production requires confirmProduction: true',
      });
      return;
    }
    try {
      const report = await management.fetchMultiEnvDrift();
      const row = report.rows.find((r) => r.featureName === flagName);
      if (!row) {
        res.status(404).json({ error: `Flag "${flagName}" not found` });
        return;
      }
      const src = row.environments[sourceEnv];
      const dst = row.environments[targetEnv];
      if (!src || !dst) {
        res.status(400).json({ error: `Invalid source (${sourceEnv}) or target (${targetEnv}) environment` });
        return;
      }
      const updated = await management.pushOverrideToFlagsmith(dst.environmentApiKey, flagName, {
        enabled: src.enabled,
        value: src.value,
      });
      res.json({ ok: true, updated, sourceEnv, targetEnv });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to sync environment drift',
      });
    }
  });

  app.post('/_devproxy/api/push', async (req, res) => {
    const { environmentApiKey, environmentName, flagName, enabled, value, confirmProduction } =
      req.body ?? {};
    if (!flagName || typeof flagName !== 'string') {
      res.status(400).json({ error: 'flagName is required' });
      return;
    }
    const targetEnvKey = environmentApiKey || state.seedEnvKey;
    if (!targetEnvKey) {
      res.status(400).json({ error: 'environmentApiKey is required' });
      return;
    }
    if (
      typeof environmentName === 'string' &&
      environmentName.toLowerCase().includes('prod') &&
      !confirmProduction
    ) {
      res.status(400).json({
        error: 'Pushing directly to Production requires confirmProduction: true',
      });
      return;
    }
    try {
      const updated = await management.pushOverrideToFlagsmith(targetEnvKey, flagName, {
        enabled,
        value,
      });
      res.json({ ok: true, updated });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to push override to Flagsmith',
      });
    }
  });

  // Built-in 1-click Experiment & Wiring Bug Simulator (callable right inside the unified Workbench!)
  app.post('/_devproxy/api/simulate', async (req, res) => {
    const scenario = String(req.body?.scenario || 'healthy');
    const envKey = state.seedEnvKey;
    if (!envKey) {
      res.status(503).json({ error: 'Flagsmith environment key not seeded yet' });
      return;
    }
    const localBase = `http://127.0.0.1:${options.port}`;
    const acceptedEvents = { count: 0 };

    try {
      if (scenario === 'healthy') {
        const prefix = `sim_${Date.now().toString(36)}`;
        for (let i = 1; i <= 40; i++) {
          const uid = `${prefix}_${i}`;
          const idRes = await fetch(`${localBase}/api/v1/identities/`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Environment-Key': envKey,
              'X-DevProxy-Session': `sim-ok-${i}`,
            },
            body: JSON.stringify({ identifier: uid, traits: [] }),
          });
          if (!idRes.ok) continue;
          const idData = (await idRes.json()) as FlagsmithIdentityResponse;
          const pricing = (idData.flags || []).find(
            (f) => f.feature?.name === 'pricing_cta_experiment'
          );
          const variant = String(pricing?.feature_state_value || 'annual_first');
          const eventsBatch: Array<Record<string, unknown>> = [
            {
              event_type: 'exposure',
              event: 'flag_exposure',
              identifier: uid,
              feature_name: 'pricing_cta_experiment',
              variant_key: variant,
              timestamp: Date.now(),
            },
          ];
          const convertProb = variant === 'annual_first' ? 0.44 : 0.18;
          if (Math.random() < convertProb) {
            eventsBatch.push({
              event_type: 'custom',
              event: 'checkout_started',
              identifier: uid,
              timestamp: Date.now(),
            });
          }
          const evRes = await fetch(`${localBase}/api/v1/events/`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Environment-Key': envKey,
              'X-DevProxy-Session': `sim-ok-${i}`,
            },
            body: JSON.stringify({ events: eventsBatch }),
          });
          if (evRes.ok) {
            const evJson = (await evRes.json()) as { accepted?: number };
            acceptedEvents.count += evJson.accepted ?? 0;
          }
        }
      } else if (scenario === 'unstable') {
        for (let i = 1; i <= 4; i++) {
          await fetch(`${localBase}/api/v1/identities/`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Environment-Key': envKey,
              'X-DevProxy-Session': 'tab-buggy-demo',
            },
            body: JSON.stringify({
              identifier: `broken_rand_${Math.random().toString(36).slice(2, 8)}`,
              traits: [],
            }),
          });
        }
      } else if (scenario === 'typo') {
        const evRes = await fetch(`${localBase}/api/v1/events/`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Environment-Key': envKey,
            'X-DevProxy-Session': 'tab-typo-demo',
          },
          body: JSON.stringify({
            events: [
              {
                event_type: 'custom',
                event: 'checkout_click_typo',
                identifier: 'unexposed_orphan_user_99',
                timestamp: Date.now(),
              },
            ],
          }),
        });
        if (evRes.ok) {
          const evJson = (await evRes.json()) as { accepted?: number };
          acceptedEvents.count += evJson.accepted ?? 0;
        }
      } else if (scenario === 'srm') {
        // Models a production bug (stale cache / hard-coded variant) that pins most
        // users to one arm, so this session's forced traffic is counted in stats.
        // Each simulated user gets its own browser session so only SRM fires.
        const runId = Date.now().toString(36);
        for (let i = 1; i <= 34; i++) {
          const simSession = `srm-skew-sim-${runId}-${i}`;
          state.statsCountedSessions.add(simSession);
          state.setOverride(simSession, 'pricing_cta_experiment', {
            enabled: true,
            value: 'annual_first',
          });
          await fetch(`${localBase}/api/v1/identities/`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Environment-Key': envKey,
              'X-DevProxy-Session': simSession,
            },
            body: JSON.stringify({ identifier: `srm_user_${runId}_${i}`, traits: [] }),
          });
          state.clearOverride(simSession);
          state.statsCountedSessions.delete(simSession);
        }
      }

      res.json({
        ok: true,
        scenario,
        flagsmithAcceptedEvents: acceptedEvents.count,
        audit: state.auditor.getReport(),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Simulation failed' });
    }
  });

  app.post('/_devproxy/api/overrides', (req, res) => {
    const { sessionId = 'default', flagName, enabled, value } = req.body ?? {};
    if (!flagName || typeof flagName !== 'string') {
      res.status(400).json({ error: 'flagName is required' });
      return;
    }
    state.setOverride(String(sessionId), flagName, { enabled, value });
    void demoBackend.refreshNow();
    res.json({ ok: true, state: state.getSnapshot() });
  });

  app.post('/_devproxy/api/overrides/import', (req, res) => {
    const { overrides } = req.body ?? {};
    if (!overrides || typeof overrides !== 'object') {
      res.status(400).json({ error: 'overrides object is required' });
      return;
    }
    state.importOverrides(overrides);
    void demoBackend.refreshNow();
    res.json({ ok: true, state: state.getSnapshot() });
  });

  app.post('/_devproxy/api/overrides/clear', (req, res) => {
    const { sessionId, flagName, all } = req.body ?? {};
    if (all) {
      state.clearAllOverrides();
    } else {
      state.clearOverride(String(sessionId || 'default'), flagName);
    }
    void demoBackend.refreshNow();
    res.json({ ok: true, state: state.getSnapshot() });
  });

  app.post('/_devproxy/api/persona', (req, res) => {
    const { sessionId = 'default', personaId = null } = req.body ?? {};
    state.setActivePersona(String(sessionId), personaId);
    res.json({ ok: true, state: state.getSnapshot() });
  });

  app.post('/_devproxy/api/personas/custom', (req, res) => {
    const { id, name, description = '', identifier, traits = [] } = req.body ?? {};
    if (!name || !identifier) {
      res.status(400).json({ error: 'name and identifier are required' });
      return;
    }
    state.addCustomPersona({
      id: id || `custom-${Date.now()}`,
      name,
      description,
      identifier,
      traits: Array.isArray(traits) ? traits : [],
    });
    res.json({ ok: true, state: state.getSnapshot() });
  });

  app.post('/_devproxy/api/chaos', (req, res) => {
    const { enabled, mode, latencyMs, failureRate, target } = req.body ?? {};
    state.setChaos({
      ...(enabled !== undefined ? { enabled: Boolean(enabled) } : {}),
      ...(mode ? { mode } : {}),
      ...(latencyMs !== undefined ? { latencyMs: Number(latencyMs) } : {}),
      ...(failureRate !== undefined ? { failureRate: Number(failureRate) } : {}),
      ...(target ? { target } : {}),
    });
    res.json({ ok: true, state: state.getSnapshot() });
  });

  app.post('/_devproxy/api/traffic/clear', (_req, res) => {
    state.clearTraffic();
    res.json({ ok: true });
  });

  app.post('/_devproxy/api/audit/reset', (_req, res) => {
    state.resetAudit();
    res.json({ ok: true, state: state.getSnapshot() });
  });

  // Floating Shadow-DOM DevTools widget
  app.get('/_devproxy/widget.js', (req, res) => {
    const host = req.get('host');
    const origin = host ? `${req.protocol}://${host}` : publicUrl;
    res.type('application/javascript').send(buildWidgetScript(origin));
  });

  // --- Transparent Flagsmith Reverse Proxy (/api/*) ---
  app.all('/api/*', async (req: Request, res: Response) => {
    const started = Date.now();
    const sessionId = getSessionId(req);
    state.touchSession(sessionId);

    const urlObj = new URL(req.originalUrl, 'http://localhost');
    urlObj.searchParams.delete('_devproxy_session');
    const cleanPath = `${urlObj.pathname}${urlObj.search}`;

    const isEnvDoc = urlObj.pathname.startsWith('/api/v1/environment-document');
    const isFlags = urlObj.pathname.startsWith('/api/v1/flags');
    const isIdentities = urlObj.pathname.startsWith('/api/v1/identities');
    const isEvents =
      urlObj.pathname.includes('/events') ||
      urlObj.pathname.includes('/experiment') ||
      urlObj.pathname.startsWith('/api/v1/analytics/events');
    const isAnalytics = urlObj.pathname.startsWith('/api/v1/analytics') && !isEvents;

    const kind: TrafficEntry['kind'] = isEnvDoc
      ? 'environment-document'
      : isFlags
        ? 'flags'
        : isIdentities
          ? 'identities'
          : isEvents
            ? 'events'
            : isAnalytics
              ? 'analytics'
              : 'other';

    // 1. Chaos / Fault Injection
    const chaos = state.getChaos();
    const chaosMatchesTarget =
      chaos.target === 'all' ||
      (chaos.target === 'client' && (isFlags || isIdentities)) ||
      (chaos.target === 'local-eval' && isEnvDoc);

    if (chaos.enabled && chaosMatchesTarget && (isFlags || isIdentities || isEnvDoc)) {
      state.auditor.recordChaosTest();
      if (chaos.mode === 'latency') {
        await sleep(Math.max(100, Math.min(10000, chaos.latencyMs)));
      } else if (
        chaos.mode === 'offline' ||
        (chaos.mode === 'flaky' && Math.random() < chaos.failureRate)
      ) {
        const durationMs = Date.now() - started;
        state.addTraffic({
          id: `req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: new Date().toISOString(),
          method: req.method,
          path: cleanPath,
          sessionId,
          status: 503,
          durationMs,
          chaosInjected: chaos.mode,
          overridesApplied: 0,
          kind,
          rawSummary: `Chaos Mode (${chaos.mode}, target=${chaos.target}) injected 503`,
        });
        res.status(503).json({
          detail: `Flagsmith DevProxy Chaos Mode (${chaos.mode}) simulated upstream outage`,
        });
        return;
      }
    }

    // 2. Persona Impersonation for /api/v1/identities/
    const activePersona = state.getActivePersona(sessionId);
    let forwardMethod = req.method;
    let forwardPath = cleanPath;
    let forwardBody: unknown = req.body;
    let observedIdentifier: string | undefined;

    if (isIdentities) {
      if (activePersona) {
        forwardMethod = 'POST';
        forwardPath = '/api/v1/identities/';
        forwardBody = {
          identifier: activePersona.identifier,
          traits: activePersona.traits,
        };
        observedIdentifier = activePersona.identifier;
      } else if (req.method === 'GET') {
        observedIdentifier =
          typeof req.query.identifier === 'string' ? req.query.identifier : undefined;
      } else if (req.body && typeof req.body.identifier === 'string') {
        observedIdentifier = req.body.identifier;
      }
    }

    // 3. Parse Conversion / Experiment Events for Statistical Health Auditor
    let eventName: string | undefined;
    if (isEvents && req.method === 'POST') {
      const conversions = extractConversionEvents(req.body);
      for (const conv of conversions) {
        eventName = conv.eventName;
        if (conv.identifier) observedIdentifier = conv.identifier;
        state.auditor.recordConversionEvent(conv.eventName, conv.identifier, 1);
      }
    }

    // 4. Forward to Upstream Self-Hosted Flagsmith
    const upstreamHeaders: Record<string, string> = {};
    const envKey = req.header('x-environment-key');
    if (envKey) upstreamHeaders['X-Environment-Key'] = envKey;
    const authHeader = req.header('authorization');
    if (authHeader) upstreamHeaders['Authorization'] = authHeader;
    if (forwardMethod !== 'GET' && forwardMethod !== 'HEAD') {
      upstreamHeaders['Content-Type'] = 'application/json';
    }

    try {
      const upstreamRes = await fetch(`${state.upstreamUrl}${forwardPath}`, {
        method: forwardMethod,
        headers: upstreamHeaders,
        body:
          forwardMethod !== 'GET' && forwardMethod !== 'HEAD'
            ? JSON.stringify(forwardBody ?? {})
            : undefined,
      });

      state.upstreamReachable = true;
      const contentType = upstreamRes.headers.get('content-type') || 'application/json';
      const rawText = await upstreamRes.text();
      const durationMs = Date.now() - started;

      if (!contentType.includes('application/json')) {
        state.addTraffic({
          id: `req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: new Date().toISOString(),
          method: req.method,
          path: cleanPath,
          sessionId,
          identifier: observedIdentifier,
          status: upstreamRes.status,
          durationMs,
          overridesApplied: 0,
          kind,
          eventName,
        });
        res.status(upstreamRes.status).type(contentType).send(rawText);
        return;
      }

      let parsed: unknown;
      try {
        parsed = rawText ? JSON.parse(rawText) : null;
      } catch {
        res.status(upstreamRes.status).type(contentType).send(rawText);
        return;
      }

      // 5. Apply Per-Session Overrides (Remote + Local Evaluation!) & Feed Health Auditor
      const effectiveOverrides = resolveEffectiveOverrides(
        state.getSessionOverrides('default'),
        sessionId === 'default' ? undefined : state.getSessionOverrides(sessionId)
      );

      let responseBody = parsed;
      let diffs: TrafficEntry['flagDiffs'];
      let overridesApplied = 0;

      if (upstreamRes.ok && isEnvDoc && parsed && typeof parsed === 'object') {
        const doc = parsed as FlagsmithEnvironmentDocument;
        if (Array.isArray(doc.feature_states)) {
          state.recordDiscoveredFlags(doc.feature_states, 'local-eval');
          const transformed = applyOverridesToEnvironmentDocument(doc, effectiveOverrides);
          responseBody = transformed.body;
          diffs = transformed.diffs;
          overridesApplied = transformed.overridesApplied;
        }
      } else if (upstreamRes.ok && isFlags && Array.isArray(parsed)) {
        const flags = parsed as FlagsmithFlagState[];
        state.recordDiscoveredFlags(flags, 'remote');
        state.auditor.recordEnvFlagFetch(flags);
        const transformed = applyOverridesToFlags(flags, effectiveOverrides);
        responseBody = transformed.body;
        diffs = transformed.diffs;
        overridesApplied = transformed.overridesApplied;
      } else if (
        upstreamRes.ok &&
        isIdentities &&
        parsed &&
        typeof parsed === 'object' &&
        Array.isArray((parsed as FlagsmithIdentityResponse).flags)
      ) {
        const identityPayload = parsed as FlagsmithIdentityResponse;
        state.recordDiscoveredFlags(identityPayload.flags, 'remote');
        const transformed = applyOverridesToIdentityResponse(identityPayload, effectiveOverrides);
        const qaPinnedFlags = state.statsCountedSessions.has(sessionId)
          ? new Set<string>()
          : new Set(Object.keys(effectiveOverrides));
        state.auditor.recordIdentityEvaluation(
          sessionId,
          observedIdentifier,
          transformed.body.flags,
          Boolean(activePersona),
          qaPinnedFlags
        );
        responseBody = transformed.body;
        diffs = transformed.diffs;
        overridesApplied = transformed.overridesApplied;
      }

      const acceptedSummary =
        isEvents && parsed && typeof parsed === 'object' && 'accepted' in (parsed as Record<string, unknown>)
          ? `Flagsmith Warehouse accepted ${(parsed as { accepted: number }).accepted} event(s)`
          : undefined;

      state.addTraffic({
        id: `req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
        method: req.method,
        path: cleanPath,
        sessionId,
        identifier: observedIdentifier,
        status: upstreamRes.status,
        durationMs,
        chaosInjected:
          chaos.enabled && chaosMatchesTarget && chaos.mode === 'latency'
            ? `latency:${chaos.latencyMs}ms`
            : undefined,
        overridesApplied,
        kind,
        flagDiffs: diffs,
        eventName,
        rawSummary: activePersona
          ? `Persona: ${activePersona.name}`
          : acceptedSummary
            ? acceptedSummary
            : isEnvDoc
              ? `Local Evaluation Environment Document (${diffs?.length ?? 0} flags)`
              : undefined,
      });

      res
        .status(upstreamRes.status)
        .set('X-DevProxy-Session', sessionId)
        .set('X-DevProxy-Overrides', String(overridesApplied))
        .json(responseBody);
    } catch (err) {
      const durationMs = Date.now() - started;
      state.upstreamReachable = false;
      const message = err instanceof Error ? err.message : 'Upstream connection failed';
      state.addTraffic({
        id: `req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
        method: req.method,
        path: cleanPath,
        sessionId,
        identifier: observedIdentifier,
        status: 502,
        durationMs,
        overridesApplied: 0,
        kind,
        rawSummary: `Upstream error: ${message}`,
      });
      res.status(502).json({
        error: 'Flagsmith DevProxy could not reach upstream self-hosted Flagsmith',
        upstreamUrl: state.upstreamUrl,
        detail: message,
      });
    }
  });

  // --- Serve Compiled Inspector Workbench (/_inspector) & Demo App (/demo) on Single Origin ---
  const inspectorDir =
    options.inspectorDistDir || path.resolve(__dirname, '../../inspector-ui/dist');
  const demoDir = options.demoDistDir || path.resolve(__dirname, '../../demo-app/dist');

  if (fs.existsSync(inspectorDir)) {
    app.use('/_inspector', express.static(inspectorDir));
    app.get('/_inspector/*', (_req, res) => {
      res.sendFile(path.join(inspectorDir, 'index.html'));
    });
  } else {
    app.get('/_inspector', (_req, res) => {
      res.status(200).send('<h1>Flagsmith DevProxy running</h1><p>Run <code>npm run build:ui</code>.</p>');
    });
  }

  if (fs.existsSync(demoDir)) {
    app.use('/demo', express.static(demoDir));
    app.get('/demo/*', (_req, res) => {
      res.sendFile(path.join(demoDir, 'index.html'));
    });
  }

  // Product landing page at the root; falls back to the Workbench when not built.
  const landingDir = path.resolve(__dirname, '../../landing/dist');
  if (fs.existsSync(path.join(landingDir, 'index.html'))) {
    app.use(express.static(landingDir, { index: 'index.html' }));
  } else {
    app.get('/', (_req, res) => {
      res.redirect('/_inspector/');
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/_devproxy/ws' });

  wss.on('connection', (ws: WebSocket) => {
    ws.send(JSON.stringify({ type: 'state', payload: state.getSnapshot() }));
  });

  const unsubscribe = state.subscribe((snapshot) => {
    const payload = JSON.stringify({ type: 'state', payload: snapshot });
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    }
  });

  server.on('close', () => {
    clearInterval(healthTimer);
    unsubscribe();
  });

  return { app, server, state, management };
}
