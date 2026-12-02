import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import type { RetrievalEvaluationDataset } from "@/lib/search/retrieval-evaluation/dataset-types";
import { openmaicRegressionCase } from "@/lib/search/retrieval-evaluation/fixtures";

import { runRagNoteOnlyRetrievalStage } from "./rag-note-retrieval-pipeline";
import {
  evaluateRagNoteRetrievalCase,
  runRagNoteRetrievalOfflineEvaluation,
} from "./rag-note-retrieval-eval";

const LIVE_REPORT = path.join(
  import.meta.dirname,
  "../../../reports/retrieval-eval/controlled-live-2026-12-02T17-13-46-902Z.json",
);
const LOCAL_DATASET = path.join(import.meta.dirname, "../search/retrieval-evaluation/local-dataset.local.json");

const OPENMAIC_NOTE = "cmvi2nbjx0001k208fune1cmm";
const OPENMAIC_PIPELINE_SIM = 0.451191795629164;
const LANGGRAPH_SIM = 0.5775619081238246;

describe("RAG note-only retrieval pipeline", () => {
  it("OpenMAIC pipeline query abstains at 0.60 and retrieves at 0.45", () => {
    let sim = OPENMAIC_PIPELINE_SIM;
    try {
      const report = JSON.parse(readFileSync(LIVE_REPORT, "utf8")) as {
        perQueryMeasuredCandidates: Array<{
          caseId: string;
          candidates: Array<{ id: string; similarity: number }>;
        }>;
      };
      const pool = report.perQueryMeasuredCandidates.find(
        (p) => p.caseId === "live-openmaic-two-stage-pipeline",
      );
      const hit = pool?.candidates.find((c) => c.id === OPENMAIC_NOTE);
      if (hit) sim = hit.similarity;
    } catch {
      // use default measured sim
    }

    const candidates = openmaicRegressionCase.candidates.map((row) =>
      row.id === "openmaic-note" ? { ...row, id: OPENMAIC_NOTE, similarity: sim } : row,
    );

    const at60 = runRagNoteOnlyRetrievalStage(candidates, 0.6);
    const at45 = runRagNoteOnlyRetrievalStage(candidates, 0.45);

    assert.equal(at60.retrievalAbstained, true);
    assert.equal(at60.finalRankedIds.includes(OPENMAIC_NOTE), false);
    assert.equal(at45.finalRankedIds.includes(OPENMAIC_NOTE), true);
    assert.equal(at45.candidateRankedIds[0], OPENMAIC_NOTE);
  });

  it("LangGraph relevant score is below 0.60 (does not pass RAG floor)", () => {
    let langgraphSim = LANGGRAPH_SIM;
    try {
      const report = JSON.parse(readFileSync(LIVE_REPORT, "utf8")) as {
        perQueryMeasuredCandidates: Array<{
          caseId: string;
          candidates: Array<{ id: string; similarity: number }>;
        }>;
      };
      const pool = report.perQueryMeasuredCandidates.find(
        (p) => p.caseId === "live-openmaic-langgraph",
      );
      const hit = pool?.candidates.find((c) => c.id === OPENMAIC_NOTE);
      if (hit) langgraphSim = hit.similarity;
    } catch {
      // fixture default
    }

    assert.ok(langgraphSim < 0.6, `expected LangGraph sim < 0.6, got ${langgraphSim}`);
    const pool = [{ id: OPENMAIC_NOTE, similarity: langgraphSim }];
    const at60 = runRagNoteOnlyRetrievalStage(pool, 0.6);
    const at50 = runRagNoteOnlyRetrievalStage(pool, 0.5);
    assert.equal(at60.retrievalAbstained, true);
    assert.equal(at50.finalRankedIds.includes(OPENMAIC_NOTE), true);
  });

  it("zero-relevant query returns no evidence above threshold", () => {
    const candidates = [
      { id: "n1", similarity: 0.55 },
      { id: "n2", similarity: 0.52 },
    ];
    const stage = runRagNoteOnlyRetrievalStage(candidates, 0.6);
    assert.equal(stage.finalRankedIds.length, 0);
    const row = evaluateRagNoteRetrievalCase({
      testCase: {
        id: "zero",
        query: "q",
        category: "zero_relevant",
        relevantNoteIds: [],
        relevanceJustification: "",
        reviewStatus: "approved",
      },
      candidates,
      threshold: 0.6,
      evalK: 5,
    });
    assert.equal(row.hasFalsePositive, false);
  });

  it("multi-relevant notes both pass within top 5", () => {
    const candidates = [
      { id: "rel-1", similarity: 0.68 },
      { id: "rel-2", similarity: 0.67 },
      { id: "noise", similarity: 0.62 },
      { id: "noise-2", similarity: 0.4 },
    ];
    const stage = runRagNoteOnlyRetrievalStage(candidates, 0.6);
    assert.deepEqual(stage.finalRankedIds.slice(0, 2), ["rel-1", "rel-2"]);
    const row = evaluateRagNoteRetrievalCase({
      testCase: {
        id: "multi",
        query: "q",
        category: "technical_mixed",
        relevantNoteIds: ["rel-1", "rel-2"],
        relevanceJustification: "",
        reviewStatus: "approved",
      },
      candidates,
      threshold: 0.6,
      evalK: 5,
    });
    assert.equal(row.metrics.recallAtK, 1);
    assert.equal(row.metrics.returnedCount, 3);
  });
});

describe("RAG note retrieval offline report", () => {
  it("runs full 14-case measured report when local dataset exists", () => {
    let dataset: RetrievalEvaluationDataset;
    let report: {
      perQueryMeasuredCandidates: Array<{
        caseId: string;
        candidates: Array<{ id: string; similarity: number }>;
      }>;
    };
    try {
      dataset = JSON.parse(readFileSync(LOCAL_DATASET, "utf8")) as RetrievalEvaluationDataset;
      report = JSON.parse(readFileSync(LIVE_REPORT, "utf8")) as typeof report;
    } catch {
      return;
    }

    const evalReport = runRagNoteRetrievalOfflineEvaluation({
      dataset,
      measuredPools: report.perQueryMeasuredCandidates.map((row) => ({
        caseId: row.caseId,
        candidates: row.candidates,
      })),
    });

    assert.equal(evalReport.perQueryThresholdRows.length, 14 * 5);
    const at60 = evalReport.aggregateByThreshold.find((r) => r.threshold === 0.6);
    assert.ok(at60);
    assert.ok(at60!.emptyResultRateLabeledRelevant !== null);
  });
});