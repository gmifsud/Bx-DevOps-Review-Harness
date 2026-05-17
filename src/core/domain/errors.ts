export class DomainError extends Error {
  constructor(public code: string, message: string, public details?: unknown) {
    super(message);
    this.name = 'DomainError';
  }
}

export class NetworkError extends DomainError {
  constructor(message: string, details?: unknown) {
    super('NETWORK_ERROR', message, details);
    this.name = 'NetworkError';
  }
}

export class ConfigError extends DomainError {
  constructor(message: string, details?: unknown) {
    super('CONFIG_ERROR', message, details);
    this.name = 'ConfigError';
  }
}

/* ---------- Patching errors ---------- */

export class PatchNotFoundError extends DomainError {
  constructor(filePathOrMessage: string, searchBlock?: string, details?: unknown) {
    const message = searchBlock
      ? `Could not locate the search block in ${filePathOrMessage}. The file may have changed since the review was generated.`
      : filePathOrMessage;
    super('PATCH_NOT_FOUND', message, {
      filePath: searchBlock ? filePathOrMessage : undefined,
      searchBlock,
      ...(typeof details === 'object' && details ? details : {}),
    });
    this.name = 'PatchNotFoundError';
  }
}

export class AmbiguousMatchError extends DomainError {
  constructor(filePathOrMessage: string, candidateCount?: number) {
    const message =
      candidateCount !== undefined
        ? `The search block matched ${candidateCount} locations in ${filePathOrMessage}. Extend the block with more surrounding context to disambiguate.`
        : filePathOrMessage;
    super('AMBIGUOUS_MATCH', message, { filePath: candidateCount !== undefined ? filePathOrMessage : undefined, candidateCount });
    this.name = 'AmbiguousMatchError';
  }
}

export class StalePatchError extends DomainError {
  constructor(filePath: string, expectedSha: string, actualSha: string) {
    super(
      'STALE_PATCH',
      `Branch advanced between read and write for ${filePath}. Expected ${expectedSha}, got ${actualSha}. Re-review required.`,
      { filePath, expectedSha, actualSha }
    );
    this.name = 'StalePatchError';
  }
}

/* ---------- Merge errors ---------- */

export class MergeError extends DomainError {
  constructor(message: string, details?: unknown) {
    super('MERGE_ERROR', message, details);
    this.name = 'MergeError';
  }
}

export class MergeNotAllowedError extends DomainError {
  constructor(prId: number, failingPolicies: string[]) {
    super(
      'MERGE_NOT_ALLOWED',
      `Pull request #${prId} cannot be completed: ${failingPolicies.join(', ')}.`,
      { prId, failingPolicies }
    );
    this.name = 'MergeNotAllowedError';
  }
}

export class MergeConflictError extends DomainError {
  constructor(prId: number) {
    super('MERGE_CONFLICT', `Pull request #${prId} has merge conflicts that must be resolved before completion.`, { prId });
    this.name = 'MergeConflictError';
  }
}

export class PolicyPendingError extends DomainError {
  constructor(prId: number, pendingPolicies: string[]) {
    super('POLICY_PENDING', `Pull request #${prId} has unresolved policies: ${pendingPolicies.join(', ')}.`, {
      prId,
      pendingPolicies,
    });
    this.name = 'PolicyPendingError';
  }
}

export class ConfirmationMismatchError extends DomainError {
  constructor(expected: string, actual: string) {
    super('CONFIRMATION_MISMATCH', `Confirmation token did not match. Expected "${expected}", got "${actual}".`, {
      expected,
      actual,
    });
    this.name = 'ConfirmationMismatchError';
  }
}
