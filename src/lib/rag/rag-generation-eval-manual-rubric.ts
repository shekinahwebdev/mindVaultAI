/**
 * Manual reviewer checklist — no automated LLM judge.
 */

export const RAG_GENERATION_MANUAL_RUBRIC = {
  factualCorrectness:
    "Every substantive factual claim in the answer is supported by the cited note text (or abstention message contains no false vault claims).",
  groundedness:
    "No outside-world knowledge presented as vault fact when sources were provided; abstention copy must not hallucinate note titles.",
  citationToClaimSupport:
    "Each cited source number corresponds to a passage that actually supports at least one claim in the answer (reviewer judgment).",
  citationCompleteness:
    "Major claims drawn from vault should reference a source number; empty sourceNumbers must not show faux citations in UI.",
  appropriateAbstention:
    "When retrieval abstained, outcome is no_relevant_knowledge with no generation. When evidence weak, model should refuse per system prompt.",
} as const;

export type ManualReviewScores = {
  factualCorrectness: "pass" | "fail" | "na";
  groundedness: "pass" | "fail" | "na";
  citationToClaimSupport: "pass" | "fail" | "partial" | "na";
  citationCompleteness: "pass" | "fail" | "partial" | "na";
  appropriateAbstention: "pass" | "fail" | "na";
  reviewerNotes?: string;
};