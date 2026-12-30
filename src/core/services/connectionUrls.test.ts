import { describe, expect, test } from 'vitest';
import { normaliseAiBaseUrl, normaliseOrganisationUrl } from './connectionUrls';

describe('normaliseOrganisationUrl', () => {
  test.each([
    ['https://dev.azure.com/acme/', 'https://dev.azure.com/acme'],
    [' https://dev.azure.com/acme/Some%20Project/_git/repo ', 'https://dev.azure.com/acme'],
    ['https://acme.visualstudio.com/Project', 'https://acme.visualstudio.com'],
    ['https://devops.internal/tfs/Main/', 'https://devops.internal/tfs/Main'],
    ['http://localhost:9001/acme', 'http://localhost:9001/acme'],
  ])('%s becomes %s', (input, expected) => {
    expect(normaliseOrganisationUrl(input)).toBe(expected);
  });

  test.each([
    'acme',
    'https://dev.azure.com/',
    'http://dev.azure.com/acme',
    'https://user:secret@dev.azure.com/acme',
    'file:///etc/passwd',
  ])('rejects %s', (input) => {
    expect(() => normaliseOrganisationUrl(input)).toThrow(/organisation address/i);
  });
});

describe('normaliseAiBaseUrl', () => {
  test.each([
    ['http://localhost:11434/v1/', 'http://localhost:11434/v1'],
    ['http://192.168.1.20:1234/v1', 'http://192.168.1.20:1234/v1'],
    ['https://models.example.com/v1', 'https://models.example.com/v1'],
  ])('%s becomes %s', (input, expected) => {
    expect(normaliseAiBaseUrl(input)).toBe(expected);
  });

  test.each(['http://models.example.com/v1', 'http://10.evil.example/v1', 'https://u:p@models.example.com/v1', 'nonsense'])(
    'rejects %s',
    (input) => {
      expect(() => normaliseAiBaseUrl(input)).toThrow(/server address/i);
    }
  );
});
