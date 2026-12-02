import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { resolveCitedRagSources } from "./resolve-cited-sources";
import type { RagSource } from "./types";

const sources: RagSource[] = [
  {
    kind: "note",
    sourceNumber: 1,
    noteId: "n1",
    title: "A",
    content: "a",
    categoryName: null,
    type: "NOTE",
    similarity: 0.9,
  },
  {
    kind: "note",
    sourceNumber: 2,
    noteId: "n2",
    title: "B",
    content: "b",
    categoryName: null,
    type: "NOTE",
    similarity: 0.8,
  },
  {
    kind: "document",
    sourceNumber: 3,
    documentId: "d1",
    chunkId: "c1",
    title: "PDF",
    content: "pdf",
    pageStart: 1,
    pageEnd: 1,
    similarity: 0.75,
  },
];

describe("resolveCitedRagSources", () => {
  it("selects valid source numbers only", () => {
    const result = resolveCitedRagSources(sources, [2]);
    assert.equal(result.citedSources.length, 1);
    assert.equal(result.citedSources[0]?.noteId, "n2");
    assert.deepEqual(result.citedSourceNumbers, [2]);
  });

  it("rejects invalid numbers and dedupes duplicates", () => {
    const result = resolveCitedRagSources(sources, [1, 99, 1, 3, 3]);
    assert.deepEqual(result.citedSourceNumbers, [1, 3]);
    assert.deepEqual(result.rejectedSourceNumbers, [99]);
    assert.equal(result.citedSources.length, 2);
    assert.equal(result.citedSources[1]?.kind, "document");
  });

  it("returns empty cited set when model cites nothing valid", () => {
    const empty = resolveCitedRagSources(sources, []);
    assert.equal(empty.citedSources.length, 0);
    const invalid = resolveCitedRagSources(sources, [8, 9]);
    assert.equal(invalid.citedSources.length, 0);
    assert.deepEqual(invalid.rejectedSourceNumbers, [8, 9]);
  });
});