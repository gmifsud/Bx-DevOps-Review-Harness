import { mkdtempSync, readFileSync, existsSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { beforeEach, describe, expect, test } from 'vitest';
import { Encryptor, SecretStore } from './SecretStore';

/** Reversible stand-in for the operating system's encryption. */
const encryptor: Encryptor = {
  isAvailable: () => true,
  encrypt: (plain) => Buffer.from(plain, 'utf8').map((b) => b ^ 0x5a) as Buffer,
  decrypt: (data) => Buffer.from(data.map((b) => b ^ 0x5a)).toString('utf8'),
};

let file: string;
beforeEach(() => {
  file = path.join(mkdtempSync(path.join(tmpdir(), 'bx-secrets-')), 'secrets.json');
});

describe('SecretStore', () => {
  test('returns a saved secret from a new store on the same file', () => {
    new SecretStore(file, encryptor).set('azureDevOpsToken', 'top-secret-token');
    const reopened = new SecretStore(file, encryptor);
    expect(reopened.has('azureDevOpsToken')).toBe(true);
    expect(reopened.get('azureDevOpsToken')).toBe('top-secret-token');
  });

  test('never writes the plain secret to disk', () => {
    new SecretStore(file, encryptor).set('anthropicApiKey', 'top-secret-token');
    const raw = readFileSync(file, 'utf8');
    expect(raw).not.toContain('top-secret-token');
    expect(raw).not.toContain(Buffer.from('top-secret-token').toString('base64'));
  });

  test('refuses to save when encryption is unavailable, and writes nothing', () => {
    const store = new SecretStore(file, { ...encryptor, isAvailable: () => false });
    expect(() => store.set('azureDevOpsToken', 'x')).toThrow(/encrypt/i);
    expect(existsSync(file)).toBe(false);
  });

  test('forgets a removed secret', () => {
    const store = new SecretStore(file, encryptor);
    store.set('azureDevOpsToken', 'x');
    store.remove('azureDevOpsToken');
    expect(store.has('azureDevOpsToken')).toBe(false);
    expect(new SecretStore(file, encryptor).get('azureDevOpsToken')).toBeUndefined();
  });

  test('asks for the secret again when it cannot be decrypted', () => {
    new SecretStore(file, encryptor).set('azureDevOpsToken', 'x');
    const broken = new SecretStore(file, { ...encryptor, decrypt: () => { throw new Error('bad key'); } });
    expect(() => broken.get('azureDevOpsToken')).toThrow(/enter it again/i);
    expect(broken.readable()).toEqual([]);
  });

  test('reports a damaged file and does not overwrite it', () => {
    writeFileSync(file, '{ not json');
    const store = new SecretStore(file, encryptor);
    expect(() => store.set('azureDevOpsToken', 'x')).toThrow(/secrets\.json/);
    expect(readFileSync(file, 'utf8')).toBe('{ not json');
  });
});
