# Live retrieval evaluation plan (Phase 3)

Prerequisites: all `reviewStatus: "approved"` on `local-dataset.local.json`, local Postgres running, `EMBEDDING_RETRIEVAL_PROVIDER=openai`, note embeddings present (`text-embedding-3-small`, 768d).

## Procedure

1. Load validated `local-dataset.local.json` (`validateRetrievalEvaluationDataset` against live note eligibility).
2. For each **approved** case, call `embedTextForRetrieval({ text: query, taskType: "query" })` **once** and cache the vector in memory for the run.
3. For each cached query embedding, run read-only `searchNotesBySimilarity(ownerUserId, embedding, 24, { noteIds: restrictedCorpusIds, restrictToNoteIds: true, retrievalProvider: "openai" })` — exclusions **before** Top-K (restricted eval only).
4. Build `ScoredCandidate[]` from SQL rows (`id`, `similarity`).
5. Pass candidates through `runNoteSemanticPipeline` for each threshold in `LIVE_THRESHOLD_SWEEP`.
6. Compute metrics via `computeRetrievalMetrics` at evaluation K (default 5): Precision@K, `precisionAmongReturned`, Recall@K, F1, Candidate Recall@K, MRR.
7. Aggregate per threshold (`aggregateLiveThresholdRows`): means omit null metrics; `emptyResultRate`; `falsePositiveRateZeroRelevant` (any return on zero-relevant queries).
8. Default CLI: `npm run eval:retrieval:dry-run` (no API). Live requires `--mode live --allow-embedding-api` and `EVAL_AUTHORIZE_EMBEDDING_API=yes`. Budget: `EVAL_MAX_EMBEDDING_CALLS` (default 16).
8. Do **not** use embedding similarity to define labels — labels are frozen from manual review.

## Thresholds

`LIVE_THRESHOLD_SWEEP`: **0.60, 0.50, 0.45, 0.40, 0.30** (production default remains 0.60).

## API estimate (14 approved queries, local dataset)

| Item | Count |
|------|------:|
| Query embeddings (`text-embedding-3-small`) | 14 |
| Embedding API requests total | **14** (one per query, reused across thresholds) |
| DB vector searches | **14** read-only SQL calls (scores reused per threshold in memory) |

Token estimate: ~14 queries × ~12–20 tokens ≈ **200–280 input tokens** (~$0.00001 at list rates for `text-embedding-3-small`; verify current OpenAI pricing before live run).

## Outputs

- Per query × threshold: `formatThresholdTable` extended with `precisionAmongReturned`
- Summary JSON under `reports/` (gitignored) when implemented
- OpenMAIC regression case compared against measured similarity ~0.451 at rank 1