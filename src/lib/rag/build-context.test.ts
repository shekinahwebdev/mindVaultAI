import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import {
  buildRagContext,
  MAX_SOURCE_CONTENT_CHARS,
  truncateNoteContentForRag,
} from "./build-context";
import type { RagSource } from "./types";

const OPENMAIC_SNAPSHOT = path.join(
  import.meta.dirname,
  "./rag-generation-eval-note-snapshots.local.json",
);

describe("truncateNoteContentForRag", () => {
  it("passes through short notes unchanged", () => {
    const short = "Deployed NestJS to EC2 with PostgreSQL.";
    assert.equal(truncateNoteContentForRag(short), short);
  });

  it("preserves head and tail for long notes within total budget", () => {
    const long = "A".repeat(5000);
    const open = "OPEN: LangGraph orchestration for multi-agent classroom.";
    const close = "CLOSE: OpenMaic no longer uses LangGraph but uses a Pi director loop.";
    const content = `${open}${long}${close}`;
    const out = truncateNoteContentForRag(content);
    assert.ok(out.includes(open));
    assert.ok(out.includes("Pi director"));
    assert.ok(out.includes("no longer uses LangGraph"));
    assert.ok(out.includes("middle truncated") || out.includes("also from later"));
    assert.ok(out.length <= MAX_SOURCE_CONTENT_CHARS + 120);
  });

  it("OpenMAIC snapshot includes Pi director errata in buildRagContext", () => {
    let content: string;
    try {
      const snap = JSON.parse(readFileSync(OPENMAIC_SNAPSHOT, "utf8")) as {
        notes: Array<{ id: string; content: string; title: string }>;
      };
      const note = snap.notes.find((n) => n.id === "cmvi2nbjx0001k208fune1cmm");
      if (!note) return;
      content = note.content;
    } catch {
      return;
    }

    const legacy = truncateNoteContentForRag(content.slice(0, 2000));
    assert.equal(legacy.includes("no longer uses LangGraph"), false);

    const ctx = buildRagContext([
      {
        kind: "note",
        sourceNumber: 1,
        noteId: "cmvi2nbjx0001k208fune1cmm",
        title: "OpenMAIC",
        content,
        categoryName: null,
        type: "NOTE",
        similarity: 0.5,
      },
    ]);
    assert.ok(ctx.includes("no longer uses LangGraph"), "tail errata must reach model context");
    assert.ok(ctx.includes("Pi director"));
    assert.ok(!ctx.includes("=== END SOURCE") || ctx.length < 4000);
  });
});

describe("buildRagContext PDF truncation", () => {
  it("still head-truncates document excerpts only", () => {
    const doc: RagSource = {
      kind: "document",
      sourceNumber: 1,
      documentId: "d1",
      chunkId: "c1",
      title: "PDF",
      content: "X".repeat(3000),
      pageStart: 1,
      pageEnd: 1,
      similarity: 0.9,
    };
    const ctx = buildRagContext([doc]);
    assert.ok(ctx.includes("[...truncated...]"));
    assert.equal(ctx.includes("middle truncated"), false);
  });
});