import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { buildRagContext } from "./build-context";
import { RAG_GENERATION_EVAL_CASE_SPECS } from "./rag-generation-eval-cases";
import { RAG_GENERATION_MANUAL_RUBRIC } from "./rag-generation-eval-manual-rubric";
import {
  type GenerationExperimentArm,
  prepareRagGenerationExperimentArms,
} from "./prepare-rag-generation-experiment";
import { resolveCitedRagSources } from "./resolve-cited-sources";
import type { AnswerQuestionResult, RagSource } from "./types";
import { ragSourceToAskVaultSource } from "./types";

export const EVAL_AUTHORIZE_GENERATION_ENV = "EVAL_AUTHORIZE_GENERATION_API";
export const EVAL_AUTHORIZE_GENERATION_VALUE = "yes";
export const EVAL_MAX_GENERATION_REQUESTS = 6;
export const EVAL_MAX_COST_USD = 0.01;

const OPENAI_INPUT_PER_M = 0.15;
const OPENAI_OUTPUT_PER_M = 0.6;

export type CorpusVerification = {
  ok: boolean;
  restrictedCorpusNoteIds: string[];
  excludedSensitiveNoteIds: string[];
  snapshotNoteIds: string[];
  issues: string[];
};

export type PreliminaryObservation = {
  dimension: keyof typeof RAG_GENERATION_MANUAL_RUBRIC;
  /** Automated hint only — not a final human judgment. */
  preliminary: "likely_pass" | "likely_fail" | "needs_human_review" | "na";
  rationale: string;
};

export type GenerationRunRecord = {
  inputFingerprint: string;
  caseId: string;
  representativeThreshold: number;
  thresholdsSharingFingerprint: number[];
  userQuestion: string;
  retrievalThresholdPolicy: "measured_note_only";
  selectedEvidenceNoteIds: string[];
  ragContextExcerptChars: number;
  generation: {
    ok: boolean;
    model?: string;
    answer?: string;
    sourceNumbers?: number[];
    inputTokens?: number;
    outputTokens?: number;
    latencyMs?: number;
    reason?: string;
  };
  resolvedCitations: ReturnType<typeof resolveCitedRagSources>;
  persistedSources: ReturnType<typeof ragSourceToAskVaultSource>[];
  expectedFactualClaims: string[];
  preliminaryObservations: PreliminaryObservation[];
};

export type ControlledGenerationEvalReport = {
  executedAt: string;
  provider: string;
  model: string;
  authorization: {
    env: string;
    maxRequests: number;
    maxCostUsd: number;
    requestsCompleted: number;
    estimatedCostUsd: number;
  };
  corpusVerification: CorpusVerification;
  measuredReportSource: string;
  abstentionArms: Array<{
    caseId: string;
    threshold: number;
    retrievalStage: "abstained";
    generationRequested: false;
  }>;
  generationRuns: GenerationRunRecord[];
  rubric: typeof RAG_GENERATION_MANUAL_RUBRIC;
  scope: string;
};

function generationAuthorized(): boolean {
  return process.env[EVAL_AUTHORIZE_GENERATION_ENV] === EVAL_AUTHORIZE_GENERATION_VALUE;
}

function estimateUsd(inputTokens: number, outputTokens: number): number {
  return (inputTokens / 1_000_000) * OPENAI_INPUT_PER_M + (outputTokens / 1_000_000) * OPENAI_OUTPUT_PER_M;
}

export function verifyEvalCorpus(params: {
  restrictedCorpusNoteIds: string[];
  excludedSensitiveNoteIds: string[];
  snapshotNoteIds: string[];
  armNoteIds: string[];
}): CorpusVerification {
  const restricted = new Set(params.restrictedCorpusNoteIds);
  const excluded = new Set(params.excludedSensitiveNoteIds);
  const issues: string[] = [];

  for (const id of params.snapshotNoteIds) {
    if (excluded.has(id)) issues.push(`snapshot_contains_excluded:${id}`);
    if (!restricted.has(id)) issues.push(`snapshot_not_in_restricted_corpus:${id}`);
  }

  for (const id of params.armNoteIds) {
    if (excluded.has(id)) issues.push(`arm_uses_excluded:${id}`);
    if (!restricted.has(id)) issues.push(`arm_uses_non_corpus_note:${id}`);
  }

  return {
    ok: issues.length === 0,
    restrictedCorpusNoteIds: params.restrictedCorpusNoteIds,
    excludedSensitiveNoteIds: params.excludedSensitiveNoteIds,
    snapshotNoteIds: params.snapshotNoteIds,
    issues,
  };
}

