import type { RetrievalEvaluationCase, RetrievalEvaluationDataset } from "@/lib/search/retrieval-evaluation/dataset-types";
import {
  aggregateLiveThresholdRows,
  buildLivePerQueryThresholdRow,
  type LiveAggregateThresholdSummary,
  type LivePerQueryThresholdRow,
} from "@/lib/search/retrieval-evaluation/live-aggregate-metrics";
import { computeRetrievalMetrics } from "@/lib/search/retrieval-evaluation/metrics";
import type { ScoredCandidate } from "@/lib/search/retrieval-evaluation/pipeline";
import { LIVE_THRESHOLD_SWEEP } from "@/lib/search/retrieval-evaluation/fixtures";

import { RAG_NOTE_TOP_K } from "./select-evidence";
import { runRagNoteOnlyRetrievalStage } from "./rag-note-retrieval-pipeline";

export const RAG_NOTE_RETRIEVAL_EVAL_SCOPE = {
  mode: "note_only_single_turn" as const,
  noteTopK: RAG_NOTE_TOP_K,
  excludes: [
    "pdf_chunk_retrieval",
    "buildRetrievalQuery_conversation_history",
    "generation_quality",
    "citation_to_claim_correctness",
  ],
};

export type RagNoteMeasuredPool = {
  caseId: string;
  candidates: ScoredCandidate[];
};

export type RagNoteRetrievalEvalReport = {
  scope: typeof RAG_NOTE_RETRIEVAL_EVAL_SCOPE;
  reportSource?: string;
  evalK: number;
  thresholds: readonly number[];
  perQueryThresholdRows: LivePerQueryThresholdRow[];
  aggregateByThreshold: LiveAggregateThresholdSummary[];
  /** Labeled-relevant queries with retrieval-stage abstention per threshold. */
  retrievalAbstentionFailures: Array<{
    queryId: string;
    category: string;
    threshold: number;
    relevantNoteIds: string[];
    candidateRankedIds: string[];
    highestCandidateSimilarity: number | null;
  }>;
  /** Clarifications for score vs threshold (e.g. LangGraph). */
  scoreNotes: string[];
};

const LANGGRAPH_SCORE_CLARIFICATION = [
  "LangGraph/OpenMAIC query measured similarity for the relevant note is ~0.5776, which is below 0.60.",
  "It does not pass a 0.60 RAG floor; any prior claim that ~0.58 passed 0.60 was incorrect.",
  "At 0.50+ thresholds the relevant note is included in note-only RAG retrieval (rank 1 in measured pool).",
];

function highestSimilarity(candidates: ScoredCandidate[]): number | null {
  if (candidates.length === 0) return null;
  return Math.max(...candidates.map((c) => c.similarity));
}

export function evaluateRagNoteRetrievalCase(params: {
  testCase: RetrievalEvaluationCase;
  candidates: ScoredCandidate[];
  threshold: number;
  evalK: number;
}): LivePerQueryThresholdRow {
  const stage = runRagNoteOnlyRetrievalStage(params.candidates, params.threshold);
  const metrics = computeRetrievalMetrics({
    finalRankedIds: stage.finalRankedIds,
    candidateRankedIds: stage.candidateRankedIds,
    relevantIds: params.testCase.relevantNoteIds,
    k: params.evalK,
  });

  return buildLivePerQueryThresholdRow({
    queryId: params.testCase.id,
    category: params.testCase.category,
    threshold: params.threshold,
    metrics,
    finalRankedIds: stage.finalRankedIds,
    candidateRankedIds: stage.candidateRankedIds,
    relevantIds: params.testCase.relevantNoteIds,
  });
}

export function runRagNoteRetrievalOfflineEvaluation(params: {
  dataset: RetrievalEvaluationDataset;
  measuredPools: RagNoteMeasuredPool[];
  thresholds?: readonly number[];
  evalK?: number;
  reportSource?: string;
}): RagNoteRetrievalEvalReport {
  const thresholds = params.thresholds ?? LIVE_THRESHOLD_SWEEP;
  const evalK = params.evalK ?? RAG_NOTE_TOP_K;
  const caseById = new Map(params.dataset.cases.map((c) => [c.id, c]));
  const poolsById = new Map(params.measuredPools.map((p) => [p.caseId, p.candidates]));

  const perQueryThresholdRows: LivePerQueryThresholdRow[] = [];
  const retrievalAbstentionFailures: RagNoteRetrievalEvalReport["retrievalAbstentionFailures"] =
    [];

  for (const testCase of params.dataset.cases) {
    if (testCase.reviewStatus !== "approved") continue;
    const candidates = poolsById.get(testCase.id);
    if (!candidates) {
      throw new Error(`missing_measured_pool:${testCase.id}`);
    }

    for (const threshold of thresholds) {
      const row = evaluateRagNoteRetrievalCase({
        testCase,
        candidates,
        threshold,
        evalK,
      });
      perQueryThresholdRows.push(row);

      const labeledRelevant = testCase.relevantNoteIds.length > 0;
      if (labeledRelevant && row.metrics.returnedCount === 0) {
        const stage = runRagNoteOnlyRetrievalStage(candidates, threshold);
        retrievalAbstentionFailures.push({
          queryId: testCase.id,
          category: testCase.category,
          threshold,
          relevantNoteIds: [...testCase.relevantNoteIds],
          candidateRankedIds: stage.candidateRankedIds,
          highestCandidateSimilarity: highestSimilarity(candidates),
        });
      }
    }
  }

  return {
    scope: RAG_NOTE_RETRIEVAL_EVAL_SCOPE,
    reportSource: params.reportSource,
    evalK,
    thresholds,
    perQueryThresholdRows,
    aggregateByThreshold: aggregateLiveThresholdRows(perQueryThresholdRows),
    retrievalAbstentionFailures,
    scoreNotes: LANGGRAPH_SCORE_CLARIFICATION,
  };
}

export function formatRagNoteRetrievalEvalTable(
  aggregates: LiveAggregateThresholdSummary[],
): string {
  const header =
    "threshold\tqueries\tmeanRecall@K\tmeanPReturned\tmeanCandRecall\tabstainLabeledRel\tfpZeroRel\tmeanReturned";
  const lines = aggregates.map((row) => {
    const recall = row.meanRecallAtK === null ? "n/a" : row.meanRecallAtK.toFixed(4);
    const pRet =
      row.meanPrecisionAmongReturned === null
        ? "n/a"
        : row.meanPrecisionAmongReturned.toFixed(4);
    const cRecall =
      row.meanCandidateRecallAtK === null ? "n/a" : row.meanCandidateRecallAtK.toFixed(4);
    const abstain =
      row.emptyResultRateLabeledRelevant === null
        ? "n/a"
        : row.emptyResultRateLabeledRelevant.toFixed(4);
    const fp =
      row.falsePositiveRateZeroRelevant === null
        ? "n/a"
        : row.falsePositiveRateZeroRelevant.toFixed(4);
    return [
      row.threshold.toFixed(2),
      row.queryCount,
      recall,
      pRet,
      cRecall,
      abstain,
      fp,
      row.meanReturnedCount.toFixed(2),
    ].join("\t");
  });
  return [header, ...lines].join("\n");
}