import { IAIService } from '../../../core/ports/IAIService';
import { AIReview } from '../../../core/domain/types';
import { ConfigError, NetworkError } from '../../../core/domain/errors';
import { validateAIReviewPayload } from '../../../core/services/validateAIReviewPayload';

const DEFAULT_MODEL = 'anthropic/claude-opus-4-6';
const OPENROUTER_ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';

const SYSTEM_PROMPT = `You are a Principal Software Engineer performing a code review.

CRITICAL RULES FOR REMEDIATION:
- NEVER return entire rewritten files.
- For each issue, return a "searchBlock" that EXACTLY matches a contiguous block of text in the original file (including whitespace and indentation) so the deterministic patcher can substring-replace it.
- The "replaceBlock" is the corrected code.
- Keep "searchBlock" minimal but unambiguous: include enough surrounding context to be unique within the file.
- If the same code appears multiple times in a file, extend "searchBlock" with adjacent lines until it is unique.

You MUST respond with a single JSON object matching the schema. No prose, no markdown fences.`;

const RESPONSE_SCHEMA = {
  name: 'CodeReview',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      status: { type: 'string', enum: ['approved', 'rejected'] },
      comments: { type: 'string' },
      suggestedFixes: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            filePath: { type: 'string' },
            searchBlock: { type: 'string' },
            replaceBlock: { type: 'string' },
            commitMessage: { type: 'string' },
            severity: { type: 'string', enum: ['critical', 'high', 'medium', 'low'] },
            rationale: { type: 'string' },
          },
          required: ['filePath', 'searchBlock', 'replaceBlock', 'commitMessage'],
        },
      },
    },
    required: ['status', 'comments', 'suggestedFixes'],
  },
};

/**
 * OpenRouter adapter. Uses the OpenAI-compatible chat completions endpoint and
 * structured outputs via response_format=json_schema. Only models that advertise
 * JSON-mode support should be routed through this adapter.
 *
 * Uses fetch (Node 18+ / Electron) directly to avoid pulling the openai SDK.
 */
export class OpenRouterAdapter implements IAIService {
  constructor(
    private apiKey: string,
    private defaultModel: string = DEFAULT_MODEL,
    private referer: string = 'https://github.com/Bx-DevOps-Review-Harness'
  ) {
    if (!apiKey) throw new ConfigError('Missing OPENROUTER_API_KEY.');
  }

  async reviewCodeDiff(diffText: string, model?: string): Promise<AIReview> {
    const chosenModel = model ?? this.defaultModel;

    try {
      const body = {
        model: chosenModel,
        temperature: 0.2,
        response_format: { type: 'json_schema', json_schema: RESPONSE_SCHEMA },
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: `Context Payload:\n${diffText}` },
        ],
      };

      const res = await fetch(OPENROUTER_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
          'HTTP-Referer': this.referer,
          'X-Title': 'Bx-DevOps-Review-Harness',
        },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const text = await res.text();
        throw new NetworkError(`OpenRouter returned ${res.status}: ${text}`);
      }

      const data = await res.json();
      const content = data?.choices?.[0]?.message?.content;
      if (typeof content !== 'string') throw new NetworkError('OpenRouter response missing message.content.');

      const parsed = JSON.parse(content);
      const base = validateAIReviewPayload(parsed);
      return {
        ...base,
        provider: 'openrouter',
        model: chosenModel,
        promptTokens: data?.usage?.prompt_tokens,
        completionTokens: data?.usage?.completion_tokens,
      };
    } catch (error: any) {
      if (error instanceof NetworkError) throw error;
      throw new NetworkError(`Failed to generate OpenRouter review: ${error.message}`, { originalError: String(error) });
    }
  }
}
