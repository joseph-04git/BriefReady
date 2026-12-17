import { describe, expect, it } from "vitest";
import { verifyAiBrief, questionKeys } from "../verification";
import { buildRequirementLedger, extractProjectConstraints, classifyRequirement, getDependencyNodes, deriveSuggestedDependencies, layoutDependencyGraph, validateDependencyGraph } from "../project-domain";
import { applyClientAnswer, createWorkspaceProject } from "../workspace-state";
import type { AiBriefResponse } from "../schemas";

const SOURCE = [
  "I want an Android application for hospital appointment booking.",
  "Patients should register, search for doctors, book appointments",
  "and receive reminders. Doctors should manage their availability.",
  "The budget is ₹80,000 and the deadline is 45 days.",
  "I haven't decided the payment system or notification method.",
].join("\n");
const actions = [
  ["Patients should register", "Patients should register"],
  ["Patients should search for doctors", "search for doctors"],
  ["Patients should book appointments", "book appointments"],
  ["Patients should receive reminders", "receive reminders"],
];
function brief(overrides: Partial<AiBriefResponse> = {}): AiBriefResponse {
  return {
    projectTitle: "Hospital Appointment Booking Android App",
    projectSummary: "An Android booking application.",
    confirmedRequirements: [...actions.map(([requirement, evidenceQuote], i) => ({ id: `r-${i}`, requirement, evidenceQuote, category: "Functional" })), {
      id: "r-doctors", requirement: "Doctors should manage their availability", evidenceQuote: "Doctors should manage their availability.", category: "Non-functional",
    }],
    unclearWording: [], missingInformation: [], deliverables: [], clientQuestions: [],
    ...overrides,
  };
}

describe("Live Round 3 recording regressions", () => {
  it("recovers the inherited subject from line-wrapped coordinated actions", () => {
    const result = verifyAiBrief(brief(), SOURCE, "Mobile application");
    const ledger = buildRequirementLedger(result, SOURCE);
    for (const [text] of actions) {
      const req = result.confirmedRequirements.find((x) => x.requirement === text);
      expect(req, `confirmed ${text}`).toBeDefined();
      expect(SOURCE.includes(req!.evidenceQuote)).toBe(true);
      expect(ledger.find((x) => x.requirement === text)?.verified).toBe(true);
    }
    expect(result.flaggedAssumptions).toHaveLength(0);
  });

  it("does not use a short action quote for a different actor, action or number", () => {
    const result = verifyAiBrief(brief({
      confirmedRequirements: [
        { requirement: "Doctors should receive reminders", evidenceQuote: "receive reminders", category: "Functional" },
        { requirement: "Patients should cancel appointments", evidenceQuote: "book appointments", category: "Functional" },
        { requirement: "Patients should book 100 appointments", evidenceQuote: "book appointments", category: "Functional" },
      ],
    }), SOURCE, "Mobile application");
    expect(result.confirmedRequirements).toHaveLength(0);
    expect(result.flaggedAssumptions).toHaveLength(3);
  });

  it("categorizes clinician scheduling as functional without changing technical uptime", () => {
    const result = verifyAiBrief(brief(), SOURCE, "Mobile application");
    expect(result.confirmedRequirements.find((r) => r.id === "r-doctors")?.category).toBe("Functional");
    expect(classifyRequirement("Doctors should manage their availability")).toBe("Functional");
    expect(classifyRequirement("The API must maintain 99.9% availability")).toBe("Non-functional");
  });

  it("never extracts a comma or a word ending in rs as Indian currency", () => {
    expect(extractProjectConstraints(SOURCE).filter((x) => x.kind === "Budget").map((x) => x.value)).toEqual(["₹80,000"]);
    expect(extractProjectConstraints("Doctors, teachers, users, and printers, are supported.")).toEqual([]);
    expect(extractProjectConstraints("Budget is Rs. 80,000.")).toEqual([expect.objectContaining({ kind: "Budget", value: "Rs. 80,000" })]);
  });

  it("preserves an explicit relative deadline as a source-linked constraint", () => {
    expect(extractProjectConstraints(SOURCE).filter((x) => x.kind === "Deadline")).toEqual([
      expect.objectContaining({ value: "45 days", evidenceQuote: "deadline is 45 days" }),
    ]);
    expect(extractProjectConstraints("The deadline is not 45 days.")).toEqual([]);
  });

  it("keeps notification timing and notification delivery channel as separate decisions", () => {
    const result = verifyAiBrief(brief({
      missingInformation: [
        { topic: "Notification method", whyItMatters: "Choose a delivery channel.", suggestedDecision: "Decide SMS or push.", priority: "medium" },
        { topic: "Attendance notification threshold", whyItMatters: "Choose when to notify.", suggestedDecision: "Set the threshold.", priority: "high" },
      ],
      clientQuestions: [],
    }), "Build an Android student attendance application with low attendance notifications. Decide the notification method and notification threshold later.", "Mobile application");
    expect(result.clientQuestions.some((x) => questionKeys(x.question).includes("notification-method"))).toBe(true);
    expect(result.clientQuestions.some((x) => questionKeys(x.question).includes("notification-threshold"))).toBe(true);
  });

  it("deduplicates payment, reminder channel and store-release aliases and syncs the linked decision", () => {
    const gaps = ["Payment system selection", "Payment gateway choice", "Notification method for reminders", "Appointment reminder channel", "App-store release process", "Google Play Store submission"];
    const questions = [
      "Which payment system should be integrated, if any?",
      "Which payment gateway is preferred?",
      "What notification method should be used for appointment reminders (push, SMS, email, etc.)?",
      "Which appointment reminder channel should be used?",
      "Who will be responsible for the Google Play Store submission and what assets are available?",
      "What should be agreed for app-store release process?",
    ];
    const result = verifyAiBrief(brief({
      missingInformation: gaps.map((topic, i) => ({ id: `gap-${i}`, topic, whyItMatters: "Scope needs a decision.", suggestedDecision: "Ask the client.", priority: "high" })),
      clientQuestions: questions.map((question, i) => ({ id: `q-${i}`, question, rationale: "Scope needs a decision.", category: "Scope", priority: "high" })),
    }), SOURCE, "Mobile application");
    for (const key of ["payment-provider", "notification-method", "app-store-release"]) {
      expect(result.missingInformation.filter((g) => questionKeys(g.topic).includes(key))).toHaveLength(1);
      const matching = result.clientQuestions.filter((q) => questionKeys(q.question).includes(key));
      expect(matching).toHaveLength(1);
      expect(matching[0].relatedMissingId).toBeDefined();
      expect(matching[0].questionKey).toBe(key);
    }
    const project = createWorkspaceProject({ brief: result, meta: { model: "mock", projectType: "Mobile application", analyzedAt: new Date().toISOString() } }, SOURCE);
    const thread = project.clarifications.find((x) => x.topicKey === "payment-provider")!;
    const updated = applyClientAnswer(project, thread.id, "Razorpay is the payment gateway.");
    expect(updated.success).toBe(true);
    if (updated.success) {
      expect(updated.project.result.brief.clientQuestions.some((q) => questionKeys(q.question).includes("payment-provider"))).toBe(false);
      expect(updated.project.result.brief.missingInformation.some((g) => questionKeys(g.topic).includes("payment-provider"))).toBe(false);
    }
  });
});

