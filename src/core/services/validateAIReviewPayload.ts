import { AIReview, SuggestedFix } from '../domain/types';

/**
 * Pure validator/normaliser for the JSON payload returned by any AI provider.
 * Every adapter calls this exactly once on the raw parsed JSON before returning
 * an AIReview to the use case. Tolerates the AI omitting optional fields but
 * rejects shape violations.
 *
 * Throws a plain Error so adapters can wrap it in a NetworkError if they wish.
 */
export function validateAIReviewPayload(raw: unknown, reviewIdFactory: () => string = randomId): Omit<AIReview, 'provider' | 'model' | 'tier' | 'routingReason' | 'promptTokens' | 'completionTokens' | 'batchSummaries'> {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('AI payload is not an object.');
  }
  const obj = raw as Record<string, unknown>;

  const status: 'approved' | 'rejected' = obj.status === 'approved' ? 'approved' : 'rejected';
  const comments = typeof obj.comments === 'string' ? obj.comments : '';

  const rawFixes = Array.isArray(obj.suggestedFixes) ? obj.suggestedFixes : [];
  const suggestedFixes: SuggestedFix[] = rawFixes
    .map((f, idx) => normaliseFix(f, idx))
    .filter((f): f is SuggestedFix => f !== null);

  return {
    id: reviewIdFactory(),
    status,
    comments,
    suggestedFixes,
  };
}

function normaliseFix(raw: unknown, index: number): SuggestedFix | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const f = raw as Record<string, unknown>;

  const filePath = typeof f.filePath === 'string' ? f.filePath : null;
  const searchBlock = typeof f.searchBlock === 'string' ? f.searchBlock : null;
  const replaceBlock = typeof f.replaceBlock === 'string' ? f.replaceBlock : null;
  const commitMessage = typeof f.commitMessage === 'string' ? f.commitMessage : null;

  if (!filePath || searchBlock === null || replaceBlock === null || !commitMessage) {
    return null;
  }

  const severity = (['critical', 'high', 'medium', 'low'] as const).includes(f.severity as any)
    ? (f.severity as SuggestedFix['severity'])
    : undefined;

  return {
    id: typeof f.id === 'string' ? f.id : `fix-${index}-${randomId()}`,
    filePath,
    searchBlock,
    replaceBlock,
    commitMessage,
    severity,
    rationale: typeof f.rationale === 'string' ? f.rationale : undefined,
    status: 'PENDING',
  };
}

function randomId(): string {
  // Avoid Math.random in production paths; allow injection for tests.
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return Math.random().toString(36).slice(2, 12);
}
