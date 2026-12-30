import { IAIService } from '../../../core/ports/IAIService';
import { AIReview } from '../../../core/domain/types';
import Anthropic from '@anthropic-ai/sdk';
import { TestMessageResult } from '../../../core/domain/settings';
import { TEST_MESSAGE } from '../testMessage';
import { ConfigError, NetworkError } from '../../../core/domain/errors';
import { validateAIReviewPayload } from '../../../core/services/validateAIReviewPayload';

const API_URL = 'https://api.anthropic.com';
const MAX_ANSWER_TOKENS = 16000;

const SYSTEM_PROMPT = `You are a Principal Software Engineer performing a code review.

CRITICAL RULES FOR REMEDIATION:
- NEVER return entire rewritten files.
- For each issue, return a "searchBlock" that EXACTLY matches a contiguous block of text in the original file (including whitespace and indentation) so the deterministic patcher can substring-replace it.
- The "replaceBlock" is the corrected code.
- Keep "searchBlock" minimal but unambiguous: include enough surrounding context to be unique within the file.
- If the same code appears multiple times in a file, extend "searchBlock" with adjacent lines until it is unique.

You MUST emit your review by calling the submit_review tool exactly once. Do not produce any prose outside the tool call.`;

const REVIEW_TOOL: Anthropic.Tool = {
  name: 'submit_review',
  description: 'Submit the structured code review verdict and any targeted fixes.',
  strict: true,
  input_schema: {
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
 * Current Claude models reject forced tool use and sampling settings, so the
 * prompt asks for the tool and the answer is checked for it. The server-side
 * model fallback is left off on purpose: Bx never switches model by itself.
 */
export class AnthropicAdapter implements IAIService {
  private client: Anthropic;

  constructor(apiKey: string, options: { fetch?: typeof fetch } = {}) {
    if (!apiKey) throw new ConfigError('Add your Anthropic key in Settings.');
    // Set explicitly so that environment variables on this PC cannot change the key or the destination.
    this.client = new Anthropic({ apiKey, authToken: null, baseURL: API_URL, ...options });
  }

  async reviewCodeDiff(diffText: string, model?: string): Promise<AIReview> {
    if (!model) throw new ConfigError('Choose a model in Settings.');
    const response = await this.send({
      model,
      max_tokens: MAX_ANSWER_TOKENS,
      system: SYSTEM_PROMPT,
      tools: [REVIEW_TOOL],
      messages: [{ role: 'user', content: `Context Payload:\n${diffText}` }],
    });

    const toolUse = response.content.find((b) => b.type === 'tool_use' && b.name === REVIEW_TOOL.name);
    if (response.stop_reason !== 'tool_use' || toolUse?.type !== 'tool_use') {
      throw new NetworkError(`${model} did not answer in the review format.`);
    }
    return {
      ...validateAIReviewPayload(toolUse.input),
      provider: 'anthropic',
      model,
      promptTokens: response.usage.input_tokens,
      completionTokens: response.usage.output_tokens,
    };
  }

  async sendTestMessage(model: string): Promise<TestMessageResult> {
    const response = await this.send({
      model,
      max_tokens: 2048,
      messages: [{ role: 'user', content: TEST_MESSAGE }],
    });
    const reply = response.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    if (!reply) throw new NetworkError(`${model} returned no answer.`);
    return { reply, servedBy: response.model };
  }

  async listModels(): Promise<string[]> {
    const ids: string[] = [];
    try {
      for await (const model of this.client.models.list()) ids.push(model.id);
    } catch (e: any) {
      throw new NetworkError(`Failed to read the Anthropic models: ${e.message}`);
    }
    return ids;
  }

  private async send(request: Anthropic.MessageCreateParamsNonStreaming): Promise<Anthropic.Message> {
    let response: Anthropic.Message;
    try {
      response = await this.client.messages.create(request);
    } catch (e: any) {
      throw new NetworkError(`Anthropic request failed: ${e.message}`);
    }
    if (response.stop_reason === 'max_tokens') throw new NetworkError(`The answer from ${request.model} was cut off.`);
    if (response.stop_reason === 'refusal') throw new NetworkError(`${request.model} declined this request.`);
    return response;
  }
}
