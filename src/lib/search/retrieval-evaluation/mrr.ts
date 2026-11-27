/**
 * Mean Reciprocal Rank for ranked lists with labeled relevant ids.
 * Returns null when there are zero relevant labels (not applicable).
 * Returns 0 when none of the relevant ids appear in the list.
 */
export function reciprocalRank(
  rankedIds: readonly string[],
  relevantIds: Iterable<string>,
): number | null {
  const relevant = new Set(relevantIds);
  if (relevant.size === 0) {
    return null;
  }
  for (let i = 0; i < rankedIds.length; i++) {
    if (relevant.has(rankedIds[i]!)) {
      return 1 / (i + 1);
    }
  }
  return 0;
}