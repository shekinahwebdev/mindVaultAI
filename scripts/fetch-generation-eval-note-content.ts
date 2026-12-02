/**
 * Fetches note content for RAG generation eval cases (local DB only).
 */
import "dotenv/config";
import { writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";

import { prisma } from "../src/lib/db";
import {
  RAG_GENERATION_EVAL_CASE_IDS,
  RAG_GENERATION_EVAL_CASE_SPECS,
} from "../src/lib/rag/rag-generation-eval-cases";

const OUT = path.join(
  import.meta.dirname,
  "../src/lib/rag/rag-generation-eval-note-snapshots.local.json",
);

async function main() {
  const ids = new Set<string>();
  for (const caseId of RAG_GENERATION_EVAL_CASE_IDS) {
    const row = RAG_GENERATION_EVAL_CASE_SPECS.find((c) => c.caseId === caseId);
    if (row) for (const id of row.relevantNoteIds) ids.add(id);
  }

  const notes = await prisma.note.findMany({
    where: { id: { in: [...ids] } },
    select: { id: true, title: true, content: true, type: true },
  });

  mkdirSync(path.dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify({ fetchedAt: new Date().toISOString(), notes }, null, 2));
  console.log(`Wrote ${notes.length} notes to ${OUT}`);
  await prisma.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});