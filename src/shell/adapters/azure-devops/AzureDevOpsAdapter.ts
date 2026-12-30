import * as azdev from 'azure-devops-node-api';
import * as GitApi from 'azure-devops-node-api/GitApi.js';
import {
  GitPullRequestSearchCriteria,
  PullRequestStatus,
  GitPush,
  GitPullRequestCompletionOptions,
  GitPullRequestMergeStrategy,
} from 'azure-devops-node-api/interfaces/GitInterfaces.js';
import { IPullRequestProvider, FileCommitDetails, ReviewerVote } from '../../../core/ports/IPullRequestProvider';
import {
  PullRequest,
  FileDiff,
  FileContentEnvelope,
  CompletionOptions,
  PolicyStatus,
  PolicyResult,
  PolicyEvaluationStatus,
} from '../../../core/domain/types';
import { ConfigError, NetworkError } from '../../../core/domain/errors';
import { AzureDevOpsSignIn, connect, isSignInRefusal, signInRefused } from './signIn';
import * as diff from 'diff';

const ADO_POLICY_STATUS: Record<number, PolicyEvaluationStatus> = {
  0: 'queued',
  1: 'running',
  2: 'approved',
  3: 'rejected',
  4: 'notApplicable',
  5: 'broken',
};

export class AzureDevOpsAdapter implements IPullRequestProvider {
  private gitApi: GitApi.IGitApi | null = null;
  private connection: azdev.WebApi | null = null;

  constructor(
    private orgUrl: string,
    private project: string,
    private signIn: AzureDevOpsSignIn,
    private maxFilesPerReview?: number
  ) {}

  private async getConnection(): Promise<azdev.WebApi> {
    if (this.connection) return this.connection;
    this.connection = await connect(this.orgUrl, this.signIn);
    return this.connection;
  }

  private async getApi(): Promise<GitApi.IGitApi> {
    if (this.gitApi) return this.gitApi;
    try {
      const conn = await this.getConnection();
      this.gitApi = await conn.getGitApi();
      return this.gitApi;
    } catch (e: any) {
      if (e instanceof ConfigError) throw e;
      if (isSignInRefusal(e)) throw signInRefused();
      throw new NetworkError(`Failed to connect to Azure DevOps: ${e.message}`);
    }
  }

  private ensureProject(): void {
    if (!this.project) throw new ConfigError('Choose a project first.');
  }

  /* ---------- Reads ---------- */

  async getActivePullRequests(): Promise<PullRequest[]> {
    const api = await this.getApi();
    this.ensureProject();

    const searchCriteria: GitPullRequestSearchCriteria = { status: PullRequestStatus.Active };
    try {
      const pullRequests = await api.getPullRequestsByProject(this.project, searchCriteria);
      if (!pullRequests) throw signInRefused();
      return pullRequests.map((pr) => ({
        id: pr.pullRequestId!,
        title: pr.title || 'Untitled',
        author: pr.createdBy?.displayName || 'Unknown',
        time: pr.creationDate ? new Date(pr.creationDate).toLocaleString() : 'Unknown',
        repositoryId: pr.repository?.id || 'Unknown',
        sourceBranch: pr.sourceRefName || 'Unknown',
        targetBranch: pr.targetRefName,
        status: 'active',
      }));
    } catch (e: any) {
      if (e instanceof NetworkError) throw e;
      if (isSignInRefusal(e)) throw signInRefused();
      throw new NetworkError(`Failed to fetch pull requests: ${e.message}`);
    }
  }

