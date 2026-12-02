/**
 * Offline replay of a saved controlled-live JSON report (no DB writes, no embeddings).
 *
 * Usage:
 *   npx tsx scripts/replay-controlled-live-eval.ts
 *   npx tsx scripts/replay-controlled-live-eval.ts --report path/to/report.json
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import type { RetrievalEvaluationDataset } from "../src/lib/search/retrieval-evaluation/dataset-types";
import {
  assessControlledLiveReportCompatibility,
  formatHistoricalReplaySummary,
  replayControlledLiveReport,
  type ControlledLiveReport,
} from "../src/lib/search/retrieval-evaluation/controlled-live-report";
import { formatThresholdTable } from "../src/lib/search/retrieval-evaluation/run-threshold-comparison";
import { buildRestrictedCorpusNoteIds } from "../src/lib/search/retrieval-evaluation/restricted-corpus";

const DEFAULT_REPORT = path.join(
  import.meta.dirname,
  "../reports/retrieval-eval/controlled-live-2026-11-27T17-56-44-171Z.json",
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

async function main() {
  const reportPath = parseReportPath(process.argv.slice(2));
  const report = JSON.parse(readFileSync(reportPath, "utf8")) as ControlledLiveReport;

  let dataset: RetrievalEvaluationDataset | undefined;
  let currentRestricted: string[] | undefined;
  try {
    dataset = JSON.parse(readFileSync(DEFAULT_DATASET, "utf8")) as RetrievalEvaluationDataset;
    const { prisma } = await import("../src/lib/db");
    const notes = await prisma.note.findMany({
      where: { userId: dataset.ownerUserId },
      select: { id: true, userId: true, archivedAt: true },
    });
    const eligible = notes.map((n) => ({
      id: n.id,
      userId: n.userId,
      archived: n.archivedAt != null,
    }));
    currentRestricted = buildRestrictedCorpusNoteIds(
      eligible,
      dataset.excludedSensitiveNoteIds,
      dataset.ownerUserId,
    );
    await prisma.$disconnect();
  } catch {
    // dataset/db optional for pure JSON replay
  }

  const compatibility = assessControlledLiveReportCompatibility({
    report,
    reportPath,
    dataset,
    currentRestrictedCorpusNoteIds: currentRestricted,
  });

  const replay = replayControlledLiveReport(report, reportPath);
  console.log(formatHistoricalReplaySummary(replay));
  console.log("\n=== Compatibility ===");
  console.log(JSON.stringify(compatibility, null, 2));

  if (report.perQueryThresholdRows?.length) {
    console.log("\n=== Per-query threshold sample (first query, all thresholds) ===");
    const firstId = report.perQueryThresholdRows[0]!.queryId;
    const sample = report.perQueryThresholdRows.filter((r) => r.queryId === firstId);
    console.log(
      formatThresholdTable(
        sample.map((r) => ({
          queryId: r.queryId,
          threshold: r.threshold,
          metrics: r.metrics,
        })),
      ),
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});