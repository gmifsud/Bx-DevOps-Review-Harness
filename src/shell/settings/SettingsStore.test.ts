import { mkdtempSync, readFileSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { beforeEach, expect, test } from 'vitest';
import { SettingsStore } from './SettingsStore';

let file: string;
beforeEach(() => {
  file = path.join(mkdtempSync(path.join(tmpdir(), 'bx-settings-')), 'nested', 'settings.json');
});

test('starts empty when nothing has been saved', () => {
  expect(new SettingsStore(file).read()).toEqual({
    organisationUrl: '',
    project: '',
    model: null,
    openAiCompatibleBaseUrl: '',
    allowedReviews: [],
  });
});

test('keeps saved values, and leaves the others alone', () => {
  new SettingsStore(file).update({ organisationUrl: 'https://dev.azure.com/acme' });
  new SettingsStore(file).update({ project: 'Alpha' });
  expect(new SettingsStore(file).read()).toMatchObject({
    organisationUrl: 'https://dev.azure.com/acme',
    project: 'Alpha',
  });
});

test('reports a damaged file and does not overwrite it', () => {
  const store = new SettingsStore(file);
  store.update({ project: 'Alpha' });
  writeFileSync(file, '{ not json');
  expect(() => store.update({ project: 'Beta' })).toThrow(/settings\.json/);
  expect(readFileSync(file, 'utf8')).toBe('{ not json');
});
