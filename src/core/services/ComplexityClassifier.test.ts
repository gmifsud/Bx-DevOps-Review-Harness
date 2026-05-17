import { describe, test, expect } from 'vitest';
import { classifyComplexity } from './ComplexityClassifier';
import { FileDiff } from '../domain/types';

function makeDiff(filePath: string, added: number, removed: number = 0): FileDiff {
  const lines: string[] = [];
  for (let i = 0; i < added; i++) lines.push('+added line');
  for (let i = 0; i < removed; i++) lines.push('-removed line');
  return {
    filePath,
    changeType: 'edit',
    patch: { hunks: [{ lines }] },
  };
}

describe('ComplexityClassifier', () => {
  test('LOW tier when small change, few files, no sensitivity', () => {
    const diffs = [makeDiff('src/utils/format.ts', 5)];
    const score = classifyComplexity(diffs);
    expect(score.tier).toBe('LOW');
    expect(score.fileCount).toBe(1);
    expect(score.totalLoc).toBe(5);
  });

  test('MEDIUM tier when LOC crosses medium threshold', () => {
    const diffs = [makeDiff('src/app.ts', 60)];
    const score = classifyComplexity(diffs);
    expect(score.tier).toBe('MEDIUM');
  });

  test('HIGH tier when LOC crosses high threshold', () => {
    const diffs = [makeDiff('src/big.ts', 800)];
    const score = classifyComplexity(diffs);
    expect(score.tier).toBe('HIGH');
  });

  test('HIGH tier when file count crosses high threshold', () => {
    const diffs = Array.from({ length: 12 }, (_, i) => makeDiff(`src/f${i}.ts`, 2));
    const score = classifyComplexity(diffs);
    expect(score.tier).toBe('HIGH');
    expect(score.fileCount).toBe(12);
  });

  test('HIGH tier when sensitive path detected, regardless of size', () => {
    const diffs = [makeDiff('db/migrations/001_add_users.sql', 3)];
    const score = classifyComplexity(diffs);
    expect(score.tier).toBe('HIGH');
    expect(score.sensitivityFlags.length).toBe(1);
  });

  test('Disregarded files do not influence the score', () => {
    const diffs: FileDiff[] = [
      { ...makeDiff('src/a.ts', 600), isDisregarded: true },
      makeDiff('src/b.ts', 2),
    ];
    const score = classifyComplexity(diffs);
    expect(score.tier).toBe('LOW');
    expect(score.fileCount).toBe(1);
  });

  test('Generated ratio is computed correctly', () => {
    const diffs = [makeDiff('dist/bundle.min.js', 1000), makeDiff('src/a.ts', 5)];
    const score = classifyComplexity(diffs);
    expect(score.generatedRatio).toBeGreaterThan(0);
    expect(score.generatedRatio).toBeLessThanOrEqual(0.5);
  });

  test('Determinism: same input always yields same output', () => {
    const diffs = [makeDiff('src/a.ts', 10), makeDiff('src/b.ts', 20)];
    const a = classifyComplexity(diffs);
    const b = classifyComplexity(diffs);
    expect(a).toEqual(b);
  });
});
