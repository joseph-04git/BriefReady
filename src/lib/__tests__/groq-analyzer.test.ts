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
  analyzeProjectRequest,
  BriefAnalysisError,
  DEFAULT_GROQ_MODEL,
} from "@/lib/groq-analyzer";

const REQUEST =
  "Build a staff portal to organize customer orders and share updates.";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("analyzeProjectRequest schema retry", () => {
  it("retries once after a response fails schema validation", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-api-key");
    vi.stubEnv("GROQ_MODEL", DEFAULT_GROQ_MODEL);
    createMock
      .mockResolvedValueOnce({
        choices: [{ message: { content: '{"projectTitle":"","projectSummary":"Summary"}' } }],
      })
      .mockResolvedValueOnce({
        choices: [
          {
            message: {
              content: JSON.stringify({
                projectTitle: "Staff Order Portal",
                projectSummary: "A portal for staff to organize customer orders.",
              }),
            },
          },
        ],
      });

    const result = await analyzeProjectRequest(REQUEST);

    expect(createMock).toHaveBeenCalledTimes(2);
    expect(result.meta.model).toBe(DEFAULT_GROQ_MODEL);
  });

  it("returns a validation error after the single retry also fails", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-api-key");
    vi.stubEnv("GROQ_MODEL", DEFAULT_GROQ_MODEL);
    createMock.mockResolvedValue({
      choices: [{ message: { content: '{"projectTitle":"","projectSummary":"Summary"}' } }],
    });

    const analysis = analyzeProjectRequest(REQUEST);

    await expect(analysis).rejects.toMatchObject({
      code: "INVALID_AI_RESPONSE",
    } satisfies Partial<BriefAnalysisError>);
    expect(createMock).toHaveBeenCalledTimes(2);
  });

  it("uses clarification answers as separate verified sources and stops repeat questions", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-api-key");
    vi.stubEnv("GROQ_MODEL", DEFAULT_GROQ_MODEL);
    createMock.mockResolvedValueOnce({
      choices: [
        {
          message: {
            content: JSON.stringify({
              projectTitle: "Online Store",
              projectSummary: "An online store with payment support.",
              confirmedRequirements: [
                {
                  requirement: "The payment gateway is Razorpay.",
                  category: "Functional",
                  evidenceQuote: "The payment gateway is Razorpay.",
                },
              ],
              clientQuestions: [
                {
                  question: "Which payment provider should the store use?",
                  priority: "high",
                  category: "Technical",
                  rationale: "It determines checkout integration.",
                },
              ],
            }),
          },
        },
      ],
    });

    const result = await analyzeProjectRequest(
      "Build an online store where customers can pay online.",
      "Website",
      [
        {
          id: "answer-1",
          question: "Which payment gateway should be used?",
          answer: "The payment gateway is Razorpay.",
        },
      ]
    );

    expect(result.brief.confirmedRequirements[0].evidenceSource).toBe(
      "client_clarification"
    );
    expect(
      result.brief.clientQuestions.some((question) =>
        /payment provider/i.test(question.question)
      )
    ).toBe(false);
    expect(createMock).toHaveBeenCalledTimes(1);
    const requestMessages = createMock.mock.calls[0][0].messages as Array<{
      content: string;
    }>;
    expect(requestMessages[1].content).toContain("originalClientRequest");
    expect(requestMessages[1].content).toContain("clientClarificationAnswers");
  });
});

describe("Round 3 provider error recovery", () => {
  it("retries a provider-native json_validate_failed error once", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-api-key");
    createMock.mockRejectedValueOnce({ status: 400, error: { error: { code: "json_validate_failed", failed_generation: "private client text" } } })
      .mockResolvedValueOnce({ choices: [{ message: { content: JSON.stringify({ projectTitle: "Recovered brief", projectSummary: "A portal for staff orders." }) } }] });
    const result = await analyzeProjectRequest(REQUEST);
    expect(result.brief.projectTitle).toBe("Recovered brief");
    expect(createMock).toHaveBeenCalledTimes(2);
    expect(createMock.mock.calls[1][0].messages).not.toEqual(createMock.mock.calls[0][0].messages);
  });
  it("returns a sanitized failure after the second provider JSON error", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-api-key");
    createMock.mockRejectedValue({ status: 400, error: { code: "json_validate_failed", failed_generation: "private client text" } });
    await expect(analyzeProjectRequest(REQUEST)).rejects.toMatchObject({ code: "INVALID_AI_RESPONSE", status: 502 });
    expect(createMock).toHaveBeenCalledTimes(2);
  });
  it("does not retry rate limiting or leak provider content", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-api-key");
    createMock.mockRejectedValue({ status: 429, error: { message: "private client input" } });
    await expect(analyzeProjectRequest(REQUEST)).rejects.toMatchObject({ code: "GROQ_RATE_LIMIT", status: 429 });
    expect(createMock).toHaveBeenCalledTimes(1);
  });
});
