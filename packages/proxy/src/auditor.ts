import { computeBayesianAnalysis, computeSrmChiSquared } from './stats.js';
import type {
  AuditFinding,
  AuditReport,
  BayesianExperimentSummary,
  ConfiguredExperimentMeta,
  FlagsmithFlagState,
  SrmCheckResult,
} from './types.js';

interface SessionIdObservation {
  identifier: string;
  ts: number;
}

/**
 * Real-Time Statistical Experimentation Health Auditor.
 * Cross-checks live Flagsmith SDK traffic against configured self-hosted
 * Flagsmith experiments & metrics to catch:
 *  1. Unstable Identifiers (rotating IDs inside one session)
 *  2. Event Name Mismatches (app event != Flagsmith experiment metric event)
 *  3. Orphan Conversions (conversion identifier never had an exposure)
 *  4. Sample Ratio Mismatch (SRM) via Pearson Chi-Squared (p < 0.01)
 *  5. One-Sided Exposure (100% traffic landing on 1 variation)
 *  6. Exposures Rising With Zero Conversions
 *  7. Boolean Flag Used as Experiment
 *  8. Environment-Only Fetches Without Identity Context
 * Plus live Bayesian Beta-Binomial Win Probability & 95% Credible Intervals.
 */
export class ExperimentAuditor {
  private sessionIdentifiers = new Map<string, SessionIdObservation[]>();
  private uniqueIdentifiers = new Set<string>();
  private totalExposures = 0;
  private totalConversions = 0;
  private orphanConversions = 0;
  private orphanIdentifiers = new Set<string>();
  private envOnlyFetches = 0;
  private identityFetches = 0;
  private chaosTestedCount = 0;

  // flagName -> variantValue -> unique identifiers exposed (plus total count)
  private variationCounts = new Map<string, Map<string, number>>();
  // identifier -> flagName -> variantValue (for accurate conversion attribution)
  private exposureByIdentity = new Map<string, Map<string, string>>();
  // flagName -> variantValue -> unique converting identifiers
  private conversionsByVariant = new Map<string, Map<string, Set<string>>>();
  // flagName -> feature.type
  private flagTypes = new Map<string, string>();
  // eventName -> count
  private eventCounts = new Map<string, number>();
  // Synced from self-hosted Flagsmith Management API
  private configuredExperiments: ConfiguredExperimentMeta[] = [];

  public setConfiguredExperiments(exps: ConfiguredExperimentMeta[]): void {
    this.configuredExperiments = exps;
  }

  public reset(): void {
    this.sessionIdentifiers.clear();
    this.uniqueIdentifiers.clear();
    this.totalExposures = 0;
    this.totalConversions = 0;
    this.orphanConversions = 0;
    this.orphanIdentifiers.clear();
    this.envOnlyFetches = 0;
    this.identityFetches = 0;
    this.chaosTestedCount = 0;
    this.variationCounts.clear();
    this.exposureByIdentity.clear();
    this.conversionsByVariant.clear();
    this.flagTypes.clear();
    this.eventCounts.clear();
  }

  public recordChaosTest(): void {
    this.chaosTestedCount += 1;
  }

  public recordEnvFlagFetch(flags: FlagsmithFlagState[]): void {
    this.envOnlyFetches += 1;
    for (const f of flags) {
      if (f.feature?.name) {
        this.flagTypes.set(f.feature.name, f.feature.type || 'STANDARD');
      }
    }
  }

