import { ProviderId } from '../../core/domain/types';
import { IAIService } from '../../core/ports/IAIService';
import { GoogleAIAdapter } from '../adapters/google-ai/GoogleAIAdapter';
import { AnthropicAdapter } from '../adapters/anthropic/AnthropicAdapter';
import { OpenAICompatibleAdapter } from '../adapters/openai-compatible/OpenAICompatibleAdapter';

const OPENROUTER_URL = 'https://openrouter.ai/api/v1';

export interface AIServiceConfig {
  apiKey?: string;
  /** Used only by the openai-compatible provider. */
  baseUrl?: string;
}

export function createAIService(provider: ProviderId, { apiKey = '', baseUrl = '' }: AIServiceConfig): IAIService {
  switch (provider) {
    case 'google':
      return new GoogleAIAdapter(apiKey);
    case 'anthropic':
      return new AnthropicAdapter(apiKey);
    case 'openrouter':
      return new OpenAICompatibleAdapter({
        provider,
        baseUrl: OPENROUTER_URL,
        apiKey,
        headers: { 'X-Title': 'Bx-DevOps-Review-Harness' },
      });
    case 'openai-compatible':
      return new OpenAICompatibleAdapter({ provider, baseUrl, apiKey });
  }
}
