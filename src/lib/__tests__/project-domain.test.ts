import { describe, expect, it } from "vitest";
import {
  AiBriefResponse,
  VerifiedProjectBrief,
} from "@/lib/schemas";
import {
  buildRequirementLedger,
  calculateReadiness,
  classifyRequirement,
  compareScopeRequests,
  deriveSuggestedDependencies,
  detectRequirementContradictions,
  detectUnresolvedProjectDecisions,
  extractProjectConstraints,
  generateAcceptanceCriterion,
  splitCompoundRequirement,
  validateDependencyGraph,
} from "@/lib/project-domain";
import { verifyAiBrief } from "@/lib/verification";

const CLOTHING_REQUEST =
  "Build an online clothing store where shoppers can create accounts, browse products, add items to a shopping cart, and complete online payments. Budget is ₹25,000. Use Razorpay for the payment gateway and Vercel for hosting. Launch deadline is 30 January 2027.";

function makeVerifiedBrief(
  overrides: Partial<VerifiedProjectBrief> = {}
): VerifiedProjectBrief {
  return {
    projectTitle: "Clothing Store",
    projectSummary: "An online store for clothing.",
    confirmedRequirements: [],
    flaggedAssumptions: [],
    unclearWording: [],
    missingInformation: [],
    deliverables: [],
    clientQuestions: [],
    verification: {
      totalClaimsEvaluated: 0,
      verifiedRequirementsCount: 0,
      flaggedAssumptionsCount: 0,
      verifiedQuotesCount: 0,
      unverifiedQuotesCount: 0,
      deterministicGapsAdded: 0,
      filteredQuestionsCount: 0,
      warnings: [],
    },
    ...overrides,
  };
}

