export {
  DEFAULT_THRESHOLD_SWEEP,
  LIVE_THRESHOLD_SWEEP,
  evalFixtureCases,
  openmaicRegressionCase,
  type EvalQueryCase,
} from "./fixtures";
export {
  RETRIEVAL_QUERY_CATEGORIES,
  type RetrievalCorpusPolicy,
  type RetrievalEvaluationCase,
  type RetrievalEvaluationDataset,
  type RetrievalQueryCategory,
  type RetrievalReviewStatus,
} from "./dataset-types";
export {
  validateRetrievalEvaluationDataset,
  type DatasetValidationContext,
  type DatasetValidationIssue,
  type DatasetValidationResult,
  type NoteEligibilityRecord,
} from "./validate-dataset";
export {
  candidateRecallAtK,
  computeRetrievalMetrics,
  f1Score,
  precisionAtK,
  precisionAmongReturned,
  recallAtK,
  type RetrievalMetrics,
} from "./metrics";
export {
  applyCandidatePool,
  applySimilarityThreshold,
  dedupeCandidatesKeepBestSimilarity,
  EVAL_CANDIDATE_POOL_K,
  candidateResultIds,
  finalResultIds,
  rankCandidatesBySimilarity,
  runNoteSemanticPipeline,
  type NoteSemanticPipelineResult,
  type ScoredCandidate,
} from "./pipeline";
export {
  compareThresholdsForQuery,
  evaluateQueryCase,
  formatThresholdTable,
  type ThresholdComparisonRow,
} from "./run-threshold-comparison";
export { buildRestrictedCorpusNoteIds, assertRestrictedCorpusPolicy } from "./restricted-corpus";
export {
  assessControlledLiveReportCompatibility,
  formatHistoricalReplaySummary,
  replayControlledLiveReport,
  type ControlledLiveReport,
  type HistoricalReplayResult,
  type ReportReplayCompatibility,
} from "./controlled-live-report";
export {
  getRagMinSimilarity,
  getVaultSearchMinSimilarity,
  RAG_MIN_SIMILARITY,
  RAG_MIN_SIMILARITY_DEFAULT,
  VAULT_SEARCH_MIN_SIMILARITY_DEFAULT,
} from "../retrieval-thresholds";
export { reciprocalRank } from "./mrr";
export {
  aggregateLiveThresholdRows,
  buildLivePerQueryThresholdRow,
  computeHasFalsePositive,
  type LiveAggregateThresholdSummary,
  type LivePerQueryThresholdRow,
} from "./live-aggregate-metrics";
export {
  EVAL_EMBEDDING_AUTH_ENV,
  EVAL_EMBEDDING_AUTH_VALUE,
  buildDryRunReport,
  evaluateMeasuredCandidatesForThresholds,
  formatLiveAggregateTable,
  prepareLiveEvaluationContext,
  runLiveRetrievalEvaluation,
  runOfflineMeasuredEvaluation,
  selectCasesForRun,
  type LiveEvaluationDryRunReport,
  type LiveEvaluationLiveReport,
  type LiveEvaluationMode,
  type LiveEvaluationReport,
  type LiveEvaluationRunOptions,
} from "./live-evaluation-runner";
