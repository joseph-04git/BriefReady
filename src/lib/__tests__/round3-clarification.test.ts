import { describe, expect, it } from "vitest";
import { clarificationValidationError } from "../clarification-validation";
import { applyClientAnswer, buildConfirmedClarificationContext, createWorkspaceProject } from "../workspace-state";
import { buildRequirementLedger, calculateReadiness, classifyRequirement, extractProjectConstraints, generateAcceptanceCriterion } from "../project-domain";
import { verifyAiBrief } from "../verification";
import type { VerifiedProjectBrief } from "../schemas";

const source = "can you give me portfolio website within 2 days";
const examples = [
  ["pages", "What specific pages (e.g., Home, About, Projects, Contact) should be included in the portfolio website?", "Home, About, Projects, Contact", true],
  ["design-assets", "Do you have design mockups, branding guidelines, or a preferred visual style?", "visual style", false],
  ["timeline-details", "What is the intended project start date, and are there specific milestones within 2 days?", "today", false],
  ["budget", "What budget range should the project stay within?", "500", false],
  ["technology", "Which technology stack do you prefer (e.g., static HTML/CSS, WordPress, React)?", "static HTML/CSS, WordPress, React", false],
  ["deployment", "Do you need a domain name and hosting setup, or will you provide them?", "no", false],
  ["authentication", "Which sign-in method and user roles should the application support?", "email", false],
  ["workflows", "What should be agreed for core workflows?", "nothing", false],
  ["database", "Is there a preferred database technology for the project?", "yes", false],
  ["scope", "For Provide a portfolio website, what should the client specify?", "yes", false],
  ["integrations", "What should be agreed for integrations and notifications?", "no notification", false],
  ["budget", "What budget range should the project stay within?", "₹500", true],
  ["budget", "What budget range should the project stay within?", "500 INR", true],
  ["timeline-details", "What is the intended project start date, and are there specific milestones within 2 days?", "Start today; deliver within 2 days.", true],
  ["technology", "Which technology stack do you prefer (e.g., static HTML/CSS, WordPress, React)?", "Static HTML/CSS", true],
  ["deployment", "Do you need a domain name and hosting setup, or will you provide them?", "Client will provide the domain and hosting.", true],
  ["authentication", "Which sign-in method and user roles should the application support?", "No login is required; public portfolio.", true],
  ["authentication", "Which sign-in method and user roles should the application support?", "Email and password for admins only.", true],
  ["database", "Is there a preferred database technology for the project?", "No database required.", true],
  ["database", "Is there a preferred database technology for the project?", "SQLite", true],
  ["integrations", "What should be agreed for integrations and notifications?", "No integrations or notifications required.", true],
  ["payment-provider", "Which payment provider should the online store use?", "Razorpay", true],
  ["notification-method", "Which notification method should be used (push, SMS, email, or another channel)?", "Email", true],
  ["design-assets", "Do you have design mockups, branding guidelines, or a preferred visual style?", "Dark minimalist layout with blue accents.", true],
] as const;

function projectWithQuestions() {
  const brief = verifyAiBrief({
    projectTitle: "Portfolio Website", projectSummary: "A portfolio website.",
    confirmedRequirements: [
      { requirement: "Provide a portfolio website", category: "Functional", evidenceQuote: "portfolio website" },
      { requirement: "Deliver the website within 2 days", category: "Project constraint", evidenceQuote: source },
    ],
    missingInformation: [], unclearWording: [], deliverables: [], clientQuestions: [],
  }, source, "Website");
  const custom: VerifiedProjectBrief = {
    ...brief,
    missingInformation: [],
    clientQuestions: examples.slice(0, 11).map(([key, question], index) => ({
      id: `q-${index}`, questionKey: key, question, rationale: "Confirm scope.", category: "Scope", priority: "medium",
    })),
  };
  return createWorkspaceProject({ brief: custom, meta: { model: "mock", projectType: "Website", analyzedAt: new Date().toISOString() } }, source);
}

