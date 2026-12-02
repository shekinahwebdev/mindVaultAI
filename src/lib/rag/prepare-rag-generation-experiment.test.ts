import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  GENERATION_EVAL_THRESHOLDS,
  prepareRagGenerationExperimentArms,
} from "./prepare-rag-generation-experiment";

describe("prepareRagGenerationExperimentArms", () => {
  it("dedupes identical nestjs retrieval across 0.60/0.50/0.45", () => {
    const { arms, uniqueGenerationArms } = prepareRagGenerationExperimentArms();
    const nestArms = arms.filter((a) => a.caseId === "live-nestjs-ec2-postgres");
    assert.equal(nestArms.length, GENERATION_EVAL_THRESHOLDS.length);
    assert.ok(nestArms.every((a) => a.requiresGeneration));
    const fps = new Set(nestArms.map((a) => a.inputFingerprint));
    assert.equal(fps.size, 1);
    assert.ok(uniqueGenerationArms.some((a) => a.caseId === "live-nestjs-ec2-postgres"));
  });

  it("OpenMAIC two-stage abstains at 0.50 but not 0.45", () => {
    const { arms } = prepareRagGenerationExperimentArms();
    const pipeline = arms.filter((a) => a.caseId === "live-openmaic-two-stage-pipeline");
    const at50 = pipeline.find((a) => a.threshold === 0.5)!;
    const at45 = pipeline.find((a) => a.threshold === 0.45)!;
    assert.equal(at50.retrievalAbstained, true);
    assert.equal(at45.retrievalAbstained, false);
  });

  it("LangGraph has distinct fingerprints at 0.50 vs 0.45", () => {
    const { arms } = prepareRagGenerationExperimentArms();
    const lg = arms.filter((a) => a.caseId === "live-openmaic-langgraph" && a.requiresGeneration);
    assert.equal(lg.length, 2);
    assert.notEqual(lg[0]!.inputFingerprint, lg[1]!.inputFingerprint);
  });
});