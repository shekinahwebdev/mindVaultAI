/**
 * Dry-run planner for controlled RAG generation eval (no paid API).
 */
import "dotenv/config";

import { getActiveAnswerGenerationModel, getAnswerProviderId } from "../src/lib/ai/answer-provider";
import { OPENAI_ANSWER_MODEL } from "../src/lib/ai/answer-provider/config";
import { GEMINI_CHAT_GENERATION_MODEL } from "../src/lib/ai/gemini-chat-models";
import {
  estimateGenerationTokens,
  prepareRagGenerationExperimentArms,
} from "../src/lib/rag/prepare-rag-generation-experiment";
import { RAG_GENERATION_MANUAL_RUBRIC } from "../src/lib/rag/rag-generation-eval-manual-rubric";

function main() {
  const provider = getAnswerProviderId();
  const model = getActiveAnswerGenerationModel();

  const { arms, uniqueGenerationArms, duplicateGenerationSavings } =
    prepareRagGenerationExperimentArms();
  const tokens = estimateGenerationTokens(uniqueGenerationArms);

  console.log("=== RAG generation experiment (dry-run) ===");
  console.log("Scope: note-only, single-turn, measured retrieval — NOT PDF validation");
  console.log(`Provider: ${provider}  Model: ${model}`);
  console.log(
    `Threshold arms: ${arms.length}  Unique generation calls: ${uniqueGenerationArms.length}  Deduped: ${duplicateGenerationSavings}`,
  );
  console.log("");
  console.log("Arms:");
  for (const arm of arms) {
    console.log(
      `  ${arm.caseId} @${arm.threshold.toFixed(2)} abstain=${arm.retrievalAbstained} notes=${arm.retrievedNoteIds.join(",") || "-"} gen=${arm.requiresGeneration} fp=${arm.inputFingerprint}`,
    );
  }
  console.log("");
  console.log("Unique generation requests:");
  for (const arm of uniqueGenerationArms) {
    console.log(`  ${arm.caseId} (thresholds sharing fp: ${arm.inputFingerprint})`);
  }
  console.log("");
  console.log("=== Cost estimate (unique generations only) ===");
  console.log(`Approx input tokens: ${tokens.approxInputTokens}`);
  console.log(`Approx output tokens: ${tokens.approxOutputTokens}`);
  const openAiIn = (tokens.approxInputTokens / 1_000_000) * 0.15;
  const openAiOut = (tokens.approxOutputTokens / 1_000_000) * 0.6;
  const openAiTotal = openAiIn + openAiOut;
  console.log(
    `If OpenAI ${OPENAI_ANSWER_MODEL}: ~$${openAiTotal.toFixed(4)} (list $0.15/1M in, $0.60/1M out)`,
  );
  console.log(
    `If Gemini ${GEMINI_CHAT_GENERATION_MODEL}: check current Google pricing; same token counts apply.`,
  );
  console.log("Additional embedding API calls: **0** (reuse Dec 2 measured candidates)");
  console.log("");
  console.log("=== Manual rubric ===");
  for (const [key, text] of Object.entries(RAG_GENERATION_MANUAL_RUBRIC)) {
    console.log(`- ${key}: ${text}`);
  }
  console.log("");
  console.log("Owner approval required before executing generation (set EVAL_AUTHORIZE_GENERATION_API=yes).");
}

main();