  async getPullRequestDiffs(repositoryId: string, pullRequestId: number): Promise<FileDiff[]> {
    const api = await this.getApi();
    this.ensureProject();

    try {
      const pr = await api.getPullRequest(repositoryId, pullRequestId, this.project);
      const sourceCommit = pr.lastMergeSourceCommit?.commitId;
      const targetCommit = pr.lastMergeTargetCommit?.commitId;
      if (!sourceCommit || !targetCommit) return [];

      const diffsResponse = await api.getCommitDiffs(
        repositoryId,
        this.project,
        undefined,
        1000,
        0,
        { version: targetCommit, versionType: 2 } as any,
        { version: sourceCommit, versionType: 2 } as any
      );

      if (!diffsResponse || !diffsResponse.changes) return [];

      let changes = diffsResponse.changes.filter((c) => !c.item?.isFolder);
      if (this.maxFilesPerReview !== undefined && this.maxFilesPerReview > 0) {
        changes = changes.slice(0, this.maxFilesPerReview);
      }

      const fileChanges: FileDiff[] = [];
      for (const change of changes) {
        const filePath = change.item?.path;
        if (!filePath) continue;

        let baseContent = '';
        let targetContent = '';

        if (change.changeType !== 1) {
          try {
            const baseItem = await api.getItem(
              repositoryId,
              filePath,
              this.project,
              undefined,
              undefined,
              true,
              undefined,
              undefined,
              { versionType: 2, version: targetCommit } as any
            );
            if (baseItem?.content) baseContent = baseItem.content;
          } catch {
            /* tolerated */
          }
        }

        if (change.changeType !== 2) {
          try {
            const targetItem = await api.getItem(
              repositoryId,
              filePath,
              this.project,
              undefined,
              undefined,
              true,
              undefined,
              undefined,
              { versionType: 2, version: sourceCommit } as any
            );
            if (targetItem?.content) targetContent = targetItem.content;
          } catch {
            /* tolerated */
          }
        }

        let changeTypeString = 'edit';
        if (change.changeType === 1) changeTypeString = 'add';
        if (change.changeType === 2) changeTypeString = 'delete';

        const fileDiff = diff.structuredPatch(filePath, filePath, baseContent, targetContent, '', '');
        fileChanges.push({ filePath, changeType: changeTypeString, patch: fileDiff });
      }
      return fileChanges;
    } catch (e: any) {
      throw new NetworkError(`Failed to fetch pull request diffs: ${e.message}`);
    }
  }

  async getFileContent(repoId: string, filePath: string, branchOrCommit: string): Promise<FileContentEnvelope> {
    const gitApi = await this.getApi();
    this.ensureProject();

    const versionName = branchOrCommit.replace('refs/heads/', '');
    const versionDescriptor = { version: versionName, versionType: 0 };

    try {
      const branchRef = await gitApi.getRefs(repoId, this.project, versionName);
      const branchSha = branchRef && branchRef.length > 0 ? branchRef[0].objectId ?? '' : '';

      const item = await gitApi.getItem(
        repoId,
        filePath,
        this.project,
        undefined,
        undefined,
        true,
        undefined,
        undefined,
        versionDescriptor as any,
        true
      );

      return {
        filePath,
        content: item?.content ?? '',
        objectId: item?.objectId ?? '',
        branchSha,
      };
    } catch (error: any) {
      throw new NetworkError(`Failed to fetch file content for ${filePath}: ${error.message}`);
    }
  }

  /* ---------- Writes ---------- */

  async commitChanges(
    repoId: string,
    sourceBranch: string,
    expectedOldObjectId: string,
    changes: FileCommitDetails[],
    commitMessage: string
  ): Promise<boolean> {
    const gitApi = await this.getApi();
    this.ensureProject();

    try {
      const adoChanges = changes.map((c) => ({
        changeType: c.changeType === 'edit' ? 2 : c.changeType === 'add' ? 1 : 16,
        item: { path: c.filePath },
        newContent: c.changeType !== 'delete' ? { content: c.newContent, contentType: 0 } : undefined,
      }));

      const push: GitPush = {
        refUpdates: [
          {
            name: sourceBranch.startsWith('refs/') ? sourceBranch : `refs/heads/${sourceBranch}`,
            oldObjectId: expectedOldObjectId,
          },
        ],
        commits: [{ comment: commitMessage, changes: adoChanges }],
      };

      await gitApi.createPush(push, repoId, this.project);
      return true;
    } catch (error: any) {
      throw new NetworkError(`Failed to commit changes: ${error.message}`);
    }
  }

  /* ---------- Voting / Policies / Completion ---------- */

  async setReviewerVote(repoId: string, prId: number, vote: ReviewerVote): Promise<boolean> {
    const gitApi = await this.getApi();
    this.ensureProject();
    try {
      const conn = await this.getConnection();
      const connData = await conn.connect();
      const myId = connData.authenticatedUser?.id;
      if (!myId) throw new Error('Could not determine authenticated user identity.');
      await gitApi.createPullRequestReviewer({ vote }, repoId, prId, myId, this.project);
      return true;
    } catch (error: any) {
      throw new NetworkError(`Failed to set reviewer vote: ${error.message}`);
    }
  }

