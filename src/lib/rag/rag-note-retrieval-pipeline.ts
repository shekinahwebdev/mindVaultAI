import {
  applyCandidatePool,
  rankCandidatesBySimilarity,
  type ScoredCandidate,
} from "@/lib/search/retrieval-evaluation/pipeline";

import { RAG_NOTE_TOP_K } from "./select-evidence";

export type RagNoteRetrievalStageResult = {
  /** Note ids after SQL-style top-K pool (before similarity floor). */
  candidateRankedIds: string[];
  /** Note ids that pass the RAG similarity floor within the top-K pool (note-only path). */
  finalRankedIds: string[];
  /** True when finalRankedIds is empty (retrieval-stage abstention; generation would not run). */
  retrievalAbstained: boolean;
};

/**
 * Offline model of production RAG **note** retrieval before PDF merge:
 * `searchNotesBySimilarity(..., RAG_NOTE_TOP_K)` → threshold filter in `selectMixedEvidence`.
 *
 * Does not include PDF chunks, conversational `buildRetrievalQuery` variants, or mixed cap-8 merge.
 */
export function runRagNoteOnlyRetrievalStage(
  candidates: ScoredCandidate[],
  minSimilarity: number,
  noteTopK: number = RAG_NOTE_TOP_K,
): RagNoteRetrievalStageResult {
  const ranked = rankCandidatesBySimilarity(candidates);
  const pool = applyCandidatePool(ranked, noteTopK);
  const candidateRankedIds = pool.map((row) => row.id);
  const finalRankedIds = pool
    .filter((row) => row.similarity >= minSimilarity)
    .map((row) => row.id);

  return {
    candidateRankedIds,
    finalRankedIds,
    retrievalAbstained: finalRankedIds.length === 0,
  };
}