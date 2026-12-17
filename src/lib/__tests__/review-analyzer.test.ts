import { afterEach, describe, expect, it, vi } from "vitest";

const { createMock } = vi.hoisted(() => ({
  createMock: vi.fn(),
}));

vi.mock("groq-sdk", () => ({
  default: class GroqMock {
    chat = { completions: { create: createMock } };
  },
}));

import {
  analyzeSemanticReview,
  SemanticReviewError,
} from "@/lib/review-analyzer";

const validRequest = {
  originalRequest: "Build a website where customers can book sessions.",
  supplementalSources: [],
  requirements: [{ id: "R-1", requirement: "Customers can book sessions." }],
  scopeUpdate: "",
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("analyzeSemanticReview", () => {
  it("rejects malformed requests before calling Groq", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-api-key");

    await expect(
      analyzeSemanticReview({ ...validRequest, originalRequest: "short" })
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    } satisfies Partial<SemanticReviewError>);
    expect(createMock).not.toHaveBeenCalled();
  });

  it("rejects invalid AI JSON instead of returning a fabricated report", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-api-key");
    createMock.mockResolvedValue({
      choices: [{ message: { content: "not JSON" } }],
    });

    await expect(analyzeSemanticReview(validRequest)).rejects.toMatchObject({
      code: "INVALID_AI_JSON",
    } satisfies Partial<SemanticReviewError>);
  });

  it("keeps only exact evidence and requirement references from the request", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-api-key");
    createMock.mockResolvedValue({
      choices: [
        {
          message: {
            content: JSON.stringify({
              findings: [
                {
                  kind: "ambiguity",
                  explanation: "The booking target is unspecified.",
                  evidenceQuote: "customers can book sessions",
                  requirementIds: ["R-1", "unknown"],
                },
                {
                  kind: "unsupported",
                  explanation: "This quote was not supplied.",
                  evidenceQuote: "Add automatic billing",
                  requirementIds: ["R-1"],
                },
              ],
              dependencies: [
                { fromId: "R-1", toId: "unknown", reason: "Unrecognized ID." },
                { fromId: "R-1", toId: "R-1", reason: "Self reference." },
              ],
              criteria: [
                { requirementId: "unknown", criterion: "Invented criterion." },
                { requirementId: "R-1", criterion: "Suggested: booking can be completed." },
              ],
              scopeNotes: ["Discuss booking rules with the client."],
            }),
          },
        },
      ],
    });

    const result = await analyzeSemanticReview(validRequest);

    expect(result.findings).toHaveLength(1);
    expect(result.findings[0].requirementIds).toEqual(["R-1"]);
    expect(result.findings[0].evidenceSource).toBe("Original request");
    expect(result.dependencies).toEqual([]);
    expect(result.criteria).toHaveLength(1);
    expect(result.criteria[0].requirementId).toBe("R-1");
    expect(result.scopeNotes).toEqual(["Discuss booking rules with the client."]);
  });
});
