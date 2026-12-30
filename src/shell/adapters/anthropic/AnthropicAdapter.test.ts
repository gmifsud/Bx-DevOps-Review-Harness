import { describe, expect, test } from 'vitest';
import { AnthropicAdapter } from './AnthropicAdapter';

const review = { status: 'approved', comments: 'Fine', suggestedFixes: [] };

/** Answers like the Claude API for current models, which reject sampling settings and forced tool use. */
function adapterAnswering(response: object) {
  const requests: any[] = [];
  const fetch = async (_url: any, init: any) => {
    const body = JSON.parse(init.body);
    requests.push(body);
    const forced = body.tool_choice?.type === 'tool' || body.tool_choice?.type === 'any';
    const rejected = forced || 'temperature' in body;
    return new Response(
      JSON.stringify(
        rejected
          ? { type: 'error', error: { type: 'invalid_request_error', message: 'not supported for this model' } }
          : { id: 'm', type: 'message', role: 'assistant', model: 'served', usage: { input_tokens: 1, output_tokens: 2 }, ...response }
      ),
      { status: rejected ? 400 : 200, headers: { 'content-type': 'application/json' } }
    );
  };
  return { ai: new AnthropicAdapter('key', { fetch: fetch as typeof globalThis.fetch }), requests };
}

describe('AnthropicAdapter', () => {
  test('reviews with a current model', async () => {
    const { ai } = adapterAnswering({
      stop_reason: 'tool_use',
      content: [{ type: 'tool_use', id: 't', name: 'submit_review', input: review }],
    });
    expect(await ai.reviewCodeDiff('diff', 'chosen')).toMatchObject({ status: 'approved', provider: 'anthropic', model: 'chosen' });
  });

  test('a cut-off review is an error', async () => {
    const { ai } = adapterAnswering({
      stop_reason: 'max_tokens',
      content: [{ type: 'tool_use', id: 't', name: 'submit_review', input: { status: 'approved' } }],
    });
    await expect(ai.reviewCodeDiff('diff', 'chosen')).rejects.toThrow(/cut off/i);
  });

  test('a refusal is reported, not retried on another model', async () => {
    const { ai, requests } = adapterAnswering({ stop_reason: 'refusal', content: [] });
    await expect(ai.reviewCodeDiff('diff', 'chosen')).rejects.toThrow(/declined/i);
    expect(requests).toHaveLength(1);
    expect(requests[0]).not.toHaveProperty('fallbacks');
  });

  test('sends a test message and reports which model answered', async () => {
    const { ai } = adapterAnswering({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Hello' }] });
    expect(await ai.sendTestMessage('chosen')).toEqual({ reply: 'Hello', servedBy: 'served' });
  });
});
