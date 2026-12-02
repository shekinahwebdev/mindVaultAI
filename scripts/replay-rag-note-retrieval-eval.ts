/**
 * Offline RAG note-only retrieval evaluation from a controlled-live report (no API, no DB).
 *
 * Usage:
 *   npx tsx scripts/replay-rag-note-retrieval-eval.ts
 *   npx tsx scripts/replay-rag-note-retrieval-eval.ts --report path/to/report.json
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";

import type { RetrievalEvaluationDataset } from "../src/lib/search/retrieval-evaluation/dataset-types";
import type { ControlledLiveReport } from "../src/lib/search/retrieval-evaluation/controlled-live-report";
import {
  formatRagNoteRetrievalEvalTable,
  RAG_NOTE_RETRIEVAL_EVAL_SCOPE,
  runRagNoteRetrievalOfflineEvaluation,
} from "../src/lib/rag/rag-note-retrieval-eval";

const DEFAULT_REPORT = path.join(
  import.meta.dirname,
  "../reports/retrieval-eval/controlled-live-2026-12-02T17-13-46-902Z.json",
);
const DEFAULT_DATASET = path.join(
  import.meta.dirname,
  "../src/lib/search/retrieval-evaluation/local-dataset.local.json",
);

function parseReportPath(argv: string[]): string {
  const idx = argv.indexOf("--report");
  if (idx >= 0 && argv[idx + 1]) return path.resolve(argv[idx + 1]!);
  return DEFAULT_REPORT;
}

function main() {
  const reportPath = parseReportPath(process.argv.slice(2));
  const report = JSON.parse(readFileSync(reportPath, "utf8")) as ControlledLiveReport & {
    perQueryMeasuredCandidates: Array<{ caseId: string; candidates: Array<{ id: string; similarity: number }> }>;
  };

  if (!report.perQueryMeasuredCandidates?.length) {
    throw new Error("report_missing_perQueryMeasuredCandidates");
  }

  const dataset = JSON.parse(readFileSync(DEFAULT_DATASET, "utf8")) as RetrievalEvaluationDataset;

  const evalReport = runRagNoteRetrievalOfflineEvaluation({
    dataset,
    measuredPools: report.perQueryMeasuredCandidates.map((row) => ({
      caseId: row.caseId,
      candidates: row.candidates,
    })),
    reportSource: reportPath,
  });

  console.log("=== RAG note-only retrieval evaluation (offline) ===");
  console.log(JSON.stringify(RAG_NOTE_RETRIEVAL_EVAL_SCOPE, null, 2));
  console.log("");
  console.log(formatRagNoteRetrievalEvalTable(evalReport.aggregateByThreshold));
  console.log("");
  console.log("=== Score notes ===");
  for (const note of evalReport.scoreNotes) {
    console.log(`- ${note}`);
  }
  console.log("");
  console.log(
    `=== Retrieval-stage abstention failures (labeled relevant, zero evidence) @0.60: ${
      evalReport.retrievalAbstentionFailures.filter((f) => f.threshold === 0.6).length
    } ===`,
  );
  for (const failure of evalReport.retrievalAbstentionFailures.filter((f) => f.threshold === 0.6)) {
    console.log(
      `  ${failure.queryId} (${failure.category}) relevant=${failure.relevantNoteIds.join(",")}`,
    );
  }

  const outDir = path.join(import.meta.dirname, "../reports/retrieval-eval");
  mkdirSync(outDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outPath = path.join(outDir, `rag-note-retrieval-offline-${stamp}.json`);
  writeFileSync(outPath, JSON.stringify(evalReport, null, 2));
  console.log("");
  console.log(`Wrote ${outPath}`);
}

main();