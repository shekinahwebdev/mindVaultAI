import type { NoteEligibilityRecord } from "./validate-dataset";

/**
 * Builds the note id list used for live restricted evaluation retrieval.
 * Exclusions are applied here so downstream vector search never ranks sensitive notes.
 */
export function buildRestrictedCorpusNoteIds(
  eligibleNotes: NoteEligibilityRecord[],
  excludedSensitiveNoteIds: readonly string[] | undefined,
  ownerUserId: string,
): string[] {
  const excluded = new Set(excludedSensitiveNoteIds ?? []);
  return eligibleNotes
    .filter((n) => n.userId === ownerUserId && !n.archived && !excluded.has(n.id))
    .map((n) => n.id)
    .sort((a, b) => a.localeCompare(b));
}

export function assertRestrictedCorpusPolicy(
  corpusPolicy: string | undefined,
): asserts corpusPolicy is "restricted_non_sensitive" | undefined {
  if (corpusPolicy !== undefined && corpusPolicy !== "restricted_non_sensitive") {
    throw new Error(`Unsupported corpusPolicy: ${corpusPolicy}`);
  }
}