import { DevOpsProject, ModelChoice, SecretKey, SettingsView, TestMessageResult } from '../../core/domain/settings';
import {
  AIReview,
  CompletionOptions,
  FileDiff,
  MergeConfirmation,
  PolicyStatus,
  ProviderId,
  PullRequest,
  SuggestedFix,
} from '../../core/domain/types';
import { ReviewerVote } from '../../core/ports/IPullRequestProvider';

/**
 * Off until milestone 3 fixes the merge and fix-commit defects. The main
 * process refuses these calls; the screen also hides their buttons.
 */
export const PULL_REQUEST_WRITES_ENABLED = false;

/** Everything the screen can ask the main process to do. Secrets go in through this, never out. */
export interface BxApi {
  getSettings(): Promise<SettingsView>;
  saveConnection(input: { organisationUrl: string; token?: string }): Promise<SettingsView>;
  saveProvider(input: { provider: ProviderId; apiKey?: string; baseUrl?: string }): Promise<SettingsView>;
  removeSecret(key: SecretKey): Promise<SettingsView>;
  chooseProject(project: string): Promise<SettingsView>;
  chooseModel(choice: ModelChoice): Promise<SettingsView>;
  allowReviews(): Promise<SettingsView>;
  listProjects(): Promise<DevOpsProject[]>;
  listModels(provider: ProviderId): Promise<string[]>;
  testModel(choice: ModelChoice): Promise<TestMessageResult>;

  getPullRequests(): Promise<PullRequest[]>;
  getDiffs(repoId: string, prId: number): Promise<FileDiff[]>;
  getPrPolicies(repoId: string, prId: number): Promise<PolicyStatus>;
  generateAIReview(repoId: string, branchName: string, diffs: FileDiff[]): Promise<AIReview>;

  applyFix(
    repoId: string,
    sourceBranch: string,
    filePath: string,
    searchBlock: string,
    replaceBlock: string,
    commitMessage: string,
    fixId?: string
  ): Promise<unknown>;
  applyFixBatch(repoId: string, sourceBranch: string, fixes: SuggestedFix[]): Promise<unknown>;
  dryRunFix(
    repoId: string,
    sourceBranch: string,
    filePath: string,
    searchBlock: string,
    replaceBlock: string
  ): Promise<any>;
  votePr(repoId: string, prId: number, vote: ReviewerVote): Promise<boolean>;
  completePr(
    repoId: string,
    prId: number,
    prTitle: string,
    options: CompletionOptions,
    confirmation: MergeConfirmation
  ): Promise<unknown>;
}

/** Channel per call. Typed as a full record, so a call missing here does not compile. */
export const CHANNELS: Record<keyof BxApi, string> = {
  getSettings: 'get-settings',
  saveConnection: 'save-connection',
  saveProvider: 'save-provider',
  removeSecret: 'remove-secret',
  chooseProject: 'choose-project',
  chooseModel: 'choose-model',
  allowReviews: 'allow-reviews',
  listProjects: 'list-projects',
  listModels: 'list-models',
  testModel: 'test-model',
  getPullRequests: 'get-pull-requests',
  getDiffs: 'get-diffs',
  getPrPolicies: 'get-pr-policies',
  generateAIReview: 'generate-ai-review',
  applyFix: 'apply-fix',
  applyFixBatch: 'apply-fix-batch',
  dryRunFix: 'dry-run-fix',
  votePr: 'vote-pr',
  completePr: 'complete-pr',
};
