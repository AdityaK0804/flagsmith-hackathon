import type {
  ConfiguredExperimentMeta,
  EnvFeatureSnapshot,
  MultiEnvDriftReport,
  MultiEnvFlagRow,
} from './types.js';

export interface ManagementClientConfig {
  upstreamUrl: string;
  masterApiKey?: string | null;
  adminToken?: string | null;
  projectId?: number | null;
}

interface RawEnv {
  id: number;
  name: string;
  api_key: string;
}

interface RawFeature {
  id: number;
  name: string;
  type?: string;
  description?: string | null;
  multivariate_options?: Array<{
    id: number;
    string_value?: string | null;
    integer_value?: number | null;
    boolean_value?: boolean | null;
    key?: string | null;
  }>;
}

interface RawFeatureState {
  id: number;
  feature: number;
  enabled: boolean;
  feature_state_value: string | number | boolean | null;
  feature_segment: number | null;
  identity: number | null;
  multivariate_feature_state_values?: Array<{
    id: number;
    multivariate_feature_option: number;
    percentage_allocation: number;
  }>;
}

export class FlagsmithManagementClient {
  private upstreamUrl: string;
  private masterApiKey: string | null;
  private adminToken: string | null;
  private projectId: number | null;

  constructor(config: ManagementClientConfig) {
    this.upstreamUrl = config.upstreamUrl.replace(/\/+$/, '');
    this.masterApiKey = config.masterApiKey || null;
    this.adminToken = config.adminToken || null;
    this.projectId = config.projectId ?? null;
  }

  public updateCredentials(patch: Partial<ManagementClientConfig>): void {
    if (patch.masterApiKey !== undefined) this.masterApiKey = patch.masterApiKey;
    if (patch.adminToken !== undefined) this.adminToken = patch.adminToken;
    if (patch.projectId !== undefined) this.projectId = patch.projectId;
  }

  public isConfigured(): boolean {
    return Boolean(this.masterApiKey || this.adminToken);
  }

  private getAuthHeader(): string | null {
    if (this.masterApiKey) return `Api-Key ${this.masterApiKey}`;
    if (this.adminToken) return `Token ${this.adminToken}`;
    return null;
  }

