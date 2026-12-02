import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { runAskVaultPipeline } from "./ask-vault";
import type { RagSource } from "./types";

const emptyAvailability = { noteSearchUnavailable: false, documentSearchUnavailable: false };

function makeSources(): RagSource[] {
  return [
    {
      kind: "note",
      sourceNumber: 1,
      noteId: "n1",
      title: "One",
      content: "content one",
      categoryName: null,
      type: "NOTE",
      similarity: 0.9,
    },
    {
      kind: "note",
      sourceNumber: 2,
      noteId: "n2",
      title: "Two",
      content: "content two",
      categoryName: null,
      type: "NOTE",
      similarity: 0.85,
    },
  ];
}

describe("askVault citation attachment", () => {
  it("attaches only valid cited sources when model cites a subset", async () => {
    const result = await runAskVaultPipeline(
      { userId: "u", question: "What about JWT?" },
      {
        retrieve: async () => ({
          ok: true,
          sources: makeSources(),
          availability: emptyAvailability,
        }),
        answer: async () => ({
          ok: true,
          answer: { answer: "From source 2.", sourceNumbers: [2, 77] },
          meta: { model: "test", latencyMs: 1 },
        }),
      },
    );
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.sources.length, 1);
    assert.equal(result.sources[0]?.kind === "note" && result.sources[0].noteId, "n2");
  });

  it("does not attach all retrieved sources when citations are empty", async () => {
    const result = await runAskVaultPipeline(
      { userId: "u", question: "What about JWT?" },
      {
        retrieve: async () => ({
          ok: true,
          sources: makeSources(),
          availability: emptyAvailability,
        }),
        answer: async () => ({
          ok: true,
          answer: { answer: "Answer without citations.", sourceNumbers: [] },
          meta: { model: "test", latencyMs: 1 },
        }),
      },
    );
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.outcome, "answered");
    assert.deepEqual(result.sources, []);
  });

  it("no-evidence abstention still skips generation", async () => {
    let answerCalled = false;
    const result = await runAskVaultPipeline(
      { userId: "u", question: "Unknown topic?" },
      {
        retrieve: async () => ({
          ok: true,
          sources: [],
          availability: emptyAvailability,
        }),
        answer: async () => {
          answerCalled = true;
          throw new Error("should not run");
        },
      },
    );
    assert.equal(answerCalled, false);
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.outcome, "no_relevant_knowledge");
  });
});