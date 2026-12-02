# Controlled RAG generation evaluation (planned)

## Scope limits

- **Note-only**, **single-turn** retrieval using Dec 2 `perQueryMeasuredCandidates`.
- **No PDF chunks** in this experiment; results do **not** validate PDF retrieval or production shared `RAG_MIN_SIMILARITY` for PDFs.
- **No** conversational `buildRetrievalQuery` variant.
- **Manual** reviewer rubric (`rag-generation-eval-manual-rubric.ts`) — no paid LLM judge.

## Threshold correction (@0.50)

See `rag-generation-eval-threshold-correction.md`. Only **three** labeled queries newly recover @0.50 vs @0.60 — **not** `live-openmaic-two-stage-pipeline` (0.451192).

## Dataset

Seven cases: `rag-generation-eval-cases.ts`  
Note bodies: `rag-generation-eval-note-snapshots.local.json` (gitignored; refresh via `npx tsx scripts/fetch-generation-eval-note-content.ts`).

## Experiment planner

```bash
npm run eval:rag-generation:plan
```

Builds threshold arms @0.60 / 0.50 / 0.45, dedupes identical `buildRagContext` inputs, estimates tokens. **Does not call APIs.**

## Execution (requires owner approval)

Not implemented in this phase. When authorized, use `answerQuestion` + measured retrieval arms only; set an explicit env gate before any generative call.

## Distinction: retrieval vs generation abstention

| Stage | Signal |
|-------|--------|
| Retrieval-stage abstention | `runRagNoteOnlyRetrievalStage` → empty note list → pipeline `no_relevant_knowledge`, **no** `answerQuestion` |
| Generation-stage abstention | Non-empty retrieval but model answer refuses / empty claims — judged via manual rubric only |