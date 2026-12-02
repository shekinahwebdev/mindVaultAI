/**
 * One-shot controlled live retrieval eval (authorized embedding calls only).
 * Writes gitignored report under reports/retrieval-eval/
 */
import "dotenv/config";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { Prisma } from "../src/generated/prisma/client";
import {
  getEmbeddingRetrievalProvider,
  getRetrievalProviderSpec,
} from "../src/lib/ai/embedding-providers/config";
import { embedTextForRetrieval } from "../src/lib/ai/embed-text";
import { prisma } from "../src/lib/db";
import type { RetrievalEvaluationDataset } from "../src/lib/search/retrieval-evaluation/dataset-types";
import { LIVE_THRESHOLD_SWEEP } from "../src/lib/search/retrieval-evaluation/fixtures";
import { aggregateLiveThresholdRows } from "../src/lib/search/retrieval-evaluation/live-aggregate-metrics";
import {
  defaultSearchRestricted,
  evaluateMeasuredCandidatesForThresholds,
  EVAL_EMBEDDING_AUTH_ENV,
  EVAL_EMBEDDING_AUTH_VALUE,
  formatLiveAggregateTable,
  prepareLiveEvaluationContext,
  selectCasesForRun,
} from "../src/lib/search/retrieval-evaluation/live-evaluation-runner";
import { reciprocalRank } from "../src/lib/search/retrieval-evaluation/mrr";
import { RAG_MIN_SIMILARITY } from "../src/lib/rag/select-evidence";
import type { ScoredCandidate } from "../src/lib/search/retrieval-evaluation/pipeline";
import { applySimilarityThreshold } from "../src/lib/search/retrieval-evaluation/pipeline";

const DATASET_PATH = path.join(
  import.meta.dirname,
  "../src/lib/search/retrieval-evaluation/local-dataset.local.json",
);
const REPORT_DIR = path.join(import.meta.dirname, "../reports/retrieval-eval");

const THRESHOLDS = LIVE_THRESHOLD_SWEEP;
const EVAL_K = Number.parseInt(process.env.EVAL_K ?? "5", 10);
const MAX_CALLS = Number.parseInt(process.env.EVAL_MAX_EMBEDDING_CALLS ?? "14", 10);

type Preflight = Record<string, unknown>;

async function preflight(dataset: RetrievalEvaluationDataset): Promise<Preflight> {
  const { restrictedCorpusNoteIds, validation } = prepareLiveEvaluationContext(
    dataset,
    (
      await prisma.note.findMany({
        where: { userId: dataset.ownerUserId },
        select: { id: true, userId: true, archivedAt: true },
      })
    ).map((n) => ({ id: n.id, userId: n.userId, archived: n.archivedAt != null })),
  );

  const approved = dataset.cases.filter((c) => c.reviewStatus === "approved");
  const retrievalProvider = getEmbeddingRetrievalProvider();
  const spec = getRetrievalProviderSpec();

  const corpusEmbed =
    restrictedCorpusNoteIds.length === 0
      ? [{ cnt: BigInt(0), model: null, dims: null }]
      : await prisma.$queryRaw<{ cnt: bigint; model: string | null; dims: number | null }[]>`
          SELECT COUNT(*)::bigint AS cnt,
                 MAX(ne.openai_model) AS model,
                 MAX(ne.openai_dimensions) AS dims
          FROM note_embeddings ne
          JOIN notes n ON n.id = ne.note_id
          WHERE n.user_id = ${dataset.ownerUserId}
            AND n.archived_at IS NULL
            AND ne.openai_embedding IS NOT NULL
            AND n.id IN (${Prisma.join(restrictedCorpusNoteIds)})
        `;

  return {
    dbConnected: true,
    validationOk: validation.ok,
    validationIssues: validation.issues.length,
    restrictedCorpusSize: restrictedCorpusNoteIds.length,
    restrictedCorpusExpected: 13,
    approvedQueryCount: approved.length,
    approvedExpected: 14,
    pendingCount: dataset.cases.filter((c) => c.reviewStatus === "pending").length,
    retrievalProvider,
    embeddingModel: spec.model,
    embeddingDimensions: spec.dimensions,
    corpusEmbeddings: {
      count: Number(corpusEmbed[0]?.cnt ?? 0),
      model: corpusEmbed[0]?.model,
      dimensions: corpusEmbed[0]?.dims,
    },
    excludedPolicyCount: dataset.excludedSensitiveNoteIds?.length ?? 0,
    restrictedCorpusNoteIds,
    maxEmbeddingCalls: MAX_CALLS,
    authEnv: process.env[EVAL_EMBEDDING_AUTH_ENV],
  };
}

