import assert from 'node:assert/strict';
import test from 'node:test';
import { ExperimentAuditor } from './auditor.js';
import { computeBayesianAnalysis, computeSrmChiSquared } from './stats.js';
import {
  applyOverridesToEnvironmentDocument,
  applyOverridesToFlags,
  applyOverridesToIdentityResponse,
  resolveEffectiveOverrides,
} from './transformer.js';
import type { FlagsmithEnvironmentDocument, FlagsmithFlagState } from './types.js';

const sampleFlags: FlagsmithFlagState[] = [
  {
    id: 1,
    feature: { id: 1, name: 'pricing_cta_experiment', type: 'MULTIVARIATE' },
    enabled: true,
    feature_state_value: 'control',
  },
  {
    id: 2,
    feature: { id: 2, name: 'enterprise_concierge_banner', type: 'STANDARD' },
    enabled: false,
    feature_state_value: null,
  },
];

test('resolveEffectiveOverrides gives session overrides precedence over global defaults', () => {
  const merged = resolveEffectiveOverrides(
    { pricing_cta_experiment: { enabled: true, value: 'global_v1', updatedAt: '2026-01-01' } },
    { pricing_cta_experiment: { enabled: true, value: 'tab_v2', updatedAt: '2026-01-01' } }
  );
  assert.equal(merged.pricing_cta_experiment.value, 'tab_v2');
});

test('applyOverridesToFlags modifies only overridden flags and computes exact diff', () => {
  const result = applyOverridesToFlags(sampleFlags, {
    pricing_cta_experiment: { enabled: true, value: 'annual_first', updatedAt: '2026-01-01' },
  });

  assert.equal(result.overridesApplied, 1);
  assert.equal(result.body[0].feature_state_value, 'annual_first');
  assert.equal(result.body[1].enabled, false);
  assert.equal(result.diffs[0].overridden, true);
  assert.equal(result.diffs[0].upstreamValue, 'control');
  assert.equal(result.diffs[0].effectiveValue, 'annual_first');
  assert.equal(result.diffs[1].overridden, false);
});

test('applyOverridesToIdentityResponse preserves traits while overriding flags', () => {
  const res = applyOverridesToIdentityResponse(
    {
      flags: sampleFlags,
      traits: [{ trait_key: 'plan', trait_value: 'enterprise' }],
    },
    {
      enterprise_concierge_banner: { enabled: true, updatedAt: '2026-01-01' },
    }
  );
  assert.equal(res.body.flags[1].enabled, true);
  assert.equal(res.body.traits.length, 1);
  assert.equal(res.body.traits[0].trait_key, 'plan');
});

test('applyOverridesToEnvironmentDocument patches Local Evaluation flags and pins multivariate weights', () => {
  const envDoc: FlagsmithEnvironmentDocument = {
    id: 1,
    api_key: 'dev_key',
    name: 'Development',
    project: { id: 1, name: 'CloudScale' },
    feature_states: [
      {
        feature: { id: 1, name: 'pricing_cta_experiment', type: 'MULTIVARIATE' },
        enabled: true,
        feature_state_value: 'control',
        multivariate_feature_state_values: [
          {
            id: 1,
            percentage_allocation: 50,
            multivariate_feature_option: { id: 1, value: 'annual_first', key: 'annual_first' },
          },
          {
            id: 2,
            percentage_allocation: 50,
            multivariate_feature_option: { id: 2, value: 'monthly_first', key: 'monthly_first' },
          },
        ],
      },
      {
        feature: { id: 5, name: 'api_priority_queue', type: 'STANDARD' },
        enabled: true,
        feature_state_value: 'fast-lane',
      },
    ],
  };

  const patched = applyOverridesToEnvironmentDocument(envDoc, {
    pricing_cta_experiment: { enabled: true, value: 'annual_first', updatedAt: '2026-01-01' },
    api_priority_queue: { enabled: false, value: 'throttled', updatedAt: '2026-01-01' },
  });

  assert.equal(patched.overridesApplied, 2);
  const mv = patched.body.feature_states[0].multivariate_feature_state_values!;
  assert.equal(mv[0].percentage_allocation, 100);
  assert.equal(mv[1].percentage_allocation, 0);
  assert.equal(patched.body.feature_states[1].enabled, false);
  assert.equal(patched.body.feature_states[1].feature_state_value, 'throttled');
});

