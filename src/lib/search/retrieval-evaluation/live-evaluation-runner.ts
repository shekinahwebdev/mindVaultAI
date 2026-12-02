import { getRetrievalProviderSpec } from "@/lib/ai/embedding-providers/config";
import { embedTextForRetrieval } from "@/lib/ai/embed-text";
import { searchNotesBySimilarity } from "@/lib/notes/embedding-repository";

import type { RetrievalEvaluationCase, RetrievalEvaluationDataset } from "./dataset-types";
import { LIVE_THRESHOLD_SWEEP } from "./fixtures";
import {
  aggregateLiveThresholdRows,
  buildLivePerQueryThresholdRow,
  type LiveAggregateThresholdSummary,
  type LivePerQueryThresholdRow,
} from "./live-aggregate-metrics";
import type { ScoredCandidate } from "./pipeline";
import { EVAL_CANDIDATE_POOL_K } from "./pipeline";
import { assertRestrictedCorpusPolicy, buildRestrictedCorpusNoteIds } from "./restricted-corpus";
import { evaluateQueryCase } from "./run-threshold-comparison";
import type { EvalQueryCase } from "./fixtures";
import {
  validateRetrievalEvaluationDataset,
  type NoteEligibilityRecord,
} from "./validate-dataset";

export const EVAL_EMBEDDING_AUTH_ENV = "EVAL_AUTHORIZE_EMBEDDING_API";
export const EVAL_EMBEDDING_AUTH_VALUE = "yes";

export type LiveEvaluationMode = "dry-run" | "live";

export type LiveEvaluationRunOptions = {
  mode: LiveEvaluationMode;
  /** Both this flag and {@link EVAL_EMBEDDING_AUTH_ENV} must allow before paid embed calls. */
  allowEmbeddingApi: boolean;
  maxEmbeddingApiCalls: number;
  evalK: number;
  onlyApproved: boolean;
  thresholds?: readonly number[];
  candidatePoolK?: number;
};

export type LiveEvaluationDependencies = {
  embedQuery?: (query: string) => Promise<number[]>;
  searchSimilar?: (
    userId: string,
    embedding: number[],
    restrictedNoteIds: string[],
  ) => Promise<ScoredCandidate[]>;
};

export type LiveEvaluationPreparedCase = {
  testCase: RetrievalEvaluationCase;
  candidates: ScoredCandidate[];
  embeddingRequested: boolean;
};

export type LiveEvaluationDryRunReport = {
  mode: "dry-run";
  corpusPolicy: string | undefined;
  ownerUserId: string;
  totalActiveNotes: number;
  excludedSensitiveCount: number;
  restrictedCorpusSize: number;
  totalCases: number;
  approvedCases: number;
  pendingCases: number;
  casesToRun: number;
  plannedEmbeddingApiCalls: number;
  maxEmbeddingApiCalls: number;
  thresholds: readonly number[];
  validationOk: boolean;
  validationIssueCount: number;
  restrictedCorpusNoteIds: string[];
};

export type LiveEvaluationLiveReport = {
  mode: "live";
  embeddingApiCallsUsed: number;
  perQueryThresholdRows: LivePerQueryThresholdRow[];
  aggregateByThreshold: LiveAggregateThresholdSummary[];
};

export type LiveEvaluationReport = LiveEvaluationDryRunReport | LiveEvaluationLiveReport;

function toEvalQueryCase(testCase: RetrievalEvaluationCase, candidates: ScoredCandidate[]): EvalQueryCase {
  return {
    id: testCase.id,
    description: testCase.relevanceJustification,
    candidates,
    relevantIds: testCase.relevantNoteIds,
  };
}

export function selectCasesForRun(
  dataset: RetrievalEvaluationDataset,
  onlyApproved: boolean,
): RetrievalEvaluationCase[] {
  return dataset.cases.filter((c) => (onlyApproved ? c.reviewStatus === "approved" : true));
}

export function prepareLiveEvaluationContext(
  dataset: RetrievalEvaluationDataset,
  eligibleNotes: NoteEligibilityRecord[],
): {
  restrictedCorpusNoteIds: string[];
  validation: ReturnType<typeof validateRetrievalEvaluationDataset>;
} {
  assertRestrictedCorpusPolicy(dataset.corpusPolicy);
  const restrictedCorpusNoteIds = buildRestrictedCorpusNoteIds(
    eligibleNotes,
    dataset.excludedSensitiveNoteIds,
    dataset.ownerUserId,
  );
  const validation = validateRetrievalEvaluationDataset(dataset, {
    eligibleNotes,
    ownerUserId: dataset.ownerUserId,
    restrictedCorpusNoteIds,
  });
  return { restrictedCorpusNoteIds, validation };
}