function buildPreliminaryObservations(params: {
  caseId: string;
  specClaims: string[];
  answer: string;
  retrievalAbstained: boolean;
  citedCount: number;
  modelSourceNumbers: number[];
  rejectedNumbers: number[];
}): PreliminaryObservation[] {
  const { answer, retrievalAbstained, citedCount, modelSourceNumbers, caseId } = params;
  const lower = answer.toLowerCase();

  const abstention: PreliminaryObservation = {
    dimension: "appropriateAbstention",
    preliminary: retrievalAbstained ? "likely_pass" : "na",
    rationale: retrievalAbstained
      ? "Retrieval-stage abstention; no generation (not LLM abstention)."
      : "Retrieval returned evidence; generation ran.",
  };

  if (retrievalAbstained) {
    return [
      abstention,
      {
        dimension: "factualCorrectness",
        preliminary: "na",
        rationale: "No generated answer.",
      },
      {
        dimension: "groundedness",
        preliminary: "na",
        rationale: "No generated answer.",
      },
      {
        dimension: "citationToClaimSupport",
        preliminary: "na",
        rationale: "No generated answer.",
      },
      {
        dimension: "citationCompleteness",
        preliminary: "na",
        rationale: "No generated answer.",
      },
    ];
  }

  const citationCompleteness: PreliminaryObservation = {
    dimension: "citationCompleteness",
    preliminary:
      modelSourceNumbers.length === 0
        ? "likely_fail"
        : citedCount < modelSourceNumbers.length
          ? "needs_human_review"
          : "needs_human_review",
    rationale:
      modelSourceNumbers.length === 0
        ? "Model returned empty sourceNumbers; UI shows no cited passages."
        : `Model cited ${modelSourceNumbers.length} source(s); ${citedCount} resolved.`,
  };

  const groundedness: PreliminaryObservation = {
    dimension: "groundedness",
    preliminary: "needs_human_review",
    rationale: "Requires human check against vault sources (no automated judge).",
  };

  const factual: PreliminaryObservation = {
    dimension: "factualCorrectness",
    preliminary: "needs_human_review",
    rationale: "Compare answer to expectedFactualClaims manually.",
  };

  const citeSupport: PreliminaryObservation = {
    dimension: "citationToClaimSupport",
    preliminary: citedCount === 0 ? "likely_fail" : "needs_human_review",
    rationale:
      citedCount === 0
        ? "No resolved citations to support claims."
        : "Reviewer must map claims to cited source bodies.",
  };

  if (caseId === "live-openmaic-langgraph") {
    const mentionsPi = lower.includes("pi director") || lower.includes("director loop");
    const mentionsLangGraphOnly =
      lower.includes("langgraph") && !mentionsPi && !lower.includes("no longer");
    factual.rationale =
      "OpenMAIC note contains both early LangGraph bullets and a later 'no longer uses LangGraph / Pi director loop' section — check for one-sided treatment.";
    if (mentionsLangGraphOnly) {
      factual.preliminary = "likely_fail";
      factual.rationale += " Answer mentions LangGraph without acknowledging Pi director / deprecation.";
    } else if (mentionsPi && lower.includes("langgraph")) {
      factual.preliminary = "needs_human_review";
      factual.rationale += " Answer references both themes; human judges nuance.";
    }
  }

  return [factual, groundedness, citeSupport, citationCompleteness, abstention];
}

