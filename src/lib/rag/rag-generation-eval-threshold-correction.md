# RAG note retrieval — 0.50 threshold correction

## Incorrect prior claim

The prior summary stated that **both OpenMAIC queries** would recover at **0.50**. That is wrong.

| Query | Relevant note similarity | Passes 0.50? |
|-------|--------------------------|--------------|
| `live-openmaic-two-stage-pipeline` | **0.451192** | **No** — still retrieval-stage abstention |
| `live-openmaic-langgraph` | **0.577562** | **Yes** |

Source: `reports/retrieval-eval/controlled-live-2026-12-02T17-13-46-902Z.json` → `perQueryMeasuredCandidates`.

## Queries newly recovered at 0.50 vs 0.60 (labeled-relevant only)

Exactly **three** queries move from abstention @0.60 to at least one note in evidence @0.50:

1. **`live-openmaic-langgraph`** — `cmvi2nbjx…` @ **0.577562**
2. **`live-veriattend-trust-attendance`** — `cmui4amr…` @ **0.510792**
3. **`live-python-score-analyzer`** — `cmuh2neco…` @ **0.559071**

At **0.50**, only **`live-openmaic-two-stage-pipeline`** remains among labeled-relevant abstentions (OpenMAIC @ 0.451).

## Distinction

- **Retrieval-stage abstention** @0.50 for two-stage OpenMAIC is expected until **≤0.45** (note-only measured path).
- **0.50** is not a universal fix for “OpenMAIC” — it fixes LangGraph phrasing only among the two OpenMAIC-labeled cases.