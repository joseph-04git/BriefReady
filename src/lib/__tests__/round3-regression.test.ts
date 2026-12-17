import { describe, expect, it } from "vitest";
import { verifyAiBrief, verifyQuoteInRequest } from "../verification";
import { buildRequirementLedger, detectRequirementContradictions } from "../project-domain";
import { applyClientAnswer, createWorkspaceProject, WorkspaceStoreSchema, createWorkspaceStore, replaceProject, addClarificationAnswer, updateWorkspaceResult } from "../workspace-state";
import { formatCompleteBriefAsMarkdown } from "../brief-formatter";
import { acquireAiSlot, BodyTooLargeError, MAX_BODY_BYTES, readBoundedJson, providerErrorInfo } from "../api-guard";
import type { AiBriefResponse, VerifiedProjectBrief } from "../schemas";

function makeBrief(items: Array<{ requirement: string; evidenceQuote: string }>): AiBriefResponse {
  return { projectTitle: "Test project", projectSummary: "Test scope.", confirmedRequirements: items.map((item, index) => ({ ...item, id: `req-${index}`, category: "Functional" })), unclearWording: [], missingInformation: [], deliverables: [], clientQuestions: [] };
}

describe("Round 3 regression fixes", () => {
  it("rejects a changed amount, duration unit, date and negation", () => {
    const pairs = [
      ["The project must cost ₹25,000.", "The project must cost ₹35,000."],
      ["The application must support 100 registered customer accounts.", "The application must support 200 registered customer accounts."],
      ["The API must respond within 2 seconds.", "The API must respond within 2 minutes."],
      ["The website must launch by 12/11/2027.", "The website must launch by 11/12/2027."],
      ["Customers must not use guest checkout.", "Customers must use guest checkout."],
      ["The software requires no password authentication.", "The software requires password authentication."],
    ];
    for (const [evidenceQuote, requirement] of pairs) {
      const result = verifyAiBrief(makeBrief([{ requirement, evidenceQuote }]), evidenceQuote);
      expect(result.confirmedRequirements).toHaveLength(0);
    }
  });

  it("recovers a unique typo as a real source substring", () => {
    const source = "Customers can book appointments for physical consultations.";
    const verified = verifyQuoteInRequest("Customers can book appoitnments for physical consultations.", source);
    expect(verified.verified).toBe(true);
    expect(source.includes(verified.cleanedQuote)).toBe(true);
  });

  it("moves conflicting requirements out of confirmed and adds a clarification question", () => {
    const first = "Users must be able to login using an email address.";
    const second = "Users must not be able to login using an email address.";
    const source = first + " " + second;
    const result = verifyAiBrief(makeBrief([{ requirement: first, evidenceQuote: first }, { requirement: second, evidenceQuote: second }]), source);
    expect(result.confirmedRequirements).toHaveLength(0);
    expect(result.unclearWording.filter((x) => x.id.startsWith("conflict-"))).toHaveLength(2);
    expect(result.clientQuestions[0].id).toBe("question-resolve-conflicts");
    // Existing saved briefs may still have both requirements. Detection must
    // work on that legacy ledger without dropping the opposing statement.
    const legacy: VerifiedProjectBrief = { ...result, confirmedRequirements: [first,second].map((text,index) => ({ id: String(index), requirement: text, category: "Functional", evidenceQuote: text, quoteVerified: true, matchStatus: "exact" })) };
    const ledger = buildRequirementLedger(legacy, source);
    expect(ledger).toHaveLength(2);
    expect(detectRequirementContradictions(ledger)).toHaveLength(1);
  });

  it("immediately resolves a linked question and gap without altering the source or implementation checklist", () => {
    const source = "Build an online shopping website where users can pay online.";
    const brief = verifyAiBrief(makeBrief([{ requirement: source, evidenceQuote: source }]), source, "Website");
    const project = createWorkspaceProject({ brief, meta: { model: "mock", projectType: "Website", analyzedAt: new Date().toISOString() } }, source);
    const question = brief.clientQuestions.find((item) => item.questionKey === "payment-provider")!;
    expect(question).toBeDefined();
    const thread = project.clarifications.find((item) => item.questionId === question.id)!;
    const next = applyClientAnswer(project, thread.id, "Razorpay is the payment provider.");
    expect(next.success).toBe(true);
    if (!next.success) return;
    expect(next.project.originalRequest).toBe(source);
    const updated = next.project.result.brief;
    expect(updated.clientQuestions.some((item) => item.id === question.id)).toBe(false);
    expect(updated.missingInformation.some((item) => item.id === question.relatedMissingId)).toBe(false);
    expect(updated.confirmedRequirements.some((item) => item.evidenceSource === "client_clarification" && item.requirement === "Razorpay is the payment provider.")).toBe(true);
    expect(updated.deliverables).toEqual(brief.deliverables);
    const md = formatCompleteBriefAsMarkdown(updated);
    expect(md).toContain("Added by you");
    expect(md).toContain("[x]");
    expect(md).toContain("Razorpay is the payment provider.");
    expect(WorkspaceStoreSchema.safeParse(JSON.parse(JSON.stringify(replaceProject(createWorkspaceStore(), next.project)))).success).toBe(true);
    expect(applyClientAnswer(next.project, thread.id, "Razorpay is the payment provider.").success).toBe(false);
    expect(updateWorkspaceResult(next.project, project.result).result.brief.clientQuestions.some((item) => item.id === question.id)).toBe(false);
  });

  it("retains uncertain answers and prevents duplicate records", () => {
    const source = "Build a website which shows school news and events.";
    const brief = verifyAiBrief(makeBrief([]), source, "Website");
    const project = createWorkspaceProject({ brief, meta: { model: "mock", projectType: "Website", analyzedAt: new Date().toISOString() } }, source);
    const thread = project.clarifications[0];
    expect(applyClientAnswer(project, thread.id, "Not sure").success).toBe(false);
    const saved = applyClientAnswer(project, thread.id, "Not sure", false);
    expect(saved.success).toBe(true);
    if (!saved.success) return;
    const updated = saved.project.clarifications.find((item) => item.id === thread.id)!;
    expect(updated.status).toBe("partially_resolved");
    expect(addClarificationAnswer(updated, "Not sure").answers).toHaveLength(1);
  });

  it("limits oversized streamed JSON before parsing", async () => {
    const body = JSON.stringify({ text: "x".repeat(MAX_BODY_BYTES) });
    const request = new Request("http://localhost/api/analyze", { method: "POST", body });
    await expect(readBoundedJson(request)).rejects.toBeInstanceOf(BodyTooLargeError);
    await expect(readBoundedJson(new Request("http://localhost", { method: "POST", body: "{" }))).rejects.toThrow();
  });

  it("limits concurrent AI requests and releases a slot exactly once", () => {
    const slots = Array.from({ length: 4 }, () => acquireAiSlot());
    expect(slots.every(Boolean)).toBe(true);
    expect(acquireAiSlot()).toBeNull();
    slots[0]!(); slots[0]!();
    const next = acquireAiSlot();
    expect(next).not.toBeNull();
    next!();
    slots.slice(1).forEach((release) => release!());
  });

  it("recognizes nested provider JSON validation errors without exposing content", () => {
    expect(providerErrorInfo({status: 400, error: {error: {code:"json_validate_failed", failed_generation:"private"}}})).toEqual({ status: 400, code: "json_validate_failed", timedOut: false });
  });
});