function analyzeQuery(params: {
  queryId: string;
  category: string;
  query: string;
  relevantNoteIds: string[];
  candidates: ScoredCandidate[];
}) {
  const relevant = new Set(params.relevantNoteIds);
  const ranked = [...params.candidates].sort((a, b) => b.similarity - a.similarity || a.id.localeCompare(b.id));
  const highest = ranked[0]?.similarity ?? null;

  let firstRelevantRank: number | null = null;
  let firstRelevantSimilarity: number | null = null;
  const relevantScores: { noteId: string; similarity: number; rank: number }[] = [];

  for (let i = 0; i < ranked.length; i++) {
    const row = ranked[i]!;
    if (relevant.has(row.id)) {
      relevantScores.push({ noteId: row.id, similarity: row.similarity, rank: i + 1 });
      if (firstRelevantRank === null) {
        firstRelevantRank = i + 1;
        firstRelevantSimilarity = row.similarity;
      }
    }
  }

  const thresholdsReturningRelevant: number[] = [];
  const falsePositivesByThreshold: Record<string, string[]> = {};
  for (const t of THRESHOLDS) {
    const final = applySimilarityThreshold(ranked, t).map((r) => r.id);
    const relInFinal = final.filter((id) => relevant.has(id));
    if (relInFinal.length > 0) thresholdsReturningRelevant.push(t);
    falsePositivesByThreshold[t.toFixed(2)] = final.filter((id) => !relevant.has(id));
  }

  const missingRelevant = params.relevantNoteIds.filter(
    (id) => !ranked.some((r) => r.id === id),
  );

  const candidatePoolIds = ranked.map((r) => r.id);
  const falsePositivesUnlabeled = ranked
    .filter((r) => !relevant.has(r.id))
    .map((r, idx) => ({ noteId: r.id, rank: idx + 1, similarity: r.similarity }));

  return {
    queryId: params.queryId,
    category: params.category,
    queryText: params.query,
    relevantCount: params.relevantNoteIds.length,
    highestSimilarity: highest,
    firstRelevantRank,
    firstRelevantSimilarity,
    relevantScores,
    thresholdsReturningRelevant,
    falsePositivesByThreshold,
    falseNegativesNotInPool: missingRelevant,
    unrelatedAboveFirstRelevant: firstRelevantRank
      ? ranked
          .slice(0, firstRelevantRank - 1)
          .filter((r) => !relevant.has(r.id))
          .map((r, idx) => ({ noteId: r.id, similarity: r.similarity, rank: idx + 1 }))
      : [],
    mrr: reciprocalRank(
      applySimilarityThreshold(ranked, RAG_MIN_SIMILARITY).map((r) => r.id),
      params.relevantNoteIds,
    ),
    candidateRecall: reciprocalRank(candidatePoolIds, params.relevantNoteIds),
    topUnlabeledAboveRelevant: falsePositivesUnlabeled.filter(
      (u) => firstRelevantRank !== null && u.rank < firstRelevantRank,
    ),
  };
}

