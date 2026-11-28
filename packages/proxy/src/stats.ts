import type {
  BayesianExperimentSummary,
  BayesianVariantResult,
  SrmCheckResult,
} from './types.js';

/**
 * Deterministic PRNG (Mulberry32) so Bayesian Monte Carlo credible intervals
 * are reproducible across renders and unit tests.
 */
function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function logGamma(z: number): number {
  // Lanczos approximation (accurate to ~1e-12 for z > 0)
  const coeffs = [
    676.5203681218851, -1259.1392167224028, 771.32342877765313,
    -176.61502916214059, 12.507343278686905, -0.13857109526572012,
    9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  }
  const zm1 = z - 1;
  let x = 0.99999999999980993;
  for (let i = 0; i < coeffs.length; i++) {
    x += coeffs[i] / (zm1 + i + 1);
  }
  const t = zm1 + coeffs.length - 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (zm1 + 0.5) * Math.log(t) - t + Math.log(x);
}

/**
 * Upper regularized incomplete gamma Q(a, x) = 1 - P(a, x).
 * Used to compute exact Chi-Squared upper-tail p-values: p = Q(df / 2, chi2 / 2).
 */
function upperIncompleteGamma(a: number, x: number): number {
  if (x <= 0) return 1;
  if (a <= 0) return 0;

  if (x < a + 1) {
    // Series expansion for lower incomplete gamma P(a, x)
    let ap = a;
    let sum = 1 / a;
    let del = sum;
    for (let n = 1; n <= 200; n++) {
      ap += 1;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * 1e-12) break;
    }
    const p = sum * Math.exp(-x + a * Math.log(x) - logGamma(a));
    return Math.max(0, Math.min(1, 1 - p));
  }

  // Lentz's continued fraction for Q(a, x)
  const fpmin = 1e-30;
  let b = x + 1 - a;
  let c = 1 / fpmin;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i <= 200; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < fpmin) d = fpmin;
    c = b + an / c;
    if (Math.abs(c) < fpmin) c = fpmin;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-12) break;
  }
  const q = Math.exp(-x + a * Math.log(x) - logGamma(a)) * h;
  return Math.max(0, Math.min(1, q));
}

export function chiSquaredPValue(chiSquared: number, degreesOfFreedom: number): number {
  if (degreesOfFreedom <= 0) return 1;
  if (chiSquared <= 0) return 1;
  return upperIncompleteGamma(degreesOfFreedom / 2, chiSquared / 2);
}

/**
 * Pearson Chi-Squared Sample Ratio Mismatch (SRM) goodness-of-fit test.
 * Compares observed exposure counts across variations against the configured
 * Flagsmith multivariate percentage allocations.
 */
export function computeSrmChiSquared(
  flagName: string,
  observedCounts: Record<string, number>,
  expectedWeights: Record<string, number>,
  minSamples = 30,
  alpha = 0.01
): SrmCheckResult {
  const keys = Object.keys(expectedWeights).filter((k) => expectedWeights[k] > 0);
  const weightSum = keys.reduce((acc, k) => acc + expectedWeights[k], 0);

  const totalExposures = keys.reduce((acc, k) => acc + (observedCounts[k] ?? 0), 0);
  const observedShares: Record<string, number> = {};
  const filteredObserved: Record<string, number> = {};

  for (const k of keys) {
    const obs = observedCounts[k] ?? 0;
    filteredObserved[k] = obs;
    observedShares[k] = totalExposures > 0 ? Number(((obs / totalExposures) * 100).toFixed(1)) : 0;
  }

  if (keys.length < 2 || weightSum <= 0 || totalExposures === 0) {
    return {
      flagName,
      totalExposures,
      chiSquared: 0,
      pValue: 1,
      isMismatch: false,
      expectedWeights,
      observedCounts: filteredObserved,
      observedShares,
    };
  }

  let chiSquared = 0;
  for (const k of keys) {
    const expected = totalExposures * (expectedWeights[k] / weightSum);
    const observed = filteredObserved[k] ?? 0;
    if (expected > 0) {
      chiSquared += ((observed - expected) ** 2) / expected;
    }
  }

  const df = keys.length - 1;
  const pValue = chiSquaredPValue(chiSquared, df);
  const isMismatch = totalExposures >= minSamples && pValue < alpha;

  return {
    flagName,
    totalExposures,
    chiSquared: Number(chiSquared.toFixed(3)),
    pValue: Number(pValue.toFixed(6)),
    isMismatch,
    expectedWeights,
    observedCounts: filteredObserved,
    observedShares,
  };
}

