import { FileDiff, AIReview, BatchSummary, ProviderId, SuggestedFix } from '../domain/types';
import { IPullRequestProvider } from '../ports/IPullRequestProvider';
import { IAIService } from '../ports/IAIService';
import { classifyComplexity } from '../services/ComplexityClassifier';
import { route, ProviderPolicy, RoutingOverride, DEFAULT_POLICY } from '../services/AIProviderRouter';
import crypto from 'crypto';

export interface ReviewOrchestratorOptions {
  policy?: ProviderPolicy;
  override?: RoutingOverride;
  chunkSize?: number;
}

/**
 * Map-Reduce orchestrator. Classifies the PR once, routes to a single provider
 * for the entire PR (cross-batch coherence > per-batch tier precision), then
 * dispatches batches to that provider sequentially, reducing batch results into
 * a unified AIReview enriched with routing provenance.
 */
export class ReviewOrchestrator {
  constructor(
    private prProvider: IPullRequestProvider,
    private aiServices: Map<ProviderId, IAIService>
  ) {}

  async orchestrateReview(
    repoId: string,
    branchName: string,
    diffs: FileDiff[],
    options: ReviewOrchestratorOptions = {}
  ): Promise<AIReview> {
    const relevantDiffs = diffs.filter((d) => !d.isDisregarded);

    if (relevantDiffs.length === 0) {
      return { id: crypto.randomUUID(), status: 'approved', comments: 'No files to review.' };
    }

    // Classify the PR once, route once.
    const score = classifyComplexity(relevantDiffs);
    const decision = route(score, options.policy ?? DEFAULT_POLICY, options.override);

    const aiService = this.aiServices.get(decision.provider);
    if (!aiService) {
      throw new Error(
        `ReviewOrchestrator: no IAIService registered for provider ${decision.provider}. Available: ${Array.from(this.aiServices.keys()).join(', ')}`
      );
    }

    const chunkSize = options.chunkSize ?? 2;
    const chunks = chunkArray(relevantDiffs, chunkSize);

    let combinedStatus: 'approved' | 'rejected' = 'approved';
    const batchSummaries: BatchSummary[] = [];
    const allFixes: SuggestedFix[] = [];
    let promptTokens = 0;
    let completionTokens = 0;

    // LRU/Memo map for file contents — defensive against future regroupings
    // where the same file might appear in two batches.
    const fileContentCache = new Map<string, string>();

    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      const promptContext = await this.buildBatchPrompt(repoId, branchName, chunk, i, chunks.length, fileContentCache);

      const chunkReview = await aiService.reviewCodeDiff(promptContext, decision.model);

      if (chunkReview.status === 'rejected') combinedStatus = 'rejected';
      promptTokens += chunkReview.promptTokens ?? 0;
      completionTokens += chunkReview.completionTokens ?? 0;

      batchSummaries.push({
        batchIndex: i + 1,
        totalBatches: chunks.length,
        files: chunk.map((d) => d.filePath),
        comments: chunkReview.comments ?? '',
        status: chunkReview.status,
      });

      if (chunkReview.suggestedFixes && chunkReview.suggestedFixes.length > 0) {
        for (const fix of chunkReview.suggestedFixes) {
          allFixes.push({ ...fix, id: fix.id ?? crypto.randomUUID(), status: 'PENDING' });
        }
      }
    }

    return {
      id: crypto.randomUUID(),
      status: combinedStatus,
      comments: batchSummaries.map((b) => `### Batch ${b.batchIndex}/${b.totalBatches}\n${b.comments}`).join('\n\n').trim(),
      suggestedFixes: allFixes,
      provider: decision.provider,
      model: decision.model,
      tier: decision.tier,
      routingReason: decision.routingReason,
      promptTokens: promptTokens || undefined,
      completionTokens: completionTokens || undefined,
      batchSummaries,
    };
  }

  private async buildBatchPrompt(
    repoId: string,
    branchName: string,
    chunk: FileDiff[],
    batchIndex: number,
    totalBatches: number,
    cache: Map<string, string>
  ): Promise<string> {
    let prompt = `Reviewing Batch ${batchIndex + 1} of ${totalBatches} from the Pull Request.\n\n`;
    for (const diff of chunk) {
      let fullFileContent = '';
      if (diff.changeType !== 'delete') {
        try {
          if (cache.has(diff.filePath)) {
            fullFileContent = cache.get(diff.filePath)!;
          } else {
            const env = await this.prProvider.getFileContent(repoId, diff.filePath, branchName);
            fullFileContent = env.content;
            cache.set(diff.filePath, fullFileContent);
          }
        } catch (e) {
          console.error(`Could not fetch full file context for ${diff.filePath}: ${e instanceof Error ? e.message : 'unknown error'}`);
        }
      }
      prompt += `--- BEGIN FILE: ${diff.filePath} ---\n`;
      prompt += `Git Diff:\n${JSON.stringify(diff.patch)}\n\n`;
      if (fullFileContent) prompt += `Full File Content for Context:\n${fullFileContent}\n`;
      prompt += `--- END FILE: ${diff.filePath} ---\n\n`;
    }
    return prompt;
  }
}

function chunkArray<T>(array: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < array.length; i += size) result.push(array.slice(i, i + size));
  return result;
}