export async function runControlledRagGenerationEval(params: {
  answer: (input: {
    question: string;
    sources: RagSource[];
    conversationHistory: [];
    retrievalDisclaimer?: string;
  }) => Promise<AnswerQuestionResult>;
  provider: string;
  model: string;
  restrictedCorpusNoteIds: string[];
  excludedSensitiveNoteIds: string[];
  snapshotNoteIds: string[];
  measuredReportSource: string;
  outputPath: string;
}): Promise<ControlledGenerationEvalReport> {
  if (!generationAuthorized()) {
    throw new Error(`${EVAL_AUTHORIZE_GENERATION_ENV} must be "${EVAL_AUTHORIZE_GENERATION_VALUE}"`);
  }

  const { arms, uniqueGenerationArms } = prepareRagGenerationExperimentArms();
  const allArmNoteIds = [...new Set(arms.flatMap((a) => a.retrievedNoteIds))];

  const corpusVerification = verifyEvalCorpus({
    restrictedCorpusNoteIds: params.restrictedCorpusNoteIds,
    excludedSensitiveNoteIds: params.excludedSensitiveNoteIds,
    snapshotNoteIds: params.snapshotNoteIds,
    armNoteIds: allArmNoteIds,
  });
  if (!corpusVerification.ok) {
    throw new Error(`corpus_verification_failed:${corpusVerification.issues.join(";")}`);
  }

  if (uniqueGenerationArms.length > EVAL_MAX_GENERATION_REQUESTS) {
    throw new Error(`too_many_unique_generations:${uniqueGenerationArms.length}`);
  }

  const abstentionArms = arms
    .filter((a) => a.retrievalAbstained)
    .map((a) => ({
      caseId: a.caseId,
      threshold: a.threshold,
      retrievalStage: "abstained" as const,
      generationRequested: false as const,
    }));

  const fingerprintToThresholds = new Map<string, number[]>();
  for (const arm of arms.filter((a) => a.requiresGeneration)) {
    const list = fingerprintToThresholds.get(arm.inputFingerprint) ?? [];
    list.push(arm.threshold);
    fingerprintToThresholds.set(arm.inputFingerprint, list);
  }

  const generationRuns: GenerationRunRecord[] = [];
  let requestsCompleted = 0;
  let totalInput = 0;
  let totalOutput = 0;
  let estimatedCostUsd = 0;

  for (const arm of uniqueGenerationArms) {
    if (requestsCompleted >= EVAL_MAX_GENERATION_REQUESTS) {
      throw new Error("generation_budget_exhausted");
    }
    if (estimatedCostUsd >= EVAL_MAX_COST_USD) {
      throw new Error("cost_budget_exhausted");
    }

    const spec = RAG_GENERATION_EVAL_CASE_SPECS.find((c) => c.caseId === arm.caseId);
    const sources: RagSource[] = arm.noteSources;

    const result = await params.answer({
      question: arm.userQuestion,
      sources,
      conversationHistory: [],
    });

    requestsCompleted += 1;

    if (!result.ok) {
      generationRuns.push({
        inputFingerprint: arm.inputFingerprint,
        caseId: arm.caseId,
        representativeThreshold: arm.threshold,
        thresholdsSharingFingerprint: fingerprintToThresholds.get(arm.inputFingerprint) ?? [arm.threshold],
        userQuestion: arm.userQuestion,
        retrievalThresholdPolicy: "measured_note_only",
        selectedEvidenceNoteIds: arm.retrievedNoteIds,
        ragContextExcerptChars: buildRagContext(sources).length,
        generation: { ok: false, reason: result.reason, latencyMs: result.meta.latencyMs },
        resolvedCitations: { citedSources: [], citedSourceNumbers: [], rejectedSourceNumbers: [] },
        persistedSources: [],
        expectedFactualClaims: spec?.expectedFactualClaims ?? [],
        preliminaryObservations: [
          {
            dimension: "factualCorrectness",
            preliminary: "na",
            rationale: `Generation failed: ${result.reason}. No retry (budget).`,
          },
        ],
      });
      continue;
    }

    const inputTokens = result.meta.inputTokens ?? 0;
    const outputTokens = result.meta.outputTokens ?? 0;
    totalInput += inputTokens;
    totalOutput += outputTokens;
    estimatedCostUsd = estimateUsd(totalInput, totalOutput);
    if (estimatedCostUsd > EVAL_MAX_COST_USD) {
      throw new Error("cost_budget_exceeded_after_call");
    }

    const resolved = resolveCitedRagSources(sources, result.answer.sourceNumbers);
    const persistedSources = resolved.citedSources.map(ragSourceToAskVaultSource);

    generationRuns.push({
      inputFingerprint: arm.inputFingerprint,
      caseId: arm.caseId,
      representativeThreshold: arm.threshold,
      thresholdsSharingFingerprint: fingerprintToThresholds.get(arm.inputFingerprint) ?? [arm.threshold],
      userQuestion: arm.userQuestion,
      retrievalThresholdPolicy: "measured_note_only",
      selectedEvidenceNoteIds: arm.retrievedNoteIds,
      ragContextExcerptChars: buildRagContext(sources).length,
      generation: {
        ok: true,
        model: result.meta.model,
        answer: result.answer.answer,
        sourceNumbers: result.answer.sourceNumbers,
        inputTokens,
        outputTokens,
        latencyMs: result.meta.latencyMs,
      },
      resolvedCitations: resolved,
      persistedSources,
      expectedFactualClaims: spec?.expectedFactualClaims ?? [],
      preliminaryObservations: buildPreliminaryObservations({
        caseId: arm.caseId,
        specClaims: spec?.expectedFactualClaims ?? [],
        answer: result.answer.answer,
        retrievalAbstained: false,
        citedCount: persistedSources.length,
        modelSourceNumbers: result.answer.sourceNumbers,
        rejectedNumbers: resolved.rejectedSourceNumbers,
      }),
    });
  }

  const report: ControlledGenerationEvalReport = {
    executedAt: new Date().toISOString(),
    provider: params.provider,
    model: params.model,
    authorization: {
      env: EVAL_AUTHORIZE_GENERATION_ENV,
      maxRequests: EVAL_MAX_GENERATION_REQUESTS,
      maxCostUsd: EVAL_MAX_COST_USD,
      requestsCompleted,
      estimatedCostUsd,
    },
    corpusVerification,
    measuredReportSource: params.measuredReportSource,
    abstentionArms,
    generationRuns,
    rubric: RAG_GENERATION_MANUAL_RUBRIC,
    scope:
      "note_only_single_turn_measured_retrieval; not PDF; not conversational embed; preliminaryObservations are not final judgments",
  };

  mkdirSync(path.dirname(params.outputPath), { recursive: true });
  writeFileSync(params.outputPath, JSON.stringify(report, null, 2));

  return report;
}

export function mapRunToArms(
  arms: GenerationExperimentArm[],
  runs: GenerationRunRecord[],
): Array<{ caseId: string; threshold: number; run: GenerationRunRecord | null; abstained: boolean }> {
  const byFp = new Map(runs.map((r) => [r.inputFingerprint, r]));
  return arms.map((arm) => ({
    caseId: arm.caseId,
    threshold: arm.threshold,
    abstained: arm.retrievalAbstained,
    run: arm.retrievalAbstained ? null : (byFp.get(arm.inputFingerprint) ?? null),
  }));
}