function sampleStandardNormal(rng: () => number): number {
  const u1 = Math.max(1e-12, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/**
 * Marsaglia & Tsang's fast Gamma(shape, 1) sampler.
 */
function sampleGamma(shape: number, rng: () => number): number {
  if (shape < 1) {
    const u = Math.max(1e-12, rng());
    return sampleGamma(shape + 1, rng) * Math.pow(u, 1 / shape);
  }
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    const x = sampleStandardNormal(rng);
    const v = Math.pow(1 + c * x, 3);
    if (v <= 0) continue;
    const u = rng();
    if (u < 1 - 0.0331 * Math.pow(x, 4)) return d * v;
    if (Math.log(Math.max(1e-12, u)) < 0.5 * x * x + d * (1 - v + Math.log(v))) {
      return d * v;
    }
  }
}

function sampleBeta(alpha: number, beta: number, rng: () => number): number {
  const x = sampleGamma(alpha, rng);
  const y = sampleGamma(beta, rng);
  if (x + y === 0) return 0.5;
  return x / (x + y);
}

/**
 * Bayesian Beta-Binomial A/B Test Analyzer.
 * Models each variant's conversion rate with Beta(1 + conversions, 1 + nonConversions)
 * and computes win probabilities + 95% credible intervals on relative lift vs control.
 * Explicitly sets `crossesZero` so developers never oversell noisy readings!
 */
export function computeBayesianAnalysis(
  flagName: string,
  metricEvent: string,
  inputs: Array<{ key: string; exposures: number; conversions: number }>,
  samples = 3000
): BayesianExperimentSummary {
  const clean = inputs.filter((v) => v.exposures > 0);
  const totalExposures = clean.reduce((s, v) => s + v.exposures, 0);
  const totalConversions = clean.reduce((s, v) => s + v.conversions, 0);

  if (clean.length === 0) {
    return {
      flagName,
      metricEvent,
      totalExposures: 0,
      totalConversions: 0,
      decisiveWinner: null,
      variants: [],
    };
  }

  // Pick baseline/control variant (prefer "control" or "monthly_first" or first key alphabetically)
  const sorted = [...clean].sort((a, b) => a.key.localeCompare(b.key));
  const controlIdx = Math.max(
    0,
    sorted.findIndex((v) => v.key === 'control' || v.key === 'monthly_first')
  );

  // Deterministic seed derived from counts so UI doesn't jitter on every WS tick
  let seed = 1337;
  for (const v of sorted) {
    seed = (seed * 31 + v.exposures * 17 + v.conversions * 13) >>> 0;
  }
  const rng = createRng(seed);

  const draws: number[][] = sorted.map(() => new Array<number>(samples));
  const wins = new Array<number>(sorted.length).fill(0);

  for (let s = 0; s < samples; s++) {
    let bestIdx = 0;
    let bestVal = -1;
    for (let i = 0; i < sorted.length; i++) {
      const conv = Math.min(sorted[i].conversions, sorted[i].exposures);
      const nonConv = Math.max(0, sorted[i].exposures - conv);
      const draw = sampleBeta(1 + conv, 1 + nonConv, rng);
      draws[i][s] = draw;
      if (draw > bestVal) {
        bestVal = draw;
        bestIdx = i;
      }
    }
    wins[bestIdx] += 1;
  }

  const controlDraws = draws[controlIdx];
  const controlRate =
    sorted[controlIdx].exposures > 0
      ? Math.min(sorted[controlIdx].conversions, sorted[controlIdx].exposures) /
        sorted[controlIdx].exposures
      : 0;

  let decisiveWinner: string | null = null;

  const variants: BayesianVariantResult[] = sorted.map((v, i) => {
    const conv = Math.min(v.conversions, v.exposures);
    const rate = v.exposures > 0 ? conv / v.exposures : 0;
    const winProb = wins[i] / samples;
    const isControl = i === controlIdx;

    if (isControl || sorted.length < 2) {
      return {
        key: v.key,
        exposures: v.exposures,
        conversions: conv,
        conversionRate: Number(rate.toFixed(4)),
        winProbability: Number(winProb.toFixed(4)),
        isControl,
        relativeLiftVsControl: isControl ? 0 : null,
        credibleIntervalLow: null,
        credibleIntervalHigh: null,
        crossesZero: true,
      };
    }

    const diffs = new Array<number>(samples);
    for (let s = 0; s < samples; s++) {
      const base = Math.max(1e-6, controlDraws[s]);
      diffs[s] = (draws[i][s] - base) / base;
    }
    diffs.sort((a, b) => a - b);

    const low = diffs[Math.floor(samples * 0.025)];
    const high = diffs[Math.floor(samples * 0.975)];
    const crossesZero = low <= 0 && high >= 0;
    const relLift = controlRate > 0 ? (rate - controlRate) / controlRate : diffs[Math.floor(samples * 0.5)];

    if (!crossesZero && low > 0 && winProb >= 0.95 && totalExposures >= 30) {
      decisiveWinner = v.key;
    } else if (!crossesZero && high < 0 && sorted[controlIdx].exposures >= 15 && winProb <= 0.05) {
      decisiveWinner = sorted[controlIdx].key;
    }

    return {
      key: v.key,
      exposures: v.exposures,
      conversions: conv,
      conversionRate: Number(rate.toFixed(4)),
      winProbability: Number(winProb.toFixed(4)),
      isControl: false,
      relativeLiftVsControl: Number(relLift.toFixed(4)),
      credibleIntervalLow: Number(low.toFixed(4)),
      credibleIntervalHigh: Number(high.toFixed(4)),
      crossesZero,
    };
  });

  return {
    flagName,
    metricEvent,
    totalExposures,
    totalConversions,
    decisiveWinner,
    variants,
  };
}
