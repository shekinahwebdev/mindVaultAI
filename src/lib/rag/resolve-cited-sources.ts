import type { RagSource } from "./types";

export type CitationResolutionResult = {
  /** Subset of retrieved sources the model cited with valid source numbers (deduped, stable order). */
  citedSources: RagSource[];
  /** Valid source numbers cited, in retrieval source order. */
  citedSourceNumbers: number[];
  /** Numbers present in model output that are not valid for this retrieval set. */
  rejectedSourceNumbers: number[];
};

/**
 * Maps structured model citations to retrieved passages.
 * Does not verify that claims in the answer match source content.
 */
export function resolveCitedRagSources(
  sources: RagSource[],
  sourceNumbers: number[],
): CitationResolutionResult {
  const validNumbers = new Set(sources.map((source) => source.sourceNumber));
  const seen = new Set<number>();
  const citedSourceNumbers: number[] = [];
  const rejectedSourceNumbers: number[] = [];

  for (const raw of sourceNumbers) {
    const number = Math.trunc(raw);
    if (!validNumbers.has(number)) {
      rejectedSourceNumbers.push(number);
      continue;
    }
    if (seen.has(number)) {
      continue;
    }
    seen.add(number);
    citedSourceNumbers.push(number);
  }

  const citedSources = sources.filter((source) => citedSourceNumbers.includes(source.sourceNumber));

  return { citedSources, citedSourceNumbers, rejectedSourceNumbers };
}