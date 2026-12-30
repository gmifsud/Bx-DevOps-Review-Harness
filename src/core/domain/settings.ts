import { ProviderId } from './types';

export type SecretKey =
  | 'azureDevOpsToken'
  | 'googleApiKey'
  | 'anthropicApiKey'
  | 'openrouterApiKey'
  | 'openAiCompatibleApiKey';

export interface ModelChoice {
  provider: ProviderId;
  model: string;
}

/** Everything Bx remembers that is not a secret. */
export interface AppSettings {
  organisationUrl: string;
  project: string;
  model: ModelChoice | null;
  openAiCompatibleBaseUrl: string;
  /** One entry per organisation, project and AI destination that may receive that project's code. */
  allowedReviews: string[];
}

/** What the screen may know. Secrets appear only as "saved or not". */
export interface SettingsView {
  organisationUrl: string;
  project: string;
  model: ModelChoice | null;
  openAiCompatibleBaseUrl: string;
  savedSecrets: Record<SecretKey, boolean>;
  /** Changes whenever the organisation or token changes, so the screen knows to read again. */
  connectionRevision: number;
  enabledProviders: ProviderId[];
  /** Where code goes for the chosen model, in words. Empty when no model is chosen. */
  reviewDestination: string;
  reviewsAllowed: boolean;
}

export interface DevOpsProject {
  id: string;
  name: string;
}

export interface TestMessageResult {
  reply: string;
  /** The model the provider says answered. It can differ from the one asked for, so it is always shown. */
  servedBy: string;
}
