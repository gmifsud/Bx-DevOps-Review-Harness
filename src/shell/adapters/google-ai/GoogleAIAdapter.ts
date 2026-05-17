import { IAIService } from '../../../core/ports/IAIService';
import { AIReview } from '../../../core/domain/types';
import { ConfigError, NetworkError } from '../../../core/domain/errors';
import { validateAIReviewPayload } from '../../../core/services/validateAIReviewPayload';
import { GoogleGenAI, Type, Schema } from '@google/genai';

const DEFAULT_MODEL = 'gemini-2.5-pro';

const reviewSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    status: { type: Type.STRING, enum: ['approved', 'rejected'] },
    comments: { type: Type.STRING },
    suggestedFixes: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          filePath: { type: Type.STRING },
          searchBlock: { type: Type.STRING },
          replaceBlock: { type: Type.STRING },
          commitMessage: { type: Type.STRING },
          severity: { type: Type.STRING, enum: ['critical', 'high', 'medium', 'low'] },
          rationale: { type: Type.STRING },
        },
        required: ['filePath', 'searchBlock', 'replaceBlock', 'commitMessage'],
      },
    },
  },
  required: ['status', 'comments'],
};

const BASE_PROMPT = `You are a Principal Software Engineer performing a code review.
Identify bugs, security vulnerabilities, race conditions, and code smells.

CRITICAL RULES FOR REMEDIATION:
- NEVER return entire rewritten files.
- For each issue, return a "searchBlock" that EXACTLY matches a contiguous block of text in the original file (including whitespace and indentation) so the deterministic patcher can substring-replace it.
- The "replaceBlock" is the corrected code.
- Keep "searchBlock" minimal but unambiguous. If the same code appears multiple times in the file, extend "searchBlock" with adjacent lines until it is unique.
- "commitMessage" should be imperative voice.`;

export class GoogleAIAdapter implements IAIService {
  private ai: GoogleGenAI;

  constructor(apiKey: string, private defaultModel: string = DEFAULT_MODEL) {
    if (!apiKey) throw new ConfigError('Missing GEMINI_API_KEY.');
    this.ai = new GoogleGenAI({ apiKey });
  }

  async reviewCodeDiff(diffText: string, model?: string): Promise<AIReview> {
    const chosenModel = model ?? this.defaultModel;
    let errorContext = '';

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const prompt = `${BASE_PROMPT}${errorContext ? `\n\nPrevious attempt failed validation: ${errorContext}. Re-emit a valid object.` : ''}\n\nContext Payload:\n${diffText}`;

        const response = await this.ai.models.generateContent({
          model: chosenModel,
          contents: prompt,
          config: {
            responseMimeType: 'application/json',
            responseSchema: reviewSchema,
            temperature: 0.2,
          },
        });

        if (!response.text) throw new Error('No response text from Gemini.');

        const parsed = JSON.parse(response.text);
        const base = validateAIReviewPayload(parsed);

        const usage = (response as any).usageMetadata ?? {};

        return {
          ...base,
          provider: 'google',
          model: chosenModel,
          promptTokens: usage.promptTokenCount,
          completionTokens: usage.candidatesTokenCount,
        };
      } catch (e: any) {
        errorContext = e?.message ?? String(e);
        if (attempt === 1) {
          throw new NetworkError(`Failed to generate Gemini review: ${errorContext}`);
        }
      }
    }

    throw new NetworkError('Failed to generate Gemini review after retry.');
  }
}