describe("Dependency map regression", () => {
  it("maps the recorded hospital workflow from verified source requirements", () => {
    const nodes = getDependencyNodes(buildRequirementLedger(verifyAiBrief(brief(), SOURCE, "Mobile application"), SOURCE));
    const edges = deriveSuggestedDependencies(nodes);
    const id = (text: string) => nodes.find((node) => node.requirement.includes(text))!.id;
    expect(nodes).toHaveLength(5);
    expect(edges.map(({ fromId, toId }) => [fromId, toId])).toEqual(expect.arrayContaining([
      [id("search for doctors"), id("book appointments")],
      [id("manage their availability"), id("book appointments")],
      [id("book appointments"), id("receive reminders")],
    ]));
    expect(edges).toHaveLength(3);
    expect(edges.every((edge) => edge.confidence === "suggested")).toBe(true);
    expect(validateDependencyGraph(nodes.map((node) => node.id), edges)).toEqual({ invalidEdges: [], cycles: [] });
    const layout = layoutDependencyGraph(nodes.map((node) => node.id), edges);
    for (const edge of edges) {
      expect(layout.positions.get(edge.fromId)!.x + layout.nodeWidth).toBeLessThan(layout.positions.get(edge.toId)!.x);
    }
    expect(layout.positions.size).toBe(5);
  });

  it("renders standalone nodes without inventing edges", () => {
    const nodes = getDependencyNodes(buildRequirementLedger(verifyAiBrief(brief(), SOURCE, "Mobile application"), SOURCE))
      .filter((node) => !/appointment|reminders/i.test(node.requirement));
    const edges = deriveSuggestedDependencies(nodes);
    expect(edges).toEqual([]);
    const layout = layoutDependencyGraph(nodes.map((node) => node.id), edges);
    expect(layout.positions.size).toBe(nodes.length);
    expect(nodes.length).toBeGreaterThan(0);
    expect(new Set([...layout.positions.values()].map((p) => p.y)).size).toBe(nodes.length);
  });

  it("excludes unsupported assumptions, project constraints and negated dependencies", () => {
    const nodes = getDependencyNodes(buildRequirementLedger(verifyAiBrief(brief(), SOURCE, "Mobile application"), SOURCE));
    const booking = nodes.find((node) => node.requirement.includes("book appointments"))!;
    const reminder = nodes.find((node) => node.requirement.includes("receive reminders"))!;
    expect(deriveSuggestedDependencies([{ ...booking, verified: false }, reminder])).toEqual([]);
    expect(deriveSuggestedDependencies([{ ...booking, requirement: "Patients cannot book appointments" }, reminder])).toEqual([]);
    expect(getDependencyNodes([{ ...booking, category: "Project constraint" }, { ...reminder, verified: false }])).toEqual([]);
  });

  it("does not produce duplicate or cyclic edges when matching competing rules", () => {
    const nodes = getDependencyNodes(buildRequirementLedger(verifyAiBrief(brief(), SOURCE, "Mobile application"), SOURCE));
    const seed = nodes[0];
    const overlapping = [
      { ...seed, id: "a", requirement: "Manage cart and checkout" },
      { ...seed, id: "b", requirement: "Manage cart and checkout payment" },
    ];
    const edges = deriveSuggestedDependencies(overlapping);
    expect(edges).toHaveLength(1);
    expect(validateDependencyGraph(["a", "b"], edges)).toEqual({ invalidEdges: [], cycles: [] });
  });
});