describe("project requirement modeling", () => {
  it("splits clear compound actions into independently testable requirements", () => {
    expect(
      splitCompoundRequirement(
        "Shoppers can create accounts, browse products, add items to a cart, and complete payments."
      )
    ).toEqual([
      "Shoppers can create accounts",
      "Shoppers can browse products",
      "Shoppers can add items to a cart",
      "Shoppers can complete payments",
    ]);
  });

  it("classifies budget and deadline as project constraints", () => {
    expect(classifyRequirement("The project budget is ₹25,000.")).toBe(
      "Project constraint"
    );
    expect(classifyRequirement("The launch deadline is 30 January 2027.")).toBe(
      "Project constraint"
    );
    expect(classifyRequirement("The page must meet accessibility requirements.")).toBe(
      "Non-functional"
    );
    expect(classifyRequirement("Increase customer retention.")).toBe("Business");
  });

  it("extracts budget and deadline constraints with exact source evidence", () => {
    expect(extractProjectConstraints(CLOTHING_REQUEST)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "Budget",
          value: "₹25,000",
          evidenceQuote: "Budget is ₹25,000",
        }),
        expect.objectContaining({
          kind: "Deadline",
          value: "30 January 2027",
          evidenceQuote: "Launch deadline is 30 January 2027",
        }),
      ])
    );
  });

  it("atomizes verified requirements but never confirms approximate evidence", () => {
    const source =
      "Shoppers can create accounts, browse products, and pay online.";
    const aiBrief: AiBriefResponse = {
      projectTitle: "Clothing Store",
      projectSummary: "An online clothing store.",
      confirmedRequirements: [
        {
          requirement:
            "Shoppers can create accounts, browse products, and pay online",
          category: "Functional",
          evidenceQuote:
            "Shoppers can create accounts, browse products, and pay online",
        },
      ],
      unclearWording: [],
      missingInformation: [],
      deliverables: [],
      clientQuestions: [],
    };
    const verified = verifyAiBrief(aiBrief, source);
    const ledger = buildRequirementLedger(verified, source);

    expect(ledger).toHaveLength(3);
    expect(ledger.every((item) => item.verified)).toBe(true);
    expect(
      ledger.every((item) => item.evidenceQuote === source.slice(0, -1))
    ).toBe(true);
    expect(new Set(ledger.map((item) => item.id)).size).toBe(3);
  });

  it("detects explicit undecided payment gateway information", () => {
    expect(
      detectUnresolvedProjectDecisions(
        "The payment gateway has not been decided yet."
      )
    ).toEqual([
      expect.objectContaining({ topic: "Payment gateway" }),
    ]);
    expect(detectUnresolvedProjectDecisions(CLOTHING_REQUEST)).toEqual([]);
  });

  it("does not repeat answered budget, payment, hosting, or launch questions", () => {
    const aiBrief: AiBriefResponse = {
      projectTitle: "Clothing Store",
      projectSummary: "An online clothing store.",
      confirmedRequirements: [],
      unclearWording: [],
      missingInformation: [
        {
          topic: "Budget",
          whyItMatters: "Budget affects scope.",
          suggestedDecision: "Confirm the budget.",
          priority: "high",
        },
        {
          topic: "Payment gateway",
          whyItMatters: "The gateway affects checkout.",
          suggestedDecision: "Choose a provider.",
          priority: "high",
        },
        {
          topic: "Hosting provider",
          whyItMatters: "Hosting affects deployment.",
          suggestedDecision: "Choose a host.",
          priority: "medium",
        },
        {
          topic: "Launch deadline",
          whyItMatters: "The date affects delivery.",
          suggestedDecision: "Confirm the date.",
          priority: "high",
        },
      ],
      deliverables: [],
      clientQuestions: [
        {
          question: "Which payment provider should the online store use?",
          priority: "high",
          category: "Technical",
          rationale: "It affects checkout.",
        },
        {
          question: "What budget range should the project stay within?",
          priority: "high",
          category: "Budget",
          rationale: "It affects scope.",
        },
        {
          question: "Where should the application be hosted?",
          priority: "medium",
          category: "Technical",
          rationale: "It affects deployment.",
        },
        {
          question: "What is the target launch date?",
          priority: "high",
          category: "Timeline",
          rationale: "It affects planning.",
        },
      ],
    };

    const verified = verifyAiBrief(aiBrief, CLOTHING_REQUEST, "Website");
    const decisionText = verified.missingInformation
      .map((item) => item.topic)
      .join(" ");
    const questionText = verified.clientQuestions
      .map((item) => item.question)
      .join(" ");

    expect(decisionText).not.toMatch(/budget|payment provider|hosting|deadline/i);
    expect(questionText).not.toMatch(/budget|payment provider|hosted|launch date/i);
  });

  it("retains a gateway clarification when the client explicitly says it is undecided", () => {
    const source =
      "The store needs online payments, but the payment gateway has not been decided yet.";
    const verified = verifyAiBrief(
      {
        projectTitle: "Online Store",
        projectSummary: "A store with online payment support.",
        confirmedRequirements: [],
        unclearWording: [],
        missingInformation: [],
        deliverables: [],
        clientQuestions: [],
      },
      source,
      "Website"
    );

    expect(
      verified.missingInformation.some((item) =>
        /payment provider/i.test(item.topic)
      )
    ).toBe(true);
    expect(
      verified.clientQuestions.some((item) =>
        /payment provider/i.test(item.question)
      )
    ).toBe(true);
  });
});