  private async request<T>(urlPath: string, init: RequestInit = {}): Promise<T> {
    const auth = this.getAuthHeader();
    if (!auth) {
      throw new Error('Management API credentials not configured (masterApiKey or adminToken required)');
    }
    const res = await fetch(`${this.upstreamUrl}${urlPath}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        Authorization: auth,
        ...(init.headers as Record<string, string> | undefined),
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Flagsmith Management API ${res.status} on ${urlPath}: ${txt.slice(0, 220)}`);
    }
    return (await res.json()) as T;
  }

  private async resolveProject(): Promise<{ id: number; name: string }> {
    const raw = await this.request<Array<{ id: number; name: string }> | { results: Array<{ id: number; name: string }> }>(
      '/api/v1/projects/'
    );
    const list = Array.isArray(raw) ? raw : raw.results || [];
    if (list.length === 0) throw new Error('No projects found in self-hosted Flagsmith');
    if (this.projectId) {
      const found = list.find((p) => p.id === this.projectId);
      if (found) return found;
    }
    this.projectId = list[0].id;
    return list[0];
  }

  /**
   * Computes a live Multi-Environment Drift Matrix (e.g., Development vs Staging vs Production)
   * directly from self-hosted Flagsmith's Management API.
   */
  public async fetchMultiEnvDrift(): Promise<MultiEnvDriftReport> {
    const fetchedAt = new Date().toISOString();
    if (!this.isConfigured()) {
      return {
        projectId: null,
        projectName: null,
        environmentOrder: [],
        environmentKeys: {},
        totalFlags: 0,
        driftedFlags: 0,
        rows: [],
        fetchedAt,
        error: 'Management API key not configured. Pass --api-key or run with the Docker seeder.',
      };
    }

    const project = await this.resolveProject();
    const envsRaw = await this.request<{ results?: RawEnv[] } | RawEnv[]>(
      `/api/v1/environments/?project=${project.id}`
    );
    const envs: RawEnv[] = Array.isArray(envsRaw) ? envsRaw : envsRaw.results || [];

    // Order environments sensibly: Development -> Staging -> Production -> others
    const priority = (name: string) => {
      const n = name.toLowerCase();
      if (n.includes('dev')) return 0;
      if (n.includes('stag')) return 1;
      if (n.includes('prod')) return 2;
      return 3;
    };
    envs.sort((a, b) => priority(a.name) - priority(b.name) || a.name.localeCompare(b.name));

    const featuresRaw = await this.request<{ results?: RawFeature[] }>(
      `/api/v1/projects/${project.id}/features/?page_size=200`
    );
    const features = featuresRaw.results || [];

    // Map multivariate option ID -> label value
    const mvOptionLabel = new Map<number, string>();
    for (const f of features) {
      for (const opt of f.multivariate_options || []) {
        const label =
          opt.key ||
          (opt.string_value !== null && opt.string_value !== undefined
            ? String(opt.string_value)
            : opt.integer_value !== null && opt.integer_value !== undefined
              ? String(opt.integer_value)
              : String(opt.boolean_value ?? opt.id));
        mvOptionLabel.set(opt.id, label);
      }
    }

    // Fetch base feature states for every environment in parallel
    const statesByEnv = new Map<string, Map<number, RawFeatureState>>();
    await Promise.all(
      envs.map(async (env) => {
        const fsRaw = await this.request<{ results?: RawFeatureState[] }>(
          `/api/v1/environments/${env.api_key}/featurestates/?page_size=200`
        );
        const byFeature = new Map<number, RawFeatureState>();
        for (const st of fsRaw.results || []) {
          if (st.feature_segment === null && st.identity === null) {
            byFeature.set(st.feature, st);
          }
        }
        statesByEnv.set(env.name, byFeature);
      })
    );

    const rows: MultiEnvFlagRow[] = features
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((f) => {
        const envSnapshots: Record<string, EnvFeatureSnapshot> = {};
        for (const env of envs) {
          const st = statesByEnv.get(env.name)?.get(f.id);
          const weights: Record<string, number> = {};
          for (const mv of st?.multivariate_feature_state_values || []) {
            const label = mvOptionLabel.get(mv.multivariate_feature_option) || `opt_${mv.multivariate_feature_option}`;
            weights[label] = mv.percentage_allocation;
          }
          envSnapshots[env.name] = {
            environmentId: env.id,
            environmentName: env.name,
            environmentApiKey: env.api_key,
            featureStateId: st?.id,
            enabled: Boolean(st?.enabled),
            value: st?.feature_state_value ?? null,
            multivariateWeights: weights,
          };
        }

        // Compute drift across environments
        const driftReasons: string[] = [];
        const snaps = envs.map((e) => envSnapshots[e.name]);
        if (snaps.length >= 2) {
          const enabledSet = new Set(snaps.map((s) => s.enabled));
          if (enabledSet.size > 1) {
            driftReasons.push('Enabled state differs across environments');
          }
          const valueSet = new Set(snaps.map((s) => JSON.stringify(s.value)));
          if (valueSet.size > 1) {
            driftReasons.push('Remote config value differs across environments');
          }
          const weightSet = new Set(
            snaps.map((s) =>
              JSON.stringify(
                Object.entries(s.multivariateWeights).sort(([a], [b]) => a.localeCompare(b))
              )
            )
          );
          if (weightSet.size > 1) {
            driftReasons.push('Multivariate split weights differ across environments');
          }
        }

        return {
          featureId: f.id,
          featureName: f.name,
          featureType: f.type || 'STANDARD',
          description: f.description ?? null,
          hasDrift: driftReasons.length > 0,
          driftReasons,
          environments: envSnapshots,
        };
      });

    const environmentKeys: Record<string, string> = {};
    for (const env of envs) environmentKeys[env.name] = env.api_key;

    return {
      projectId: project.id,
      projectName: project.name,
      environmentOrder: envs.map((e) => e.name),
      environmentKeys,
      totalFlags: rows.length,
      driftedFlags: rows.filter((r) => r.hasDrift).length,
      rows,
      fetchedAt,
    };
  }

  /**
   * Pushes a verified local override back into self-hosted Flagsmith's environment.
   */
  public async pushOverrideToFlagsmith(
    envApiKey: string,
    flagName: string,
    patch: { enabled?: boolean; value?: string | number | boolean | null }
  ): Promise<{ featureName: string; enabled: boolean; value: unknown }> {
    const project = await this.resolveProject();
    const featuresRaw = await this.request<{ results?: RawFeature[] }>(
      `/api/v1/projects/${project.id}/features/?page_size=200`
    );
    const feature = (featuresRaw.results || []).find((f) => f.name === flagName);
    if (!feature) {
      throw new Error(`Feature "${flagName}" not found in Flagsmith project ${project.name}`);
    }

    const fsRaw = await this.request<{ results?: RawFeatureState[] }>(
      `/api/v1/environments/${envApiKey}/featurestates/?feature=${feature.id}`
    );
    const baseState = (fsRaw.results || []).find(
      (s) => s.feature_segment === null && s.identity === null
    );
    if (!baseState) {
      throw new Error(`Base feature state not found for "${flagName}" in environment ${envApiKey}`);
    }

    const body: Record<string, unknown> = {};
    if (patch.enabled !== undefined) body.enabled = patch.enabled;
    if (patch.value !== undefined) body.feature_state_value = patch.value;

    const updated = await this.request<RawFeatureState>(
      `/api/v1/environments/${envApiKey}/featurestates/${baseState.id}/`,
      {
        method: 'PATCH',
        body: JSON.stringify(body),
      }
    );

    return {
      featureName: flagName,
      enabled: updated.enabled,
      value: updated.feature_state_value,
    };
  }

  /**
   * Syncs live Experiment & Metric definitions from self-hosted Flagsmith
   * so the Experiment Health Auditor validates against the real expected event names & weights.
   */
  public async fetchConfiguredExperiments(envApiKey: string): Promise<ConfiguredExperimentMeta[]> {
    if (!this.isConfigured()) return [];
    try {
      const project = await this.resolveProject();
      const [featuresRaw, metricsRaw, expsRaw] = await Promise.all([
        this.request<{ results?: RawFeature[] }>(`/api/v1/projects/${project.id}/features/?page_size=200`),
        this.request<{
          results?: Array<{ id: number; name: string; definition?: { event?: string } }>;
        }>(`/api/v1/environments/${envApiKey}/experiment-metrics/`),
        this.request<{
          results?: Array<{
            id: number;
            name: string;
            feature: number;
            metrics?: Array<{ metric: number }>;
            experiment_rollout?: {
              multivariate_feature_state_values?: Array<{
                multivariate_feature_option: number;
                percentage_allocation: number;
              }>;
            };
          }>;
        }>(`/api/v1/environments/${envApiKey}/experiments/`),
      ]);

      const featureById = new Map((featuresRaw.results || []).map((f) => [f.id, f]));
      const metricById = new Map((metricsRaw.results || []).map((m) => [m.id, m]));
      const result: ConfiguredExperimentMeta[] = [];

      for (const exp of expsRaw.results || []) {
        const feat = featureById.get(exp.feature);
        if (!feat) continue;
        const primaryMetricId = exp.metrics?.[0]?.metric;
        const metric = primaryMetricId ? metricById.get(primaryMetricId) : undefined;
        const expectedEvent = metric?.definition?.event || 'checkout_started';

        const weights: Record<string, number> = {};
        const optById = new Map((feat.multivariate_options || []).map((o) => [o.id, o]));
        for (const mv of exp.experiment_rollout?.multivariate_feature_state_values || []) {
          const opt = optById.get(mv.multivariate_feature_option);
          const label = opt?.key || opt?.string_value || String(mv.multivariate_feature_option);
          weights[String(label)] = mv.percentage_allocation;
        }

        result.push({
          featureName: feat.name,
          experimentName: exp.name,
          expectedEvent,
          expectedWeights:
            Object.keys(weights).length >= 2
              ? weights
              : Object.fromEntries(
                  (feat.multivariate_options || []).map((o) => [
                    String(o.key || o.string_value || o.id),
                    50,
                  ])
                ),
          experimentId: exp.id,
          metricId: primaryMetricId ?? null,
        });
      }
      return result;
    } catch {
      return [];
    }
  }

  /**
   * Generates a clean GitOps-ready declarative flags.yaml snapshot across environments.
   */
  public exportDeclarativeYaml(report: MultiEnvDriftReport): string {
    const lines: string[] = [
      `# Declarative Flagsmith Snapshot — Generated by Flagsmith DevProxy`,
      `# Project: ${report.projectName || 'unknown'}`,
      `# Exported At: ${report.fetchedAt}`,
      `project: ${JSON.stringify(report.projectName || 'Flagsmith')}`,
      `environments:`,
    ];
    for (const envName of report.environmentOrder) {
      lines.push(`  - ${envName}`);
    }
    lines.push(`flags:`);
    for (const row of report.rows) {
      lines.push(`  ${row.featureName}:`);
      lines.push(`    type: ${row.featureType}`);
      lines.push(`    drift: ${row.hasDrift}`);
      lines.push(`    states:`);
      for (const envName of report.environmentOrder) {
        const snap = row.environments[envName];
        if (!snap) continue;
        lines.push(`      ${envName}:`);
        lines.push(`        enabled: ${snap.enabled}`);
        lines.push(`        value: ${snap.value === null ? 'null' : JSON.stringify(snap.value)}`);
        const weightEntries = Object.entries(snap.multivariateWeights);
        if (weightEntries.length > 0) {
          lines.push(`        weights:`);
          for (const [k, pct] of weightEntries) {
            lines.push(`          ${k}: ${pct}`);
          }
        }
      }
    }
    return lines.join('\n') + '\n';
  }
}
