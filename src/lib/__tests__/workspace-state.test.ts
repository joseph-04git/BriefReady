import { describe, expect, it } from "vitest";
import {
  AnalyzeApiSuccess,
  AiBriefResponse,
} from "@/lib/schemas";
import { verifyAiBrief } from "@/lib/verification";
import { compareScopeRequests } from "@/lib/project-domain";
import {
  addClarificationAnswer,
  addWorkspaceVersion,
  buildClarificationContext,
  createWorkspaceProject,
  filterResolvedQuestions,
  mergeBriefsPreservingRequirements,
  reconcileClarifications,
  restoreWorkspaceVersion,
  updateApprovedBaseline,
} from "@/lib/workspace-state";

const SOURCE =
  "Customers can browse products, add items to a shopping cart, and complete online payments.";

function makeResult(
  overrides: Partial<AiBriefResponse> = {}
): AnalyzeApiSuccess {
  const analysis: AiBriefResponse = {
    projectTitle: "Clothing Store",
    projectSummary: "An online clothing store.",
    confirmedRequirements: [
      {
        requirement: "Customers can browse products.",
        category: "Functional",
        evidenceQuote: "browse products",
      },
    ],
    unclearWording: [],
    missingInformation: [],
    deliverables: [],
    clientQuestions: [
      {
        id: "q-old",
        question: "Which payment gateway should the store use?",
        priority: "high",
        category: "Technical",
        rationale: "It determines checkout integration.",
      },
    ],
    ...overrides,
  };
  const verified = verifyAiBrief(analysis, SOURCE, "Website");
  return {
    brief: {
      ...verified,
      clientQuestions: [
        {
          id: "q-old",
          question: "Which payment gateway should the store use?",
          priority: "high",
          category: "Technical",
          rationale: "It determines checkout integration.",
        },
      ],
    },
    meta: {
      model: "openai/gpt-oss-120b",
      projectType: "Website",
      analyzedAt: "2026-12-15T00:00:00.000Z",
    },
  };
}

