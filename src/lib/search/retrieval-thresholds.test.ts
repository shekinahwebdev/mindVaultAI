import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { openmaicMeasuredCandidates, openmaicRegressionCase } from "@/lib/search/retrieval-evaluation/fixtures";
import { evaluateQueryCase } from "@/lib/search/retrieval-evaluation/run-threshold-comparison";
import { selectMixedEvidence } from "@/lib/rag/select-evidence";
import {
  getRagMinSimilarity,
  getVaultSearchMinSimilarity,
  RAG_MIN_SIMILARITY_DEFAULT,
  VAULT_SEARCH_MIN_SIMILARITY_DEFAULT,
} from "./retrieval-thresholds";

describe("retrieval threshold policy", () => {
  const env = { ...process.env };

  before(() => {
    delete process.env.RAG_MIN_SIMILARITY;
    delete process.env.VAULT_SEARCH_MIN_SIMILARITY;
  });

  after(() => {
    process.env = { ...env };
  });

  it("defaults preserve 0.6 for both policies when env unset", () => {
    assert.equal(getRagMinSimilarity(), RAG_MIN_SIMILARITY_DEFAULT);
    assert.equal(getVaultSearchMinSimilarity(), VAULT_SEARCH_MIN_SIMILARITY_DEFAULT);
    assert.equal(RAG_MIN_SIMILARITY_DEFAULT, 0.6);
  });

  it("vault 0.45 returns OpenMAIC measured fixture; RAG 0.6 excludes it", () => {
    process.env.VAULT_SEARCH_MIN_SIMILARITY = "0.45";
    assert.equal(getVaultSearchMinSimilarity(), 0.45);

    const vaultEval = evaluateQueryCase(openmaicRegressionCase, {
      minSimilarity: getVaultSearchMinSimilarity(),
      evalK: 5,
    });
    assert.equal(vaultEval.finalStageIds[0], "openmaic-note");
    assert.equal(vaultEval.metrics.returnedCount, 1);

    const ragEval = evaluateQueryCase(openmaicRegressionCase, {
      minSimilarity: getRagMinSimilarity(),
      evalK: 5,
    });
    assert.equal(ragEval.finalStageIds.length, 0);

    process.env.VAULT_SEARCH_MIN_SIMILARITY = "0.46";
    const justBelow = evaluateQueryCase(openmaicRegressionCase, {
      minSimilarity: getVaultSearchMinSimilarity(),
      evalK: 5,
    });
    assert.equal(justBelow.finalStageIds.length, 0);
  });

  it("ranking order is unchanged when only threshold differs", () => {
    const ranked = [...openmaicMeasuredCandidates].sort(
      (a, b) => b.similarity - a.similarity || a.id.localeCompare(b.id),
    );
    const at45 = evaluateQueryCase(openmaicRegressionCase, { minSimilarity: 0.45, evalK: 5 });
    const at60 = evaluateQueryCase(openmaicRegressionCase, { minSimilarity: 0.6, evalK: 5 });
    assert.deepEqual(
      at45.candidateStageIds,
      ranked.map((r) => r.id),
    );
    assert.deepEqual(at60.candidateStageIds, at45.candidateStageIds);
  });

  it("RAG selectMixedEvidence uses RAG threshold for notes and PDFs", () => {
    process.env.RAG_MIN_SIMILARITY = "0.6";
    const sources = selectMixedEvidence({
      noteMatches: [
        {
          note: {
            id: "n1",
            title: "t",
            content: "c",
            type: "NOTE",
            sourceUrl: null,
            categoryId: null,
            category: null,
            createdAt: "",
            updatedAt: "",
            archivedAt: null,
            tags: [],
          },
          similarity: 0.451166,
        },
      ],
      documentMatches: [
        {
          documentId: "d1",
          chunkId: "c1",
          documentTitle: "doc",
          content: "chunk",
          pageStart: 1,
          pageEnd: 1,
          chunkIndex: 0,
          similarity: 0.55,
        },
      ],
    });
    assert.equal(sources.length, 0);
  });

  it("invalid env values fall back safely", () => {
    process.env.VAULT_SEARCH_MIN_SIMILARITY = "not-a-number";
    assert.equal(getVaultSearchMinSimilarity(), VAULT_SEARCH_MIN_SIMILARITY_DEFAULT);
    process.env.VAULT_SEARCH_MIN_SIMILARITY = "2";
    assert.equal(getVaultSearchMinSimilarity(), VAULT_SEARCH_MIN_SIMILARITY_DEFAULT);
  });
});