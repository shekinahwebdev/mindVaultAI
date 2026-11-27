import {
  RETRIEVAL_QUERY_CATEGORIES,
  type RetrievalEvaluationCase,
  type RetrievalEvaluationDataset,
  type RetrievalReviewStatus,
} from "./dataset-types";

export type NoteEligibilityRecord = {
  id: string;
  userId: string;
  archived: boolean;
};

export type DatasetValidationContext = {
  /** All note ids that may appear in relevantNoteIds (typically active notes for owner). */
  eligibleNotes: NoteEligibilityRecord[];
  ownerUserId?: string;
  /** When set, relevant ids must belong to this restricted search pool. */
  restrictedCorpusNoteIds?: string[];
};

export type DatasetValidationIssue = {
  code:
    | "duplicate_case_id"
    | "empty_query"
    | "invalid_category"
    | "invalid_review_status"
    | "unknown_note_id"
    | "duplicate_relevant_id"
    | "archived_note"
    | "foreign_user_note"
    | "owner_mismatch"
    | "excluded_sensitive_note"
    | "outside_restricted_corpus"
    | "zero_relevant_nonempty";
  caseId?: string;
  message: string;
};

export type DatasetValidationResult = {
  ok: boolean;
  issues: DatasetValidationIssue[];
};

const REVIEW_STATUSES: RetrievalReviewStatus[] = ["pending", "approved"];

function validateCase(
  testCase: RetrievalEvaluationCase,
  ctx: DatasetValidationContext,
  excludedSensitive: Set<string>,
  restrictedCorpus: Set<string> | null,
): DatasetValidationIssue[] {
  const issues: DatasetValidationIssue[] = [];
  const caseId = testCase.id;

  if (!testCase.query.trim()) {
    issues.push({ code: "empty_query", caseId, message: "Query text is empty." });
  }

  if (!RETRIEVAL_QUERY_CATEGORIES.includes(testCase.category)) {
    issues.push({
      code: "invalid_category",
      caseId,
      message: `Unknown category: ${testCase.category}`,
    });
  }

  if (!REVIEW_STATUSES.includes(testCase.reviewStatus)) {
    issues.push({
      code: "invalid_review_status",
      caseId,
      message: `Invalid reviewStatus: ${testCase.reviewStatus}`,
    });
  }

  if (testCase.category === "zero_relevant" && testCase.relevantNoteIds.length > 0) {
    issues.push({
      code: "zero_relevant_nonempty",
      caseId,
      message: "zero_relevant category requires empty relevantNoteIds.",
    });
  }

  const relevantSeen = new Set<string>();
  const byId = new Map(ctx.eligibleNotes.map((n) => [n.id, n]));

  for (const noteId of testCase.relevantNoteIds) {
    if (relevantSeen.has(noteId)) {
      issues.push({
        code: "duplicate_relevant_id",
        caseId,
        message: `Duplicate relevant note id: ${noteId}`,
      });
      continue;
    }
    relevantSeen.add(noteId);

    if (excludedSensitive.has(noteId)) {
      issues.push({
        code: "excluded_sensitive_note",
        caseId,
        message: `Relevant note id is marked sensitive/excluded: ${noteId}`,
      });
      continue;
    }

    const note = byId.get(noteId);
    if (!note) {
      issues.push({
        code: "unknown_note_id",
        caseId,
        message: `Unknown note id: ${noteId}`,
      });
      continue;
    }
    if (note.archived) {
      issues.push({
        code: "archived_note",
        caseId,
        message: `Relevant note is archived: ${noteId}`,
      });
    }
    if (ctx.ownerUserId && note.userId !== ctx.ownerUserId) {
      issues.push({
        code: "foreign_user_note",
        caseId,
        message: `Note belongs to another user: ${noteId}`,
      });
    }
    if (restrictedCorpus && !restrictedCorpus.has(noteId)) {
      issues.push({
        code: "outside_restricted_corpus",
        caseId,
        message: `Note id is outside restricted corpus: ${noteId}`,
      });
    }
  }

  return issues;
}

export function validateRetrievalEvaluationDataset(
  dataset: RetrievalEvaluationDataset,
  ctx: DatasetValidationContext,
): DatasetValidationResult {
  const issues: DatasetValidationIssue[] = [];
  const excludedSensitive = new Set(dataset.excludedSensitiveNoteIds ?? []);
  const restrictedCorpus =
    ctx.restrictedCorpusNoteIds === undefined
      ? null
      : new Set(ctx.restrictedCorpusNoteIds);

  if (ctx.ownerUserId && dataset.ownerUserId !== ctx.ownerUserId) {
    issues.push({
      code: "owner_mismatch",
      message: `Dataset ownerUserId does not match context (${dataset.ownerUserId}).`,
    });
  }

  const caseIds = new Set<string>();
  for (const testCase of dataset.cases) {
    if (caseIds.has(testCase.id)) {
      issues.push({
        code: "duplicate_case_id",
        caseId: testCase.id,
        message: `Duplicate case id: ${testCase.id}`,
      });
    } else {
      caseIds.add(testCase.id);
    }
    issues.push(
      ...validateCase(
        testCase,
        { ...ctx, ownerUserId: dataset.ownerUserId },
        excludedSensitive,
        restrictedCorpus,
      ),
    );
  }

  return { ok: issues.length === 0, issues };
}