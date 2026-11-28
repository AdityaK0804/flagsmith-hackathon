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

  // Apply initial experiment metadata if seeded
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

  // Periodically check upstream health, seed config, and sync real Flagsmith experiments
  let experimentsSynced = false;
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
    } catch {
      if (state.upstreamReachable) {
        state.upstreamReachable = false;
        state.notify();
      }
    }
  }
  void checkUpstreamHealth();
  const healthTimer = setInterval(() => void checkUpstreamHealth(), 4000);

  // Embedded Node.js Backend running official @flagsmith/nodejs in Local Evaluation Mode
  const demoBackend = createDemoBackendRouter({
    proxyBaseUrl: `http://127.0.0.1:${options.port}`,
    getServerSideKey: () => seedConfig?.serverSideKey ?? null,
  });
  app.use('/demo-api', demoBackend.router);

  // --- DevProxy Control, Drift, Push & Inspector API ---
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

    // 1. Chaos / Fault Injection (respecting target: all | client | local-eval)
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
      const b = req.body as Record<string, unknown> | Array<Record<string, unknown>> | undefined;
      const items: Array<Record<string, unknown>> = Array.isArray(b)
        ? b
        : b && Array.isArray((b as { events?: unknown }).events)
          ? ((b as { events: Array<Record<string, unknown>> }).events)
          : b && typeof b === 'object'
            ? [b]
            : [];

      for (const item of items) {
        // Ignore pure exposure events when counting conversions
        const evType = String(item.event_type || item.type || '');
        if (evType === 'exposure' || evType === 'flag_exposure') continue;
        const name = String(item.event_name || item.event || item.name || 'conversion_event');
        const id =
          typeof item.identifier === 'string'
            ? item.identifier
            : typeof item.identity === 'string'
              ? item.identity
              : typeof item.user_id === 'string'
                ? item.user_id
                : undefined;
        eventName = name;
        if (id) observedIdentifier = id;
        state.auditor.recordConversionEvent(name, id, 1);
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
        state.auditor.recordIdentityEvaluation(
          sessionId,
          observedIdentifier,
          transformed.body.flags,
          Boolean(activePersona)
        );
        responseBody = transformed.body;
        diffs = transformed.diffs;
        overridesApplied = transformed.overridesApplied;
      }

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

  app.get('/', (_req, res) => {
    res.redirect('/_inspector/');
  });

  // HTTP + WebSocket Server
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
