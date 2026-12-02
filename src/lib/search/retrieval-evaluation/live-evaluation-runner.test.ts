import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { openmaicMeasuredCandidates, openmaicRegressionCase } from "./fixtures";
import {
  aggregateLiveThresholdRows,
  buildLivePerQueryThresholdRow,
  computeHasFalsePositive,
} from "./live-aggregate-metrics";
import {
  buildDryRunReport,
  evaluateMeasuredCandidatesForThresholds,
  runOfflineMeasuredEvaluation,
  prepareLiveEvaluationContext,
} from "./live-evaluation-runner";
import { reciprocalRank } from "./mrr";
import { buildRestrictedCorpusNoteIds } from "./restricted-corpus";
import type { RetrievalEvaluationDataset } from "./dataset-types";
import { LIVE_THRESHOLD_SWEEP } from "./fixtures";

const eligible = [
  { id: "openmaic-note", userId: "user-a", archived: false },
  { id: "note-b", userId: "user-a", archived: false },
  { id: "secret", userId: "user-a", archived: false },
  { id: "archived", userId: "user-a", archived: true },
];

describe("restricted corpus", () => {
  it("excludes sensitive ids before search scope", () => {
    const ids = buildRestrictedCorpusNoteIds(eligible, ["secret"], "user-a");
    assert.deepEqual(ids, ["note-b", "openmaic-note"]);
  });
});

describe("MRR", () => {
  it("returns reciprocal rank for first relevant hit", () => {
    assert.equal(reciprocalRank(["x", "rel", "y"], ["rel"]), 0.5);
    assert.equal(reciprocalRank(["rel"], ["rel"]), 1);
    assert.equal(reciprocalRank([], ["rel"]), 0);
    assert.equal(reciprocalRank(["x"], []), null);
  });
});

