import { describe, expect, it } from "vitest";
import labelled from "../../../tests/fixtures/round3-labelled-requests.json";
import { verifyAiBrief, questionKeys } from "../verification";
import type { ProjectType } from "../schemas";

const cases = labelled.map((item) => {
  const brief = verifyAiBrief({
    projectTitle: item.id, projectSummary: item.source,
    confirmedRequirements: [
      { id: "supported", requirement: item.claim, evidenceQuote: item.evidence, category: "Functional" },
      { id: "unsupported", requirement: item.unsupported, evidenceQuote: item.evidence, category: "Functional" },
    ],
    unclearWording: [], missingInformation: [], deliverables: [], clientQuestions: [],
  }, item.source, item.type as ProjectType);
  const keys = new Set(brief.missingInformation.flatMap((gap) => [gap.questionKey, ...questionKeys(gap.topic)]));
  return { ...item, brief, detected: item.expectedGaps.filter((key) => keys.has(key)), missing: item.expectedGaps.filter((key) => !keys.has(key)) };
});

describe("Round 3 labelled benchmark (deterministic post-processing, not live model)", () => {
  it.each(cases)("$id retains evidence and rejects a changed fact", ({ brief, source, claim, unsupported }) => {
    expect(brief.confirmedRequirements.some((item) => item.requirement === claim)).toBe(true);
    expect(brief.confirmedRequirements.some((item) => item.requirement === unsupported)).toBe(false);
    for (const requirement of brief.confirmedRequirements) {
      expect(source.includes(requirement.evidenceQuote)).toBe(true);
      expect(brief.unclearWording.some((unclear) => unclear.phrase === requirement.evidenceQuote)).toBe(false);
    }
  });
  it("detects at least 90% of the independently listed decision gaps", () => {
    const expected = cases.reduce((sum, item) => sum + item.expectedGaps.length, 0);
    const caught = cases.reduce((sum, item) => sum + item.detected.length, 0);
    console.info(`BENCHMARK: ${caught}/${expected} expected decisions (${(100*caught/expected).toFixed(1)}%); misses: ${JSON.stringify(cases.filter(item => item.missing.length).map(item => ({ id: item.id, missing: item.missing })))}`);
    expect(caught / expected).toBeGreaterThanOrEqual(0.9);
  });
});
