import { ConfigError } from '../../core/domain/errors';
import { DevOpsProject, ModelChoice, SecretKey, SettingsView, TestMessageResult } from '../../core/domain/settings';
import { AIReview, FileDiff, PROVIDER_IDS, ProviderId } from '../../core/domain/types';
import { IAIService } from '../../core/ports/IAIService';
import { IProjectProvider } from '../../core/ports/IProjectProvider';
import { IPullRequestProvider } from '../../core/ports/IPullRequestProvider';
import { DEFAULT_POLICY } from '../../core/services/AIProviderRouter';
import { normaliseAiBaseUrl, normaliseOrganisationUrl } from '../../core/services/connectionUrls';
import { ReviewOrchestrator } from '../../core/use-cases/ReviewOrchestrator';
import { SecretStore } from '../settings/SecretStore';
import { SettingsStore } from '../settings/SettingsStore';
import { AIServiceConfig } from './AIServiceFactory';

const PROVIDER_SECRET: Record<ProviderId, SecretKey> = {
  anthropic: 'anthropicApiKey',
  google: 'googleApiKey',
  openrouter: 'openrouterApiKey',
  'openai-compatible': 'openAiCompatibleApiKey',
};

const PROVIDER_DESTINATION: Record<Exclude<ProviderId, 'openai-compatible'>, string> = {
  anthropic: 'Anthropic',
  google: 'Google AI',
  openrouter: 'OpenRouter',
};

export interface BxRuntimeDeps {
  settings: SettingsStore;
  secrets: SecretStore;
  createPullRequestProvider(orgUrl: string, project: string, token: string): IPullRequestProvider;
  createProjectProvider(orgUrl: string, token: string): IProjectProvider;
  createAIService(provider: ProviderId, config: AIServiceConfig): IAIService;
}

/**
 * Turns saved settings into live connections. Lives in the main process; the
 * screen sees only SettingsView. A connection is dropped whenever the
 * organisation, token or project changes, so no call can use an old one.
 */
export class BxRuntime {
  private pullRequestProvider: IPullRequestProvider | null = null;
  private connectionRevision = 0;

  constructor(private deps: BxRuntimeDeps) {}

  view(): SettingsView {
    const { allowedReviews: _allowed, ...settings } = this.deps.settings.read();
    const savedSecrets = {} as Record<SecretKey, boolean>;
    for (const key of ['azureDevOpsToken', ...Object.values(PROVIDER_SECRET)] as SecretKey[]) {
      savedSecrets[key] = this.deps.secrets.has(key);
    }
    return {
      ...settings,
      savedSecrets,
      connectionRevision: this.connectionRevision,
      enabledProviders: this.enabledProviders(),
      reviewDestination: settings.model ? this.destination(settings.model.provider) : '',
      reviewsAllowed: this.reviewsAllowed(),
    };
  }

  /** Plain text of every readable secret. Only for hiding them in messages. */
  secretsToHide(): string[] {
    return this.deps.secrets.readable();
  }

  /* ----- Azure DevOps ----- */

  saveConnection({ organisationUrl, token }: { organisationUrl: string; token?: string }): void {
    const url = normaliseOrganisationUrl(organisationUrl);
    if (url !== this.deps.settings.read().organisationUrl) {
      // Token first: a crash in between must not leave it paired with the new address.
      this.deps.secrets.remove('azureDevOpsToken');
      this.deps.settings.update({ organisationUrl: url, project: '' });
    }
    if (token?.trim()) this.deps.secrets.set('azureDevOpsToken', token.trim());
    this.dropConnection();
  }

  listProjects(): Promise<DevOpsProject[]> {
    const { organisationUrl, token } = this.connection();
    return this.deps.createProjectProvider(organisationUrl, token).listProjects();
  }

  chooseProject(project: string): void {
    this.deps.settings.update({ project });
    this.pullRequestProvider = null;
  }

  pullRequests(): IPullRequestProvider {
    if (!this.pullRequestProvider) {
      const { organisationUrl, token } = this.connection();
      const { project } = this.deps.settings.read();
      if (!project) throw new ConfigError('Choose a project first.');
      this.pullRequestProvider = this.deps.createPullRequestProvider(organisationUrl, project, token);
    }
    return this.pullRequestProvider;
  }

  /* ----- AI ----- */