describe("local workspace project state", () => {
  it("keeps the original source separate and carries cumulative client answers", () => {
    const project = createWorkspaceProject(makeResult(), SOURCE);
    const firstThread = project.clarifications.find(
      (thread) => thread.topicKey === "payment-provider"
    );
    expect(firstThread).toBeDefined();
    if (!firstThread) return;
    const answered = addClarificationAnswer(firstThread, "Use Razorpay.");
    const next = {
      ...project,
      clarifications: [answered],
    };

    expect(next.originalRequest).toBe(SOURCE);
    expect(buildClarificationContext(next.clarifications)).toEqual([
      expect.objectContaining({
        question: "Which payment gateway should the store use?",
        answer: "Use Razorpay.",
      }),
    ]);
  });

  it("reconciles repeated questions to their existing stable thread", () => {
    const project = createWorkspaceProject(makeResult(), SOURCE);
    const existingThread = project.clarifications.find(
      (thread) => thread.topicKey === "payment-provider"
    );
    expect(existingThread).toBeDefined();
    if (!existingThread) return;
    const answered = addClarificationAnswer(
      existingThread,
      "Use Razorpay."
    );
    const previousCount = project.clarifications.length;
    const reconciled = reconcileClarifications([answered], [
      {
        id: "new-ai-id",
        question: "Which payment provider should online checkout use?",
        priority: "high",
        category: "Technical",
        rationale: "It determines checkout integration.",
      },
    ]);

    const paymentThread = reconciled.find(
      (thread) => thread.topicKey === "payment-provider"
    );
    expect(reconciled).toHaveLength(previousCount);
    expect(paymentThread?.id).toBe(answered.id);
    expect(paymentThread?.answers).toHaveLength(1);
    expect(paymentThread?.status).toBe("partially_resolved");
  });

  it("filters resolved topics but retains partially resolved questions", () => {
    const project = createWorkspaceProject(makeResult(), SOURCE);
    const paymentThread = project.clarifications.find(
      (thread) => thread.topicKey === "payment-provider"
    );
    expect(paymentThread).toBeDefined();
    if (!paymentThread) return;
    const resolved = {
      ...paymentThread,
      status: "resolved" as const,
    };
    expect(
      filterResolvedQuestions(project.result.brief.clientQuestions, [resolved])
    ).not.toContainEqual(
      expect.objectContaining({ question: expect.stringMatching(/payment/i) })
    );
    expect(
      filterResolvedQuestions(project.result.brief.clientQuestions, [
        addClarificationAnswer(
          { ...resolved, status: "partially_resolved" },
          "The client is still checking."
        ),
      ]).some((item) => /payment/i.test(item.question))
    ).toBe(true);
  });

  it("preserves previously confirmed requirements when merging a reanalysis", () => {
    const original = makeResult();
    const next = makeResult({ confirmedRequirements: [] });
    const merged = mergeBriefsPreservingRequirements(
      original.brief,
      next.brief
    );

    expect(merged.confirmedRequirements).toEqual(
      original.brief.confirmedRequirements
    );
    expect(merged.verification.verifiedRequirementsCount).toBe(1);
  });

  it("preserves user wording suggestions when the brief is reanalyzed", () => {
    const base = makeResult();
    const previous = {
      ...base.brief,
      confirmedRequirements: base.brief.confirmedRequirements.map((item) => ({
        ...item,
        userSuggestedWording: "Customers can browse a curated product list.",
      })),
      unclearWording: [
        {
          id: "unclear-1",
          phrase: "modern",
          quoteVerified: true,
          matchStatus: "exact" as const,
          issue: "The style is subjective.",
          clarificationNeeded: "Which design references should be followed?",
          userSuggestedClarification: "Ask for two reference websites.",
        },
      ],
      missingInformation: [
        {
          id: "missing-1",
          topic: "Email service",
          whyItMatters: "The service determines delivery.",
          suggestedDecision: "Choose an email provider.",
          userSuggestedDecision: "Ask which provider is already contracted.",
          priority: "medium" as const,
          source: "ai" as const,
        },
      ],
      deliverables: [
        {
          id: "deliverable-1",
          title: "Booking website",
          description: "A website for booking sessions.",
          userSuggestedTitle: "Session booking portal",
          userSuggestedDescription: "Responsive booking flows for clients.",
          evidenceQuote: "book sessions",
          quoteVerified: true,
          matchStatus: "exact" as const,
          source: "explicit_request" as const,
          completed: true,
        },
      ],
      clientQuestions: base.brief.clientQuestions.map((item) => ({
        ...item,
        userSuggestedQuestion: "Which payment provider is approved?",
      })),
    };
    const next = {
      ...previous,
      confirmedRequirements: previous.confirmedRequirements.map((item) => ({
        ...item,
        userSuggestedWording: undefined,
      })),
      unclearWording: previous.unclearWording.map((item) => ({
        ...item,
        userSuggestedClarification: undefined,
      })),
      missingInformation: previous.missingInformation.map((item) => ({
        ...item,
        userSuggestedDecision: undefined,
      })),
      deliverables: previous.deliverables.map((item) => ({
        ...item,
        userSuggestedTitle: undefined,
        userSuggestedDescription: undefined,
      })),
      clientQuestions: previous.clientQuestions.map((item) => ({
        ...item,
        userSuggestedQuestion: undefined,
      })),
    };
    const merged = mergeBriefsPreservingRequirements(previous, next);

    expect(merged.confirmedRequirements[0].userSuggestedWording).toContain(
      "curated"
    );
    expect(merged.unclearWording[0].userSuggestedClarification).toContain(
      "reference websites"
    );
    expect(merged.missingInformation[0].userSuggestedDecision).toContain(
      "already contracted"
    );
    expect(merged.deliverables[0].userSuggestedTitle).toBe(
      "Session booking portal"
    );
    expect(merged.deliverables[0].completed).toBe(true);
    expect(merged.clientQuestions[0].userSuggestedQuestion).toContain(
      "approved"
    );
  });

  it("stores named versions and restores a selected previous brief", () => {
    const project = createWorkspaceProject(makeResult(), SOURCE);
    const saved = addWorkspaceVersion(project, "Kickoff draft");
    const restored = restoreWorkspaceVersion(saved, saved.versions[0].id);

    expect(saved.versions[1].name).toBe("Kickoff draft");
    expect(restored?.result).toEqual(saved.versions[0].result);
  });

  it("updates the approved baseline only after an explicit acceptance", () => {
    const project = createWorkspaceProject(makeResult(), SOURCE);
    const pending = {
      id: "SC-android",
      kind: "added" as const,
      feature: "Android application",
      description: "A new mobile application was requested.",
      evidenceQuote: "Android application",
      severity: "high" as const,
      recommendation: "Discuss dependencies.",
      status: "pending" as const,
    };
    const withChange = { ...project, scopeChanges: [pending] };
    const discussed = updateApprovedBaseline(withChange, pending.id, "discuss");
    expect(discussed.approvedBaseline).toBe(project.approvedBaseline);
    const accepted = updateApprovedBaseline(withChange, pending.id, "accepted");
    expect(accepted.approvedBaseline).toContain(pending.evidenceQuote);
    expect(accepted.scopeChanges[0].status).toBe("accepted");
  });

  it("replaces accepted generic scope changes in the approved baseline", () => {
    const project = createWorkspaceProject(makeResult(), SOURCE);
    const oldRequest =
      "Customers can browse products and filter products by category.";
    const revisedRequest =
      "Customers can browse products and filter products by brand.";
    const change = compareScopeRequests(
      oldRequest,
      revisedRequest,
      "complete"
    ).find((item) => item.kind === "modified");
    expect(change).toBeDefined();
    if (!change) return;

    const withChange = {
      ...project,
      approvedBaseline: oldRequest,
      scopeChanges: [change],
    };
    const accepted = updateApprovedBaseline(
      withChange,
      change.id,
      "accepted"
    );

    expect(accepted.approvedBaseline).toContain("by brand");
    expect(accepted.approvedBaseline).not.toContain("by category");
  });

  it("removes a generic requirement only after accepting the detected removal", () => {
    const project = createWorkspaceProject(makeResult(), SOURCE);
    const oldRequest = "Customers can browse products.";
    const change = compareScopeRequests(
      oldRequest,
      "The updated site should show product availability.",
      "complete"
    ).find((item) => item.kind === "removed");
    expect(change).toBeDefined();
    if (!change) return;

    const accepted = updateApprovedBaseline(
      {
        ...project,
        approvedBaseline: oldRequest,
        scopeChanges: [change],
      },
      change.id,
      "accepted"
    );

    expect(accepted.approvedBaseline).not.toContain("Customers can browse products");
  });
});
