import { AIReview } from '../domain/types';
import { TestMessageResult } from '../domain/settings';

export interface IAIService {
  /**
   * Review a single prompt batch. Each adapter MUST populate the provider and
   * model on the returned AIReview, and MUST throw when the answer was cut off
   * or refused rather than return a partial review.
   *
   * @param model Optional model id. If omitted, the adapter uses its default.
   */
  reviewCodeDiff(diffText: string, model?: string): Promise<AIReview>;

  /** Sends one short fixed message, with no project content, to prove the key and model work. */
  sendTestMessage(model: string): Promise<TestMessageResult>;

  listModels(): Promise<string[]>;
}
