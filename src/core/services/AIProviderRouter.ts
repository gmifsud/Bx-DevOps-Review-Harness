import { PROVIDER_IDS, ProviderId, ProviderTier, RoutingDecision, ComplexityScore } from '../domain/types';
import { ConfigError } from '../domain/errors';

/**
 * Pure routing decision: tier (from classifier) + per-tier policy → concrete provider/model.
 * The engineer's manual override always wins. The router never performs I/O
 * and never switches provider: a choice that is not set up is an error.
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
  const enabled = new Set<ProviderId>(policy.enabledProviders ?? PROVIDER_IDS);
  const tier: ProviderTier = override?.tier ?? score.tier;
  const choice = override?.pin ?? policy.models[tier];

  if (!enabled.has(choice.provider)) {
    throw new ConfigError(
      `${choice.provider}/${choice.model} is not set up. Add its details in Settings or choose another model.`
    );
  }

  let routingReason = `auto tier ${tier}: ${score.rationale}`;
  if (override?.pin) routingReason = `pinned by engineer override: ${choice.provider}/${choice.model}`;
  else if (override?.tier) routingReason = `tier override → ${tier}; ${score.rationale}`;

  return { provider: choice.provider, model: choice.model, tier, routingReason };
}