test('computeSrmChiSquared passes balanced 50/50 split and flags 80/20 mismatch', () => {
  const balanced = computeSrmChiSquared(
    'pricing_cta_experiment',
    { annual_first: 52, monthly_first: 48 },
    { annual_first: 50, monthly_first: 50 }
  );
  assert.equal(balanced.isMismatch, false);
  assert.ok(balanced.pValue > 0.05);

  const skewed = computeSrmChiSquared(
    'pricing_cta_experiment',
    { annual_first: 82, monthly_first: 18 },
    { annual_first: 50, monthly_first: 50 }
  );
  assert.equal(skewed.isMismatch, true);
  assert.ok(skewed.pValue < 0.01);
});

test('computeBayesianAnalysis marks small noisy sample as crossesZero and large clear winner as decisive', () => {
  const noisy = computeBayesianAnalysis('pricing_cta_experiment', 'checkout_started', [
    { key: 'monthly_first', exposures: 12, conversions: 2 },
    { key: 'annual_first', exposures: 12, conversions: 3 },
  ]);
  const noisyVar = noisy.variants.find((v) => v.key === 'annual_first')!;
  assert.equal(noisyVar.crossesZero, true);
  assert.equal(noisy.decisiveWinner, null);

  const decisive = computeBayesianAnalysis('pricing_cta_experiment', 'checkout_started', [
    { key: 'monthly_first', exposures: 250, conversions: 30 },
    { key: 'annual_first', exposures: 250, conversions: 85 },
  ]);
  const winnerVar = decisive.variants.find((v) => v.key === 'annual_first')!;
  assert.equal(winnerVar.crossesZero, false);
  assert.ok(winnerVar.winProbability > 0.99);
  assert.equal(decisive.decisiveWinner, 'annual_first');
});

test('ExperimentAuditor detects Unstable ID, Event Name Mismatch, Orphan Conversions, and SRM', () => {
  const auditor = new ExperimentAuditor();
  auditor.setConfiguredExperiments([
    {
      featureName: 'pricing_cta_experiment',
      experimentName: 'Pricing Layout Test',
      expectedEvent: 'checkout_started',
      expectedWeights: { annual_first: 50, monthly_first: 50 },
    },
  ]);

  // 1. Trigger Unstable ID in tab-buggy
  auditor.recordIdentityEvaluation('tab-buggy', 'u1', sampleFlags, false);
  auditor.recordIdentityEvaluation('tab-buggy', 'u2', sampleFlags, false);
  auditor.recordIdentityEvaluation('tab-buggy', 'u3', sampleFlags, false);

  // 2. Trigger SRM (35 annual_first vs 5 monthly_first)
  for (let i = 0; i < 40; i++) {
    auditor.recordIdentityEvaluation(
      `sim-${i}`,
      `user-${i}`,
      [
        {
          feature: { id: 1, name: 'pricing_cta_experiment', type: 'MULTIVARIATE' },
          enabled: true,
          feature_state_value: i < 35 ? 'annual_first' : 'monthly_first',
        },
      ],
      false
    );
  }

  // 3. Trigger Event Name Mismatch + Orphan Conversion
  auditor.recordConversionEvent('wrong_event_typo', 'never_exposed_id', 1);

  const report = auditor.getReport();
  const codes = report.findings.map((f) => f.code);
  assert.equal(report.status, 'critical');
  assert.ok(codes.includes('UNSTABLE_IDENTIFIER'));
  assert.ok(codes.includes('EVENT_NAME_MISMATCH'));
  assert.ok(codes.includes('ORPHAN_CONVERSIONS'));
  assert.ok(codes.includes('SAMPLE_RATIO_MISMATCH'));
});