describe("live evaluation runner (mocked scores)", () => {
  it("reuses measured scores across thresholds", () => {
    const testCase = {
      id: openmaicRegressionCase.id,
      query: "Two-stage pipeline / OpenMAIC",
      category: "technical_mixed" as const,
      relevantNoteIds: openmaicRegressionCase.relevantIds,
      relevanceJustification: "synthetic",
      reviewStatus: "approved" as const,
    };
    const rows = evaluateMeasuredCandidatesForThresholds({
      testCase,
      candidates: openmaicMeasuredCandidates,
      thresholds: LIVE_THRESHOLD_SWEEP,
      evalK: 5,
    });
    assert.equal(rows.length, LIVE_THRESHOLD_SWEEP.length);
    const at60 = rows.find((r) => r.threshold === 0.6)!;
    const at40 = rows.find((r) => r.threshold === 0.4)!;
    assert.equal(at60.metrics.returnedCount, 0);
    assert.equal(at40.metrics.returnedCount, 1);
    assert.equal(at40.metrics.candidateRecallAtK, 1);
  });

  it("aggregates empty rate and zero-relevant false positives", () => {
    const row = buildLivePerQueryThresholdRow({
      queryId: "z",
      category: "zero_relevant",
      threshold: 0.6,
      metrics: {
        precisionAtK: 0,
        precisionAmongReturned: null,
        recallAtK: null,
        f1: null,
        candidateRecallAtK: null,
        returnedCount: 2,
        candidateCount: 2,
      },
      finalRankedIds: ["a", "b"],
      candidateRankedIds: ["a", "b"],
      relevantIds: [],
    });
    assert.equal(computeHasFalsePositive({ category: "zero_relevant", returnedCount: 2 }), true);
    const agg = aggregateLiveThresholdRows([row]);
    assert.equal(agg[0]!.falsePositiveRateZeroRelevant, 1);
    assert.equal(agg[0]!.emptyResultRateLabeledRelevant, null);
  });

  it("computes empty result rate for labeled-relevant queries only", () => {
    const emptyLabeled = buildLivePerQueryThresholdRow({
      queryId: "labeled-miss",
      category: "conceptual",
      threshold: 0.6,
      metrics: {
        precisionAtK: 0,
        precisionAmongReturned: null,
        recallAtK: 0,
        f1: 0,
        candidateRecallAtK: 1,
        returnedCount: 0,
        candidateCount: 3,
      },
      finalRankedIds: [],
      candidateRankedIds: ["a", "b", "c"],
      relevantIds: ["a"],
    });
    const hitLabeled = buildLivePerQueryThresholdRow({
      queryId: "labeled-hit",
      category: "exact_entity",
      threshold: 0.6,
      metrics: {
        precisionAtK: 0.2,
        precisionAmongReturned: 1,
        recallAtK: 1,
        f1: 0.33333333333333337,
        candidateRecallAtK: 1,
        returnedCount: 1,
        candidateCount: 3,
      },
      finalRankedIds: ["x"],
      candidateRankedIds: ["x", "y"],
      relevantIds: ["x"],
    });
    const zeroRel = buildLivePerQueryThresholdRow({
      queryId: "zero",
      category: "zero_relevant",
      threshold: 0.6,
      metrics: {
        precisionAtK: 0,
        precisionAmongReturned: null,
        recallAtK: null,
        f1: null,
        candidateRecallAtK: null,
        returnedCount: 0,
        candidateCount: 3,
      },
      finalRankedIds: [],
      candidateRankedIds: ["z"],
      relevantIds: [],
    });
    const agg = aggregateLiveThresholdRows([emptyLabeled, hitLabeled, zeroRel])[0]!;
    assert.equal(agg.emptyResultRate, 2 / 3);
    assert.equal(agg.emptyResultRateLabeledRelevant, 0.5);
  });

  it("dry run reports planned API calls without embedding", () => {
    const dataset: RetrievalEvaluationDataset = {
      version: 1,
      ownerUserId: "user-a",
      corpusPolicy: "restricted_non_sensitive",
      excludedSensitiveNoteIds: ["secret"],
      cases: [
        {
          id: "q1",
          query: "test",
          category: "conceptual",
          relevantNoteIds: ["openmaic-note"],
          relevanceJustification: "x",
          reviewStatus: "pending",
        },
      ],
    };
    const report = buildDryRunReport({
      dataset,
      eligibleNotes: eligible,
      options: {
        mode: "dry-run",
        allowEmbeddingApi: false,
        maxEmbeddingApiCalls: 5,
        evalK: 5,
        onlyApproved: true,
      },
    });
    assert.equal(report.mode, "dry-run");
    assert.equal(report.restrictedCorpusSize, 2);
    assert.equal(report.casesToRun, 0);
    assert.equal(report.plannedEmbeddingApiCalls, 0);
  });

  it("runOfflineMeasuredEvaluation produces aggregate table", () => {
    const dataset: RetrievalEvaluationDataset = {
      version: 1,
      ownerUserId: "user-a",
      cases: [],
    };
    const report = runOfflineMeasuredEvaluation({
      dataset,
      cases: [
        {
          testCase: {
            id: openmaicRegressionCase.id,
            query: "q",
            category: "technical_mixed",
            relevantNoteIds: openmaicRegressionCase.relevantIds,
            relevanceJustification: "",
            reviewStatus: "approved",
          },
          candidates: openmaicMeasuredCandidates,
        },
      ],
      options: { evalK: 5 },
    });
    assert.equal(report.embeddingApiCallsUsed, 0);
    assert.ok(report.aggregateByThreshold.length > 0);
  });

  it("prepareLiveEvaluationContext validates restricted corpus membership", () => {
    const dataset: RetrievalEvaluationDataset = {
      version: 1,
      ownerUserId: "user-a",
      corpusPolicy: "restricted_non_sensitive",
      excludedSensitiveNoteIds: ["secret"],
      cases: [
        {
          id: "bad",
          query: "q",
          category: "exact_entity",
          relevantNoteIds: ["secret"],
          relevanceJustification: "x",
          reviewStatus: "pending",
        },
      ],
    };
    const { validation } = prepareLiveEvaluationContext(dataset, eligible);
    assert.equal(validation.ok, false);
  });
});