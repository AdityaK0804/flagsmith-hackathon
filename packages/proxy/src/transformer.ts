import type {
  FlagDiffItem,
  FlagOverride,
  FlagsmithEnvironmentDocument,
  FlagsmithFlagState,
  FlagsmithIdentityResponse,
} from './types.js';

export interface TransformResult<T> {
  body: T;
  diffs: FlagDiffItem[];
  overridesApplied: number;
}

/**
 * Merges global ("default") overrides with session-specific overrides.
 * Session-specific overrides take precedence so each browser tab or process
 * can pin its own flag values independently.
 */
export function resolveEffectiveOverrides(
  globalOverrides: Record<string, FlagOverride> | undefined,
  sessionOverrides: Record<string, FlagOverride> | undefined
): Record<string, FlagOverride> {
  return {
    ...(globalOverrides ?? {}),
    ...(sessionOverrides ?? {}),
  };
}

/**
 * Applies overrides to a Flagsmith flags array (`GET /api/v1/flags/`).
 */
export function applyOverridesToFlags(
  flags: FlagsmithFlagState[],
  overrides: Record<string, FlagOverride>
): TransformResult<FlagsmithFlagState[]> {
  const diffs: FlagDiffItem[] = [];
  let overridesApplied = 0;

  const transformed = flags.map((flag) => {
    const name = flag.feature?.name;
    if (!name) return flag;

    const override = overrides[name];
    const upstreamEnabled = Boolean(flag.enabled);
    const upstreamValue = flag.feature_state_value ?? null;

    if (!override) {
      diffs.push({
        name,
        upstreamEnabled,
        upstreamValue,
        effectiveEnabled: upstreamEnabled,
        effectiveValue: upstreamValue,
        overridden: false,
      });
      return flag;
    }

    const effectiveEnabled =
      override.enabled !== undefined ? override.enabled : upstreamEnabled;
    const effectiveValue =
      override.value !== undefined ? override.value : upstreamValue;

    if (override.enabled !== undefined || override.value !== undefined) {
      overridesApplied += 1;
    }

    diffs.push({
      name,
      upstreamEnabled,
      upstreamValue,
      effectiveEnabled,
      effectiveValue,
      overridden: true,
    });

    return {
      ...flag,
      enabled: effectiveEnabled,
      feature_state_value: effectiveValue,
    };
  });

  return {
    body: transformed,
    diffs,
    overridesApplied,
  };
}

/**
 * Applies overrides to a Flagsmith identity response (`GET/POST /api/v1/identities/`).
 */
export function applyOverridesToIdentityResponse(
  payload: FlagsmithIdentityResponse,
  overrides: Record<string, FlagOverride>
): TransformResult<FlagsmithIdentityResponse> {
  const flags = Array.isArray(payload.flags) ? payload.flags : [];
  const result = applyOverridesToFlags(flags, overrides);
  return {
    body: {
      ...payload,
      flags: result.body,
    },
    diffs: result.diffs,
    overridesApplied: result.overridesApplied,
  };
}

/**
 * Applies overrides to Flagsmith's Local Evaluation Environment Document
 * (`GET /api/v1/environment-document/`) so Server-Side SDKs (`@flagsmith/nodejs`,
 * Python, Go, Java) running Local Evaluation Mode pick up instant local overrides
 * without mutating self-hosted Flagsmith!
 */
export function applyOverridesToEnvironmentDocument(
  doc: FlagsmithEnvironmentDocument,
  overrides: Record<string, FlagOverride>
): TransformResult<FlagsmithEnvironmentDocument> {
  const featureStates = Array.isArray(doc.feature_states) ? doc.feature_states : [];
  const diffs: FlagDiffItem[] = [];
  let overridesApplied = 0;

  const patchedStates = featureStates.map((fs) => {
    const name = fs.feature?.name;
    if (!name) return fs;

    const override = overrides[name];
    const upstreamEnabled = Boolean(fs.enabled);
    const upstreamValue = fs.feature_state_value ?? null;

    if (!override) {
      diffs.push({
        name,
        upstreamEnabled,
        upstreamValue,
        effectiveEnabled: upstreamEnabled,
        effectiveValue: upstreamValue,
        overridden: false,
      });
      return fs;
    }

    const effectiveEnabled =
      override.enabled !== undefined ? override.enabled : upstreamEnabled;
    const effectiveValue =
      override.value !== undefined ? override.value : upstreamValue;

    overridesApplied += 1;

    diffs.push({
      name,
      upstreamEnabled,
      upstreamValue,
      effectiveEnabled,
      effectiveValue,
      overridden: true,
    });

    // If overriding a multivariate flag's value, pin percentage allocation so the
    // local evaluation engine deterministically serves the overridden value
    let mvValues = fs.multivariate_feature_state_values;
    if (override.value !== undefined && Array.isArray(mvValues) && mvValues.length > 0) {
      const targetStr = String(override.value);
      const matchesExisting = mvValues.some(
        (mv) => String(mv.multivariate_feature_option?.value) === targetStr
      );
      if (matchesExisting) {
        mvValues = mvValues.map((mv) => ({
          ...mv,
          percentage_allocation:
            String(mv.multivariate_feature_option?.value) === targetStr ? 100 : 0,
        }));
      } else {
        // Custom override value: clear multivariate weights so engine falls back to feature_state_value
        mvValues = [];
      }
    }

    return {
      ...fs,
      enabled: effectiveEnabled,
      feature_state_value: effectiveValue,
      ...(mvValues !== undefined ? { multivariate_feature_state_values: mvValues } : {}),
    };
  });

  return {
    body: {
      ...doc,
      feature_states: patchedStates,
    },
    diffs,
    overridesApplied,
  };
}
