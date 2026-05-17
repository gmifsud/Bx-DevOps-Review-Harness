import { IPullRequestProvider } from '../ports/IPullRequestProvider';
import { CompletionOptions, MergeConfirmation, PullRequest } from '../domain/types';
import {
  ConfirmationMismatchError,
  MergeConflictError,
  MergeError,
  MergeNotAllowedError,
  PolicyPendingError,
} from '../domain/errors';

export interface CompletePullRequestInput {
  repoId: string;
  prId: number;
  prTitle: string;
  options: CompletionOptions;
  confirmation: MergeConfirmation;
}

/**
 * Gate that enforces:
 *  1. Engineer typed the PR title verbatim (intent capture).
 *  2. Audit metadata is present.
 *  3. No merge conflicts.
 *  4. No blocking policies pending or rejected.
 *
 * Then sets reviewer vote to Approved and invokes the adapter's completePullRequest.
 */
export class CompletePullRequestUseCase {
  constructor(private prProvider: IPullRequestProvider) {}

  async execute(input: CompletePullRequestInput): Promise<PullRequest> {
    const { repoId, prId, prTitle, options, confirmation } = input;

    if (!confirmation || !confirmation.engineerDisplayName || !confirmation.timestampUtc) {
      throw new MergeError('Merge must be explicitly confirmed by an engineer.');
    }
    if (!confirmation.typedConfirmation || confirmation.typedConfirmation.trim() !== prTitle.trim()) {
      throw new ConfirmationMismatchError(prTitle.trim(), confirmation.typedConfirmation?.trim() ?? '');
    }

    const status = await this.prProvider.getPullRequestPolicyStatus(repoId, prId);

    if (status.hasMergeConflicts) {
      throw new MergeConflictError(prId);
    }

    const blockingFailures = status.results.filter(
      (r) => r.isBlocking && (r.status === 'rejected' || r.status === 'broken')
    );
    if (blockingFailures.length > 0) {
      throw new MergeNotAllowedError(
        prId,
        blockingFailures.map((r) => r.policyName)
      );
    }

    const blockingPending = status.results.filter(
      (r) => r.isBlocking && (r.status === 'queued' || r.status === 'running')
    );
    if (blockingPending.length > 0) {
      throw new PolicyPendingError(
        prId,
        blockingPending.map((r) => r.policyName)
      );
    }

    // Record the engineer's approval vote before completion for audit symmetry.
    await this.prProvider.setReviewerVote(repoId, prId, 10);

    return await this.prProvider.completePullRequest(repoId, prId, options);
  }
}
