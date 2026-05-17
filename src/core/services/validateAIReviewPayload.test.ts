import { describe, test, expect } from 'vitest';
import { validateAIReviewPayload } from './validateAIReviewPayload';

describe('validateAIReviewPayload', () => {
  test('Normalises a complete payload', () => {
    const raw = {
      status: 'rejected',
      comments: 'Two issues found.',
      suggestedFixes: [
        {
          filePath: 'src/a.ts',
          searchBlock: 'const x = 1;',
          replaceBlock: 'const x = 2;',
          commitMessage: 'fix value',
          severity: 'medium',
        },
      ],
    };
    const out = validateAIReviewPayload(raw, () => 'review-1');
    expect(out.id).toBe('review-1');
    expect(out.status).toBe('rejected');
    expect(out.suggestedFixes).toHaveLength(1);
    expect(out.suggestedFixes![0].status).toBe('PENDING');
    expect(out.suggestedFixes![0].severity).toBe('medium');
  });

  test('Filters out malformed fixes without throwing', () => {
    const raw = {
      status: 'approved',
      comments: '',
      suggestedFixes: [
        { filePath: 'a', searchBlock: 's', replaceBlock: 'r', commitMessage: 'c' },
        { filePath: 'b' }, // missing fields
        null,
        'not an object',
      ],
    };
    const out = validateAIReviewPayload(raw);
    expect(out.suggestedFixes).toHaveLength(1);
  });

  test('Approves unknown status as rejected (fail-safe)', () => {
    const out = validateAIReviewPayload({ status: 'maybe', comments: 'idk', suggestedFixes: [] });
    expect(out.status).toBe('rejected');
  });

  test('Rejects non-object payload', () => {
    expect(() => validateAIReviewPayload(null)).toThrow();
    expect(() => validateAIReviewPayload('a string')).toThrow();
  });
});