test('ExperimentAuditor reports healthy when exposures are balanced and matching conversions fire', () => {
  const auditor = new ExperimentAuditor();
  auditor.setConfiguredExperiments([
    {
      featureName: 'pricing_cta_experiment',
      experimentName: 'Pricing Layout Test',
      expectedEvent: 'checkout_started',
      expectedWeights: { annual_first: 50, monthly_first: 50 },
    },
  ]);

  for (let i = 0; i < 40; i++) {
    const uid = `stable_user_${i}`;
    auditor.recordIdentityEvaluation(
      `tab-${i}`,
      uid,
      [
        {
          feature: { id: 1, name: 'pricing_cta_experiment', type: 'MULTIVARIATE' },
          enabled: true,
          feature_state_value: i % 2 === 0 ? 'annual_first' : 'monthly_first',
        },
      ],
      false
    );
    if (i % 3 === 0) {
      auditor.recordConversionEvent('checkout_started', uid, 1);
    }
  }

  const report = auditor.getReport();
  assert.equal(report.status, 'healthy');
  assert.equal(report.score, 100);
  assert.ok(report.findings.some((f) => f.code === 'HEALTHY_EXPERIMENT'));
  assert.equal(report.srmChecks[0].isMismatch, false);
  assert.equal(report.bayesianSummaries.length, 1);
});

test('extractConversionEvents parses Flagsmith native batched events and ignores pure exposure events', async () => {
  const { extractConversionEvents } = await import('./server.js');
  const parsed = extractConversionEvents({
    events: [
      {
        event_type: 'exposure',
        event: 'flag_exposure',
        identifier: 'user_1',
        feature_name: 'pricing_cta_experiment',
        variant_key: 'annual_first',
        timestamp: Date.now(),
      },
      {
        event_type: 'custom',
        event: 'checkout_started',
        identifier: 'user_1',
        timestamp: Date.now(),
      },
    ],
  });
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].eventName, 'checkout_started');
  assert.equal(parsed[0].identifier, 'user_1');
});


const mvFlag = (value: string): FlagsmithFlagState[] => [
  {
    feature: { id: 1, name: 'pricing_cta_experiment', type: 'MULTIVARIATE' },
    enabled: true,
    feature_state_value: value,
  },
];

test('ExperimentAuditor counts each identity once, so SDK polling cannot inflate SRM sample size', () => {
  const auditor = new ExperimentAuditor();
  // One user polling 500 times on a single variant must not look like a 500-user SRM
  for (let i = 0; i < 500; i++) {
    auditor.recordIdentityEvaluation('tab-poll', 'polling_user', mvFlag('annual_first'), false);
  }
  for (let i = 0; i < 20; i++) {
    auditor.recordIdentityEvaluation(`tab-${i}`, `u_${i}`, mvFlag(i % 2 ? 'annual_first' : 'monthly_first'), false);
  }
  const report = auditor.getReport();
  const srm = report.srmChecks.find((c) => c.flagName === 'pricing_cta_experiment');
  assert.ok(srm);
  assert.equal(srm.totalExposures, 21);
  assert.equal(srm.isMismatch, false);
});

test('ExperimentAuditor excludes QA-pinned override traffic from experiment statistics', () => {
  const auditor = new ExperimentAuditor();
  const pinned = new Set(['pricing_cta_experiment']);
  // A developer pins annual_first in a preview tab across many identities
  for (let i = 0; i < 60; i++) {
    auditor.recordIdentityEvaluation('preview-A', `qa_${i}`, mvFlag('annual_first'), false, pinned);
  }
  const report = auditor.getReport();
  assert.equal(report.srmChecks.length, 0);
  assert.ok(!report.findings.some((f) => f.code === 'SAMPLE_RATIO_MISMATCH'));
  assert.ok(!report.findings.some((f) => f.code === 'ONE_SIDED_EXPOSURE'));
});
