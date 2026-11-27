export const RETRIEVAL_QUERY_CATEGORIES = [
  "exact_entity",
  "conceptual",
  "natural_language_question",
  "paraphrase",
  "technical_mixed",
  "multi_relevant",
  "zero_relevant",
] as const;

export type RetrievalQueryCategory = (typeof RETRIEVAL_QUERY_CATEGORIES)[number];

export type RetrievalReviewStatus = "pending" | "approved";

/** One labeled query for offline or live retrieval evaluation. */
export type RetrievalEvaluationCase = {
  id: string;
  query: string;
  category: RetrievalQueryCategory;
  relevantNoteIds: string[];
  relevanceJustification: string;
  reviewStatus: RetrievalReviewStatus;
};

/** Restricted local eval: search pool excludes sensitive notes before Top-K. */
export type RetrievalCorpusPolicy = "restricted_non_sensitive";

export type RetrievalEvaluationDataset = {
  version: 1;
  /** MindVault user id that owns the labeled notes (local eval only). */
  ownerUserId: string;
  /**
   * When `restricted_non_sensitive`, live eval ranks only non-excluded notes
   * (exclusions applied in SQL before LIMIT). Does not reflect full production vault.
   */
  corpusPolicy?: RetrievalCorpusPolicy;
  /** Notes withheld from eval queries (credentials, tokens, PII). */
  excludedSensitiveNoteIds?: string[];
  cases: RetrievalEvaluationCase[];
};