import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { openmaicRegressionCase } from "./fixtures";
import { evaluateQueryCase } from "./run-threshold-comparison";

const LIVE_REPORT = path.join(
  import.meta.dirname,
  "../../../../reports/retrieval-eval/controlled-live-2026-11-27T17-56-44-171Z.json",
);

/**
 * Offline replay of the controlled live OpenMAIC measurement against separated policies.
 * Full-query replay is not possible from the saved report (no per-note similarity vectors for all queries).
 */
describe("controlled live policy replay (offline)", () => {
  it("replays OpenMAIC live measurement with vault 0.45 vs RAG 0.60", () => {
    let liveSimilarity = 0.451166;
    try {
      const report = JSON.parse(readFileSync(LIVE_REPORT, "utf8")) as {
        perQueryAnalysis: Array<{ queryId: string; relevantScores: Array<{ similarity: number }> }>;
      };
      const openmaic = report.perQueryAnalysis.find(
        (q) => q.queryId === "live-openmaic-two-stage-pipeline",
      );
      if (openmaic?.relevantScores[0]) {
        liveSimilarity = openmaic.relevantScores[0].similarity;
      }
    } catch {
      // report missing in CI — use fixture default
    }

    const measuredCase = {
      ...openmaicRegressionCase,
      candidates: openmaicRegressionCase.candidates.map((row) =>
        row.id === "openmaic-note" ? { ...row, similarity: liveSimilarity } : row,
      ),
    };

    const vault = evaluateQueryCase(measuredCase, { minSimilarity: 0.45, evalK: 5 });
    const rag = evaluateQueryCase(measuredCase, { minSimilarity: 0.6, evalK: 5 });

    assert.equal(vault.finalStageIds.includes("openmaic-note"), true);
    assert.equal(rag.finalStageIds.length, 0);
    assert.equal(vault.candidateStageIds[0], "openmaic-note");
  });
});