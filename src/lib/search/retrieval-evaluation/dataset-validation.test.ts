import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import type { RetrievalEvaluationDataset } from "./dataset-types";
import { validateRetrievalEvaluationDataset } from "./validate-dataset";

const syntheticEligible = [
  { id: "openmaic-note", userId: "user_synthetic_eval", archived: false },
  { id: "note-b", userId: "user_synthetic_eval", archived: false },
  { id: "note-archived", userId: "user_synthetic_eval", archived: true },
  { id: "note-other-user", userId: "other", archived: false },
];

describe("retrieval evaluation dataset validation", () => {
  it("accepts a valid synthetic dataset", () => {
    const dataset: RetrievalEvaluationDataset = {
      version: 1,
      ownerUserId: "user_synthetic_eval",
      excludedSensitiveNoteIds: ["note_credentials_example"],
      cases: [
        {
          id: "q1",
          query: "OpenMAIC pipeline",
          category: "exact_entity",
          relevantNoteIds: ["openmaic-note"],
          relevanceJustification: "Synthetic.",
          reviewStatus: "pending",
        },
        {
          id: "q-zero",
          query: "unrelated topic",
          category: "zero_relevant",
          relevantNoteIds: [],
          relevanceJustification: "None.",
          reviewStatus: "pending",
        },
      ],
    };
    const result = validateRetrievalEvaluationDataset(dataset, {
      eligibleNotes: syntheticEligible,
      ownerUserId: "user_synthetic_eval",
    });
    assert.equal(result.ok, true, result.issues.map((i) => i.message).join("; "));
  });

  it("detects structural issues", () => {
    const dataset: RetrievalEvaluationDataset = {
      version: 1,
      ownerUserId: "user_synthetic_eval",
      cases: [
        {
          id: "dup",
          query: " ",
          category: "conceptual",
          relevantNoteIds: ["openmaic-note", "openmaic-note"],
          relevanceJustification: "x",
          reviewStatus: "pending",
        },
        {
          id: "dup",
          query: "second",
          category: "invalid_cat" as "conceptual",
          relevantNoteIds: ["missing-note"],
          relevanceJustification: "x",
          reviewStatus: "pending",
        },
      ],
    };
    const result = validateRetrievalEvaluationDataset(dataset, {
      eligibleNotes: syntheticEligible,
    });
    assert.equal(result.ok, false);
    const codes = new Set(result.issues.map((i) => i.code));
    assert.ok(codes.has("duplicate_case_id"));
    assert.ok(codes.has("empty_query"));
    assert.ok(codes.has("invalid_category"));
    assert.ok(codes.has("duplicate_relevant_id"));
    assert.ok(codes.has("unknown_note_id"));
  });

  it("flags archived, foreign user, and excluded sensitive notes", () => {
    const dataset: RetrievalEvaluationDataset = {
      version: 1,
      ownerUserId: "user_synthetic_eval",
      excludedSensitiveNoteIds: ["note_credentials_example"],
      cases: [
        {
          id: "bad-refs",
          query: "test",
          category: "conceptual",
          relevantNoteIds: [
            "note-archived",
            "note-other-user",
            "note_credentials_example",
          ],
          relevanceJustification: "x",
          reviewStatus: "approved",
        },
      ],
    };
    const result = validateRetrievalEvaluationDataset(dataset, {
      eligibleNotes: syntheticEligible,
      ownerUserId: "user_synthetic_eval",
    });
    assert.equal(result.ok, false);
    const codes = new Set(result.issues.map((i) => i.code));
    assert.ok(codes.has("archived_note"));
    assert.ok(codes.has("foreign_user_note"));
    assert.ok(codes.has("excluded_sensitive_note"));
  });

  it("validates committed example JSON shape", () => {
    const examplePath = path.join(
      import.meta.dirname,
      "local-dataset.example.json",
    );
    const dataset = JSON.parse(readFileSync(examplePath, "utf8")) as RetrievalEvaluationDataset;
    const result = validateRetrievalEvaluationDataset(dataset, {
      eligibleNotes: [
        { id: "openmaic-note", userId: "user_synthetic_eval", archived: false },
      ],
      ownerUserId: "user_synthetic_eval",
    });
    assert.equal(result.ok, true, result.issues.map((i) => i.message).join("; "));
  });
});