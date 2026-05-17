import { FileDiff, ComplexityScore, ProviderTier } from '../domain/types';

/**
 * Pure deterministic classifier. Given the set of FileDiffs in a PR, computes a
 * tier (LOW / MEDIUM / HIGH) plus a human-readable rationale that the UI can
 * surface so engineers can predict and trust the routing decision.
 *
 * No I/O. No randomness. Idempotent.
 */
export interface ClassifierOptions {
  /** Override paths that should always boost the tier to HIGH. Regexes. */
  sensitivePathPatterns?: RegExp[];
  /** Override paths that should dampen the tier (treated as generated/no-judgment-needed). */
  generatedPathPatterns?: RegExp[];
  /** Override LOC threshold for MEDIUM (default 50). */
  mediumLocThreshold?: number;
  /** Override LOC threshold for HIGH (default 500). */
  highLocThreshold?: number;
  /** Override file-count threshold for MEDIUM (default 2). */
  mediumFileThreshold?: number;
  /** Override file-count threshold for HIGH (default 10). */
  highFileThreshold?: number;
}

const DEFAULT_SENSITIVE_PATTERNS: RegExp[] = [
  /(^|\/)migrations\//i,
  /(^|\/)auth(\b|\/)/i,
  /\.sql$/i,
  /(^|\/)iac\//i,
  /(^|\/)infra\//i,
  /(^|\/)secrets?(\b|\/)/i,
  /(^|\/)\.github\/workflows\//i,
  /(^|\/)azure-pipelines/i,
  /(^|\/)Dockerfile/i,
];

const DEFAULT_GENERATED_PATTERNS: RegExp[] = [
  /(^|\/)dist\//,
  /(^|\/)build\//,
  /\.generated\./,
  /\.min\.(js|css)$/,
  /(^|\/)node_modules\//,
  /-lock\.(json|yaml|yml)$/,
];

export function classifyComplexity(
  diffs: FileDiff[],
  opts: ClassifierOptions = {}
): ComplexityScore {
  const sensitive = opts.sensitivePathPatterns ?? DEFAULT_SENSITIVE_PATTERNS;
  const generated = opts.generatedPathPatterns ?? DEFAULT_GENERATED_PATTERNS;
  const mediumLoc = opts.mediumLocThreshold ?? 50;
  const highLoc = opts.highLocThreshold ?? 500;
  const mediumFiles = opts.mediumFileThreshold ?? 2;
  const highFiles = opts.highFileThreshold ?? 10;

  const relevant = diffs.filter((d) => !d.isDisregarded);
  const fileCount = relevant.length;
  const totalLoc = relevant.reduce((sum, d) => sum + countDiffLoc(d), 0);

  const extensions = new Set(relevant.map((d) => fileExtension(d.filePath)));
  extensions.delete('');
  const languageCount = extensions.size;

  const sensitivityFlags = relevant
    .filter((d) => sensitive.some((re) => re.test(d.filePath)))
    .map((d) => d.filePath);

  const generatedCount = relevant.filter((d) => generated.some((re) => re.test(d.filePath))).length;
  const generatedRatio = fileCount === 0 ? 0 : generatedCount / fileCount;

  // Tier selection — sensitivity short-circuits to HIGH.
  let tier: ProviderTier;
  const reasons: string[] = [];

  if (sensitivityFlags.length > 0) {
    tier = 'HIGH';
    reasons.push(`sensitive paths detected (${sensitivityFlags.length})`);
  } else if (totalLoc >= highLoc || fileCount >= highFiles) {
    tier = 'HIGH';
    reasons.push(`${totalLoc} LOC across ${fileCount} files`);
  } else if (totalLoc >= mediumLoc || fileCount >= mediumFiles) {
    tier = 'MEDIUM';
    reasons.push(`${totalLoc} LOC across ${fileCount} files`);
  } else {
    tier = 'LOW';
    reasons.push(`${totalLoc} LOC across ${fileCount} files`);
  }

  if (languageCount >= 3) reasons.push(`${languageCount} languages touched`);
  if (generatedRatio >= 0.5) reasons.push(`${Math.round(generatedRatio * 100)}% generated files`);

  return {
    tier,
    totalLoc,
    fileCount,
    languageCount,
    sensitivityFlags,
    generatedRatio,
    rationale: reasons.join('; '),
  };
}

function countDiffLoc(diff: FileDiff): number {
  // The diff package's structuredPatch shape uses `hunks: { lines: string[] }[]`.
  // Each line starts with '+', '-', or ' '. We count '+' and '-' lines (excluding
  // headers '+++' / '---').
  const hunks = diff.patch?.hunks;
  if (!Array.isArray(hunks)) return 0;
  let loc = 0;
  for (const hunk of hunks) {
    if (!Array.isArray(hunk.lines)) continue;
    for (const line of hunk.lines) {
      if (typeof line !== 'string') continue;
      if (line.startsWith('+++') || line.startsWith('---')) continue;
      if (line.startsWith('+') || line.startsWith('-')) loc++;
    }
  }
  return loc;
}

function fileExtension(filePath: string): string {
  const idx = filePath.lastIndexOf('.');
  if (idx === -1 || idx === filePath.length - 1) return '';
  return filePath.slice(idx + 1).toLowerCase();
}
