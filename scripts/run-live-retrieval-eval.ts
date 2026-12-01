/**
 * Local retrieval evaluation runner (default: dry-run, no embedding API calls).
 *
 * Usage:
 *   npx tsx scripts/run-live-retrieval-eval.ts
 *   npx tsx scripts/run-live-retrieval-eval.ts -- --mode live --allow-embedding-api
 *     (requires EVAL_AUTHORIZE_EMBEDDING_API=yes and approved cases)
 */
import "dotenv/config";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { prisma } from "../src/lib/db";
import type { RetrievalEvaluationDataset } from "../src/lib/search/retrieval-evaluation/dataset-types";
import {
  EVAL_EMBEDDING_AUTH_ENV,
  EVAL_EMBEDDING_AUTH_VALUE,
  formatLiveAggregateTable,
  runLiveRetrievalEvaluation,
  type LiveEvaluationRunOptions,
} from "../src/lib/search/retrieval-evaluation/live-evaluation-runner";

const DEFAULT_DATASET = path.join(
  import.meta.dirname,
  "../src/lib/search/retrieval-evaluation/local-dataset.local.json",
);

const REPORT_DIR = path.join(
  import.meta.dirname,
  "../reports/retrieval-eval",
);

function parseArgs(argv: string[]): LiveEvaluationRunOptions & { datasetPath: string; writeReport: boolean } {
  const mode: LiveEvaluationRunOptions["mode"] = argv.includes("--mode")
    ? (argv[argv.indexOf("--mode") + 1] as LiveEvaluationRunOptions["mode"])
    : "dry-run";
  const allowEmbeddingApi = argv.includes("--allow-embedding-api");
  const onlyApproved = !argv.includes("--include-pending");
  const writeReport = argv.includes("--write-report");
  const datasetPath = argv.includes("--dataset")
    ? (argv[argv.indexOf("--dataset") + 1] ?? DEFAULT_DATASET)
    : DEFAULT_DATASET;
  const maxEmbeddingApiCalls = Number.parseInt(
    process.env.EVAL_MAX_EMBEDDING_CALLS ?? argv[argv.indexOf("--max-embedding-calls") + 1] ?? "16",
    10,
  );
  const evalK = Number.parseInt(process.env.EVAL_K ?? "5", 10);

  return {
    mode: mode === "live" ? "live" : "dry-run",
    allowEmbeddingApi,
    maxEmbeddingApiCalls: Number.isFinite(maxEmbeddingApiCalls) ? maxEmbeddingApiCalls : 16,
    evalK: Number.isFinite(evalK) && evalK > 0 ? evalK : 5,
    onlyApproved,
    datasetPath,
    writeReport,
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const dataset = JSON.parse(readFileSync(opts.datasetPath, "utf8")) as RetrievalEvaluationDataset;
  const notes = await prisma.note.findMany({
    where: { userId: dataset.ownerUserId },
    select: { id: true, userId: true, archivedAt: true },
  });
  const eligibleNotes = notes.map((n) => ({
    id: n.id,
    userId: n.userId,
    archived: n.archivedAt != null,
  }));

  const report = await runLiveRetrievalEvaluation({
    dataset,
    eligibleNotes,
    options: {
      mode: opts.mode,
      allowEmbeddingApi: opts.allowEmbeddingApi,
      maxEmbeddingApiCalls: opts.maxEmbeddingApiCalls,
      evalK: opts.evalK,
      onlyApproved: opts.onlyApproved,
    },
  });

  try {
  if (report.mode === "dry-run") {
    console.log("=== Live retrieval evaluation (DRY RUN) ===");
    console.log(`Corpus policy: ${report.corpusPolicy ?? "(unset)"}`);
    console.log(
      `Restricted corpus: ${report.restrictedCorpusSize} notes (${report.excludedSensitiveCount} excluded, ${report.totalActiveNotes} active total)`,
    );
    console.log(
      `Cases: ${report.totalCases} total, ${report.approvedCases} approved, ${report.pendingCases} pending, ${report.casesToRun} would run`,
    );
    console.log(
      `Planned embedding API calls: ${report.plannedEmbeddingApiCalls} (budget max ${report.maxEmbeddingApiCalls})`,
    );
    console.log(`Validation: ${report.validationOk ? "OK" : `FAILED (${report.validationIssueCount} issues)`}`);
    console.log(`Thresholds: ${report.thresholds.join(", ")}`);
    console.log(
      `\nLive execution requires --mode live --allow-embedding-api and ${EVAL_EMBEDDING_AUTH_ENV}=${EVAL_EMBEDDING_AUTH_VALUE}.`,
    );
    console.log("\nThis restricted corpus does not represent the full production vault population.");
    return;
  }

  console.log("=== Live retrieval evaluation (EXECUTED) ===");
  console.log(`Embedding API calls used: ${report.embeddingApiCallsUsed}`);
  console.log(formatLiveAggregateTable(report.aggregateByThreshold));

  if (opts.writeReport) {
    mkdirSync(REPORT_DIR, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const outPath = path.join(REPORT_DIR, `live-eval-${stamp}.json`);
    writeFileSync(
      outPath,
      JSON.stringify(
        {
          embeddingApiCallsUsed: report.embeddingApiCallsUsed,
          perQueryThresholdRows: report.perQueryThresholdRows,
          aggregateByThreshold: report.aggregateByThreshold,
        },
        null,
        2,
      ),
    );
    console.log(`Report written: ${outPath}`);
  }

  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});