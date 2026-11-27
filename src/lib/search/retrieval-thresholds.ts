/**
 * Similarity thresholds for vault semantic search vs RAG evidence selection.
 * Defaults preserve pre–Phase 4 behavior (0.6) when env vars are unset.
 */

export const RAG_MIN_SIMILARITY_DEFAULT = 0.6;
export const VAULT_SEARCH_MIN_SIMILARITY_DEFAULT = 0.6;

export const SIMILARITY_THRESHOLD_MIN = 0;
export const SIMILARITY_THRESHOLD_MAX = 1;

/** @deprecated Prefer {@link getRagMinSimilarity} at runtime; kept for tests and docs. */
export const RAG_MIN_SIMILARITY = RAG_MIN_SIMILARITY_DEFAULT;

function parseSimilarityThreshold(
  envValue: string | undefined,
  fallback: number,
  envName: string,
): number {
  if (envValue === undefined || envValue.trim() === "") {
    return fallback;
  }
  const parsed = Number.parseFloat(envValue.trim());
  if (
    !Number.isFinite(parsed) ||
    parsed < SIMILARITY_THRESHOLD_MIN ||
    parsed > SIMILARITY_THRESHOLD_MAX
  ) {
    if (process.env.NODE_ENV !== "production") {
      console.warn(
        `[retrieval-thresholds] Invalid ${envName}="${envValue}"; using default ${fallback}.`,
      );
    }
    return fallback;
  }
  return parsed;
}

/** RAG chat + PDF unified search chunks + legacy note semantic API floor. */
export function getRagMinSimilarity(): number {
  return parseSimilarityThreshold(
    process.env.RAG_MIN_SIMILARITY,
    RAG_MIN_SIMILARITY_DEFAULT,
    "RAG_MIN_SIMILARITY",
  );
}

/**
 * Unified vault semantic search (notes only). Experimental local values (e.g. 0.45)
 * apply only when `VAULT_SEARCH_MIN_SIMILARITY` is set — not to RAG, PDFs, or agent tools.
 */
export function getVaultSearchMinSimilarity(): number {
  return parseSimilarityThreshold(
    process.env.VAULT_SEARCH_MIN_SIMILARITY,
    VAULT_SEARCH_MIN_SIMILARITY_DEFAULT,
    "VAULT_SEARCH_MIN_SIMILARITY",
  );
}