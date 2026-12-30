import { IAIService } from '../../../core/ports/IAIService';
import { AIReview, ProviderId } from '../../../core/domain/types';
import { TestMessageResult } from '../../../core/domain/settings';
import { ConfigError, NetworkError } from '../../../core/domain/errors';
import { validateAIReviewPayload } from '../../../core/services/validateAIReviewPayload';
import { TEST_MESSAGE } from '../testMessage';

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

export interface OpenAICompatibleConfig {
  provider: ProviderId;
  /** Address that ends before /chat/completions, for example http://localhost:11434/v1. */
  baseUrl: string;
  apiKey?: string;
  headers?: Record<string, string>;
}

/**
 * Any server that speaks the OpenAI chat completions format: Ollama, LM Studio,
 * OpenRouter and others. Reviews use structured output (response_format
 * json_schema), so the chosen model must support it.
 */
export class OpenAICompatibleAdapter implements IAIService {
  constructor(private config: OpenAICompatibleConfig) {}

  async reviewCodeDiff(diffText: string, model?: string): Promise<AIReview> {
    if (!model) throw new ConfigError('Choose a model in Settings.');
    const data = await this.chat(model, {
      response_format: { type: 'json_schema', json_schema: RESPONSE_SCHEMA },
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: `Context Payload:\n${diffText}` },
      ],
    });

    let parsed: unknown;
    try {
      parsed = JSON.parse(data.content);
    } catch {
      throw new NetworkError(`${model} did not answer in the review format. Choose a model that supports structured output.`);
    }
    return {
      ...validateAIReviewPayload(parsed),
      provider: this.config.provider,
      model,
      promptTokens: data.promptTokens,
      completionTokens: data.completionTokens,
    };
  }

  async sendTestMessage(model: string): Promise<TestMessageResult> {
    const { content, servedBy } = await this.chat(model, { messages: [{ role: 'user', content: TEST_MESSAGE }] });
    return { reply: content, servedBy };
  }

  async listModels(): Promise<string[]> {
    const data = await this.request('/models');
    if (!Array.isArray(data?.data)) throw new NetworkError('The server did not return a list of models.');
    return data.data.map((m: { id: string }) => m.id).sort();
  }

  private async chat(model: string, body: object) {
    const data = await this.request('/chat/completions', { model, ...body });
    const choice = data?.choices?.[0];
    if (choice?.finish_reason === 'length') throw new NetworkError(`The answer from ${model} was cut off.`);
    const content = choice?.message?.content;
    if (typeof content !== 'string' || !content) throw new NetworkError(`${model} returned no answer.`);
    return {
      content,
      servedBy: String(data.model ?? model),
      promptTokens: data.usage?.prompt_tokens as number | undefined,
      completionTokens: data.usage?.completion_tokens as number | undefined,
    };
  }

  private async request(path: string, body?: object): Promise<any> {
    const { baseUrl, apiKey, headers } = this.config;
    let res: Response;
    try {
      res = await fetch(`${baseUrl}${path}`, {
        method: body ? 'POST' : 'GET',
        // A redirect could carry the code under review to an address nobody approved.
        redirect: 'error',
        headers: {
          'Content-Type': 'application/json',
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
          ...headers,
        },
        body: body && JSON.stringify(body),
      });
    } catch (e: any) {
      throw new NetworkError(`Could not reach ${baseUrl}: ${e.cause?.message || e.message}`);
    }
    const text = await res.text();
    if (!res.ok) throw new NetworkError(`${baseUrl} answered ${res.status}: ${text.slice(0, 500)}`);
    try {
      return JSON.parse(text);
    } catch {
      throw new NetworkError(`${baseUrl} did not answer with JSON. Check that the address ends in /v1.`);
    }
  }
}
