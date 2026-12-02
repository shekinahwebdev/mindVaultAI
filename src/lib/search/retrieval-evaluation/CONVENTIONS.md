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
| **returnedCount** | Length of the final ranked list after threshold (≤ candidate pool size). |
| **candidateCount** | Length of the candidate-stage list after pool cap (≤ 24). |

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

## Offline replay of controlled-live reports

Saved JSON under `reports/retrieval-eval/` includes:

- **`perQueryThresholdRows`** — full metrics per query × threshold (sufficient for **provisional historical** macro replay via `replayControlledLiveReport`).
- **`perQueryMeasuredCandidates`** — present only on reports generated after this field was added; required to re-run `runNoteSemanticPipeline` from raw scores without new embeddings.
- Reports without measured candidates must not invent similarities; use stored rows only.

Macro aggregates omit null per-query metrics from means (see `aggregateLiveThresholdRows` in `live-aggregate-metrics.ts`). `emptyResultRateLabeledRelevant` excludes `zero_relevant` queries from its denominator.

## RAG note-only retrieval benchmark (offline)

Script: `scripts/replay-rag-note-retrieval-eval.ts` (implementation: `src/lib/rag/rag-note-retrieval-eval.ts`).

**Scope (explicit limits):**

- **Note-only** — no PDF chunk pool; does not use `selectMixedEvidence` mixed cap or per-document chunk limits.
- **Single-turn** — embeds the dataset query string, not `buildRetrievalQuery` with conversation history.
- **Stages modeled:** rank corpus → **top 5** (`RAG_NOTE_TOP_K`) → threshold filter (same floor as RAG notes in `selectMixedEvidence`).
- **Does not measure:** generation quality, citation-to-claim correctness, conversational retrieval, or shared PDF+RAG production floor changes.

**Retrieval-stage abstention** = zero notes after the floor within top 5 (chat returns `no_relevant_knowledge` without generation). **Generation abstention** (model refuses in prose) is out of scope.

**LangGraph/OpenMAIC measured similarity** for the labeled note is ~**0.5776** — below **0.60**, so it is correctly excluded at the production RAG floor (not ~0.58 “passing” 0.60).

Metrics reuse `computeRetrievalMetrics` at **K = 5** and the same aggregate conventions as vault live eval (`emptyResultRateLabeledRelevant`, `falsePositiveRateZeroRelevant`, etc.).
