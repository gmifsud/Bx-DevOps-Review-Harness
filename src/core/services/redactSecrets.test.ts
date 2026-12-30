import { expect, test } from 'vitest';
import { redactSecrets } from './redactSecrets';

test('removes a secret in plain, URL-encoded and Basic-auth form', () => {
  const secret = 'pat+with/odd=chars';
  const basic = Buffer.from(`:${secret}`).toString('base64');
  const message = `a ${secret} b ${encodeURIComponent(secret)} c Basic ${basic} d`;
  expect(redactSecrets(message, [secret])).toBe('a [hidden] b [hidden] c Basic [hidden] d');
});

test('leaves text alone when there is no secret to hide', () => {
  expect(redactSecrets('plain text', ['', 'other-secret'])).toBe('plain text');
});

test('hides the header form that the Azure DevOps library sends', () => {
  const header = Buffer.from('PAT:token-1').toString('base64');
  expect(redactSecrets(`Authorization: Basic ${header}`, ['token-1'])).toBe('Authorization: Basic [hidden]');
});
