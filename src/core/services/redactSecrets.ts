const HIDDEN = '[hidden]';
const base64 = (text: string) => Buffer.from(text).toString('base64');

/** Removes every known secret from text that may be shown or logged. */
export function redactSecrets(text: string, secrets: string[]): string {
  let result = text;
  for (const secret of secrets) {
    if (!secret) continue;
    // Azure DevOps tokens travel as Basic auth. The library uses the user name PAT; others leave it empty.
    for (const form of [secret, encodeURIComponent(secret), base64(`PAT:${secret}`), base64(`:${secret}`)]) {
      result = result.split(form).join(HIDDEN);
    }
  }
  return result;
}