  async getPullRequestPolicyStatus(repoId: string, prId: number): Promise<PolicyStatus> {
    const gitApi = await this.getApi();
    this.ensureProject();
    try {
      const pr = await gitApi.getPullRequest(repoId, prId, this.project);
      const artifactId = pr.artifactId;
      const hasMergeConflicts = pr.mergeStatus === 2 /* Conflicts */;

      if (!artifactId) {
        return {
          prId,
          overallStatus: 'passing',
          hasMergeConflicts,
          results: [],
        };
      }

      const conn = await this.getConnection();
      const policyApi = await conn.getPolicyApi();
      const evaluations = await policyApi.getPolicyEvaluations(this.project, artifactId);

      const results: PolicyResult[] = evaluations.map((evalRecord) => {
        const statusValue = evalRecord.status as number | undefined;
        const status: PolicyEvaluationStatus =
          statusValue !== undefined && ADO_POLICY_STATUS[statusValue] ? ADO_POLICY_STATUS[statusValue] : 'notApplicable';
        return {
          policyName: evalRecord.configuration?.type?.displayName ?? 'Unknown policy',
          status,
          isBlocking: Boolean(evalRecord.configuration?.isBlocking),
          message: undefined,
        };
      });

      let overallStatus: PolicyStatus['overallStatus'] = 'passing';
      for (const r of results) {
        if (!r.isBlocking) continue;
        if (r.status === 'rejected' || r.status === 'broken') {
          overallStatus = 'failing';
          break;
        }
        if (r.status === 'queued' || r.status === 'running') {
          overallStatus = 'pending';
        }
      }

      return { prId, overallStatus, hasMergeConflicts, results };
    } catch (error: any) {
      throw new NetworkError(`Failed to fetch policies: ${error.message}`);
    }
  }

  async completePullRequest(repoId: string, prId: number, options: CompletionOptions): Promise<PullRequest> {
    const gitApi = await this.getApi();
    this.ensureProject();

    try {
      const currentPr = await gitApi.getPullRequest(repoId, prId, this.project);
      const lastMergeSourceCommit = currentPr.lastMergeSourceCommit?.commitId;
      if (!lastMergeSourceCommit) throw new Error('Could not determine lastMergeSourceCommit.');

      const completionOptions: GitPullRequestCompletionOptions = {
        mergeStrategy: this.mapMergeStrategy(options.mergeStrategy),
        deleteSourceBranch: options.deleteSourceBranch,
        mergeCommitMessage: options.mergeCommitMessage,
        transitionWorkItems: options.transitionWorkItems ?? false,
      };

      const prToUpdate: any = {
        status: PullRequestStatus.Completed,
        lastMergeSourceCommit: { commitId: lastMergeSourceCommit },
        completionOptions,
      };

      const updated = await gitApi.updatePullRequest(prToUpdate, repoId, prId, this.project);

      return {
        id: updated.pullRequestId!,
        title: updated.title || currentPr.title || 'Untitled',
        author: updated.createdBy?.displayName ?? currentPr.createdBy?.displayName ?? 'Unknown',
        time: updated.closedDate ? new Date(updated.closedDate).toLocaleString() : 'Unknown',
        repositoryId: updated.repository?.id ?? currentPr.repository?.id ?? repoId,
        sourceBranch: updated.sourceRefName ?? currentPr.sourceRefName ?? '',
        targetBranch: updated.targetRefName ?? currentPr.targetRefName,
        status: 'completed',
      };
    } catch (error: any) {
      throw new NetworkError(`Failed to complete PR: ${error.message}`);
    }
  }

  private mapMergeStrategy(strategy: CompletionOptions['mergeStrategy']): GitPullRequestMergeStrategy {
    switch (strategy) {
      case 'squash':
        return GitPullRequestMergeStrategy.Squash;
      case 'rebase':
        return GitPullRequestMergeStrategy.Rebase;
      case 'rebaseMerge':
        return GitPullRequestMergeStrategy.RebaseMerge;
      case 'noFastForward':
      default:
        return GitPullRequestMergeStrategy.NoFastForward;
    }
  }
}
