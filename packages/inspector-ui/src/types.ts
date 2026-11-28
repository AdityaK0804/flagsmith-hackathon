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

export interface FlagsmithTrait {
  trait_key: string;
  trait_value: string | number | boolean | null;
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

export interface AuditFinding {
  id: string;
  code: string;
  severity: 'critical' | 'warning' | 'info' | 'pass';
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
  conversionRate: number;
  winProbability: number;
  isControl: boolean;
  relativeLiftVsControl: number | null;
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
