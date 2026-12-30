import { createServer, IncomingMessage, Server } from 'http';
import { AddressInfo } from 'net';
import { afterEach, describe, expect, test } from 'vitest';
import { OpenAICompatibleAdapter } from './OpenAICompatibleAdapter';

let server: Server | undefined;
let seen: { url?: string; auth?: string; body?: any }[] = [];

async function serve(reply: (url: string) => { status?: number; json: unknown }): Promise<string> {
  seen = [];
  server = createServer(async (req: IncomingMessage, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    seen.push({ url: req.url, auth: req.headers.authorization, body: raw ? JSON.parse(raw) : undefined });
    const { status = 200, json } = reply(req.url!);
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(json));
  });
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
}

afterEach(() => new Promise<void>((r) => (server ? server.close(() => r()) : r())));

const chat = (content: string, finish_reason = 'stop') => ({
  json: { model: 'served-model', choices: [{ message: { content }, finish_reason }], usage: { prompt_tokens: 3, completion_tokens: 4 } },
});

describe('OpenAICompatibleAdapter', () => {
  test('sends a test message without a key, and reports which model answered', async () => {
    const ai = new OpenAICompatibleAdapter({ provider: 'openai-compatible', baseUrl: await serve(() => chat('Hello')) });
    expect(await ai.sendTestMessage('my-model')).toEqual({ reply: 'Hello', servedBy: 'served-model' });
    expect(seen[0]).toMatchObject({ url: '/v1/chat/completions', auth: undefined, body: { model: 'my-model' } });
  });

  test('lists models, sorted', async () => {
    const baseUrl = await serve(() => ({ json: { data: [{ id: 'zeta' }, { id: 'alpha' }] } }));
    const ai = new OpenAICompatibleAdapter({ provider: 'openai-compatible', baseUrl, apiKey: 'k' });
    expect(await ai.listModels()).toEqual(['alpha', 'zeta']);
    expect(seen[0]).toMatchObject({ url: '/v1/models', auth: 'Bearer k' });
  });

  test('returns a review labelled with its provider and model', async () => {
    const body = JSON.stringify({ status: 'approved', comments: 'Fine', suggestedFixes: [] });
    const ai = new OpenAICompatibleAdapter({ provider: 'openai-compatible', baseUrl: await serve(() => chat(body)) });
    expect(await ai.reviewCodeDiff('diff', 'my-model')).toMatchObject({
      status: 'approved', provider: 'openai-compatible', model: 'my-model', promptTokens: 3, completionTokens: 4,
    });
  });

  test('a cut-off review is an error, even when it parses', async () => {
    const body = JSON.stringify({ status: 'approved', comments: '', suggestedFixes: [] });
    const ai = new OpenAICompatibleAdapter({ provider: 'openai-compatible', baseUrl: await serve(() => chat(body, 'length')) });
    await expect(ai.reviewCodeDiff('diff', 'm')).rejects.toThrow(/cut off/i);
  });

  test('says what the server answered when it fails', async () => {
    const baseUrl = await serve(() => ({ status: 404, json: { error: 'model not found' } }));
    const ai = new OpenAICompatibleAdapter({ provider: 'openai-compatible', baseUrl });
    await expect(ai.sendTestMessage('m')).rejects.toThrow(/404.*model not found/);
  });
});
