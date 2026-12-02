/**
 * Offline replay of controlled live evaluation reports (no embeddings).
 * Reports store per-query threshold metrics, not full candidate similarity vectors.
 */

import type { RetrievalEvaluationDataset } from "./dataset-types";
import { LIVE_THRESHOLD_SWEEP } from "./fixtures";
import {
  aggregateLiveThresholdRows,
  type LiveAggregateThresholdSummary,
  type LivePerQueryThresholdRow,
} from "./live-aggregate-metrics";
import { formatLiveAggregateTable } from "./live-evaluation-runner";

export type ControlledLiveReportPreflight = {
  restrictedCorpusNoteIds?: string[];
  restrictedCorpusSize?: number;
  embeddingModel?: string;
  embeddingDimensions?: number;
  retrievalProvider?: string;
  corpusEmbeddings?: { count?: number; model?: string | null; dimensions?: number | null };
};

export type ControlledLiveReportAnalysis = {
  queryId: string;
  category: string;
  queryText: string;
  relevantCount: number;
  candidateRecall: number | null;
  falsePositivesByThreshold?: Record<string, string[]>;
  relevantScores?: Array<{ noteId: string; similarity: number; rank: number }>;
};

export type ControlledLiveReport = {
  preflight?: ControlledLiveReportPreflight;
  perQueryAnalysis?: ControlledLiveReportAnalysis[];
  aggregateByThreshold?: LiveAggregateThresholdSummary[];
  perQueryThresholdRows?: LivePerQueryThresholdRow[];
  /** Present only if future runners persist full pools (Nov 2026 report does not). */
  perQueryMeasuredCandidates?: Array<{ caseId: string; candidates: Array<{ id: string; similarity: number }> }>;
};

export type ReportReplayCompatibility = {
  status: "compatible_historical" | "incomplete_for_pipeline_replay" | "incompatible";
  reportPath: string;
  reasons: string[];
  queryIdsMatchDataset: boolean | null;
  corpusIdsMatchCurrent: boolean | null;
  hasPerQueryThresholdRows: boolean;
  hasMeasuredCandidates: boolean;
  thresholdsInReport: number[];
  expectedThresholds: readonly number[];
};

export type HistoricalReplayResult = {
  kind: "provisional_historical";
  reportGeneratedAtHint: string | null;
  compatibility: ReportReplayCompatibility;
  perQueryThresholdRows: LivePerQueryThresholdRow[];
  aggregateByThreshold: LiveAggregateThresholdSummary[];
  aggregateByThresholdRecomputed: LiveAggregateThresholdSummary[];
  aggregatesMatchStored: boolean;
};

function uniqueThresholds(rows: LivePerQueryThresholdRow[]): number[] {
  return [...new Set(rows.map((r) => r.threshold))].sort((a, b) => b - a);
}

function aggregatesEqual(
  a: LiveAggregateThresholdSummary[],
  b: LiveAggregateThresholdSummary[],
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const left = a[i]!;
    const right = b[i]!;
    if (left.threshold !== right.threshold) return false;
    if (left.queryCount !== right.queryCount) return false;
    const fields: (keyof LiveAggregateThresholdSummary)[] = [
      "meanPrecisionAtK",
      "meanPrecisionAmongReturned",
      "meanRecallAtK",
      "meanF1",
      "meanCandidateRecallAtK",
      "meanMrr",
      "emptyResultRate",
      "emptyResultRateLabeledRelevant",
      "falsePositiveRateZeroRelevant",
      "meanReturnedCount",
    ];
    for (const field of fields) {
      const lv = left[field];
      const rv = right[field];
      if (lv === undefined) continue;
      if (lv === null && rv === null) continue;
      if (typeof lv === "number" && typeof rv === "number") {
        if (Math.abs(lv - rv) > 1e-9) return false;
      } else {
        return false;
      }
    }
  }
  return true;
}

