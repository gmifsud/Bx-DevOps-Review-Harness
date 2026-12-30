import { ConfigError } from '../domain/errors';

const LOOPBACK = /^(localhost|127(\.\d{1,3}){3}|\[::1\])$/;
const PRIVATE_ADDRESS = /^(10(\.\d{1,3}){3}|192\.168(\.\d{1,3}){2}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2})$/;

function parse(input: string, plainHttpHosts: RegExp[]): URL | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.username || url.password) return null;
  if (url.protocol === 'https:') return url;
  return url.protocol === 'http:' && plainHttpHosts.some((p) => p.test(url.hostname)) ? url : null;
}

const withoutTrailingSlash = (url: URL) => `${url.origin}${url.pathname}`.replace(/\/+$/, '');

/** Accepts any page address inside an organisation, and returns the organisation's own address. */
export function normaliseOrganisationUrl(input: string): string {
  const url = parse(input, [LOOPBACK]);
  if (url) {
    if (url.hostname.endsWith('.visualstudio.com')) return url.origin;
    if (url.hostname !== 'dev.azure.com') return withoutTrailingSlash(url);
    const organisation = url.pathname.split('/')[1];
    if (organisation) return `${url.origin}/${organisation}`;
  }
  throw new ConfigError('The organisation address is not valid. Use one like https://dev.azure.com/your-organisation.');
}

/** Plain http is accepted only on this PC or a private network, because the code under review travels over it. */
export function normaliseAiBaseUrl(input: string): string {
  const url = parse(input, [LOOPBACK, PRIVATE_ADDRESS]);
  if (url) return withoutTrailingSlash(url);
  throw new ConfigError(
    'The server address is not valid. Use one like http://localhost:11434/v1. Servers outside your own network need https.'
  );
}