describe("Round 3: portfolio clarification validation", () => {
  it.each(examples)("%s — %s — %s resolves=%s", (key, question, answer, allowed) => {
    expect(!clarificationValidationError(question, key, answer)).toBe(allowed);
  });

  it("keeps vague answers unresolved, and only meaningful decisions increase readiness", () => {
    let project = projectWithQuestions();
    expect(calculateReadiness(project.result.brief).score).toBeLessThan(97);
    for (let index = 0; index < 11; index++) {
      const [, , answer, allowed] = examples[index];
      const thread = project.clarifications.find((item) => item.questionId === `q-${index}`)!;
      const previousScore = calculateReadiness(project.result.brief).score;
      const result = applyClientAnswer(project, thread.id, answer);
      expect(result.success).toBe(allowed);
      if (result.success) {
        project = result.project;
        expect(project.result.brief.clientQuestions.some((q) => q.id === thread.questionId)).toBe(false);
      } else {
        expect(project.result.brief.clientQuestions.some((q) => q.id === thread.questionId)).toBe(true);
        expect(project.clarifications.find((item) => item.id === thread.id)?.status).toBe("pending");
        expect(calculateReadiness(project.result.brief).score).toBe(previousScore);
      }
    }
    expect(project.result.brief.clientQuestions).toHaveLength(10);
    expect(calculateReadiness(project.result.brief).score).toBeLessThan(97);
  });

  it("keeps incomplete saved answers in history but excludes them from confirmed evidence", () => {
    const project = projectWithQuestions();
    const thread = project.clarifications.find((item) => item.topicKey === "budget")!;
    const draft = applyClientAnswer(project, thread.id, "500", false);
    expect(draft.success).toBe(true);
    if (!draft.success) return;
    expect(buildConfirmedClarificationContext(draft.project)).toEqual([]);
    expect(calculateReadiness(draft.project.result.brief).score).toBe(calculateReadiness(project.result.brief).score);
    const accepted = applyClientAnswer(draft.project, thread.id, "500 INR");
    expect(accepted.success).toBe(true);
    if (!accepted.success) return;
    const context = buildConfirmedClarificationContext(accepted.project);
    expect(context.map((item) => item.answer)).toEqual(["500 INR"]);
    expect(accepted.project.clarifications.find((item) => item.id === thread.id)?.answers).toHaveLength(2);
    expect(accepted.project.result.brief.confirmedRequirements.find((r) => r.evidenceQuote === "500 INR")?.category).toBe("Project constraint");
    const ledger = buildRequirementLedger(accepted.project.result.brief, source, context.map((item) => ({
      id: item.id, label: item.question, text: item.answer, kind: "client_clarification",
    })));
    expect(ledger.find((item) => item.requirement === "500 INR")).toMatchObject({ category: "Project constraint", verified: true });
  });

  it.each([
    [source, "2 days"],
    ["Deliver the website within two days.", "two days"],
    ["The deadline is 45 days.", "45 days"],
    ["Finish the project within 24 hours.", "24 hours"],
  ])("extracts delivery constraints from %s", (request, value) => {
    const deadline = extractProjectConstraints(request).find((item) => item.kind === "Deadline");
    expect(deadline?.value).toBe(value);
    expect(request).toContain(deadline?.evidenceQuote);
  });

  it("does not treat a runtime response time or a negated deadline as project delivery", () => {
    expect(extractProjectConstraints("The system must respond within 2 seconds. Do not deliver within 2 days.")).toEqual([]);
    expect(classifyRequirement("Deliver the website within 2 days")).toBe("Project constraint");
    expect(extractProjectConstraints("Budget 500 INR")).toEqual([expect.objectContaining({ kind: "Budget", value: "500 INR" })]);
    expect(extractProjectConstraints("500")).toEqual([]);
  });

  it("classifies actual stack decisions separately and generates specific suggested delivery criteria", () => {
    const project = projectWithQuestions();
    const thread = project.clarifications.find((item) => item.topicKey === "technology")!;
    const accepted = applyClientAnswer(project, thread.id, "Static HTML/CSS");
    expect(accepted.success).toBe(true);
    if (!accepted.success) return;
    expect(accepted.project.result.brief.confirmedRequirements.find((item) => item.evidenceQuote === "Static HTML/CSS")?.category).toBe("Technical decision");
    const criterion = generateAcceptanceCriterion({
      id: "PC-deadline", sourceId: "deadline", requirement: "Deliver the website within 2 days",
      category: "Project constraint", evidenceQuote: source, evidenceStatus: "exact", verified: true, confidence: 1,
    });
    expect(criterion.text).toContain("2 days");
    expect(criterion.status).toBe("suggested");
  });
});
