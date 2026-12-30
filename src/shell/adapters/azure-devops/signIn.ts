import { getPersonalAccessTokenHandler, WebApi } from 'azure-devops-node-api';
import { IRequestHandler } from 'azure-devops-node-api/interfaces/common/VsoBaseInterfaces.js';
import { ConfigError, NetworkError } from '../../../core/domain/errors';

/** How Bx proves who you are. Microsoft Entra sign-in becomes a second implementation. */
export interface AzureDevOpsSignIn {
  requestHandler(): Promise<IRequestHandler>;
}

export class TokenSignIn implements AzureDevOpsSignIn {
  constructor(private token: string) {}

  async requestHandler(): Promise<IRequestHandler> {
    if (!this.token) throw new ConfigError('Add your Azure DevOps token in Settings.');
    return getPersonalAccessTokenHandler(this.token);
  }
}

export async function connect(orgUrl: string, signIn: AzureDevOpsSignIn): Promise<WebApi> {
  if (!orgUrl) throw new ConfigError('Add your Azure DevOps organisation in Settings.');
  return new WebApi(orgUrl, await signIn.requestHandler());
}

/** Azure DevOps answers a refused token with 401, 403, or a sign-in page that the library reads as null. */
export function signInRefused(): NetworkError {
  return new NetworkError(
    'Azure DevOps did not accept the sign-in. Check that the token is for this organisation, has not expired, and can read code and projects.'
  );
}

export function isSignInRefusal(error: unknown): boolean {
  const { statusCode, message = '' } = (error ?? {}) as { statusCode?: number; message?: string };
  // The library reports a sign-in page during discovery as a missing API location.
  return statusCode === 401 || statusCode === 403 || message.startsWith('Failed to find api location');
}
