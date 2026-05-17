import {
  PullRequest,
  FileDiff,
  FileContentEnvelope,
  CompletionOptions,
  PolicyStatus,
} from '../domain/types';

export interface FileCommitDetails {
  filePath: string;
  newContent: string;
  changeType: 'edit' | 'add' | 'delete';
}

/**
 * ADO reviewer vote values. -10 reject, -5 waiting for author, 0 no vote,
 * 5 approved with suggestions, 10 approved.
 */
export type ReviewerVote = -10 | -5 | 0 | 5 | 10;

export interface IPullRequestProvider {
  getActivePullRequests(): Promise<PullRequest[]>;
  getPullRequestDiffs(repoId: string, prId: number): Promise<FileDiff[]>;

  /**
   * Returns the file contents along with the branch tip SHA at the moment of read.
   * The caller MUST pass branchSha back to commitChanges as expectedOldObjectId
   * to close the TOCTOU window between read and write.
   */
  getFileContent(
    repoId: string,
    filePath: string,
    branchOrCommit: string
  ): Promise<FileContentEnvelope>;

  /**
   * Commits one or more file changes in a single push.
   * @param expectedOldObjectId Branch SHA observed when reading the files. Push must
   *                            fail if the branch has advanced beyond this SHA.
   */
  commitChanges(
    repoId: string,
    sourceBranch: string,
    expectedOldObjectId: string,
    changes: FileCommitDetails[],
    commitMessage: string
  ): Promise<boolean>;

  setReviewerVote(repoId: string, prId: number, vote: ReviewerVote): Promise<boolean>;
  getPullRequestPolicyStatus(repoId: string, prId: number): Promise<PolicyStatus>;
  completePullRequest(repoId: string, prId: number, options: CompletionOptions): Promise<PullRequest>;
}
