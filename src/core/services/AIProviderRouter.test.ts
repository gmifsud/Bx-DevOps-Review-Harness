import { describe, test, expect } from 'vitest';
import { route, DEFAULT_POLICY, ProviderPolicy } from './AIProviderRouter';
import { ComplexityScore } from '../domain/types';

function makeScore(tier: ComplexityScore['tier'], rationale = ''): ComplexityScore {
  return {
    tier,
    totalLoc: 0,
    fileCount: 0,
    languageCount: 0,
    sensitivityFlags: [],
    generatedRatio: 0,
    rationale,
  };
}

describe('AIProviderRouter', () => {
  test('Routes LOW tier to the default LOW model', () => {
    const decision = route(makeScore('LOW'));
    expect(decision.tier).toBe('LOW');
    expect(decision.provider).toBe(DEFAULT_POLICY.models.LOW.provider);
    expect(decision.model).toBe(DEFAULT_POLICY.models.LOW.model);
  });

  test('Routes HIGH tier to the default HIGH model', () => {
    const decision = route(makeScore('HIGH'));
    expect(decision.tier).toBe('HIGH');
    expect(decision.provider).toBe(DEFAULT_POLICY.models.HIGH.provider);
  });

  test('Explicit pin overrides everything', () => {
    const decision = route(makeScore('LOW'), DEFAULT_POLICY, {
      pin: { provider: 'openrouter', model: 'anthropic/claude-3.5-sonnet' },
    });
    expect(decision.provider).toBe('openrouter');
    expect(decision.model).toBe('anthropic/claude-3.5-sonnet');
    expect(decision.routingReason).toMatch(/pinned/);
  });

  test('Tier override changes the tier but keeps default model for that tier', () => {
    const decision = route(makeScore('LOW'), DEFAULT_POLICY, { tier: 'HIGH' });
    expect(decision.tier).toBe('HIGH');
    expect(decision.provider).toBe(DEFAULT_POLICY.models.HIGH.provider);
  });

  test('Refuses instead of switching when the tier provider is not enabled', () => {
    const policy: ProviderPolicy = { ...DEFAULT_POLICY, enabledProviders: ['google'] };
    expect(() => route(makeScore('HIGH'), policy)).toThrow(/anthropic\/.*not set up/);
  });

  test('Refuses instead of switching when the pinned provider is not enabled', () => {
    const policy: ProviderPolicy = { ...DEFAULT_POLICY, enabledProviders: ['google'] };
    expect(() =>
      route(makeScore('LOW'), policy, { pin: { provider: 'openrouter', model: 'some/model' } })
    ).toThrow(/openrouter\/some\/model.*not set up/);
  });

  test('Throws if no provider is enabled', () => {
    const policy: ProviderPolicy = {
      ...DEFAULT_POLICY,
      enabledProviders: [],
    };
    expect(() => route(makeScore('LOW'), policy)).toThrow();
  });
});
