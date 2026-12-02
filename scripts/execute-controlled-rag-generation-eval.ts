/**
 * Authorized controlled RAG generation eval (OpenAI, max 6 calls, no embeddings).
 *
 *   EVAL_AUTHORIZE_GENERATION_API=yes npx tsx scripts/execute-controlled-rag-generation-eval.ts
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import path from "node:path";

import { createOpenAiAnswerAdapter } from "../src/lib/ai/answer-provider/openai-adapter";
import { OPENAI_ANSWER_MODEL } from "../src/lib/ai/answer-provider/config";
import type { RetrievalEvaluationDataset } from "../src/lib/search/retrieval-evaluation/dataset-types";
import {
  EVAL_AUTHORIZE_GENERATION_ENV,
  EVAL_AUTHORIZE_GENERATION_VALUE,
  runControlledRagGenerationEval,
} from "../src/lib/rag/execute-controlled-generation-eval";

const MEASURED_REPORT = path.join(
  import.meta.dirname,
  "../reports/retrieval-eval/controlled-live-2026-12-02T17-13-46-902Z.json",
);
const DATASET = path.join(
  import.meta.dirname,
  "../src/lib/search/retrieval-evaluation/local-dataset.local.json",
);
const SNAPSHOTS = path.join(
  import.meta.dirname,
  "../src/lib/rag/rag-generation-eval-note-snapshots.local.json",
);

async function main() {
  if (process.env[EVAL_AUTHORIZE_GENERATION_ENV] !== EVAL_AUTHORIZE_GENERATION_VALUE) {
    console.error(`Set ${EVAL_AUTHORIZE_GENERATION_ENV}=${EVAL_AUTHORIZE_GENERATION_VALUE}`);
    process.exit(1);
  }

  const measured = JSON.parse(readFileSync(MEASURED_REPORT, "utf8")) as {
    preflight: { restrictedCorpusNoteIds: string[] };
  };
  const dataset = JSON.parse(readFileSync(DATASET, "utf8")) as RetrievalEvaluationDataset;
  const snapshots = JSON.parse(readFileSync(SNAPSHOTS, "utf8")) as { notes: Array<{ id: string }> };

  const adapter = createOpenAiAnswerAdapter({ model: OPENAI_ANSWER_MODEL });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outPath = path.join(
    import.meta.dirname,
    `../reports/retrieval-eval/rag-controlled-generation-${stamp}.json`,
  );

  const report = await runControlledRagGenerationEval({
    provider: "openai",
    model: OPENAI_ANSWER_MODEL,
    restrictedCorpusNoteIds: measured.preflight.restrictedCorpusNoteIds,
    excludedSensitiveNoteIds: dataset.excludedSensitiveNoteIds ?? [],
    snapshotNoteIds: snapshots.notes.map((n) => n.id),
    measuredReportSource: MEASURED_REPORT,
    outputPath: outPath,
    answer: (input) =>
      adapter.generateRagAnswer({
        question: input.question,
        sources: input.sources,
        conversationHistory: input.conversationHistory,
        retrievalDisclaimer: input.retrievalDisclaimer,
      }),
  });

  console.log(JSON.stringify({ ok: true, reportPath: outPath, summary: report.authorization }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});