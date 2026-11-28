import { Flagsmith, DefaultFlag } from '@flagsmith/nodejs';
import express, { type Router } from 'express';

export interface LocalEvalBackendOptions {
  proxyBaseUrl: string;
  getServerSideKey: () => string | null;
}

/**
 * Embedded Node.js Backend API powered by the official `@flagsmith/nodejs` SDK
 * running in **Local Evaluation Mode** (`GET /api/v1/environment-document/`).
 *
 * Points directly at DevProxy (`http://127.0.0.1:<port>/api/v1/`), proving that
 * server-side SDKs running Local Evaluation automatically receive DevProxy's
 * local flag overrides and Chaos Mode fault injection!
 */
export function createDemoBackendRouter(options: LocalEvalBackendOptions): {
  router: Router;
  refreshNow: () => Promise<void>;
  isReady: () => boolean;
} {
  const router = express.Router();
  let sdk: Flagsmith | null = null;
  let activeKey: string | null = null;
  let lastRefreshAt: string | null = null;
  let lastError: string | null = null;

  function ensureSdk(): Flagsmith | null {
    const key = options.getServerSideKey();
    if (!key) return null;
    if (sdk && activeKey === key) return sdk;

    activeKey = key;
    sdk = new Flagsmith({
      environmentKey: key,
      apiUrl: `${options.proxyBaseUrl.replace(/\/+$/, '')}/api/v1/`,
      enableLocalEvaluation: true,
      environmentRefreshIntervalSeconds: 2,
      defaultFlagHandler: (featureName: string) => {
        if (featureName === 'api_priority_queue') {
          return new DefaultFlag('fallback-standard', false);
        }
        return new DefaultFlag(null, false);
      },
    });
    return sdk;
  }

  async function refreshNow(): Promise<void> {
    const client = ensureSdk();
    if (!client) return;
    try {
      await client.updateEnvironment();
      lastRefreshAt = new Date().toISOString();
      lastError = null;
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Local eval refresh failed';
    }
  }

  router.get('/checkout-quote', async (req, res) => {
    const client = ensureSdk();
    const userId = String(req.query.userId || 'anonymous_visitor');
    const plan = String(req.query.plan || 'free');

    if (!client) {
      res.status(503).json({
        ready: false,
        mode: 'local-evaluation',
        error: 'Server-side Flagsmith key not seeded yet',
      });
      return;
    }

    try {
      // Force fresh document pull so DevProxy overrides reflect instantly on click
      try {
        await client.updateEnvironment();
        lastRefreshAt = new Date().toISOString();
        lastError = null;
      } catch (pollErr) {
        lastError = pollErr instanceof Error ? pollErr.message : 'Poll failed (serving cached/fallback)';
      }

      const flags = await client.getIdentityFlags(userId, { plan });
      const priorityEnabled = flags.isFeatureEnabled('api_priority_queue');
      const priorityTier = String(flags.getFeatureValue('api_priority_queue') || 'standard');
      const promoEnabled = flags.isFeatureEnabled('checkout_discount_banner');
      const promoCode = promoEnabled ? String(flags.getFeatureValue('checkout_discount_banner') || '') : null;
      const enterpriseEnabled = flags.isFeatureEnabled('enterprise_concierge_banner');

      res.json({
        ready: true,
        sdk: '@flagsmith/nodejs (Local Evaluation Mode)',
        userId,
        plan,
        lastRefreshAt,
        pollWarning: lastError,
        evaluatedFlags: {
          api_priority_queue: { enabled: priorityEnabled, value: priorityTier },
          checkout_discount_banner: { enabled: promoEnabled, value: promoCode },
          enterprise_concierge_banner: { enabled: enterpriseEnabled },
        },
        quote: {
          slaTier: priorityEnabled ? 'Priority Fast-Lane (<25ms)' : 'Standard Queue',
          discountApplied: promoCode ? '25% OFF' : 'None',
          promoCode,
        },
      });
    } catch (err) {
      res.json({
        ready: true,
        sdk: '@flagsmith/nodejs (Local Evaluation Mode — Fallback)',
        userId,
        plan,
        pollWarning: err instanceof Error ? err.message : 'Upstream unreachable',
        evaluatedFlags: {
          api_priority_queue: { enabled: false, value: 'fallback-standard' },
          checkout_discount_banner: { enabled: false, value: null },
          enterprise_concierge_banner: { enabled: false },
        },
        quote: {
          slaTier: 'Safe Fallback Queue (defaultFlagHandler)',
          discountApplied: 'None',
          promoCode: null,
        },
      });
    }
  });

  router.post('/refresh', async (_req, res) => {
    await refreshNow();
    res.json({ ok: !lastError, lastRefreshAt, error: lastError });
  });

  return {
    router,
    refreshNow,
    isReady: () => Boolean(options.getServerSideKey()),
  };
}