describe("scope and readiness", () => {
  it("detects all five clothing-store additions without treating silence as removal", () => {
    const changes = compareScopeRequests(
      CLOTHING_REQUEST,
      "Add an Android application, WhatsApp notifications, AI recommendations, multilingual support, and a loyalty points system.",
      "incremental"
    );

    expect(changes).toHaveLength(5);
    expect(changes.every((change) => change.kind === "added")).toBe(true);
    expect(changes.every((change) => change.status === "pending")).toBe(true);
    expect(changes.map((change) => change.feature)).toEqual(
      expect.arrayContaining([
        "Android application",
        "WhatsApp notifications",
        "AI recommendations",
        "Multilingual support",
        "Loyalty points",
      ])
    );
  });

  it("detects removals only for complete revised briefs", () => {
    const baseline = `${CLOTHING_REQUEST} Include loyalty points.`;
    expect(compareScopeRequests(baseline, "Use Vercel for hosting.", "incremental")).toEqual(
      []
    );
    expect(
      compareScopeRequests(baseline, "Use Vercel for hosting.", "complete")
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "removed", feature: "Loyalty points" }),
      ])
    );
  });

  it("keeps readiness stable when only the requirement count changes", () => {
    const original = makeVerifiedBrief({
      confirmedRequirements: [
        {
          id: "FR-1",
          requirement: "Customers can browse products.",
          category: "Functional",
          evidenceQuote: "browse products",
          quoteVerified: true,
          matchStatus: "exact",
        },
      ],
      verification: {
        totalClaimsEvaluated: 1,
        verifiedRequirementsCount: 1,
        flaggedAssumptionsCount: 0,
        verifiedQuotesCount: 1,
        unverifiedQuotesCount: 0,
        deterministicGapsAdded: 0,
        filteredQuestionsCount: 0,
        warnings: [],
      },
    });
    const splitOnly = makeVerifiedBrief({
      ...original,
      confirmedRequirements: [
        ...original.confirmedRequirements,
        {
          ...original.confirmedRequirements[0],
          id: "FR-2",
          requirement: "Customers can view products.",
        },
      ],
    });

    expect(calculateReadiness(splitOnly).score).toBe(
      calculateReadiness(original).score
    );
  });

  it("does not mistake compatible capabilities for contradictions", () => {
    const items = [
      {
        id: "FR-1",
        sourceId: "1",
        requirement: "Customers can register.",
        category: "Functional" as const,
        evidenceQuote: "customers can register",
        evidenceStatus: "exact" as const,
        verified: true,
        confidence: 1,
      },
      {
        id: "FR-2",
        sourceId: "2",
        requirement: "Guests can check out.",
        category: "Functional" as const,
        evidenceQuote: "guests can check out",
        evidenceStatus: "exact" as const,
        verified: true,
        confidence: 1,
      },
    ];

    expect(detectRequirementContradictions(items)).toEqual([]);
  });

  it("detects explicit opposites without confusing different capabilities", () => {
    const items = [
      {
        id: "FR-1",
        sourceId: "1",
        requirement: "Customers can register.",
        category: "Functional" as const,
        evidenceQuote: "customers can register",
        evidenceStatus: "exact" as const,
        verified: true,
        confidence: 1,
      },
      {
        id: "FR-2",
        sourceId: "2",
        requirement: "Customers cannot register.",
        category: "Functional" as const,
        evidenceQuote: "customers cannot register",
        evidenceStatus: "exact" as const,
        verified: true,
        confidence: 1,
      },
    ];

    expect(detectRequirementContradictions(items)).toHaveLength(1);
  });

  it("suggests dependencies, validates references and reports cycles", () => {
    const items = [
      {
        id: "FR-cart",
        sourceId: "cart",
        requirement: "Shoppers can add products to a cart.",
        category: "Functional" as const,
        evidenceQuote: "Verified source requirement",
        evidenceStatus: "exact" as const,
        verified: true,
        confidence: 1,
      },
      {
        id: "FR-payment",
        sourceId: "payment",
        requirement: "Shoppers can pay online at checkout.",
        category: "Functional" as const,
        evidenceQuote: "Verified source requirement",
        evidenceStatus: "exact" as const,
        verified: true,
        confidence: 1,
      },
    ];
    const suggested = deriveSuggestedDependencies(items);
    expect(suggested).toHaveLength(1);
    expect(suggested[0].confidence).toBe("suggested");

    const validation = validateDependencyGraph(
      ["FR-cart", "FR-payment"],
      [
        ...suggested,
        {
          ...suggested[0],
          id: "DEP-reverse",
          fromId: "FR-payment",
          toId: "FR-cart",
        },
        {
          ...suggested[0],
          id: "DEP-invalid",
          fromId: "FR-payment",
          toId: "missing",
        },
      ]
    );
    expect(validation.invalidEdges).toHaveLength(1);
    expect(validation.cycles).toContainEqual(["FR-cart", "FR-payment", "FR-cart"]);
  });

  it("generates actionable acceptance criteria as unapproved suggestions", () => {
    const criterion = generateAcceptanceCriterion({
      id: "FR-cart",
      sourceId: "cart",
      requirement: "Shoppers can add items to a shopping cart.",
      category: "Functional",
      evidenceQuote: "add items to a shopping cart",
      evidenceStatus: "exact",
      verified: true,
      confidence: 1,
    });

    expect(criterion.text).toContain("Given");
    expect(criterion.text).toContain("when they add it to the cart");
    expect(criterion.status).toBe("suggested");
    expect(criterion.text).toContain("subject to client approval");
  });

  it("detects added and modified capabilities from full revised briefs", () => {
    const baseline =
      "Customers can browse products. Customers can add products to a cart.";
    const revised =
      "Customers can browse products by category. Customers can add products to a cart. Customers can save favorites.";
    const changes = compareScopeRequests(baseline, revised, "complete");

    expect(changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "modified" }),
        expect.objectContaining({ kind: "added" }),
      ])
    );
  });
});