async function main() {
  const dataset = JSON.parse(readFileSync(DATASET_PATH, "utf8")) as RetrievalEvaluationDataset;
  const pf = await preflight(dataset);

  const discrepancies: string[] = [];
  if (pf.restrictedCorpusSize !== 13) {
    discrepancies.push(`restricted corpus ${pf.restrictedCorpusSize} != 13`);
  }
  if (pf.approvedQueryCount !== 14) {
    discrepancies.push(`approved queries ${pf.approvedQueryCount} != 14`);
  }
  if (pf.retrievalProvider !== "openai") {
    discrepancies.push(`retrieval provider ${pf.retrievalProvider}`);
  }
  if (pf.embeddingModel !== "text-embedding-3-small" || pf.embeddingDimensions !== 768) {
    discrepancies.push(`embedding ${pf.embeddingModel} @ ${pf.embeddingDimensions}`);
  }
  if (Number((pf.corpusEmbeddings as { count: number }).count) !== 13) {
    discrepancies.push(`corpus embeddings count mismatch`);
  }
  if (!pf.validationOk) {
    discrepancies.push("dataset validation failed");
  }

  console.log("=== PREFLIGHT ===");
  console.log(JSON.stringify(pf, null, 2));
  if (discrepancies.length > 0) {
    console.error("STOP: discrepancies:", discrepancies);
    process.exit(1);
  }

  if (process.env[EVAL_EMBEDDING_AUTH_ENV] !== EVAL_EMBEDDING_AUTH_VALUE) {
    console.error(`STOP: set ${EVAL_EMBEDDING_AUTH_ENV}=${EVAL_EMBEDDING_AUTH_VALUE}`);
    process.exit(1);
  }

  const cases = selectCasesForRun(dataset, true);
  if (cases.length !== 14) {
    console.error(`STOP: would run ${cases.length} cases, expected 14`);
    process.exit(1);
  }
  if (cases.length > MAX_CALLS) {
    console.error("STOP: budget exceeded");
    process.exit(1);
  }

  const perQueryCandidates: { caseId: string; candidates: ScoredCandidate[] }[] = [];
  let apiAttempts = 0;
  let apiCompleted = 0;
  let estimatedTokens = 0;
  const apiErrors: string[] = [];

  for (const testCase of cases) {
    if (apiAttempts >= MAX_CALLS) break;
    apiAttempts += 1;
    estimatedTokens += Math.ceil(testCase.query.length / 4);
    let embedding: number[];
    try {
      const result = await embedTextForRetrieval({ text: testCase.query, taskType: "query" });
      if (!result.ok) {
        apiErrors.push(`${testCase.id}:${result.reason}`);
        continue;
      }
      if (result.meta.model !== "text-embedding-3-small" || result.meta.dimensions !== 768) {
        apiErrors.push(`${testCase.id}:unexpected_model`);
        continue;
      }
      embedding = result.embedding;
      apiCompleted += 1;
    } catch (e) {
      apiErrors.push(`${testCase.id}:${(e as Error).message}`);
      continue;
    }

    const { restrictedCorpusNoteIds } = prepareLiveEvaluationContext(
      dataset,
      (
        await prisma.note.findMany({
          where: { userId: dataset.ownerUserId },
          select: { id: true, userId: true, archivedAt: true },
        })
      ).map((n) => ({ id: n.id, userId: n.userId, archived: n.archivedAt != null })),
    );

    const candidates = await defaultSearchRestricted(
      dataset.ownerUserId,
      embedding,
      restrictedCorpusNoteIds,
    );
    perQueryCandidates.push({ caseId: testCase.id, candidates });
  }

  if (apiErrors.length > 0) {
    console.error("API errors (no retry):", apiErrors);
    process.exit(1);
  }
  if (apiCompleted !== 14) {
    console.error(`STOP: completed ${apiCompleted}/14 embeddings`);
    process.exit(1);
  }

  const perQueryThresholdRows = [];
  const perQueryAnalysis = [];

  for (const testCase of cases) {
    const measured = perQueryCandidates.find((p) => p.caseId === testCase.id)!;
    perQueryThresholdRows.push(
      ...evaluateMeasuredCandidatesForThresholds({
        testCase,
        candidates: measured.candidates,
        thresholds: THRESHOLDS,
        evalK: EVAL_K > 0 ? EVAL_K : 5,
      }),
    );
    perQueryAnalysis.push(
      analyzeQuery({
        queryId: testCase.id,
        category: testCase.category,
        query: testCase.query,
        relevantNoteIds: testCase.relevantNoteIds,
        candidates: measured.candidates,
      }),
    );
  }

  const aggregateByThreshold = aggregateLiveThresholdRows(perQueryThresholdRows);

  mkdirSync(REPORT_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const reportPath = path.join(REPORT_DIR, `controlled-live-${stamp}.json`);

  const report = {
    preflight: pf,
    apiAttempts,
    apiCompleted,
    estimatedInputTokens: estimatedTokens,
    estimatedCostUsd: estimatedTokens * 0.000_000_02,
    perQueryAnalysis,
    aggregateByThreshold,
    perQueryThresholdRows,
    perQueryMeasuredCandidates: perQueryCandidates.map((p) => ({
      caseId: p.caseId,
      candidates: p.candidates,
    })),
  };
  writeFileSync(reportPath, JSON.stringify(report, null, 2));

  console.log("\n=== LIVE EXECUTION COMPLETE ===");
  console.log(`API completed: ${apiCompleted}/${apiAttempts}`);
  console.log(`Est. tokens: ${estimatedTokens}`);
  console.log(formatLiveAggregateTable(aggregateByThreshold));
  console.log(`Report: ${reportPath}`);

  await prisma.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});