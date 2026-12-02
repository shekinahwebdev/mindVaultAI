import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import { buildRagContext } from "./build-context";
import {
  RAG_GENERATION_EVAL_CASE_IDS,
  RAG_GENERATION_EVAL_CASE_SPECS,
} from "./rag-generation-eval-cases";
import { runRagNoteOnlyRetrievalStage } from "./rag-note-retrieval-pipeline";
import type { RagNoteSource, RagSource } from "./types";

export const GENERATION_EVAL_THRESHOLDS = [0.6, 0.5, 0.45] as const;

export type MeasuredCandidatePool = {
  caseId: string;
  candidates: Array<{ id: string; similarity: number }>;
};

export type GenerationExperimentArm = {
  caseId: string;
  userQuestion: string;
  threshold: number;
  retrievalAbstained: boolean;
  retrievedNoteIds: string[];
  /** Stable key for deduping identical retrieval+question inputs across thresholds. */
  inputFingerprint: string;
  requiresGeneration: boolean;
  noteSources: RagNoteSource[];
};

type NoteSnapshot = { id: string; title: string; content: string; type: string };

function loadMeasuredReport(): MeasuredCandidatePool[] {
  const reportPath = path.join(
    import.meta.dirname,
    "../../../reports/retrieval-eval/controlled-live-2026-12-02T17-13-46-902Z.json",
  );
  const report = JSON.parse(readFileSync(reportPath, "utf8")) as {
    perQueryMeasuredCandidates: MeasuredCandidatePool[];
  };
  return report.perQueryMeasuredCandidates;
}

function loadNoteSnapshots(): Map<string, NoteSnapshot> {
  const snapPath = path.join(import.meta.dirname, "./rag-generation-eval-note-snapshots.local.json");
  try {
    const raw = JSON.parse(readFileSync(snapPath, "utf8")) as { notes: NoteSnapshot[] };
    return new Map(raw.notes.map((n) => [n.id, n]));
  } catch {
    return new Map();
  }
}

function buildNoteSources(
  noteIds: string[],
  similarities: Map<string, number>,
  snapshots: Map<string, NoteSnapshot>,
): RagNoteSource[] {
  return noteIds.map((noteId, index) => {
    const snap = snapshots.get(noteId);
    return {
      kind: "note",
      sourceNumber: index + 1,
      noteId,
      title: snap?.title ?? noteId,
      content: snap?.content ?? "[content unavailable — refresh snapshots]",
      categoryName: null,
      type: snap?.type ?? "NOTE",
      similarity: similarities.get(noteId) ?? 0,
    };
  });
}

function fingerprint(question: string, sources: RagSource[]): string {
  const payload = `${question}\n${sources.map((s) => `${s.sourceNumber}:${s.kind === "note" ? s.noteId : s.chunkId}`).join(",")}\n${buildRagContext(sources)}`;
  return createHash("sha256").update(payload).digest("hex").slice(0, 16);
}

export function prepareRagGenerationExperimentArms(): {
  arms: GenerationExperimentArm[];
  uniqueGenerationArms: GenerationExperimentArm[];
  duplicateGenerationSavings: number;
} {
  const pools = loadMeasuredReport();
  const poolById = new Map(pools.map((p) => [p.caseId, p.candidates]));
  const snapshots = loadNoteSnapshots();
  const arms: GenerationExperimentArm[] = [];

  for (const caseId of RAG_GENERATION_EVAL_CASE_IDS) {
    const spec = RAG_GENERATION_EVAL_CASE_SPECS.find((c) => c.caseId === caseId);
    const candidates = poolById.get(caseId);
    if (!spec || !candidates) continue;

    const simById = new Map(candidates.map((c) => [c.id, c.similarity]));

    for (const threshold of GENERATION_EVAL_THRESHOLDS) {
      const stage = runRagNoteOnlyRetrievalStage(candidates, threshold);
      const noteSources = buildNoteSources(stage.finalRankedIds, simById, snapshots);
      const inputFingerprint = stage.retrievalAbstained
        ? `abstain:${threshold}:${caseId}`
        : fingerprint(spec.userQuestion, noteSources);

      arms.push({
        caseId,
        userQuestion: spec.userQuestion,
        threshold,
        retrievalAbstained: stage.retrievalAbstained,
        retrievedNoteIds: stage.finalRankedIds,
        inputFingerprint,
        requiresGeneration: !stage.retrievalAbstained,
        noteSources,
      });
    }
  }

  const genArms = arms.filter((a) => a.requiresGeneration);
  const seen = new Set<string>();
  const uniqueGenerationArms: GenerationExperimentArm[] = [];
  for (const arm of genArms) {
    if (seen.has(arm.inputFingerprint)) continue;
    seen.add(arm.inputFingerprint);
    uniqueGenerationArms.push(arm);
  }

  return {
    arms,
    uniqueGenerationArms,
    duplicateGenerationSavings: genArms.length - uniqueGenerationArms.length,
  };
}

export function estimateGenerationTokens(arms: GenerationExperimentArm[]): {
  totalInputChars: number;
  approxInputTokens: number;
  approxOutputTokens: number;
} {
  const systemChars = 2_200;
  let totalInputChars = 0;
  for (const arm of arms) {
    totalInputChars += systemChars + arm.userQuestion.length + buildRagContext(arm.noteSources).length;
  }
  const approxInputTokens = Math.ceil(totalInputChars / 4);
  const approxOutputTokens = arms.length * 350;
  return { totalInputChars, approxInputTokens, approxOutputTokens };
}