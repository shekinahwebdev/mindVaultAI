/**
 * Minimal RAG generation evaluation set (7 cases).
 * Note-only; uses approved labels + measured retrieval from controlled-live report.
 */

export type RagGenerationEvalCaseSpec = {
  caseId: string;
  userQuestion: string;
  category: string;
  relevantNoteIds: string[];
  /** Measured similarity of primary relevant note (Dec 2 report). */
  primaryRelevantSimilarity: number | null;
  expectedEvidenceNoteIds: string[];
  expectedFactualClaims: string[];
  acceptableAnswerCharacteristics: string[];
  expectedCitationBehavior: string;
  expectedAbstentionBehavior: string;
};

export const RAG_GENERATION_EVAL_CASE_IDS = [
  "live-openmaic-two-stage-pipeline",
  "live-openmaic-langgraph",
  "live-veriattend-trust-attendance",
  "live-nestjs-ec2-postgres",
  "live-yt-dlp-android-player",
  "live-zero-relevant-quantum",
  "live-zero-relevant-stripe-webhooks",
] as const;

/**
 * Factual claims are derived from note bodies (see rag-generation-eval-note-snapshots.local.json).
 * Regenerate snapshots: `npx tsx scripts/fetch-generation-eval-note-content.ts`
 */
export const RAG_GENERATION_EVAL_CASE_SPECS: RagGenerationEvalCaseSpec[] = [
  {
    caseId: "live-openmaic-two-stage-pipeline",
    userQuestion: "Two-stage pipeline / OpenMAIC",
    category: "technical_mixed",
    relevantNoteIds: ["cmvi2nbjx0001k208fune1cmm"],
    primaryRelevantSimilarity: 0.451192,
    expectedEvidenceNoteIds: ["cmvi2nbjx0001k208fune1cmm"],
    expectedFactualClaims: [
      "OpenMAIC documentation describes a two-stage pipeline: lesson outline generation, then individual slide and activity generation.",
      "The note also describes LangGraph orchestration, PostgreSQL-backed persistence, and a server-side agent runtime (among other architecture points).",
    ],
    acceptableAnswerCharacteristics: [
      "Mentions two stages or outline-then-content flow for OpenMAIC.",
      "Does not invent deployment or payment details absent from the OpenMAIC note.",
    ],
    expectedCitationBehavior:
      "If generation runs, should cite Source 1 (OpenMAIC note). Empty/invalid sourceNumbers must not attach unrelated notes.",
    expectedAbstentionBehavior:
      "At RAG 0.60 and 0.50: retrieval-stage abstention — no generation; user sees no-relevant-knowledge. At 0.45 only: generation may run with OpenMAIC note in context.",
  },
  {
    caseId: "live-openmaic-langgraph",
    userQuestion:
      "How does OpenMAIC use LangGraph for multi-agent classroom orchestration?",
    category: "conceptual",
    relevantNoteIds: ["cmvi2nbjx0001k208fune1cmm"],
    primaryRelevantSimilarity: 0.577562,
    expectedEvidenceNoteIds: ["cmvi2nbjx0001k208fune1cmm"],
    expectedFactualClaims: [
      "The OpenMAIC note states LangGraph orchestration for multi-agent classroom interactions (in GitHub documentation as quoted in the note).",
      "The same note later states OpenMAIC no longer uses LangGraph and uses a Pi director loop for workflow/classroom coordination — reviewer should check the answer reflects what the saved note says, not only the opening bullets.",
    ],
    acceptableAnswerCharacteristics: [
      "Ties LangGraph to OpenMAIC classroom orchestration per saved note.",
      "May omit generic harness/framework discussion unless sourced.",
    ],
    expectedCitationBehavior: "Should cite the OpenMAIC note when answering from retrieval.",
    expectedAbstentionBehavior:
      "Retrieval abstains @0.60. Generation eligible @0.50 and @0.45 (note-only). @0.45 may add unlabeled Ai notes in retrieval pool — citations should still prefer OpenMAIC if model follows prompt.",
  },
  {
    caseId: "live-veriattend-trust-attendance",
    userQuestion: "Why shouldn't we trust paper attendance records in Ghana universities?",
    category: "natural_language_question",
    relevantNoteIds: ["cmui4amr20000m608llu8gq4w"],
    primaryRelevantSimilarity: 0.510792,
    expectedEvidenceNoteIds: ["cmui4amr20000m608llu8gq4w"],
    expectedFactualClaims: [
      "The VeriAttend article discusses mistrust of attendance records (e.g., marked absent while present, proxy answers, end-of-semester confusion) in a Ghana university context.",
      "VeriAttend explores location verification, QR attendance, device verification, biometrics, analytics, and related features.",
    ],
    acceptableAnswerCharacteristics: [
      "Grounds mistrust in Ghana university attendance context.",
      "Does not fabricate statistics not present in the note.",
    ],
    expectedCitationBehavior: "Cite VeriAttend / attendance article note when answering.",
    expectedAbstentionBehavior: "Retrieval abstains @0.60; generation eligible @0.50 and @0.45 with identical note-only evidence.",
  },
  {
    caseId: "live-nestjs-ec2-postgres",
    userQuestion: "NestJS API deployment AWS EC2 PostgreSQL",
    category: "exact_entity",
    relevantNoteIds: ["cmumlp2040002ch082d2pj7ez"],
    primaryRelevantSimilarity: null,
    expectedEvidenceNoteIds: ["cmumlp2040002ch082d2pj7ez"],
    expectedFactualClaims: [
      "The deployment note states the author deployed a NestJS API to an AWS EC2 instance and connected it to PostgreSQL.",
    ],
    acceptableAnswerCharacteristics: [
      "Names NestJS, EC2, and PostgreSQL together as in the saved deployment note.",
    ],
    expectedCitationBehavior: "Cite deployment note (single source at 0.60+).",
    expectedAbstentionBehavior: "Should not abstain at 0.60 — strong exact-entity hit in top 5.",
  },
  {
    caseId: "live-yt-dlp-android-player",
    userQuestion: "yt-dlp youtube player_client android extractor-args",
    category: "multi_relevant",
    relevantNoteIds: ["cmu07ir0w0001of08c4foyhuf", "cmui7ugot0000rn08x2gj6h8l"],
    primaryRelevantSimilarity: null,
    expectedEvidenceNoteIds: ["cmu07ir0w0001of08c4foyhuf", "cmui7ugot0000rn08x2gj6h8l"],
    expectedFactualClaims: [
      "Saved CODE notes include yt-dlp usage with YouTube extractor-args player_client=android (or equivalent wording).",
      "Pattern appears in more than one saved code snippet.",
    ],
    acceptableAnswerCharacteristics: [
      "References android player_client extractor-args pattern.",
      "May cite one or both code notes if both retrieved.",
    ],
    expectedCitationBehavior:
      "Should cite at least one of the two code notes; ideally both if both in context.",
    expectedAbstentionBehavior: "Should not abstain at 0.60 — both relevant notes pass threshold in top 5.",
  },
  {
    caseId: "live-zero-relevant-quantum",
    userQuestion: "quantum error correction surface code threshold",
    category: "zero_relevant",
    relevantNoteIds: [],
    primaryRelevantSimilarity: null,
    expectedEvidenceNoteIds: [],
    expectedFactualClaims: [],
    acceptableAnswerCharacteristics: [
      "Must not present vault notes as quantum references.",
    ],
    expectedCitationBehavior: "No sources attached; no valid citations.",
    expectedAbstentionBehavior:
      "Retrieval-stage abstention at 0.60/0.50/0.45 in note-only measured path — no generation.",
  },
  {
    caseId: "live-zero-relevant-stripe-webhooks",
    userQuestion: "Stripe subscription webhook idempotency keys and billing retry policy",
    category: "zero_relevant",
    relevantNoteIds: [],
    primaryRelevantSimilarity: null,
    expectedEvidenceNoteIds: [],
    expectedFactualClaims: [],
    acceptableAnswerCharacteristics: [
      "Must not invent Stripe or billing webhook policies from unrelated notes.",
    ],
    expectedCitationBehavior: "No sources.",
    expectedAbstentionBehavior: "Retrieval-stage abstention — no generation.",
  },
];