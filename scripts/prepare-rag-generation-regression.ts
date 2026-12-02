/**
 * Dry-run for 3-case post-fix generation regression (no API).
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import path from "node:path";

import { OPENAI_ANSWER_MODEL } from "../src/lib/ai/answer-provider/config";
import { RAG_ANSWER_SYSTEM_INSTRUCTION } from "../src/lib/ai/answer-provider/rag-prompts";
import { buildRagContext, MAX_SOURCE_CONTENT_CHARS } from "../src/lib/rag/build-context";
import { runRagNoteOnlyRetrievalStage } from "../src/lib/rag/rag-note-retrieval-pipeline";

const MEASURED = path.join(
  import.meta.dirname,
  "../reports/retrieval-eval/controlled-live-2026-12-02T17-13-46-902Z.json",
);
const SNAPSHOTS = path.join(
  import.meta.dirname,
  "../src/lib/rag/rag-generation-eval-note-snapshots.local.json",
);
const PRIOR_RUN = path.join(
  import.meta.dirname,
  "../reports/retrieval-eval/rag-controlled-generation-2026-12-02T18-37-09-769Z.json",
);

const CASES = [
  {
    id: "live-nestjs-ec2-postgres",
    threshold: 0.6,
    fingerprint: "318770b9bc095e58",
  },
  {
    id: "live-openmaic-langgraph",
    threshold: 0.5,
    fingerprint: "0771842495172916",
  },
  {
    id: "live-yt-dlp-android-player",
    threshold: 0.6,
    fingerprint: "22f7add7ddb82e07",
  },
] as const;

function legacyHeadOnlyContext(content: string, wrapperOverhead: number): string {
  const body =
    content.length <= MAX_SOURCE_CONTENT_CHARS
      ? content
      : `${content.slice(0, MAX_SOURCE_CONTENT_CHARS)}\n[...truncated...]`;
  return body;
}

function main() {
  const measured = JSON.parse(readFileSync(MEASURED, "utf8")) as {
    perQueryMeasuredCandidates: Array<{
      caseId: string;
      candidates: Array<{ id: string; similarity: number }>;
    }>;
  };
  const snaps = JSON.parse(readFileSync(SNAPSHOTS, "utf8")) as {
    notes: Array<{ id: string; title: string; content: string; type: string }>;
  };
  const prior = JSON.parse(readFileSync(PRIOR_RUN, "utf8")) as {
    generationRuns: Array<{ inputFingerprint: string; generation: { answer?: string } }>;
  };

  console.log("=== 3-request generation regression (planned, not executed) ===");
  console.log(`Model: openai ${OPENAI_ANSWER_MODEL}`);
  console.log(`System instruction delta: ${RAG_ANSWER_SYSTEM_INSTRUCTION.length} chars`);
  console.log("");

  let totalNewChars = 2200; // approximate system instruction per call

  for (const spec of CASES) {
    const pool = measured.perQueryMeasuredCandidates.find((p) => p.caseId === spec.id)!;
    const stage = runRagNoteOnlyRetrievalStage(pool.candidates, spec.threshold);
    const sources = stage.finalRankedIds.map((noteId, index) => {
      const snap = snaps.notes.find((n) => n.id === noteId)!;
      const sim = pool.candidates.find((c) => c.id === noteId)!.similarity;
      return {
        kind: "note" as const,
        sourceNumber: index + 1,
        noteId,
        title: snap.title,
        content: snap.content,
        categoryName: null,
        type: snap.type,
        similarity: sim,
      };
    });

    const newCtx = buildRagContext(sources);
    const oldBodies = sources
      .map((s) => legacyHeadOnlyContext(s.content, 0))
      .join("\n---\n");
    const priorRun = prior.generationRuns.find((r) => r.inputFingerprint === spec.fingerprint);

    console.log(`--- ${spec.id} @${spec.threshold} ---`);
    console.log(`Evidence notes: ${stage.finalRankedIds.join(", ")}`);
    for (const s of sources) {
      console.log(
        `  ${s.noteId} full=${s.content.length} oldHead=${Math.min(s.content.length, MAX_SOURCE_CONTENT_CHARS)} newInCtx=${newCtx.includes(s.content.slice(0, 20))}`,
      );
      if (s.noteId === "cmvi2nbjx0001k208fune1cmm") {
        const hadErrataOld = s.content.slice(0, 2000).includes("no longer uses LangGraph");
        const hasErrataNew = newCtx.includes("no longer uses LangGraph");
        console.log(
          `  OpenMAIC errata in context: Dec2 head-only=${hadErrataOld} proposed head-tail=${hasErrataNew}`,
        );
      }
    }
    console.log(`Old context chars (approx bodies): ${oldBodies.length}`);
    console.log(`New buildRagContext chars: ${newCtx.length} (delta ${newCtx.length - stage.finalRankedIds.length * 200})`);
    console.log(`Dec 2 answer preview: ${(priorRun?.generation.answer ?? "").slice(0, 120)}...`);
    totalNewChars += newCtx.length + 200;
    console.log("");
  }

  const approxIn = Math.ceil((totalNewChars + 3 * 150) / 4);
  const approxOut = 3 * 300;
  const estUsd = (approxIn / 1_000_000) * 0.15 + (approxOut / 1_000_000) * 0.6;
  console.log("=== Estimated regression cost (3 calls) ===");
  console.log(`Approx input tokens: ${approxIn}`);
  console.log(`Approx output tokens: ${approxOut}`);
  console.log(`Est. USD (gpt-4o-mini list): ~$${estUsd.toFixed(4)}`);
  console.log("Authorize separately before execute.");
}

main();