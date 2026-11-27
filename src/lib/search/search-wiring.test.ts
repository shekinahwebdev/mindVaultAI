import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { openmaicRegressionCase } from "@/lib/search/retrieval-evaluation/fixtures";
import { evaluateQueryCase } from "@/lib/search/retrieval-evaluation/run-threshold-comparison";
import { selectMixedEvidence } from "@/lib/rag/select-evidence";
import {
  getRagMinSimilarity,
  getVaultSearchMinSimilarity,
} from "./retrieval-thresholds";

const ROOT = path.join(import.meta.dirname, "../../..");

/**
 * Static + offline mocked policy checks (no HTTP server, no embedding API).
 */
describe("search retrieval policy wiring (mocked)", () => {
  const env = { ...process.env };

  it("vault UI uses unified search client, not legacy semantic client", () => {
    const searchView = readFileSync(
      path.join(ROOT, "src/components/vault/search/SearchView.tsx"),
      "utf8",
    );
    assert.match(searchView, /fetchSearch/);
    assert.doesNotMatch(searchView, /semanticSearchRequest/);
    assert.doesNotMatch(searchView, /\/api\/search\/semantic/);
  });

  it("unified API route delegates to searchForUser without legacy override", () => {
    const route = readFileSync(path.join(ROOT, "src/app/api/search/route.ts"), "utf8");
    assert.match(route, /searchForUser\(session\.userId, query\)/);
    assert.doesNotMatch(route, /noteMinSimilarity/);
  });

  it("legacy semantic API pins notes to RAG threshold", () => {
    const route = readFileSync(path.join(ROOT, "src/app/api/search/semantic/route.ts"), "utf8");
    assert.match(route, /noteMinSimilarity:\s*getRagMinSimilarity\(\)/s);
  });

  it("search-repository applies vault threshold to notes and RAG threshold to PDFs", () => {
    const repo = readFileSync(path.join(ROOT, "src/lib/search/search-repository.ts"), "utf8");
    assert.match(repo, /noteMinSimilarity/);
    assert.match(repo, /getVaultSearchMinSimilarity/);
    assert.match(repo, /documentMinSimilarity = getRagMinSimilarity/);
  });

  it("OpenMAIC 0.451166: vault 0.45 includes; RAG/legacy 0.60 excludes (offline fixture)", () => {
    delete process.env.VAULT_SEARCH_MIN_SIMILARITY;
    delete process.env.RAG_MIN_SIMILARITY;

    process.env.VAULT_SEARCH_MIN_SIMILARITY = "0.45";
    const vaultEval = evaluateQueryCase(openmaicRegressionCase, {
      minSimilarity: getVaultSearchMinSimilarity(),
      evalK: 5,
    });
    assert.equal(vaultEval.finalStageIds[0], "openmaic-note");

    const ragEval = evaluateQueryCase(openmaicRegressionCase, {
      minSimilarity: getRagMinSimilarity(),
      evalK: 5,
    });
    assert.equal(ragEval.finalStageIds.length, 0);

    const ragEvidence = selectMixedEvidence({
      noteMatches: [
        {
          similarity: 0.451166,
          note: {
            id: "openmaic",
            title: "OpenMAIC",
            content: "body",
            type: "NOTE",
            sourceUrl: null,
            categoryId: null,
            category: null,
            createdAt: "",
            updatedAt: "",
            archivedAt: null,
            tags: [],
          },
        },
      ],
      documentMatches: [],
    });
    assert.equal(ragEvidence.length, 0);

    process.env = { ...env };
  });

  it("boundary: 0.449 excluded at vault 0.45", () => {
    process.env.VAULT_SEARCH_MIN_SIMILARITY = "0.45";
    const caseBelow = {
      ...openmaicRegressionCase,
      candidates: openmaicRegressionCase.candidates.map((row) =>
        row.id === "openmaic-note" ? { ...row, similarity: 0.449 } : row,
      ),
    };
    const evalBelow = evaluateQueryCase(caseBelow, {
      minSimilarity: getVaultSearchMinSimilarity(),
      evalK: 5,
    });
    assert.equal(evalBelow.finalStageIds.length, 0);
    process.env = { ...env };
  });
});