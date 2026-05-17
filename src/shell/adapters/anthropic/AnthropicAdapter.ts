import { IAIService } from '../../../core/ports/IAIService';
import { AIReview } from '../../../core/domain/types';
import { ConfigError, NetworkError } from '../../../core/domain/errors';
import { validateAIReviewPayload } from '../../../core/services/validateAIReviewPayload';

const DEFAULT_MODEL = 'claude-opus-4-6';

const SYSTEM_PROMPT = `You are a Principal Software Engineer performing a code review.

CRITICAL RULES FOR REMEDIATION:
- NEVER return entire rewritten files.
- For each issue, return a "searchBlock" that EXACTLY matches a contiguous block of text in the original file (including whitespace and indentation) so the deterministic patcher can substring-replace it.
- The "replaceBlock" is the corrected code.
- Keep "searchBlock" minimal but unambiguous: include enough surrounding context to be unique within the file.
- If the same code appears multiple times in a file, extend "searchBlock" with adjacent lines until it is unique.

You MUST emit your review via the submit_review tool. Do not produce any prose outside the tool call.`;

const REVIEW_TOOL: any = {
  name: 'submit_review',
  description: 'Submit the structured code review verdict and any targeted fixes.',
  input_schema: {
    type: 'object',
    properties: {
      status: { type: 'string', enum: ['approved', 'rejected'] },
      comments: { type: 'string' },
      suggestedFixes: {
        type: 'array',
        items: {
          type: 'object',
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
 * Anthropic adapter using forced tool-use to enforce schema. SDK loaded lazily
 * so the adapter can be constructed in environments where @anthropic-ai/sdk is
 * not installed (e.g. unit tests for the orchestrator).
 */
export class AnthropicAdapter implements IAIService {
  private client: any;

  constructor(private apiKey: string, private defaultModel: string = DEFAULT_MODEL) {
    if (!apiKey) throw new ConfigError('Missing ANTHROPIC_API_KEY.');
  }

  private async getClient(): Promise<any> {
    if (this.client) return this.client;
    let AnthropicSdk: any;
    try {
      AnthropicSdk = await import('@anthropic-ai/sdk');
    } catch (e: any) {
      throw new ConfigError(
        '@anthropic-ai/sdk is not installed. Run `npm install @anthropic-ai/sdk` to enable the Anthropic provider.'
      );
    }
    const Ctor = AnthropicSdk.default ?? AnthropicSdk.Anthropic ?? AnthropicSdk;
    this.client = new Ctor({ apiKey: this.apiKey });
    return this.client;
  }

  async reviewCodeDiff(diffText: string, model?: string): Promise<AIReview> {
    const client = await this.getClient();
    const chosenModel = model ?? this.defaultModel;

    try {
      const response = await client.messages.create({
        model: chosenModel,
        max_tokens: 8192,
        temperature: 0.2,
        system: SYSTEM_PROMPT,
        tools: [REVIEW_TOOL],
        tool_choice: { type: 'tool', name: 'submit_review' },
        messages: [{ role: 'user', content: `Context Payload:\n${diffText}` }],
      });

      const toolUse = (response.content ?? []).find((b: any) => b.type === 'tool_use' && b.name === 'submit_review');
      if (!toolUse) throw new NetworkError('Anthropic response did not include the required submit_review tool call.');

      const base = validateAIReviewPayload(toolUse.input);
      return {
        ...base,
        provider: 'anthropic',
        model: chosenModel,
        promptTokens: response.usage?.input_tokens,
        completionTokens: response.usage?.output_tokens,
      };
    } catch (error: any) {
      if (error instanceof NetworkError) throw error;
      throw new NetworkError(`Failed to generate Anthropic review: ${error.message}`, { originalError: String(error) });
    }
  }
}
