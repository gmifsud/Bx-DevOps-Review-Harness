import { AIReview } from '../domain/types';

export interface IAIService {
  /**
   * Review a single prompt batch. Each adapter MUST populate the routing
   * provenance fields (provider, model, tier, routingReason) on the returned
   * AIReview so the UI can render the badge without adapter-specific branches.
   *
   * @param model Optional model id. If omitted, the adapter uses its default.
   */
  reviewCodeDiff(diffText: string, model?: string): Promise<AIReview>;
}