  public recordIdentityEvaluation(
    sessionId: string,
    identifier: string | undefined,
    flags: FlagsmithFlagState[],
    isPersonaImpersonated: boolean,
    /**
     * Flags whose value was force-pinned by a DevProxy QA override for this request.
     * Forced assignments are not randomized traffic, so they are excluded from
     * SRM / Bayesian experiment statistics (the same rule real experimentation
     * platforms apply to QA allowlists and forced variants).
     */
    excludedFlags: ReadonlySet<string> = new Set()
  ): void {
    this.identityFetches += 1;

    if (identifier) {
      this.uniqueIdentifiers.add(identifier);

      if (!isPersonaImpersonated && sessionId !== 'default') {
        const now = Date.now();
        const list = this.sessionIdentifiers.get(sessionId) ?? [];
        const recent = list.filter((obs) => now - obs.ts < 90_000);
        recent.push({ identifier, ts: now });
        this.sessionIdentifiers.set(sessionId, recent);
      }
    }

    for (const f of flags) {
      const name = f.feature?.name;
      if (!name) continue;
      const fType = f.feature.type || 'STANDARD';
      this.flagTypes.set(name, fType);

      if (excludedFlags.has(name)) continue;

      if (fType === 'MULTIVARIATE' || f.feature_state_value !== null) {
        this.totalExposures += 1;
        const valKey =
          f.feature_state_value === null || f.feature_state_value === undefined
            ? f.enabled
              ? 'enabled'
              : 'disabled'
            : String(f.feature_state_value);

        let vMap = this.variationCounts.get(name);
        if (!vMap) {
          vMap = new Map();
          this.variationCounts.set(name, vMap);
        }

        if (identifier) {
          // Count each identity once per flag (unique-user SRM), so SDK polling or
          // repeated identify() calls cannot inflate the chi-squared sample size.
          let idFlags = this.exposureByIdentity.get(identifier);
          if (!idFlags) {
            idFlags = new Map();
            this.exposureByIdentity.set(identifier, idFlags);
          }
          const prev = idFlags.get(name);
          if (prev !== valKey) {
            if (prev !== undefined) {
              const prevCount = (vMap.get(prev) ?? 1) - 1;
              if (prevCount > 0) vMap.set(prev, prevCount);
              else vMap.delete(prev);
            }
            vMap.set(valKey, (vMap.get(valKey) ?? 0) + 1);
            idFlags.set(name, valKey);
          }
        } else {
          vMap.set(valKey, (vMap.get(valKey) ?? 0) + 1);
        }
      }
    }
  }

  public recordConversionEvent(eventName: string, identifier?: string, count = 1): void {
    const clean = eventName || 'conversion_event';
    this.totalConversions += count;
    this.eventCounts.set(clean, (this.eventCounts.get(clean) ?? 0) + count);

    if (identifier) {
      const exposedFlags = this.exposureByIdentity.get(identifier);
      if (!exposedFlags || exposedFlags.size === 0) {
        this.orphanConversions += count;
        this.orphanIdentifiers.add(identifier);
      } else {
        for (const [flagName, variantKey] of exposedFlags.entries()) {
          // If we know the configured metric event for this flag, only count matching events
          const cfg = this.configuredExperiments.find((e) => e.featureName === flagName);
          if (cfg && cfg.expectedEvent && cfg.expectedEvent !== clean) {
            continue;
          }
          let flagConvMap = this.conversionsByVariant.get(flagName);
          if (!flagConvMap) {
            flagConvMap = new Map();
            this.conversionsByVariant.set(flagName, flagConvMap);
          }
          let idSet = flagConvMap.get(variantKey);
          if (!idSet) {
            idSet = new Set();
            flagConvMap.set(variantKey, idSet);
          }
          idSet.add(identifier);
        }
      }
    }
  }

