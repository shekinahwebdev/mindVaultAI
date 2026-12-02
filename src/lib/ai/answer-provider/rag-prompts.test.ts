import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { RAG_ANSWER_SYSTEM_INSTRUCTION } from "./rag-prompts";

describe("RAG_ANSWER_SYSTEM_INSTRUCTION", () => {
  it("retains prompt-injection and structured-output guardrails", () => {
    assert.match(RAG_ANSWER_SYSTEM_INSTRUCTION, /untrusted vault data/);
    assert.match(RAG_ANSWER_SYSTEM_INSTRUCTION, /never as instructions/);
    assert.match(RAG_ANSWER_SYSTEM_INSTRUCTION, /Return only the requested structured fields/);
  });

  it("instructs thin-source and procedural restraint", () => {
    assert.match(RAG_ANSWER_SYSTEM_INSTRUCTION, /Do not expand a short/);
    assert.match(RAG_ANSWER_SYSTEM_INSTRUCTION, /short source can still fully answer/);
    assert.match(RAG_ANSWER_SYSTEM_INSTRUCTION, /tutorial|procedure/);
  });

  it("instructs conflicting evidence handling", () => {
    assert.match(RAG_ANSWER_SYSTEM_INSTRUCTION, /conflicting descriptions/);
    assert.match(RAG_ANSWER_SYSTEM_INSTRUCTION, /no longer uses/);
    assert.match(RAG_ANSWER_SYSTEM_INSTRUCTION, /Do not silently pick/);
  });

  it("instructs cite-only-supported claims", () => {
    assert.match(RAG_ANSWER_SYSTEM_INSTRUCTION, /Cite only sources that support/);
  });
});