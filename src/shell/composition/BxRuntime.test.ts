import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { beforeEach, describe, expect, test } from 'vitest';
import { IAIService } from '../../core/ports/IAIService';
import { IPullRequestProvider } from '../../core/ports/IPullRequestProvider';
import { FileDiff } from '../../core/domain/types';
import { SecretStore } from '../settings/SecretStore';
import { SettingsStore } from '../settings/SettingsStore';
import { BxRuntime } from './BxRuntime';

const ORG = 'https://dev.azure.com/acme';
const DIFFS: FileDiff[] = [{ filePath: '/a.ts', changeType: 'edit', patch: 'p' }];

let runtime: BxRuntime;
let secrets: SecretStore;
let connections: string[];
let aiCalls: string[];

beforeEach(() => {
  const dir = mkdtempSync(path.join(tmpdir(), 'bx-runtime-'));
  connections = [];
  aiCalls = [];
  secrets = new SecretStore(path.join(dir, 'secrets.json'), {
    isAvailable: () => true,
    encrypt: (s) => Buffer.from(s),
    decrypt: (b) => b.toString(),
  });
  runtime = new BxRuntime({
    settings: new SettingsStore(path.join(dir, 'settings.json')),
    secrets,
    createPullRequestProvider: (orgUrl, project, token) => {
      connections.push(`${orgUrl}|${project}|${token}`);
      return { getFileContent: async () => ({ content: 'code' }) } as unknown as IPullRequestProvider;
    },
    createProjectProvider: () => ({ listProjects: async () => [{ id: '1', name: 'Alpha' }, { id: '2', name: 'Beta' }] }),
    createAIService: (provider, config): IAIService => ({
      reviewCodeDiff: async (_text, model) => {
        aiCalls.push(`${provider}/${model}`);
        return { id: 'r', status: 'approved', comments: 'ok' };
      },
      sendTestMessage: async (model) => ({ reply: `hello from ${config.baseUrl ?? provider}`, servedBy: model }),
      listModels: async () => ['m1', 'm2'],
    }),
  });
});

function signIn() {
  runtime.saveConnection({ organisationUrl: ORG, token: 'token-1' });
  runtime.chooseProject('Alpha');
}

describe('settings', () => {
  test('starts with nothing set up, without failing', () => {
    expect(runtime.view()).toMatchObject({ organisationUrl: '', model: null, enabledProviders: [] });
  });

  test('the view says a secret is saved, never what it is', () => {
    signIn();
    runtime.saveProvider({ provider: 'anthropic', apiKey: 'key-1' });
    const view = runtime.view();
    expect(view.savedSecrets.azureDevOpsToken).toBe(true);
    expect(view.savedSecrets.anthropicApiKey).toBe(true);
    expect(JSON.stringify(view)).not.toMatch(/token-1|key-1/);
  });
});

describe('sign-in', () => {
  test('a token is never sent to a different organisation', () => {
    signIn();
    runtime.saveConnection({ organisationUrl: 'https://dev.azure.com/other' });
    expect(secrets.has('azureDevOpsToken')).toBe(false);
    expect(runtime.view().project).toBe('');
    expect(() => runtime.pullRequests()).toThrow(/settings/i);
  });

  test('saving the same organisation again keeps the token and project', () => {
    signIn();
    runtime.saveConnection({ organisationUrl: `${ORG}/` });
    expect(runtime.view()).toMatchObject({ project: 'Alpha', savedSecrets: { azureDevOpsToken: true } });
  });

  test('switching project changes which project is read', () => {
    signIn();
    runtime.pullRequests();
    runtime.chooseProject('Beta');
    runtime.pullRequests();
    expect(connections).toEqual([`${ORG}|Alpha|token-1`, `${ORG}|Beta|token-1`]);
  });

  test('a new token replaces the old connection', () => {
    signIn();
    runtime.pullRequests();
    runtime.saveConnection({ organisationUrl: ORG, token: 'token-2' });
    runtime.pullRequests();
    expect(connections.at(-1)).toBe(`${ORG}|Alpha|token-2`);
  });

  test('the screen can tell that the sign-in changed, even for the same organisation', () => {
    signIn();
    const before = runtime.view().connectionRevision;
    runtime.saveConnection({ organisationUrl: ORG, token: 'token-2' });
    expect(runtime.view().connectionRevision).not.toBe(before);
  });
});

describe('model choice', () => {
  test('a local server needs an address but no key', async () => {
    runtime.saveProvider({ provider: 'openai-compatible', baseUrl: 'http://localhost:11434/v1' });
    expect(runtime.view().enabledProviders).toEqual(['openai-compatible']);
    const result = await runtime.testModel({ provider: 'openai-compatible', model: 'm1' });
    expect(result).toEqual({ reply: 'hello from http://localhost:11434/v1', servedBy: 'm1' });
  });

  test('a local server key is never sent to a different address', () => {
    runtime.saveProvider({ provider: 'openai-compatible', baseUrl: 'http://localhost:1/v1', apiKey: 'k' });
    runtime.saveProvider({ provider: 'openai-compatible', baseUrl: 'http://localhost:2/v1' });
    expect(secrets.has('openAiCompatibleApiKey')).toBe(false);
  });

  test('a provider that is not set up cannot be chosen', () => {
    expect(() => runtime.chooseModel({ provider: 'google', model: 'x' })).toThrow(/not set up/);
  });
});

describe('review', () => {
  test('asks for a model when none is chosen', async () => {
    signIn();
    await expect(runtime.review('r', 'b', DIFFS)).rejects.toThrow(/choose a model/i);
  });

  test('sends no code to a provider until it is allowed for the project', async () => {
    signIn();
    runtime.saveProvider({ provider: 'anthropic', apiKey: 'k' });
    runtime.chooseModel({ provider: 'anthropic', model: 'model-x' });

    await expect(runtime.review('r', 'b', DIFFS)).rejects.toThrow(/not allowed/i);
    expect(aiCalls).toEqual([]);

    runtime.allowReviews();
    expect(runtime.view().reviewsAllowed).toBe(true);
    await runtime.review('r', 'b', DIFFS);
    expect(aiCalls).toEqual(['anthropic/model-x']);

    runtime.chooseProject('Beta');
    expect(runtime.view().reviewsAllowed).toBe(false);
    await expect(runtime.review('r', 'b', DIFFS)).rejects.toThrow(/not allowed/i);
  });

  test('allowing one server does not allow another', () => {
    signIn();
    runtime.saveProvider({ provider: 'openai-compatible', baseUrl: 'http://localhost:1/v1' });
    runtime.chooseModel({ provider: 'openai-compatible', model: 'm' });
    runtime.allowReviews();
    runtime.saveProvider({ provider: 'openai-compatible', baseUrl: 'https://elsewhere.example/v1' });
    expect(runtime.view().reviewsAllowed).toBe(false);
  });

  test('refuses, and does not switch, when the chosen provider loses its key', async () => {
    signIn();
    runtime.saveProvider({ provider: 'anthropic', apiKey: 'k' });
    runtime.saveProvider({ provider: 'google', apiKey: 'k2' });
    runtime.chooseModel({ provider: 'anthropic', model: 'model-x' });
    runtime.allowReviews();
    runtime.removeSecret('anthropicApiKey');
    await expect(runtime.review('r', 'b', DIFFS)).rejects.toThrow(/not set up/);
    expect(aiCalls).toEqual([]);
  });
});