export function assessControlledLiveReportCompatibility(params: {
  report: ControlledLiveReport;
  reportPath: string;
  dataset?: RetrievalEvaluationDataset;
  currentRestrictedCorpusNoteIds?: string[];
}): ReportReplayCompatibility {
  const reasons: string[] = [];
  const rows = params.report.perQueryThresholdRows ?? [];
  const hasRows = rows.length > 0;
  const hasCandidates = Boolean(params.report.perQueryMeasuredCandidates?.length);
  const thresholdsInReport = hasRows ? uniqueThresholds(rows) : [];

  let queryIdsMatchDataset: boolean | null = null;
  if (params.dataset && params.report.perQueryAnalysis) {
    const reportIds = new Set(params.report.perQueryAnalysis.map((q) => q.queryId));
    const datasetIds = new Set(params.dataset.cases.map((c) => c.id));
    queryIdsMatchDataset =
      reportIds.size === datasetIds.size && [...reportIds].every((id) => datasetIds.has(id));
    if (!queryIdsMatchDataset) {
      reasons.push("Report query ids differ from current local dataset case ids.");
    }
  }

  let corpusIdsMatchCurrent: boolean | null = null;
  const hist = params.report.preflight?.restrictedCorpusNoteIds;
  if (hist && params.currentRestrictedCorpusNoteIds) {
    const h = new Set(hist);
    const c = new Set(params.currentRestrictedCorpusNoteIds);
    corpusIdsMatchCurrent =
      h.size === c.size && [...h].every((id) => c.has(id));
    if (!corpusIdsMatchCurrent) {
      reasons.push("Report restricted corpus note ids differ from current DB-restricted corpus.");
    }
  }

  const expectedMismatch =
    thresholdsInReport.length > 0 &&
    (thresholdsInReport.length !== LIVE_THRESHOLD_SWEEP.length ||
      !LIVE_THRESHOLD_SWEEP.every((t, i) => thresholdsInReport[i] === t));
  if (expectedMismatch) {
    reasons.push("Threshold set in report does not match LIVE_THRESHOLD_SWEEP.");
  }

  if (!hasRows) {
    reasons.push("Missing perQueryThresholdRows — cannot replay metrics.");
  }

  if (!hasCandidates) {
    reasons.push(
      "Missing perQueryMeasuredCandidates — cannot re-run rank/threshold pipeline from raw scores (historical metrics only).",
    );
  }

  let status: ReportReplayCompatibility["status"] = "incompatible";
  if (!hasRows) {
    status = "incompatible";
  } else if (hasCandidates) {
    status = "compatible_historical";
  } else {
    status = "incomplete_for_pipeline_replay";
  }

  if (corpusIdsMatchCurrent === false || queryIdsMatchDataset === false) {
    status = "incompatible";
  }

  return {
    status,
    reportPath: params.reportPath,
    reasons,
    queryIdsMatchDataset,
    corpusIdsMatchCurrent,
    hasPerQueryThresholdRows: hasRows,
    hasMeasuredCandidates: hasCandidates,
    thresholdsInReport,
    expectedThresholds: LIVE_THRESHOLD_SWEEP,
  };
}

export function replayControlledLiveReport(
  report: ControlledLiveReport,
  reportPath: string,
): HistoricalReplayResult {
  const rows = report.perQueryThresholdRows;
  if (!rows?.length) {
    throw new Error("controlled_live_report_missing_perQueryThresholdRows");
  }

  const aggregateByThresholdRecomputed = aggregateLiveThresholdRows(rows);
  const aggregateByThreshold = report.aggregateByThreshold ?? aggregateByThresholdRecomputed;
  const aggregatesMatchStored = report.aggregateByThreshold
    ? aggregatesEqual(aggregateByThreshold, aggregateByThresholdRecomputed)
    : true;

  const generatedHint = reportPath.match(/(\d{4}-\d{2}-\d{2}T[\d-]+Z)/)?.[1] ?? null;

  const compatibility = assessControlledLiveReportCompatibility({
    report,
    reportPath,
  });

  return {
    kind: "provisional_historical",
    reportGeneratedAtHint: generatedHint,
    compatibility,
    perQueryThresholdRows: rows,
    aggregateByThreshold,
    aggregateByThresholdRecomputed,
    aggregatesMatchStored,
  };
}

export function formatHistoricalReplaySummary(result: HistoricalReplayResult): string {
  const lines = [
    `=== Controlled live report replay (${result.kind}) ===`,
    `Report: ${result.compatibility.reportPath}`,
    `Compatibility: ${result.compatibility.status}`,
    `Aggregates match stored: ${result.aggregatesMatchStored}`,
  ];
  if (result.compatibility.reasons.length > 0) {
    lines.push("Notes:");
    for (const reason of result.compatibility.reasons) {
      lines.push(`  - ${reason}`);
    }
  }
  lines.push("");
  lines.push(formatLiveAggregateTable(result.aggregateByThresholdRecomputed));
  return lines.join("\n");
}