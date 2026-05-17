/**
 * @deprecated The orchestrator now constructs its own prompt inline so it can
 * inject full file contents fetched via IPullRequestProvider.getFileContent.
 * This standalone helper is retained only because legacy callers may exist;
 * new code should not import it.
 */
import { FileDiff } from '../domain/types';

export function prepareDiffForAI(diffs: FileDiff[], maxFiles?: number): string {
  const filtered = diffs.filter((d) => !d.isDisregarded);
  const relevant = maxFiles && maxFiles > 0 ? filtered.slice(0, maxFiles) : filtered;
  return relevant.map((d) => `File: ${d.filePath}\n${JSON.stringify(d.patch)}`).join('\n\n');
}
