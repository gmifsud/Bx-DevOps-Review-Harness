import { ProviderId, ProviderTier, RoutingDecision, ComplexityScore } from '../domain/types';

/**
 * Pure routing decision: tier (from classifier) + per-tier policy → concrete provider/model.
 * The engineer's manual override always wins. The router never performs I/O.
 */
export interface ProviderPolicy {
  /** Default model per tier when no override is supplied. */
  models: Record<ProviderTier, { provider: ProviderId; model: string }>;
  /** Optional allow-list. If supplied, the router will not return a provider absent from this list. */
  enabledProviders?: ProviderId[];
}

export interface RoutingOverride {
  /** Explicit tier override. */
  tier?: ProviderTier;
  /** Explicit provider+model override. Wins over tier. */
  pin?: { provider: ProviderId; model: string };
}

export const DEFAULT_POLICY: ProviderPolicy = {
  models: {
    LOW: { provider: 'google', model: 'gemini-2.5-flash' },
    MEDIUM: { provider: 'google', model: 'gemini-2.5-pro' },
    HIGH: { provider: 'anthropic', model: 'claude-opus-4-6' },
  },
};

export function route(
  score: ComplexityScore,
  policy: ProviderPolicy = DEFAULT_POLICY,
  override?: RoutingOverride
): RoutingDecision {
  // Explicit pin wins.
  if (override?.pin) {
    return {
      provider: override.pin.provider,
      model: override.pin.model,
      tier: override.tier ?? score.tier,
      routingReason: `pinned by engineer override: ${override.pin.provider}/${override.pin.model}`,
    };
  }

  const tier: ProviderTier = override?.tier ?? score.tier;
  const candidate = policy.models[tier];

  // If the chosen provider is not enabled, fall back to whichever tier model is enabled,
  // preferring the same tier first then descending in capability.
  const enabled = new Set<ProviderId>(policy.enabledProviders ?? ['google', 'anthropic', 'openrouter']);

  if (enabled.has(candidate.provider)) {
    const reason = override?.tier
      ? `tier override → ${tier}; ${score.rationale}`
      : `auto tier ${tier}: ${score.rationale}`;
    return {
      provider: candidate.provider,
      model: candidate.model,
      tier,
      routingReason: reason,
    };
  }

  // Fallback: walk down the tier ladder picking the first enabled provider.
  const ladder: ProviderTier[] = ['HIGH', 'MEDIUM', 'LOW'];
  for (const t of ladder) {
    const c = policy.models[t];
    if (enabled.has(c.provider)) {
      return {
        provider: c.provider,
        model: c.model,
        tier: t,
        routingReason: `requested ${tier} unavailable; fell back to enabled tier ${t}`,
      };
    }
  }

  throw new Error('AIProviderRouter: no enabled provider available in policy.');
}
