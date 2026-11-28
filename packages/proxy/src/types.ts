export interface FlagsmithFeature {
  id: number;
  name: string;
  type?: 'STANDARD' | 'MULTIVARIATE' | string;
  description?: string | null;
}

export interface FlagsmithFlagState {
  id?: number | null;
  django_id?: number | null;
  feature: FlagsmithFeature;
  feature_state_value: string | number | boolean | null;
  enabled: boolean;
  environment?: number | null;
  identity?: number | null;
  feature_segment?: number | null;
  featurestate_uuid?: string;
  multivariate_feature_state_values?: Array<{
    id?: number;
    mv_fs_value_uuid?: string;
    percentage_allocation: number;
    multivariate_feature_option: {
      id?: number;
      value: string | number | boolean | null;
      key?: string | null;
    };
  }>;
}

export interface FlagsmithEnvironmentDocument {
  id: number;
  api_key: string;
  name: string;
  project: Record<string, unknown>;
  feature_states: FlagsmithFlagState[];
  identity_overrides?: Array<Record<string, unknown>>;
  updated_at?: string;
  [key: string]: unknown;
}

export interface FlagsmithTrait {
  trait_key: string;
  trait_value: string | number | boolean | null;
}

export interface FlagsmithIdentityResponse {
  flags: FlagsmithFlagState[];
  traits: FlagsmithTrait[];
}

export interface FlagOverride {
  enabled?: boolean;
  value?: string | number | boolean | null;
  updatedAt: string;
}

export interface DiscoveredFlag {
  name: string;
  type: string;
  upstreamEnabled: boolean;
  upstreamValue: string | number | boolean | null;
  seenValues: Array<string | number | boolean | null>;
  seenModes: Array<'remote' | 'local-eval'>;
  lastSeenAt: string;
  evaluationCount: number;
}

export interface PersonaPreset {
  id: string;
  name: string;
  description: string;
  identifier: string;
  traits: FlagsmithTrait[];
}

export interface ChaosConfig {
  enabled: boolean;
  mode: 'offline' | 'latency' | 'flaky';
  latencyMs: number;
  failureRate: number;
  target: 'all' | 'client' | 'local-eval';
}

export interface FlagDiffItem {
  name: string;
  upstreamEnabled: boolean;
  upstreamValue: string | number | boolean | null;
  effectiveEnabled: boolean;
  effectiveValue: string | number | boolean | null;
  overridden: boolean;
}

export interface TrafficEntry {
  id: string;
  timestamp: string;
  method: string;
  path: string;
  sessionId: string;
  identifier?: string;
  status: number;
  durationMs: number;
  chaosInjected?: string;
  overridesApplied: number;
  kind: 'flags' | 'identities' | 'environment-document' | 'events' | 'analytics' | 'other';
  flagDiffs?: FlagDiffItem[];
  eventName?: string;
  rawSummary?: string;
}

export type AuditSeverity = 'critical' | 'warning' | 'info' | 'pass';

export interface AuditFinding {
  id: string;
  code:
    | 'UNSTABLE_IDENTIFIER'
    | 'EVENT_NAME_MISMATCH'
    | 'ORPHAN_CONVERSIONS'
    | 'SAMPLE_RATIO_MISMATCH'
    | 'ONE_SIDED_EXPOSURE'
    | 'NO_CONVERSION_EVENTS'
    | 'BOOLEAN_AS_EXPERIMENT'
    | 'MISSING_IDENTITY_CONTEXT'
    | 'CHAOS_FALLBACK_TESTED'
    | 'HEALTHY_EXPERIMENT';
  severity: AuditSeverity;
  title: string;
  description: string;
  recommendation: string;
  evidence?: Record<string, unknown>;
}

export interface SrmCheckResult {
  flagName: string;
  totalExposures: number;
  chiSquared: number;
  pValue: number;
  isMismatch: boolean;
  expectedWeights: Record<string, number>;
  observedCounts: Record<string, number>;
  observedShares: Record<string, number>;
}

export interface BayesianVariantResult {
  key: string;
  exposures: number;
  conversions: number;
  conversionRate: number; // 0-1
  winProbability: number; // 0-1
  isControl: boolean;
  relativeLiftVsControl: number | null; // e.g. +0.18 => +18%
  credibleIntervalLow: number | null;
  credibleIntervalHigh: number | null;
  crossesZero: boolean;
}

export interface BayesianExperimentSummary {
  flagName: string;
  metricEvent: string;
  totalExposures: number;
  totalConversions: number;
  decisiveWinner: string | null;
  variants: BayesianVariantResult[];
}

export interface ConfiguredExperimentMeta {
  featureName: string;
  experimentName: string;
  expectedEvent: string;
  expectedWeights: Record<string, number>;
  experimentId?: number | null;
  metricId?: number | null;
}

export interface AuditReport {
  score: number;
  status: 'healthy' | 'warning' | 'critical';
  totalExposures: number;
  totalConversions: number;
  uniqueIdentifiers: number;
  variationCounts: Record<string, Record<string, number>>;
  eventCounts: Record<string, number>;
  configuredExperiments: ConfiguredExperimentMeta[];
  srmChecks: SrmCheckResult[];
  bayesianSummaries: BayesianExperimentSummary[];
  findings: AuditFinding[];
  updatedAt: string;
}

export interface EnvFeatureSnapshot {
  environmentId: number;
  environmentName: string;
  environmentApiKey: string;
  featureStateId?: number;
  enabled: boolean;
  value: string | number | boolean | null;
  multivariateWeights: Record<string, number>;
}

export interface MultiEnvFlagRow {
  featureId: number;
  featureName: string;
  featureType: string;
  description: string | null;
  hasDrift: boolean;
  driftReasons: string[];
  environments: Record<string, EnvFeatureSnapshot>;
}

export interface MultiEnvDriftReport {
  projectId: number | null;
  projectName: string | null;
  environmentOrder: string[];
  environmentKeys: Record<string, string>;
  totalFlags: number;
  driftedFlags: number;
  rows: MultiEnvFlagRow[];
  fetchedAt: string;
  error?: string;
}

export interface SeedConfig {
  environmentKey: string;
  serverSideKey?: string | null;
  masterApiKey?: string | null;
  adminToken?: string | null;
  organisationId?: number;
  projectId?: number;
  projectName?: string;
  environmentName?: string;
  environments?: Array<{ id: number; name: string; apiKey: string }>;
  experimentMeta?: {
    experimentId?: number | null;
    metricId?: number | null;
    featureName: string;
    expectedEvent: string;
    expectedWeights: Record<string, number>;
  };
  adminEmail?: string;
  adminPassword?: string;
}

export interface SessionInfo {
  sessionId: string;
  lastSeenAt: string;
  activePersonaId: string | null;
  overrideCount: number;
  requestCount: number;
}

export interface ProxyStateSnapshot {
  upstreamUrl: string;
  upstreamReachable: boolean;
  managementConnected: boolean;
  seedEnvKey: string | null;
  hasLocalEvalBackend: boolean;
  sessions: SessionInfo[];
  discoveredFlags: DiscoveredFlag[];
  overrides: Record<string, Record<string, FlagOverride>>;
  personas: PersonaPreset[];
  activePersonas: Record<string, string | null>;
  chaos: ChaosConfig;
  audit: AuditReport;
  recentTraffic: TrafficEntry[];
}
