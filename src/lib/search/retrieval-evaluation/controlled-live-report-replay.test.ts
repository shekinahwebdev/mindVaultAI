import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import type { RetrievalEvaluationDataset } from "./dataset-types";
import {
  assessControlledLiveReportCompatibility,
  replayControlledLiveReport,
  type ControlledLiveReport,
} from "./controlled-live-report";
import { LIVE_THRESHOLD_SWEEP } from "./fixtures";

const LIVE_REPORT = path.join(
  import.meta.dirname,
  "../../../../reports/retrieval-eval/controlled-live-2026-11-27T17-56-44-171Z.json",
);
const LOCAL_DATASET = path.join(import.meta.dirname, "local-dataset.local.json");

describe("controlled live report offline replay", () => {
  it("recomputes aggregates from stored per-query threshold rows when report exists", () => {
    let report: ControlledLiveReport;
    try {
      report = JSON.parse(readFileSync(LIVE_REPORT, "utf8")) as ControlledLiveReport;
    } catch {
      return;
    }

    const replay = replayControlledLiveReport(report, LIVE_REPORT);
    assert.equal(replay.kind, "provisional_historical");
    assert.equal(replay.perQueryThresholdRows.length, 14 * LIVE_THRESHOLD_SWEEP.length);
    assert.equal(replay.aggregatesMatchStored, true);
    assert.equal(replay.aggregateByThreshold.length, LIVE_THRESHOLD_SWEEP.length);

    const at45 = replay.aggregateByThresholdRecomputed.find((r) => r.threshold === 0.45);
    assert.ok(at45);
    assert.equal(at45.meanRecallAtK, 1);
    assert.equal(at45.falsePositiveRateZeroRelevant, 0);
    assert.equal(at45.emptyResultRateLabeledRelevant, 0);
  });

  it("flags missing measured candidates as incomplete for pipeline replay", () => {
    let report: ControlledLiveReport;
    try {
      report = JSON.parse(readFileSync(LIVE_REPORT, "utf8")) as ControlledLiveReport;
    } catch {
      return;
    }
    const compatibility = assessControlledLiveReportCompatibility({
      report,
      reportPath: LIVE_REPORT,
    });
    assert.equal(compatibility.hasPerQueryThresholdRows, true);
    assert.equal(compatibility.hasMeasuredCandidates, false);
    assert.equal(compatibility.status, "incomplete_for_pipeline_replay");
    assert.ok(
      compatibility.reasons.some((r) => r.includes("perQueryMeasuredCandidates")),
    );
  });

  it("matches local dataset query ids when both files exist", () => {
    let report: ControlledLiveReport;
    let dataset: RetrievalEvaluationDataset;
    try {
      report = JSON.parse(readFileSync(LIVE_REPORT, "utf8")) as ControlledLiveReport;
      dataset = JSON.parse(readFileSync(LOCAL_DATASET, "utf8")) as RetrievalEvaluationDataset;
    } catch {
      return;
    }

    const histCorpus = report.preflight?.restrictedCorpusNoteIds ?? [];
    const compatibility = assessControlledLiveReportCompatibility({
      report,
      reportPath: LIVE_REPORT,
      dataset,
      currentRestrictedCorpusNoteIds: histCorpus,
    });
    assert.equal(compatibility.queryIdsMatchDataset, true);
    assert.equal(compatibility.corpusIdsMatchCurrent, true);
  });

  it("rejects reports without threshold rows", () => {
    const compatibility = assessControlledLiveReportCompatibility({
      report: { perQueryAnalysis: [] },
      reportPath: "empty.json",
    });
    assert.equal(compatibility.status, "incompatible");
  });
});