  public getReport(): AuditReport {
    const findings: AuditFinding[] = [];
    let score = 100;

    // 1. Unstable Identifier per session
    const unstableSessions: Array<{ sessionId: string; distinctIds: number; sampleIds: string[] }> = [];
    for (const [sessionId, obs] of this.sessionIdentifiers.entries()) {
      const distinct = Array.from(new Set(obs.map((o) => o.identifier)));
      if (distinct.length >= 3) {
        unstableSessions.push({
          sessionId,
          distinctIds: distinct.length,
          sampleIds: distinct.slice(-4),
        });
      }
    }
    if (unstableSessions.length > 0) {
      score -= 35;
      findings.push({
        id: 'unstable-identifier',
        code: 'UNSTABLE_IDENTIFIER',
        severity: 'critical',
        title: 'Unstable Identifier Detected',
        description: `Session "${unstableSessions[0].sessionId}" rotated through ${unstableSessions[0].distinctIds} distinct user IDs within 90s (${unstableSessions[0].sampleIds.join(', ')}). Flagsmith hashes the identifier to bucket users — rotating IDs invalidates A/B attribution.`,
        recommendation:
          'Generate an anonymous visitor ID once, persist it in localStorage or a cookie, and pass the same stable ID to both identify() and trackEvent().',
        evidence: { sessions: unstableSessions },
      });
    }

    // 2. Event Name Mismatch against configured Flagsmith Experiment Metrics
    const expectedEvents = new Set(
      this.configuredExperiments.map((e) => e.expectedEvent).filter(Boolean)
    );
    if (expectedEvents.size > 0 && this.eventCounts.size > 0) {
      const unexpectedEvents = Array.from(this.eventCounts.keys()).filter(
        (ev) => !expectedEvents.has(ev)
      );
      if (unexpectedEvents.length > 0) {
        score -= 25;
        findings.push({
          id: 'event-name-mismatch',
          code: 'EVENT_NAME_MISMATCH',
          severity: 'critical',
          title: `Metric Event Name Mismatch ("${unexpectedEvents[0]}")`,
          description: `Your app sent event "${unexpectedEvents[0]}", which does not match any configured Flagsmith Experiment Metric (${Array.from(expectedEvents).join(', ')}). Flagsmith's warehouse will drop or ignore these conversions.`,
          recommendation: `Update your SDK trackEvent() call to emit "${Array.from(expectedEvents)[0]}" or update the Metric definition in Flagsmith.`,
          evidence: {
            unexpectedEvents,
            expectedEvents: Array.from(expectedEvents),
          },
        });
      }
    }

    // 3. Orphan Conversions (conversion ID never had an exposure)
    if (this.orphanConversions > 0) {
      score -= 20;
      findings.push({
        id: 'orphan-conversions',
        code: 'ORPHAN_CONVERSIONS',
        severity: 'warning',
        title: `Orphan Conversion Events (${this.orphanConversions})`,
        description: `Received ${this.orphanConversions} conversion event(s) for ${this.orphanIdentifiers.size} identifier(s) that never had a recorded flag exposure.`,
        recommendation:
          'Ensure the exact same user identifier passed to flagsmith.identify() is passed when firing conversion events.',
        evidence: {
          orphanConversions: this.orphanConversions,
          sampleIdentifiers: Array.from(this.orphanIdentifiers).slice(0, 5),
        },
      });
    }

    // 4. Sample Ratio Mismatch (SRM) via Pearson Chi-Squared + Bayesian Summaries
    const srmChecks: SrmCheckResult[] = [];
    const bayesianSummaries: BayesianExperimentSummary[] = [];

    for (const [flagName, variantMap] of this.variationCounts.entries()) {
      const fType = this.flagTypes.get(flagName);
      if (fType !== 'MULTIVARIATE') continue;

      const observedCounts = Object.fromEntries(variantMap.entries());
      const cfg = this.configuredExperiments.find((e) => e.featureName === flagName);

      // Determine expected weights (from Flagsmith config or uniform fallback across observed variants)
      let expectedWeights: Record<string, number> = {};
      if (cfg && Object.keys(cfg.expectedWeights).length >= 2) {
        expectedWeights = cfg.expectedWeights;
      } else if (variantMap.size >= 2) {
        const w = 100 / variantMap.size;
        for (const k of variantMap.keys()) expectedWeights[k] = w;
      }

      if (Object.keys(expectedWeights).length >= 2) {
        const srm = computeSrmChiSquared(flagName, observedCounts, expectedWeights);
        srmChecks.push(srm);
        if (srm.isMismatch) {
          score -= 25;
          findings.push({
            id: `srm-${flagName}`,
            code: 'SAMPLE_RATIO_MISMATCH',
            severity: 'critical',
            title: `Sample Ratio Mismatch (SRM) on "${flagName}"`,
            description: `Chi-Squared test failed (χ² = ${srm.chiSquared}, p = ${srm.pValue} < 0.01) across ${srm.totalExposures} unique exposed users. Observed traffic split diverges significantly from configured Flagsmith weights.`,
            recommendation:
              'Check for pinned local overrides, caching bugs, bot traffic, or client-side redirects skewing one variation.',
            evidence: srm as unknown as Record<string, unknown>,
          });
        }
      }

      // Compute Bayesian Beta-Binomial analysis using unique exposed identities per variant
      const uniqueExposedByVariant = new Map<string, number>();
      for (const idFlags of this.exposureByIdentity.values()) {
        const v = idFlags.get(flagName);
        if (v) uniqueExposedByVariant.set(v, (uniqueExposedByVariant.get(v) ?? 0) + 1);
      }
      const convMap = this.conversionsByVariant.get(flagName) ?? new Map<string, Set<string>>();
      const variantInputs = Array.from(uniqueExposedByVariant.entries()).map(([key, exposures]) => ({
        key,
        exposures,
        conversions: convMap.get(key)?.size ?? 0,
      }));
      if (variantInputs.length >= 2) {
        bayesianSummaries.push(
          computeBayesianAnalysis(
            flagName,
            cfg?.expectedEvent || Array.from(this.eventCounts.keys())[0] || 'checkout_started',
            variantInputs
          )
        );
      }
    }

    // 5. One-Sided Exposures
    for (const [flagName, counts] of this.variationCounts.entries()) {
      const fType = this.flagTypes.get(flagName);
      if (fType !== 'MULTIVARIATE') continue;
      const total = Array.from(counts.values()).reduce((a, b) => a + b, 0);
      if (total >= 8 && counts.size === 1) {
        score -= 20;
        findings.push({
          id: `one-sided-${flagName}`,
          code: 'ONE_SIDED_EXPOSURE',
          severity: 'warning',
          title: `One-Sided Exposure on "${flagName}"`,
          description: `All ${total} observed exposures for "${flagName}" landed on a single variation ("${Array.from(counts.keys())[0]}").`,
          recommendation:
            'Verify multivariate percentage allocations in Flagsmith, clear pinned overrides, and test with multiple distinct identifiers.',
          evidence: { flagName, total, distribution: Object.fromEntries(counts.entries()) },
        });
      }
    }

    // 6. Exposures Rising With 0 Conversions
    if (this.exposureByIdentity.size >= 10 && this.totalConversions === 0) {
      score -= 20;
      findings.push({
        id: 'no-conversion-events',
        code: 'NO_CONVERSION_EVENTS',
        severity: 'warning',
        title: 'Exposures Rising With 0 Conversion Events',
        description: `Recorded ${this.totalExposures} flag exposures across ${this.exposureByIdentity.size} exposed identities, but zero conversion events have arrived.`,
        recommendation:
          'Verify your SDK eventsUrl points to DevProxy/self-hosted Flagsmith and that trackEvent() fires on the target user action.',
      });
    }

    // 7. Boolean Flags Only
    const hasMultivariate = Array.from(this.flagTypes.values()).some((t) => t === 'MULTIVARIATE');
    if (this.flagTypes.size > 0 && !hasMultivariate && this.totalConversions > 0) {
      score -= 15;
      findings.push({
        id: 'boolean-as-experiment',
        code: 'BOOLEAN_AS_EXPERIMENT',
        severity: 'warning',
        title: 'Only Standard (Boolean) Flags Detected',
        description:
          'Conversion events are firing, but no MULTIVARIATE flags were observed. Converting a boolean flag mid-experiment corrupts historical attribution.',
        recommendation: 'Start every A/B test with a keyed Multivariate flag from day one.',
      });
    }

    // 8. Missing Identity Context
    if (this.envOnlyFetches >= 3 && this.identityFetches === 0) {
      score -= 10;
      findings.push({
        id: 'missing-identity-context',
        code: 'MISSING_IDENTITY_CONTEXT',
        severity: 'info',
        title: 'Environment-Only Flag Fetches (No Identities)',
        description: `Observed ${this.envOnlyFetches} calls to /api/v1/flags/ without any /api/v1/identities/ calls.`,
        recommendation: 'Call flagsmith.identify(userId) so segments and multivariate bucketing work.',
      });
    }

    // 9. Chaos Fallback Tested
    if (this.chaosTestedCount > 0) {
      findings.push({
        id: 'chaos-tested',
        code: 'CHAOS_FALLBACK_TESTED',
        severity: 'pass',
        title: 'Outage / Chaos Fallback Exercised',
        description: `Chaos Mode was triggered ${this.chaosTestedCount} time(s) to verify graceful SDK fallback behavior.`,
        recommendation: 'Keep defaultFlags / defaultFlagHandler configured in production.',
      });
    }

    const hasProblems = findings.some((f) => f.severity === 'critical' || f.severity === 'warning');
    if (!hasProblems && this.totalExposures > 0) {
      findings.unshift({
        id: 'healthy-experiment',
        code: 'HEALTHY_EXPERIMENT',
        severity: 'pass',
        title: 'Experiment Wiring Verified Healthy',
        description: `Tracked ${this.totalExposures} exposures across ${this.uniqueIdentifiers.size} stable identities and ${this.totalConversions} valid conversion events with zero wiring issues or SRM detected.`,
        recommendation:
          'Monitor the Bayesian 95% Credible Interval below — ship only once the interval no longer crosses 0%.',
      });
    }

    score = Math.max(0, Math.min(100, score));
    const status: AuditReport['status'] =
      findings.some((f) => f.severity === 'critical')
        ? 'critical'
        : findings.some((f) => f.severity === 'warning')
          ? 'warning'
          : 'healthy';

    const variationCountsObj: Record<string, Record<string, number>> = {};
    for (const [flag, map] of this.variationCounts.entries()) {
      variationCountsObj[flag] = Object.fromEntries(map.entries());
    }

    return {
      score,
      status,
      totalExposures: this.totalExposures,
      totalConversions: this.totalConversions,
      uniqueIdentifiers: this.uniqueIdentifiers.size,
      variationCounts: variationCountsObj,
      eventCounts: Object.fromEntries(this.eventCounts.entries()),
      configuredExperiments: this.configuredExperiments,
      srmChecks,
      bayesianSummaries,
      findings,
      updatedAt: new Date().toISOString(),
    };
  }
}
