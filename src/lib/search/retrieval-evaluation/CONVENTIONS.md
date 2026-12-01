# Retrieval evaluation conventions (offline, synthetic)

This module evaluates **note semantic search** using predefined similarity scores. It does not call embedding APIs or prove production retrieval quality.

## Pipeline stages (mirrors unified search notes path)

1. **Rank** all eligible rows by `similarity` descending, tie-break `id` ascending (stable, deterministic).
2. **Candidate pool (Top-K pool)** — keep first `candidatePoolK` unique note ids (default **24**, same as `SEMANTIC_NOTE_POOL` in `search-repository.ts`).
3. **Threshold filter** — drop rows with `similarity < minSimilarity`. Vault unified search notes use **`VAULT_SEARCH_MIN_SIMILARITY`** (default **0.6**). RAG chat, PDF chunks in unified search, and legacy `/api/search/semantic` notes use **`RAG_MIN_SIMILARITY`** (default **0.6**).
4. **Final ranking** — order unchanged from step 2 among survivors; pagination is out of scope.

**Candidate-stage list** = output after step 2. **Final list** = output after step 3.

## Metrics at evaluation K

Let `relevant` = labeled relevant note ids (deduped). Let `topK(ids)` = first `K` ids from a ranked list.

| Metric | Definition |
|--------|------------|
| **Precision@K** | `\|relevant ∩ topK(final)\| / K`. Empty final list ⇒ **0**. Positions beyond list length count as misses (denominator stays K). |
| **Precision (among returned)** | `\|relevant ∩ topK(final)\| / min(K, \|final\|)`. Empty final list ⇒ **null** (not applicable). |
| **Recall@K** | `\|relevant ∩ topK(final)\| / \|relevant\|`. If `\|relevant\| = 0` ⇒ **null** (not applicable). |
| **F1** | `2 × Precision@K × Recall@K / (Precision@K + Recall@K)` when recall is not null; if `P+R = 0` ⇒ **0**. Uses Precision@K, not precision among returned. |
| **Candidate Recall@K** | `\|relevant ∩ topK(candidate)\| / \|relevant\|`. If `\|relevant\| = 0` ⇒ **null**. |

Duplicate ids in input: keep the **highest similarity** per id, then rank.

## Threshold sweeps

Offline runner compares fixed thresholds (e.g. 0.6, 0.5, 0.4, 0.3) on the same synthetic scores.

## Labeled local dataset (Phase 2+)

- Committed example: `local-dataset.example.json` (synthetic ids).
- Real note ids: `local-dataset.local.json` (gitignored).
- Validate with `validateRetrievalEvaluationDataset` before live runs.
- All cases default to `reviewStatus: "pending"` until manually approved.

### Restricted corpus (`corpusPolicy: restricted_non_sensitive`)

Live evaluation **does not** mirror the full production vault:

1. Sensitive note ids are removed from the SQL search scope via `restrictToNoteIds` **before** `LIMIT 24`.
2. Excluded notes cannot appear in candidate or final rankings for this eval.
3. Metrics describe retrieval quality within the **13-note non-sensitive corpus**, not all 18 active notes.

Production `semanticSearchForUser` is unchanged.

## Production note path alignment

Offline stages match `search-repository.ts` → `searchNotesBySimilarity` (LIMIT 24, similarity order) then vault vs RAG threshold filters on note vs document rows (`retrieval-thresholds.ts`). Tie-break: production SQL orders by distance only (ties rare); offline tie-break is **similarity desc, then id asc** for determinism. Live eval should feed SQL top-24 scores into `runNoteSemanticPipeline`.

See `LIVE_EVAL_PLAN.md` for Phase 3 execution (embed once per query, threshold sweep, no automatic runs).
