import fs from 'node:fs';
import path from 'node:path';

const FLAGSMITH_URL = (process.env.FLAGSMITH_URL || 'http://flagsmith:8000').replace(/\/+$/, '');
const OUTPUT_PATH = process.env.SEED_OUTPUT_PATH || '/seed-output/config.json';

const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@devproxy.local';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'FlagsmithDevProxy123!';

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitForFlagsmith() {
  console.log(`[seeder] Waiting for self-hosted Flagsmith at ${FLAGSMITH_URL}...`);
  for (let i = 0; i < 90; i++) {
    try {
      const res = await fetch(`${FLAGSMITH_URL}/health/liveness/`, {
        signal: AbortSignal.timeout(3000),
      });
      if (res.ok) {
        console.log('[seeder] Self-hosted Flagsmith is healthy!');
        return;
      }
    } catch {
      // keep waiting
    }
    await sleep(2000);
  }
  throw new Error('Timed out waiting for Flagsmith to become healthy');
}

async function api(urlPath, { method = 'GET', token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Token ${token}`;
  const res = await fetch(`${FLAGSMITH_URL}${urlPath}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  return { ok: res.ok, status: res.status, data: json };
}

async function run() {
  await waitForFlagsmith();

  let existingConfig = {};
  try {
    if (fs.existsSync(OUTPUT_PATH)) {
      existingConfig = JSON.parse(fs.readFileSync(OUTPUT_PATH, 'utf-8'));
    }
  } catch {
    existingConfig = {};
  }

  // 1. Bootstrap or login superuser
  const ver = await api('/version/');
  const hasUsers = Boolean(ver.data?.self_hosted_data?.has_users);
  let token = null;

  if (!hasUsers) {
    console.log('[seeder] Bootstrapping initial superuser account...');
    const created = await api('/api/v1/auth/users/', {
      method: 'POST',
      body: {
        email: ADMIN_EMAIL,
        password: ADMIN_PASSWORD,
        re_password: ADMIN_PASSWORD,
        first_name: 'DevProxy',
        last_name: 'Admin',
        superuser: true,
      },
    });
    if (!created.ok) {
      throw new Error(`Failed to create superuser: ${JSON.stringify(created.data)}`);
    }
    token = created.data.key;
  } else {
    console.log('[seeder] Superuser already exists — logging in...');
    const login = await api('/api/v1/auth/login/', {
      method: 'POST',
      body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
    });
    if (!login.ok) {
      throw new Error(`Failed to login: ${JSON.stringify(login.data)}`);
    }
    token = login.data.key;
  }

  // 2. Organisation
  const orgsRes = await api('/api/v1/organisations/', { token });
  let org = orgsRes.data?.results?.[0];
  if (!org) {
    const createdOrg = await api('/api/v1/organisations/', {
      method: 'POST',
      token,
      body: { name: 'ToggleWars Demo Org' },
    });
    org = createdOrg.data;
    console.log(`[seeder] Created organisation: ${org.name} (id=${org.id})`);
  }

  // 3. Organisation Master API Key (for DevProxy Management API drift, push & sync)
  let masterApiKey = existingConfig.masterApiKey || null;
  if (!masterApiKey) {
    const mkRes = await api(`/api/v1/organisations/${org.id}/master-api-keys/`, {
      method: 'POST',
      token,
      body: { name: 'Flagsmith DevProxy Management', is_admin: true },
    });
    if (mkRes.ok && mkRes.data?.key) {
      masterApiKey = mkRes.data.key;
      console.log('[seeder] Created Organisation Master API Key for DevProxy Management API');
    }
  }

  // 4. Project
  const projectsRes = await api('/api/v1/projects/', { token });
  const projectsList = Array.isArray(projectsRes.data)
    ? projectsRes.data
    : projectsRes.data?.results || [];
  let project =
    projectsList.find((p) => p.name === 'CloudScale SaaS') || projectsList[0];

  if (!project) {
    const createdProj = await api('/api/v1/projects/', {
      method: 'POST',
      token,
      body: { name: 'CloudScale SaaS', organisation: org.id },
    });
    project = createdProj.data;
    console.log(`[seeder] Created project: ${project.name} (id=${project.id})`);
  }

  // 5. Three Environments: Development, Staging, Production
  const envsRes = await api(`/api/v1/environments/?project=${project.id}`, { token });
  const existingEnvs = envsRes.data?.results || (Array.isArray(envsRes.data) ? envsRes.data : []);
  const envByName = new Map(existingEnvs.map((e) => [e.name, e]));

  async function ensureEnv(name) {
    if (envByName.has(name)) return envByName.get(name);
    const created = await api('/api/v1/environments/', {
      method: 'POST',
      token,
      body: { name, project: project.id },
    });
    if (!created.ok) {
      throw new Error(`Failed to create env ${name}: ${JSON.stringify(created.data)}`);
    }
    envByName.set(name, created.data);
    console.log(`[seeder] Created environment: ${name} (api_key=${created.data.api_key})`);
    return created.data;
  }

  const devEnv = await ensureEnv('Development');
  const stagingEnv = await ensureEnv('Staging');
  const prodEnv = await ensureEnv('Production');

  // 6. Server-Side Environment Key for Development (Local Evaluation Mode)
  let serverSideKey = existingConfig.serverSideKey || null;
  if (!serverSideKey) {
    const skRes = await api(`/api/v1/environments/${devEnv.api_key}/api-keys/`, {
      method: 'POST',
      token,
      body: { name: 'DevProxy Local Eval Backend' },
    });
    if (skRes.ok && skRes.data?.key) {
      serverSideKey = skRes.data.key;
      console.log(`[seeder] Created Server-Side Key for Local Evaluation (${serverSideKey.slice(0, 12)}...)`);
    }
  }

  // 7. Connect Postgres Experimentation Warehouse on Development
  const wh = await api(`/api/v1/environments/${devEnv.api_key}/warehouse-connections/`, {
    method: 'POST',
    token,
    body: {
      warehouse_type: 'postgres',
      config: { source: 'flagsmith_database' },
    },
  });
  console.log(`[seeder] Experimentation Postgres warehouse status: ${wh.status}`);

  // 8. Seed 5 Features (creating keyed multivariate options via mv-options so Flagsmith Experimentation records exposures cleanly!)
  const existingFeaturesRes = await api(`/api/v1/projects/${project.id}/features/`, { token });
  const existingFeatures = existingFeaturesRes.data?.results || [];
  const featureByName = new Map(existingFeatures.map((f) => [f.name, f]));

  async function ensureFeature(spec, keyedOptions = []) {
    let feat = featureByName.get(spec.name);
    if (!feat) {
      const created = await api(`/api/v1/projects/${project.id}/features/`, {
        method: 'POST',
        token,
        body: spec,
      });
      if (!created.ok) {
        console.warn(`[seeder] Feature ${spec.name} warning:`, created.status, created.data);
        return null;
      }
      feat = created.data;
      featureByName.set(spec.name, feat);
      console.log(`[seeder] Created feature: ${spec.name} (${spec.type || 'STANDARD'})`);
    }

    if (keyedOptions.length > 0) {
      const existingMvRes = await api(
        `/api/v1/projects/${project.id}/features/${feat.id}/mv-options/`,
        { token }
      );
      const existingMvs = existingMvRes.data?.results || [];
      if (existingMvs.length === 0) {
        const createdOpts = [];
        for (const opt of keyedOptions) {
          const optRes = await api(
            `/api/v1/projects/${project.id}/features/${feat.id}/mv-options/`,
            {
              method: 'POST',
              token,
              body: { ...opt, feature: feat.id },
            }
          );
          if (optRes.ok) {
            createdOpts.push(optRes.data);
            console.log(
              `[seeder] Added keyed mv-option on ${spec.name}: value=${opt.string_value}, key=${optRes.data?.key}`
            );
          } else {
            console.warn(`[seeder] mv-option warning on ${spec.name}:`, optRes.status, optRes.data);
          }
        }
        feat = { ...feat, multivariate_options: createdOpts };
      } else {
        feat = { ...feat, multivariate_options: existingMvs };
      }
    }

    return feat;
  }

  const pricingExpFeature = await ensureFeature(
    {
      name: 'pricing_cta_experiment',
      type: 'MULTIVARIATE',
      default_enabled: true,
      initial_value: 'control',
      description: 'A/B test: Annual-first vs Monthly-first pricing cards',
    },
    [
      { type: 'unicode', string_value: 'annual_first', key: 'annual_first', default_percentage_allocation: 50 },
      { type: 'unicode', string_value: 'monthly_first', key: 'monthly_first', default_percentage_allocation: 50 },
    ]
  );

  await ensureFeature(
    {
      name: 'hero_headline_experiment',
      type: 'MULTIVARIATE',
      default_enabled: true,
      initial_value: 'ship_faster',
      description: 'A/B test: Developer velocity vs zero-downtime release messaging',
    },
    [
      { type: 'unicode', string_value: 'ship_faster', key: 'ship_faster', default_percentage_allocation: 50 },
      { type: 'unicode', string_value: 'zero_downtime', key: 'zero_downtime', default_percentage_allocation: 50 },
    ]
  );

  const enterpriseBanner = await ensureFeature({
    name: 'enterprise_concierge_banner',
    type: 'STANDARD',
    default_enabled: false,
    initial_value: 'Dedicated Solutions Architect Available',
    description: 'Enabled only for Enterprise segment (plan == enterprise)',
  });

  const discountBanner = await ensureFeature({
    name: 'checkout_discount_banner',
    type: 'STANDARD',
    default_enabled: true,
    initial_value: 'TOGGLE25',
    description: 'Remote config promo code displayed on checkout',
  });

  const apiPriorityQueue = await ensureFeature({
    name: 'api_priority_queue',
    type: 'STANDARD',
    default_enabled: true,
    initial_value: 'fast-lane',
    description: 'Backend Local Evaluation flag controlling server-side priority quote tier',
  });

  // 9. Enterprise Segment + Segment Override on enterprise_concierge_banner
  const segsRes = await api(`/api/v1/projects/${project.id}/segments/`, { token });
  const segs = segsRes.data?.results || [];
  let enterpriseSeg = segs.find((s) => s.name === 'enterprise_customers');

  if (!enterpriseSeg) {
    const createdSeg = await api(`/api/v1/projects/${project.id}/segments/`, {
      method: 'POST',
      token,
      body: {
        name: 'enterprise_customers',
        description: 'Users with trait plan == enterprise',
        project: project.id,
        rules: [
          {
            type: 'ALL',
            rules: [
              {
                type: 'ANY',
                conditions: [
                  {
                    operator: 'EQUAL',
                    property: 'plan',
                    value: 'enterprise',
                  },
                ],
                rules: [],
              },
            ],
            conditions: [],
          },
        ],
      },
    });
    if (createdSeg.ok) {
      enterpriseSeg = createdSeg.data;
      console.log(`[seeder] Created segment: enterprise_customers (id=${enterpriseSeg.id})`);
    }
  }

  if (enterpriseSeg && enterpriseBanner) {
    for (const env of [devEnv, stagingEnv, prodEnv]) {
      const fsRes = await api(
        `/api/v1/environments/${env.api_key}/featurestates/?feature=${enterpriseBanner.id}`,
        { token }
      );
      const states = fsRes.data?.results || [];
      const hasSegOverride = states.some((st) => st.feature_segment !== null);
      if (!hasSegOverride) {
        const fseg = await api('/api/v1/features/feature-segments/', {
          method: 'POST',
          token,
          body: {
            feature: enterpriseBanner.id,
            segment: enterpriseSeg.id,
            environment: env.id,
          },
        });
        if (fseg.ok) {
          await api(`/api/v1/environments/${env.api_key}/featurestates/`, {
            method: 'POST',
            token,
            body: {
              feature: enterpriseBanner.id,
              feature_segment: fseg.data.id,
              enabled: true,
              feature_state_value: 'Priority Enterprise Concierge + 99.99% SLA Included',
            },
          });
        }
      }
    }
    console.log('[seeder] Attached enterprise_customers segment override across environments');
  }

  // 10. Intentional Realistic Drift in Production vs Staging/Dev (for Multi-Env Drift Matrix!)
  async function patchEnvFeatureState(envApiKey, featureId, patch) {
    const listRes = await api(
      `/api/v1/environments/${envApiKey}/featurestates/?feature=${featureId}`,
      { token }
    );
    const baseState = (listRes.data?.results || []).find(
      (s) => s.feature_segment === null && s.identity === null
    );
    if (!baseState) return;
    await api(`/api/v1/environments/${envApiKey}/featurestates/${baseState.id}/`, {
      method: 'PATCH',
      token,
      body: patch,
    });
  }

  if (discountBanner) {
    await patchEnvFeatureState(prodEnv.api_key, discountBanner.id, {
      enabled: true,
      feature_state_value: 'LAUNCH10',
    });
  }
  if (apiPriorityQueue) {
    await patchEnvFeatureState(prodEnv.api_key, apiPriorityQueue.id, {
      enabled: false,
      feature_state_value: 'standard',
    });
  }
  if (pricingExpFeature) {
    const prodStates = await api(
      `/api/v1/environments/${prodEnv.api_key}/featurestates/?feature=${pricingExpFeature.id}`,
      { token }
    );
    const baseState = (prodStates.data?.results || []).find(
      (s) => s.feature_segment === null && s.identity === null
    );
    if (
      baseState &&
      Array.isArray(baseState.multivariate_feature_state_values) &&
      baseState.multivariate_feature_state_values.length >= 2
    ) {
      const mvs = baseState.multivariate_feature_state_values.map((mv, idx) => ({
        ...mv,
        percentage_allocation: idx === 0 ? 80 : 20,
      }));
      await api(`/api/v1/environments/${prodEnv.api_key}/featurestates/${baseState.id}/`, {
        method: 'PUT',
        token,
        body: {
          ...baseState,
          multivariate_feature_state_values: mvs,
        },
      });
    }
  }
  console.log('[seeder] Configured realistic Staging vs Production drift for Drift Matrix demo');

  // 11. Real Flagsmith Experiment Metric & Started Experiment in Development
  let metricId = null;
  const metricsRes = await api(
    `/api/v1/environments/${devEnv.api_key}/experiment-metrics/`,
    { token }
  );
  const existingMetrics = metricsRes.data?.results || [];
  let checkoutMetric = existingMetrics.find((m) => m.name === 'Checkout Started');
  if (!checkoutMetric) {
    const createdMetric = await api(
      `/api/v1/environments/${devEnv.api_key}/experiment-metrics/`,
      {
        method: 'POST',
        token,
        body: {
          name: 'Checkout Started',
          description: 'User clicked a pricing plan CTA button',
          aggregation: 'occurrence',
          direction: 'up',
          definition: { version: 1, event: 'checkout_started' },
        },
      }
    );
    if (createdMetric.ok) {
      checkoutMetric = createdMetric.data;
      console.log(`[seeder] Created Flagsmith Experiment Metric: Checkout Started (id=${checkoutMetric.id})`);
    }
  }
  metricId = checkoutMetric?.id || null;

  let experimentId = null;
  if (pricingExpFeature && metricId) {
    const expsRes = await api(
      `/api/v1/environments/${devEnv.api_key}/experiments/`,
      { token }
    );
    const existingExps = expsRes.data?.results || [];
    let pricingExp = existingExps.find((e) => e.name === 'Pricing Layout Conversion Test');
    if (!pricingExp) {
      const mvOpts = pricingExpFeature.multivariate_options || [];
      const createdExp = await api(
        `/api/v1/environments/${devEnv.api_key}/experiments/`,
        {
          method: 'POST',
          token,
          body: {
            feature: pricingExpFeature.id,
            name: 'Pricing Layout Conversion Test',
            hypothesis: 'Highlighting the Annual plan first increases checkout starts over Monthly first.',
            metrics: [{ metric: metricId, expected_direction: 'increase' }],
            ...(mvOpts.length >= 2
              ? {
                  experiment_rollout: {
                    enabled: true,
                    rollout_percentage: 100,
                    feature_state_value: { type: 'string', value: 'control' },
                    multivariate_feature_state_values: [
                      { multivariate_feature_option: mvOpts[0].id, percentage_allocation: 50 },
                      { multivariate_feature_option: mvOpts[1].id, percentage_allocation: 50 },
                    ],
                  },
                }
              : {}),
          },
        }
      );
      if (createdExp.ok) {
        pricingExp = createdExp.data;
        console.log(`[seeder] Created Flagsmith Experiment: ${pricingExp.name} (id=${pricingExp.id})`);
        const startRes = await api(
          `/api/v1/environments/${devEnv.api_key}/experiments/${pricingExp.id}/start/`,
          { method: 'POST', token, body: {} }
        );
        console.log(`[seeder] Start experiment status: ${startRes.status}`);
      } else {
        console.warn('[seeder] Experiment creation warning:', createdExp.status, createdExp.data);
      }
    }
    experimentId = pricingExp?.id || null;
  }

  // 12. Write shared bootstrap config into Docker volume
  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  const output = {
    environmentKey: devEnv.api_key,
    serverSideKey,
    masterApiKey,
    adminToken: token,
    organisationId: org.id,
    projectId: project.id,
    projectName: project.name,
    environmentName: devEnv.name,
    environments: [
      { id: devEnv.id, name: devEnv.name, apiKey: devEnv.api_key },
      { id: stagingEnv.id, name: stagingEnv.name, apiKey: stagingEnv.api_key },
      { id: prodEnv.id, name: prodEnv.name, apiKey: prodEnv.api_key },
    ],
    experimentMeta: {
      experimentId,
      metricId,
      featureName: 'pricing_cta_experiment',
      expectedEvent: 'checkout_started',
      expectedWeights: { annual_first: 50, monthly_first: 50 },
    },
    adminEmail: ADMIN_EMAIL,
    adminPassword: ADMIN_PASSWORD,
    seededAt: new Date().toISOString(),
  };
  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(output, null, 2));
  console.log(`[seeder] Seed complete! Config written to ${OUTPUT_PATH}`);
  console.log(`[seeder] Dashboard login: ${ADMIN_EMAIL} / ${ADMIN_PASSWORD}`);
}

run().catch((err) => {
  console.error('[seeder] Fatal error:', err);
  process.exit(1);
});