  saveProvider({ provider, apiKey, baseUrl }: { provider: ProviderId; apiKey?: string; baseUrl?: string }): void {
    if (provider === 'openai-compatible' && baseUrl !== undefined) {
      const url = normaliseAiBaseUrl(baseUrl);
      if (url !== this.deps.settings.read().openAiCompatibleBaseUrl) {
        this.deps.secrets.remove('openAiCompatibleApiKey');
        this.deps.settings.update({ openAiCompatibleBaseUrl: url });
      }
    }
    if (apiKey?.trim()) this.deps.secrets.set(PROVIDER_SECRET[provider], apiKey.trim());
  }

  removeSecret(key: SecretKey): void {
    this.deps.secrets.remove(key);
    if (key === 'azureDevOpsToken') this.dropConnection();
  }

  chooseModel(choice: ModelChoice): void {
    this.requireEnabled(choice.provider);
    const model = choice.model.trim();
    if (!model) throw new ConfigError('Enter a model name.');
    this.deps.settings.update({ model: { provider: choice.provider, model } });
  }

  listModels(provider: ProviderId): Promise<string[]> {
    return this.aiService(provider).listModels();
  }

  testModel({ provider, model }: ModelChoice): Promise<TestMessageResult> {
    return this.aiService(provider).sendTestMessage(model);
  }

  /** Records that the current project's code may go to the chosen model's provider. */
  allowReviews(): void {
    const key = this.reviewKey();
    if (!key) throw new ConfigError('Choose a project and a model first.');
    const { allowedReviews } = this.deps.settings.read();
    if (!allowedReviews.includes(key)) this.deps.settings.update({ allowedReviews: [...allowedReviews, key] });
  }

  async review(repoId: string, branchName: string, diffs: FileDiff[]): Promise<AIReview> {
    const { model } = this.deps.settings.read();
    if (!model) throw new ConfigError('Choose a model in Settings first.');
    this.requireEnabled(model.provider);
    if (!this.reviewsAllowed()) {
      throw new ConfigError(`Sending this project's code to ${this.destination(model.provider)} is not allowed yet.`);
    }
    const services = new Map([[model.provider, this.aiService(model.provider)]]);
    return new ReviewOrchestrator(this.pullRequests(), services).orchestrateReview(repoId, branchName, diffs, {
      policy: { ...DEFAULT_POLICY, enabledProviders: this.enabledProviders() },
      override: { pin: model },
    });
  }

  /* ----- Internals ----- */

  private dropConnection(): void {
    this.pullRequestProvider = null;
    this.connectionRevision++;
  }

  private connection(): { organisationUrl: string; token: string } {
    const { organisationUrl } = this.deps.settings.read();
    const token = this.deps.secrets.get('azureDevOpsToken');
    if (!organisationUrl || !token) throw new ConfigError('Add your Azure DevOps organisation and token in Settings.');
    return { organisationUrl, token };
  }

  private enabledProviders(): ProviderId[] {
    const { openAiCompatibleBaseUrl } = this.deps.settings.read();
    return PROVIDER_IDS.filter((id) =>
      id === 'openai-compatible' ? openAiCompatibleBaseUrl !== '' : this.deps.secrets.has(PROVIDER_SECRET[id])
    );
  }

  private requireEnabled(provider: ProviderId): void {
    if (!this.enabledProviders().includes(provider)) {
      throw new ConfigError(`${this.destination(provider)} is not set up. Add its details in Settings.`);
    }
  }

  private aiService(provider: ProviderId): IAIService {
    this.requireEnabled(provider);
    return this.deps.createAIService(provider, {
      apiKey: this.deps.secrets.get(PROVIDER_SECRET[provider]),
      baseUrl: provider === 'openai-compatible' ? this.deps.settings.read().openAiCompatibleBaseUrl : undefined,
    });
  }

  private destination(provider: ProviderId): string {
    if (provider !== 'openai-compatible') return PROVIDER_DESTINATION[provider];
    return this.deps.settings.read().openAiCompatibleBaseUrl || 'The OpenAI-compatible server';
  }

  private reviewKey(): string | null {
    const { organisationUrl, project, model } = this.deps.settings.read();
    if (!organisationUrl || !project || !model) return null;
    return [organisationUrl, project, this.destination(model.provider)].join('|');
  }

  private reviewsAllowed(): boolean {
    const key = this.reviewKey();
    return key !== null && this.deps.settings.read().allowedReviews.includes(key);
  }
}