export function buildDryRunReport(params: {
  dataset: RetrievalEvaluationDataset;
  eligibleNotes: NoteEligibilityRecord[];
  options: LiveEvaluationRunOptions;
}): LiveEvaluationDryRunReport {
  const { dataset, eligibleNotes, options } = params;
  const { restrictedCorpusNoteIds, validation } = prepareLiveEvaluationContext(dataset, eligibleNotes);
  const casesToRun = selectCasesForRun(dataset, options.onlyApproved);
  const thresholds = options.thresholds ?? LIVE_THRESHOLD_SWEEP;
  const excluded = dataset.excludedSensitiveNoteIds ?? [];

  return {
    mode: "dry-run",
    corpusPolicy: dataset.corpusPolicy,
    ownerUserId: dataset.ownerUserId,
    totalActiveNotes: eligibleNotes.filter((n) => !n.archived).length,
    excludedSensitiveCount: excluded.length,
    restrictedCorpusSize: restrictedCorpusNoteIds.length,
    totalCases: dataset.cases.length,
    approvedCases: dataset.cases.filter((c) => c.reviewStatus === "approved").length,
    pendingCases: dataset.cases.filter((c) => c.reviewStatus === "pending").length,
    casesToRun: casesToRun.length,
    plannedEmbeddingApiCalls: casesToRun.length,
    maxEmbeddingApiCalls: options.maxEmbeddingApiCalls,
    thresholds,
    validationOk: validation.ok,
    validationIssueCount: validation.issues.length,
    restrictedCorpusNoteIds,
  };
}

function embeddingApiAuthorized(options: LiveEvaluationRunOptions): boolean {
  if (options.mode !== "live") return false;
  if (!options.allowEmbeddingApi) return false;
  return process.env[EVAL_EMBEDDING_AUTH_ENV] === EVAL_EMBEDDING_AUTH_VALUE;
}

export async function defaultSearchRestricted(
  userId: string,
  embedding: number[],
  restrictedNoteIds: string[],
): Promise<ScoredCandidate[]> {
  const retrievalProvider = getRetrievalProviderSpec().provider;
  const rows = await searchNotesBySimilarity(userId, embedding, EVAL_CANDIDATE_POOL_K, {
    noteIds: restrictedNoteIds,
    restrictToNoteIds: true,
    retrievalProvider,
  });
  return rows.map((row) => ({ id: row.id, similarity: row.similarity }));
}

async function defaultEmbedQuery(query: string): Promise<number[]> {
  const result = await embedTextForRetrieval({ text: query, taskType: "query" });
  if (!result.ok) {
    throw new Error(`embedding_failed:${result.reason}`);
  }
  return result.embedding;
}

export function evaluateMeasuredCandidatesForThresholds(params: {
  testCase: RetrievalEvaluationCase;
  candidates: ScoredCandidate[];
  thresholds: readonly number[];
  evalK: number;
  candidatePoolK?: number;
}): LivePerQueryThresholdRow[] {
  const evalCase = toEvalQueryCase(params.testCase, params.candidates);
  return params.thresholds.map((threshold) => {
    const evaluated = evaluateQueryCase(evalCase, {
      minSimilarity: threshold,
      evalK: params.evalK,
      candidatePoolK: params.candidatePoolK,
    });
    return buildLivePerQueryThresholdRow({
      queryId: params.testCase.id,
      category: params.testCase.category,
      threshold,
      metrics: evaluated.metrics,
      finalRankedIds: evaluated.finalStageIds,
      candidateRankedIds: evaluated.candidateStageIds,
      relevantIds: params.testCase.relevantNoteIds,
    });
  });
}

/** Offline replay when similarities are already known (no DB/API). */
export function runOfflineMeasuredEvaluation(params: {
  dataset: RetrievalEvaluationDataset;
  cases: Array<{ testCase: RetrievalEvaluationCase; candidates: ScoredCandidate[] }>;
  options: Pick<LiveEvaluationRunOptions, "evalK" | "thresholds" | "candidatePoolK">;
}): LiveEvaluationLiveReport {
  const thresholds = params.options.thresholds ?? LIVE_THRESHOLD_SWEEP;
  const perQueryThresholdRows: LivePerQueryThresholdRow[] = [];
  for (const row of params.cases) {
    perQueryThresholdRows.push(
      ...evaluateMeasuredCandidatesForThresholds({
        testCase: row.testCase,
        candidates: row.candidates,
        thresholds,
        evalK: params.options.evalK,
        candidatePoolK: params.options.candidatePoolK,
      }),
    );
  }
  return {
    mode: "live",
    embeddingApiCallsUsed: 0,
    perQueryThresholdRows,
    aggregateByThreshold: aggregateLiveThresholdRows(perQueryThresholdRows),
  };
}

