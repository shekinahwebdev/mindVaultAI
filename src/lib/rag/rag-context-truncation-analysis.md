# OpenMAIC context truncation analysis (Dec 2 generation run)

Measured from `rag-generation-eval-note-snapshots.local.json` and `buildRagContext` as run on 2026-12-02 (head-only 2000 chars).

| Field | Value |
|-------|--------|
| Full OpenMAIC note length | **6,451** chars |
| Passage supplied (content block) | **2,000** chars + `[...truncated...]` |
| Full `buildRagContext` for one source | **2,211** chars (Dec 2 report `ragContextExcerptChars`) |

## Markers in full note vs head-only slice

| Text | In full note | In Dec 2 model input (first 2000 chars) |
|------|----------------|----------------------------------------|
| LangGraph orchestration (opening bullet) | yes (@ ~199) | **yes** |
| Idempotency section | yes (@ ~3480) | **no** |
| "OpenMaic no longer uses LangGraph" | yes (@ ~4131) | **no** |
| Pi director loop | yes (@ ~4176) | **no** |

Dec 2 head slice ended around the conceptual Classigoo / Lesson Planner diagram ("Checks content against requirements / Teacher reviews…").

## Failure classification (both OpenMAIC generation arms)

| Stage | Outcome |
|-------|---------|
| Retrieval | **Success** — OpenMAIC note rank 1 in measured pool |
| Context construction | **Failure contributor** — contradictory errata not included |
| Generation | **Likely failure** — model asserted LangGraph-as-current; **cannot** attribute solely to model ignoring text that was never supplied |

## Post-fix note context (within 2000-char note budget)

`truncateNoteContentForRag` keeps opening + closing excerpts and **injects a preserved middle excerpt** when regex markers match (`no longer uses`, `Pi director`, etc.) because OpenMAIC errata sits mid-note (~char 4131), not in the last 400 characters.

Verified: `buildRagContext` for the OpenMAIC snapshot includes both `no longer uses LangGraph` and `Pi director` while total context block stays ~2.2k chars.