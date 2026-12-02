import type { RetrievalMetrics } from "./metrics";
import { reciprocalRank } from "./mrr";

export type LivePerQueryThresholdRow = {
  queryId: string;
  category: string;
  threshold: number;
  metrics: RetrievalMetrics;
  mrr: number | null;
  mrrCandidate: number | null;
  hasFalsePositive: boolean;
};

export type LiveAggregateThresholdSummary = {
  threshold: number;
  queryCount: number;
  meanPrecisionAtK: number | null;
  meanPrecisionAmongReturned: number | null;
  meanRecallAtK: number | null;
  meanF1: number | null;
  meanCandidateRecallAtK: number | null;
  meanMrr: number | null;
  /** Share of all queries with zero results after threshold. */
  emptyResultRate: number;
  /**
   * Share of queries with at least one labeled relevant note that return zero results.
   * Zero-relevant queries are excluded from this denominator.
   */
  emptyResultRateLabeledRelevant: number | null;
  falsePositiveRateZeroRelevant: number | null;
  meanReturnedCount: number;
};

function meanNullable(values: (number | null)[]): number | null {
  const nums = values.filter((v): v is number => v !== null);
  if (nums.length === 0) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

/**
 * Aggregates per-query threshold rows.
 *
 * Conventions:
 * - Metrics that are null for a query (e.g. recall on zero-relevant cases) are omitted from means.
 * - `emptyResultRate` = share of queries with returnedCount === 0 at this threshold.
 * - `emptyResultRateLabeledRelevant` = same, but only queries with category !== zero_relevant.
 * - `falsePositiveRateZeroRelevant` = among category zero_relevant only, share with hasFalsePositive.
 * - MRR null (zero relevant labels) omitted from meanMrr.
 * - Macro means omit null per-query metrics from the average (not treated as zero).
 */
export function aggregateLiveThresholdRows(
  rows: LivePerQueryThresholdRow[],
): LiveAggregateThresholdSummary[] {
  const byThreshold = new Map<number, LivePerQueryThresholdRow[]>();
  for (const row of rows) {
    const list = byThreshold.get(row.threshold) ?? [];
    list.push(row);
    byThreshold.set(row.threshold, list);
  }

  return [...byThreshold.entries()]
    .sort(([a], [b]) => b - a)
    .map(([threshold, group]) => {
      const zeroRelevant = group.filter((r) => r.category === "zero_relevant");
      const labeledRelevant = group.filter((r) => r.category !== "zero_relevant");
      const fpCount = zeroRelevant.filter((r) => r.hasFalsePositive).length;
      const labeledEmpty =
        labeledRelevant.length === 0
          ? null
          : labeledRelevant.filter((r) => r.metrics.returnedCount === 0).length /
            labeledRelevant.length;

      return {
        threshold,
        queryCount: group.length,
        meanPrecisionAtK: meanNullable(group.map((r) => r.metrics.precisionAtK)),
        meanPrecisionAmongReturned: meanNullable(
          group.map((r) => r.metrics.precisionAmongReturned),
        ),
        meanRecallAtK: meanNullable(group.map((r) => r.metrics.recallAtK)),
        meanF1: meanNullable(group.map((r) => r.metrics.f1)),
        meanCandidateRecallAtK: meanNullable(
          group.map((r) => r.metrics.candidateRecallAtK),
        ),
        meanMrr: meanNullable(group.map((r) => r.mrr)),
        emptyResultRate:
          group.filter((r) => r.metrics.returnedCount === 0).length / group.length,
        emptyResultRateLabeledRelevant: labeledEmpty,
        falsePositiveRateZeroRelevant:
          zeroRelevant.length === 0 ? null : fpCount / zeroRelevant.length,
        meanReturnedCount:
          group.reduce((s, r) => s + r.metrics.returnedCount, 0) / group.length,
      };
    });
}

export function computeHasFalsePositive(params: {
  category: string;
  returnedCount: number;
}): boolean {
  return params.category === "zero_relevant" && params.returnedCount > 0;
}

export function buildLivePerQueryThresholdRow(params: {
  queryId: string;
  category: string;
  threshold: number;
  metrics: RetrievalMetrics;
  finalRankedIds: string[];
  candidateRankedIds: string[];
  relevantIds: string[];
}): LivePerQueryThresholdRow {
  const mrr = reciprocalRank(params.finalRankedIds, params.relevantIds);
  const mrrCandidate = reciprocalRank(params.candidateRankedIds, params.relevantIds);
  const hasFalsePositive = computeHasFalsePositive({
    category: params.category,
    returnedCount: params.metrics.returnedCount,
  });

  return {
    queryId: params.queryId,
    category: params.category,
    threshold: params.threshold,
    metrics: params.metrics,
    mrr,
    mrrCandidate,
    hasFalsePositive,
  };
}