export async function runLiveRetrievalEvaluation(params: {
  dataset: RetrievalEvaluationDataset;
  eligibleNotes: NoteEligibilityRecord[];
  options: LiveEvaluationRunOptions;
  deps?: LiveEvaluationDependencies;
}): Promise<LiveEvaluationReport> {
  const { dataset, eligibleNotes, options, deps } = params;
  const { restrictedCorpusNoteIds, validation } = prepareLiveEvaluationContext(dataset, eligibleNotes);

  if (!validation.ok) {
    throw new Error(`dataset_validation_failed:${validation.issues.length}`);
  }

  if (options.mode === "dry-run") {
    return buildDryRunReport({ dataset, eligibleNotes, options });
  }

  if (!embeddingApiAuthorized(options)) {
    throw new Error(
      "embedding_api_not_authorized: set mode=live, allowEmbeddingApi=true, and EVAL_AUTHORIZE_EMBEDDING_API=yes",
    );
  }

  const cases = selectCasesForRun(dataset, options.onlyApproved);
  if (cases.length > options.maxEmbeddingApiCalls) {
    throw new Error(
      `embedding_budget_exceeded: planned=${cases.length} max=${options.maxEmbeddingApiCalls}`,
    );
  }

  const thresholds = options.thresholds ?? LIVE_THRESHOLD_SWEEP;
  const embedQuery = deps?.embedQuery ?? defaultEmbedQuery;
  const searchSimilar = deps?.searchSimilar ?? defaultSearchRestricted;

  const perQueryThresholdRows: LivePerQueryThresholdRow[] = [];
  let embeddingApiCallsUsed = 0;

  for (const testCase of cases) {
    if (embeddingApiCallsUsed >= options.maxEmbeddingApiCalls) {
      throw new Error("embedding_budget_exceeded_mid_run");
    }

    let embedding: number[];
    try {
      embedding = await embedQuery(testCase.query);
      embeddingApiCallsUsed += 1;
    } catch (error) {
      throw new Error(`embedding_failed_for:${testCase.id}:${(error as Error).message}`);
    }

    const candidates = await searchSimilar(dataset.ownerUserId, embedding, restrictedCorpusNoteIds);

    const filteredCandidates = candidates.filter((c) => restrictedCorpusNoteIds.includes(c.id));
    perQueryThresholdRows.push(
      ...evaluateMeasuredCandidatesForThresholds({
        testCase,
        candidates: filteredCandidates,
        thresholds,
        evalK: options.evalK,
        candidatePoolK: options.candidatePoolK,
      }),
    );
  }

  return {
    mode: "live",
    embeddingApiCallsUsed,
    perQueryThresholdRows,
    aggregateByThreshold: aggregateLiveThresholdRows(perQueryThresholdRows),
  };
}

export function formatLiveAggregateTable(summaries: LiveAggregateThresholdSummary[]): string {
  const header =
    "threshold\tqueries\tmeanP@K\tmeanPReturned\tmeanRecall\tmeanF1\tmeanCandRecall\tmeanMRR\temptyRate\temptyLabeledRel\tfpZeroRel\tmeanReturned";
  const lines = summaries.map((s) => {
    const fmt = (v: number | null) => (v === null ? "n/a" : v.toFixed(4));
    return [
      s.threshold.toFixed(2),
      String(s.queryCount),
      fmt(s.meanPrecisionAtK),
      fmt(s.meanPrecisionAmongReturned),
      fmt(s.meanRecallAtK),
      fmt(s.meanF1),
      fmt(s.meanCandidateRecallAtK),
      fmt(s.meanMrr),
      s.emptyResultRate.toFixed(4),
      s.emptyResultRateLabeledRelevant === null
        ? "n/a"
        : s.emptyResultRateLabeledRelevant.toFixed(4),
      s.falsePositiveRateZeroRelevant === null
        ? "n/a"
        : s.falsePositiveRateZeroRelevant.toFixed(4),
      s.meanReturnedCount.toFixed(2),
    ].join("\t");
  });
  return [header, ...lines].join("\n");
}
