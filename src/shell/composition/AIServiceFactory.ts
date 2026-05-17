import { ProviderId } from '../../core/domain/types';
import { IAIService } from '../../core/ports/IAIService';
import { GoogleAIAdapter } from '../adapters/google-ai/GoogleAIAdapter';
import { AnthropicAdapter } from '../adapters/anthropic/AnthropicAdapter';
import { OpenRouterAdapter } from '../adapters/openrouter/OpenRouterAdapter';

export interface AIServiceFactoryConfig {
  geminiApiKey?: string;
  anthropicApiKey?: string;
  openrouterApiKey?: string;
}

/**
 * Shell-only composition root for AI providers. The Core orchestrator never
 * sees env vars or SDK clients — it receives the assembled Map.
 *
 * Adapters whose credentials are absent are silently omitted; the router's
 * `enabledProviders` policy should mirror the Map's keyset.
 */
export function buildAIServiceRegistry(config: AIServiceFactoryConfig): Map<ProviderId, IAIService> {
  const registry = new Map<ProviderId, IAIService>();

  if (config.geminiApiKey) {
    registry.set('google', new GoogleAIAdapter(config.geminiApiKey));
  }
  if (config.anthropicApiKey) {
    registry.set('anthropic', new AnthropicAdapter(config.anthropicApiKey));
  }
  if (config.openrouterApiKey) {
    registry.set('openrouter', new OpenRouterAdapter(config.openrouterApiKey));
  }

  if (registry.size === 0) {
    throw new Error(
      'AIServiceFactory: no provider credentials configured. Set at least one of GEMINI_API_KEY, ANTHROPIC_API_KEY, OPENROUTER_API_KEY.'
    );
  }

  return registry;
}

export function enabledProviderIds(registry: Map<ProviderId, IAIService>): ProviderId[] {
  return Array.from(registry.keys());
}
