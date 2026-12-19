import { z } from "zod";
import {
  AnalyzeApiSuccess,
  ProjectTypeSchema,
  VerifiedProjectBrief,
} from "./schemas";
import {
  extractProjectConstraints,
  type AcceptanceCriterion,
  transitionScopeChange,
} from "./project-domain";
import { normalizeForComparison, questionKeys } from "./verification";
import { requirementsConflict } from "./evidence-consistency";
import { classifyRequirement } from "./project-domain";
import { clarificationValidationError } from "./clarification-validation";

const STORAGE_KEY = "briefready.workspace.v1";

const QuoteMatchStatusSchema = z.enum([
  "exact",
  "normalized",
  "not_found",
  "missing",
]);
const PrioritySchema = z.enum(["high", "medium", "low"]);

const VerifiedProjectBriefSchema = z.object({
  projectTitle: z.string(),
  projectSummary: z.string(),
  confirmedRequirements: z.array(
    z.object({
      id: z.string(),
      requirement: z.string(),
      userSuggestedWording: z.string().optional(),
      category: z.string(),
      evidenceQuote: z.string(),
      evidenceSource: z.enum(["original_request", "client_clarification"]).optional(),
      scopeClarification: z.string().optional(),
      clarificationQuestion: z.string().optional(),
      quoteVerified: z.literal(true),
      matchStatus: z.enum(["exact", "normalized"]),
    })
  ),
  flaggedAssumptions: z.array(
    z.object({
      id: z.string(),
      claim: z.string(),
      category: z.string(),
      claimedQuote: z.string(),
      claimedSource: z.enum(["original_request", "client_clarification"]).optional(),
      reason: z.string(),
      matchStatus: QuoteMatchStatusSchema,
    })
  ),
  unclearWording: z.array(
    z.object({
      id: z.string(),
      phrase: z.string(),
      userSuggestedClarification: z.string().optional(),
      quoteVerified: z.boolean(),
      matchStatus: QuoteMatchStatusSchema,
      issue: z.string(),
      clarificationNeeded: z.string(),
    })
  ),
  missingInformation: z.array(
    z.object({
      id: z.string(),
      topic: z.string(),
      userSuggestedDecision: z.string().optional(),
      whyItMatters: z.string(),
      suggestedDecision: z.string(),
      priority: PrioritySchema,
      source: z.enum(["ai", "deterministic_check"]),
      questionKey: z.string().optional(),
    })
  ),
  deliverables: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      description: z.string(),
      userSuggestedTitle: z.string().optional(),
      userSuggestedDescription: z.string().optional(),
      evidenceQuote: z.string(),
      evidenceSource: z.enum(["original_request", "client_clarification"]).optional(),
      quoteVerified: z.boolean(),
      matchStatus: QuoteMatchStatusSchema,
      source: z.enum(["explicit_request", "ai_suggested"]),
      completed: z.boolean(),
    })
  ),
  clientQuestions: z.array(
    z.object({
      id: z.string(),
      relatedMissingId: z.string().optional(), relatedUnclearId: z.string().optional(), relatedRequirementId: z.string().optional(), questionKey: z.string().optional(),
      question: z.string(),
      userSuggestedQuestion: z.string().optional(),
      priority: PrioritySchema,
      category: z.string(),
      rationale: z.string(),
    })
  ),
  verification: z.object({
    totalClaimsEvaluated: z.number(),
    verifiedRequirementsCount: z.number(),
    flaggedAssumptionsCount: z.number(),
    verifiedQuotesCount: z.number(),
    unverifiedQuotesCount: z.number(),
    deterministicGapsAdded: z.number(),
    filteredQuestionsCount: z.number(),
    warnings: z.array(z.string()),
  }),
});

const AnalyzeApiSuccessSchema = z.object({
  brief: VerifiedProjectBriefSchema,
  meta: z.object({
    model: z.string(),
    projectType: ProjectTypeSchema,
    analyzedAt: z.string(),
  }),
});

const ClarificationAnswerSchema = z.object({
  id: z.string(),
  answer: z.string(),
  createdAt: z.string(),
});

const ClarificationThreadSchema = z.object({
  id: z.string(),
  topicKey: z.string(),
  questionId: z.string().optional(),
  relatedMissingId: z.string().optional(),
  relatedUnclearId: z.string().optional(),
  relatedRequirementId: z.string().optional(),
  question: z.string(),
  priority: PrioritySchema,
  status: z.enum(["pending", "partially_resolved", "resolved"]),
  answers: z.array(ClarificationAnswerSchema),
  followUps: z.array(z.string()),
});

const ScopeChangeSchema = z.object({
  id: z.string(),
  kind: z.enum(["added", "removed", "modified"]),
  feature: z.string(),
  description: z.string(),
  evidenceQuote: z.string(),
  severity: z.enum(["low", "medium", "high"]),
  recommendation: z.string(),
  status: z.enum(["pending", "accepted", "rejected", "discuss"]),
});

const BriefVersionSchema = z.object({
  id: z.string(),
  name: z.string(),
  createdAt: z.string(),
  sourceRequest: z.string(),
  clarifications: z.array(ClarificationThreadSchema),
  approvedBaseline: z.string(),
  scopeChanges: z.array(ScopeChangeSchema),
  result: AnalyzeApiSuccessSchema,
});

const AcceptanceCriterionSchema = z.object({
  id: z.string(),
  requirementId: z.string(),
  requirement: z.string(),
  text: z.string(),
  status: z.enum(["suggested", "approved", "rejected"]),
});

export const WorkspaceProjectSchema = z.object({
  id: z.string(),
  name: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  originalRequest: z.string(),
  projectType: ProjectTypeSchema,
  result: AnalyzeApiSuccessSchema,
  clarifications: z.array(ClarificationThreadSchema),
  versions: z.array(BriefVersionSchema),
  approvedBaseline: z.string(),
  scopeChanges: z.array(ScopeChangeSchema),
  acceptanceCriteria: z.array(AcceptanceCriterionSchema),
});

export const WorkspaceStoreSchema = z.object({
  version: z.literal(1),
  projects: z.array(WorkspaceProjectSchema),
  activeProjectId: z.string().nullable(),
});

export type WorkspaceProject = z.infer<typeof WorkspaceProjectSchema>;
export type WorkspaceStore = z.infer<typeof WorkspaceStoreSchema>;
export type ClarificationThread = z.infer<typeof ClarificationThreadSchema>;
export type BriefVersion = z.infer<typeof BriefVersionSchema>;
export type PersistedAcceptanceCriterion = z.infer<
  typeof AcceptanceCriterionSchema
>;

export type WorkspaceReadResult =
  | { success: true; store: WorkspaceStore }
  | { success: false; error: string };

export type WorkspaceWriteResult =
  | { success: true }
  | { success: false; error: string };

function hash(value: string): string {
  let result = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    result ^= value.charCodeAt(index);
    result = Math.imul(result, 16777619);
  }
  return (result >>> 0).toString(36).toUpperCase();
}

function makeId(prefix: string, seed: string): string {
  return `${prefix}-${hash(seed)}-${Date.now().toString(36)}`;
}

function getTopicKey(question: string): string {
  const normalized = normalizeForComparison(question);
  const topicPatterns: Array<[string, RegExp]> = [
    ["payment-provider", /\b(?:payment|gateway|processor|razorpay)\b/],
    ["budget", /\b(?:budget|cost|price|funding|billing)\b/],
    ["timeline", /\b(?:timeline|deadline|launch date|milestone)\b/],
    ["deployment", /\b(?:hosting|hosted|deployment|deploy|vercel|cloud platform)\b/],
    ["authentication", /\b(?:authentication|sign in|login|user roles|permissions)\b/],
    ["admin-tools", /\b(?:administrator|admin|management tools)\b/],
  ];
  return (
    topicPatterns.find(([, pattern]) => pattern.test(normalized))?.[0] ??
    questionKeys(question)[0] ?? `question-${hash(normalized)}`
  );
}

function makeVersion(
  result: AnalyzeApiSuccess,
  sourceRequest: string,
  clarifications: ClarificationThread[],
  approvedBaseline: string,
  scopeChanges: z.infer<typeof ScopeChangeSchema>[],
  name: string
): BriefVersion {
  const createdAt = new Date().toISOString();
  return {
    id: makeId("version", `${createdAt}:${name}`),
    name,
    createdAt,
    sourceRequest,
    clarifications,
    approvedBaseline,
    scopeChanges,
    result,
  };
}

export function createWorkspaceProject(
  result: AnalyzeApiSuccess,
  originalRequest: string
): WorkspaceProject {
  const timestamp = new Date().toISOString();
  const id = makeId("project", `${originalRequest}:${timestamp}`);
  const clarifications: ClarificationThread[] = result.brief.clientQuestions.map(
    (item) => ({
      id: `Q-${hash(normalizeForComparison(item.question))}`,
      topicKey: item.questionKey ?? getTopicKey(item.question),
      questionId: item.id, relatedMissingId: item.relatedMissingId, relatedUnclearId: item.relatedUnclearId, relatedRequirementId: item.relatedRequirementId,
      question: item.question,
      priority: item.priority,
      status: "pending",
      answers: [],
      followUps: [],
    })
  );
  const initialVersion = makeVersion(
    result,
    originalRequest,
    clarifications,
    originalRequest,
    [],
    "Initial brief"
  );
  return {
    id,
    name: result.brief.projectTitle,
    createdAt: timestamp,
    updatedAt: timestamp,
    originalRequest,
    projectType: result.meta.projectType,
    result,
    clarifications,
    versions: [initialVersion],
    approvedBaseline: originalRequest,
    scopeChanges: [],
    acceptanceCriteria: [],
  };
}

export function reconcileClarifications(
  existing: ClarificationThread[],
  questions: AnalyzeApiSuccess["brief"]["clientQuestions"]
): ClarificationThread[] {
  const updated = existing.map((thread) => ({
    ...thread,
    answers: [...thread.answers],
    followUps: [...thread.followUps],
  }));
  for (const question of questions) {
    const topicKey = question.questionKey ?? getTopicKey(question.question);
    const current = updated.find((thread) => thread.topicKey === topicKey);
    if (current) {
      if (current.status === "resolved") continue;
      current.questionId = question.id;
      current.relatedMissingId = question.relatedMissingId;
      current.relatedUnclearId = question.relatedUnclearId;
      current.relatedRequirementId = question.relatedRequirementId;
      current.question = question.question;
      current.priority = question.priority;
      continue;
    }
    updated.push({
      id: `Q-${hash(normalizeForComparison(question.question))}`,
      topicKey,
      questionId: question.id, relatedMissingId: question.relatedMissingId, relatedUnclearId: question.relatedUnclearId, relatedRequirementId: question.relatedRequirementId,
      question: question.question,
      priority: question.priority,
      status: "pending",
      answers: [],
      followUps: [],
    });
  }
  return updated;
}

export function addClarificationAnswer(
  thread: ClarificationThread,
  answer: string
): ClarificationThread {
  const cleaned = answer.trim();
  if (!cleaned || cleaned.length > 2000 || thread.answers.some((item) => normalizeForComparison(item.answer) === normalizeForComparison(cleaned))) return thread;
  return {
    ...thread,
    status: "partially_resolved",
    answers: [
      ...thread.answers,
      {
        id: makeId("answer", `${thread.id}:${cleaned}`),
        answer: cleaned,
        createdAt: new Date().toISOString(),
      },
    ],
  };
}

export function setClarificationStatus(
  thread: ClarificationThread,
  status: ClarificationThread["status"]
): ClarificationThread {
  return { ...thread, status };
}

export function addClarificationFollowUp(
  thread: ClarificationThread,
  question: string
): ClarificationThread {
  const cleaned = question.trim();
  if (!cleaned || thread.followUps.includes(cleaned)) return thread;
  return { ...thread, followUps: [...thread.followUps, cleaned] };
}

export function buildClarificationContext(
  threads: ClarificationThread[]
): Array<{ id: string; question: string; answer: string }> {
  return threads.flatMap((thread) =>
    thread.answers.map((answer) => ({
      id: answer.id,
      question: thread.question,
      answer: answer.answer,
    }))
  );
}

/** Pending answers stay in history but cannot become verification evidence. */
export function buildConfirmedClarificationContext(project: WorkspaceProject) {
  const confirmedIds = new Set(project.result.brief.confirmedRequirements
    .filter((item) => item.evidenceSource === "client_clarification")
    .map((item) => item.id));
  return buildClarificationContext(project.clarifications.filter((thread) => thread.status === "resolved"))
    .filter((item) => confirmedIds.has(`client-answer-${item.id}`));
}

export function mergeBriefsPreservingRequirements(
  previous: VerifiedProjectBrief,
  next: VerifiedProjectBrief
): VerifiedProjectBrief {
  const conflictingQuotes = new Set(next.unclearWording.filter((item) => item.id.startsWith("conflict-")).map((item) => normalizeForComparison(item.phrase)));
  const confirmedRequirements = previous.confirmedRequirements.filter((item) => !conflictingQuotes.has(normalizeForComparison(item.evidenceQuote)) && !next.confirmedRequirements.some((candidate) => requirementsConflict(item.requirement, candidate.requirement)));
  for (const requirement of next.confirmedRequirements) {
    const key = normalizeForComparison(requirement.requirement);
    if (
      !confirmedRequirements.some(
        (existing) =>
          normalizeForComparison(existing.requirement) === key
      )
    ) {
      confirmedRequirements.push({ ...requirement, id: confirmedRequirements.some((old) => old.id === requirement.id) ? `req-${hash(requirement.requirement)}` : requirement.id });
    }
  }

  const confirmedKeys = new Set(
    confirmedRequirements.map((item) => normalizeForComparison(item.requirement))
  );
  const flaggedAssumptions = next.flaggedAssumptions.filter(
    (assumption) =>
      !confirmedKeys.has(normalizeForComparison(assumption.claim))
  );
  const unclearWording = next.unclearWording.map((item) => {
    const previousItem =
      previous.unclearWording.find((existing) => existing.id === item.id) ??
      previous.unclearWording.find(
        (existing) =>
          normalizeForComparison(existing.phrase) ===
          normalizeForComparison(item.phrase)
      );
    return {
      ...item,
      userSuggestedClarification:
        previousItem?.userSuggestedClarification ??
        item.userSuggestedClarification,
    };
  });
  const missingInformation = next.missingInformation.map((item) => {
    const previousItem =
      previous.missingInformation.find((existing) => existing.id === item.id) ??
      previous.missingInformation.find(
        (existing) =>
          normalizeForComparison(existing.topic) ===
          normalizeForComparison(item.topic)
      );
    return {
      ...item,
      userSuggestedDecision:
        previousItem?.userSuggestedDecision ?? item.userSuggestedDecision,
    };
  });
  const clientQuestions = next.clientQuestions.map((item) => {
    const previousItem =
      previous.clientQuestions.find((existing) => existing.id === item.id) ??
      previous.clientQuestions.find(
        (existing) =>
          normalizeForComparison(existing.question) ===
          normalizeForComparison(item.question)
      );
    return {
      ...item,
      userSuggestedQuestion:
        previousItem?.userSuggestedQuestion ?? item.userSuggestedQuestion,
    };
  });
  const previousDeliverables = new Map(
    previous.deliverables.map((item) => [
      normalizeForComparison(item.title),
      item,
    ])
  );
  const deliverables = next.deliverables.map((item) => {
    const previousItem = previousDeliverables.get(
      normalizeForComparison(item.title)
    );
    return {
      ...item,
      completed: item.completed || previousItem?.completed === true,
      userSuggestedTitle:
        previousItem?.userSuggestedTitle ?? item.userSuggestedTitle,
      userSuggestedDescription:
        previousItem?.userSuggestedDescription ?? item.userSuggestedDescription,
    };
  });
  const verification = {
    ...next.verification,
    verifiedRequirementsCount: confirmedRequirements.length,
    flaggedAssumptionsCount: flaggedAssumptions.length,
    totalClaimsEvaluated:
      confirmedRequirements.length +
      flaggedAssumptions.length +
      deliverables.length,
  };

  return {
    ...next,
    confirmedRequirements,
    flaggedAssumptions,
    unclearWording,
    missingInformation,
    deliverables,
    clientQuestions,
    verification,
  };
}

export function filterResolvedQuestions(
  questions: AnalyzeApiSuccess["brief"]["clientQuestions"],
  threads: ClarificationThread[]
): AnalyzeApiSuccess["brief"]["clientQuestions"] {
  const resolvedTopics = new Set(
    threads
      .filter((thread) => thread.status === "resolved")
      .map((thread) => thread.topicKey)
  );
  return questions.filter((question) => !resolvedTopics.has(question.questionKey ?? getTopicKey(question.question)));
}

const PRIORITY_ORDER = { high: 0, medium: 1, low: 2 };

export type ApplyAnswerResult = { success: true; project: WorkspaceProject } | { success: false; error: string };

/** A human explicitly confirms a client-supplied answer. No AI call, no fabricated
 * paraphrase or deliverable: store the answer verbatim, link its question, and
 * close only the linked decision. Uncertain answers remain pending. */
export function applyClientAnswer(project: WorkspaceProject, threadId: string, rawAnswer: string, resolve = true): ApplyAnswerResult {
  const thread = project.clarifications.find((item) => item.id === threadId);
  const answer = rawAnswer.trim();
  if (!thread) return { success: false, error: "This question no longer exists." };
  if (thread.status === "resolved") return { success: false, error: "This question has already been resolved." };
  if (!answer || answer.length > 2000) return { success: false, error: "Enter a client answer between 1 and 2,000 characters." };
  if (resolve) {
    const error = clarificationValidationError(thread.question, thread.topicKey, answer);
    if (error) return { success: false, error };
  }
  const updated = addClarificationAnswer(thread, answer);
  const answers = buildClarificationContext(project.clarifications);
  const alreadyRecorded = updated === thread;
  const questionLength = thread.question.length;
  if (!alreadyRecorded && (answers.length >= 20 || answers.reduce((sum, x) => sum + x.question.length + x.answer.length, 0) + answer.length + questionLength > 12000)) {
    return { success: false, error: "The project has reached the clarification limit (20 answers or 12,000 characters). Export the current brief before starting another project." };
  }
  if (!resolve) return { success: true, project: { ...project, updatedAt: new Date().toISOString(), clarifications: project.clarifications.map((item) => item.id === threadId ? updated : item) } };
  const original = project.result.brief;
  const question = original.clientQuestions.find((item) => item.id === thread.questionId || normalizeForComparison(item.question) === normalizeForComparison(thread.question));
  const missingId = question?.relatedMissingId ?? thread.relatedMissingId;
  const unclearId = question?.relatedUnclearId ?? thread.relatedUnclearId;
  const saved = updated.answers.find((item) => normalizeForComparison(item.answer) === normalizeForComparison(answer))!;
  const requirement = {
    id: `client-answer-${saved.id}`, requirement: saved.answer,
    clarificationQuestion: thread.question,
    category: classifyRequirement(answer, false, thread.question),
    evidenceQuote: saved.answer, evidenceSource: "client_clarification" as const,
    quoteVerified: true as const, matchStatus: "exact" as const,
  };
  // Do not hide contradictory client statements. Leave the question pending for
  // a follow-up unless a human supplies a non-conflicting resolution.
  if (original.confirmedRequirements.some((item) => requirementsConflict(item.requirement, answer))) {
    return { success: false, error: "This answer conflicts with confirmed scope. Record it for follow-up or clarify the conflict before applying." };
  }
  const relatedRequirementId = question?.relatedRequirementId ?? thread.relatedRequirementId;
  const confirmedRequirements = [...original.confirmedRequirements.map((item) => item.id === relatedRequirementId ? { ...item, scopeClarification: undefined } : item), requirement];
  const missingInformation = original.missingInformation.filter((item) => {
    if (missingId) return item.id !== missingId;
    return !(item.questionKey && item.questionKey === thread.topicKey);
  });
  const unclearWording = original.unclearWording.filter((item) => item.id !== unclearId && !(thread.question.includes("Which requirement takes precedence") && item.id.startsWith("conflict-") && thread.question.includes(item.phrase)));
  const clientQuestions = original.clientQuestions.filter((item) =>
    item.id !== question?.id && normalizeForComparison(item.question) !== normalizeForComparison(thread.question)
  ).sort((a,b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]);
  const brief = {
    ...original, confirmedRequirements, missingInformation, unclearWording, clientQuestions,
    verification: {
      ...original.verification, verifiedRequirementsCount: confirmedRequirements.length,
      totalClaimsEvaluated: original.verification.totalClaimsEvaluated + 1,
      verifiedQuotesCount: original.verification.verifiedQuotesCount + 1,
      filteredQuestionsCount: original.verification.filteredQuestionsCount + 1,
    },
  };
  const next = {
    ...project, updatedAt: new Date().toISOString(),
    result: { ...project.result, brief },
    clarifications: project.clarifications.map((item) => item.id === threadId ? { ...updated, status: "resolved" as const } : item)
      .sort((a,b) => Number(a.status === "resolved") - Number(b.status === "resolved") || PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]),
  };
  return { success: true, project: next };
}

export function addWorkspaceVersion(
  project: WorkspaceProject,
  name: string
): WorkspaceProject {
  const cleanedName = name.trim();
  if (!cleanedName) return project;
  const version = makeVersion(
    project.result,
    project.originalRequest,
    project.clarifications,
    project.approvedBaseline,
    project.scopeChanges,
    cleanedName
  );
  return {
    ...project,
    updatedAt: version.createdAt,
    versions: [...project.versions, version],
  };
}

export function restoreWorkspaceVersion(
  project: WorkspaceProject,
  versionId: string
): WorkspaceProject | undefined {
  const version = project.versions.find((item) => item.id === versionId);
  if (!version) return undefined;
  return {
    ...project,
    updatedAt: new Date().toISOString(),
    originalRequest: version.sourceRequest,
    result: version.result,
    clarifications: version.clarifications,
    approvedBaseline: version.approvedBaseline,
    scopeChanges: version.scopeChanges,
  };
}

export function updateWorkspaceResult(
  project: WorkspaceProject,
  result: AnalyzeApiSuccess
): WorkspaceProject {
  const mergedBrief = mergeBriefsPreservingRequirements(
    project.result.brief,
    result.brief
  );
  const clientQuestions = filterResolvedQuestions(
    mergedBrief.clientQuestions,
    project.clarifications
  );
  const resolved = project.clarifications.filter((item) => item.status === "resolved");
  const missingInformation = mergedBrief.missingInformation.filter((gap) => !resolved.some((item) =>
    item.relatedMissingId === gap.id || (gap.questionKey && item.topicKey === gap.questionKey)));
  const unclearWording = mergedBrief.unclearWording.filter((unclear) => !resolved.some((item) => item.relatedUnclearId === unclear.id));
  const confirmedRequirements = mergedBrief.confirmedRequirements.map((item) => resolved.some((thread) => thread.relatedRequirementId === item.id) ? { ...item, scopeClarification: undefined } : item);
  const updatedResult = {
    ...result,
    brief: { ...mergedBrief, clientQuestions, missingInformation, unclearWording, confirmedRequirements },
  };
  return {
    ...project,
    updatedAt: new Date().toISOString(),
    result: updatedResult,
    clarifications: reconcileClarifications(
      project.clarifications,
      clientQuestions
    ),
  };
}

export function updateApprovedBaseline(
  project: WorkspaceProject,
  changeId: string,
  status: "accepted" | "rejected" | "discuss"
): WorkspaceProject {
  const change = project.scopeChanges.find((item) => item.id === changeId);
  if (!change) return project;
  const scopeChanges = project.scopeChanges.map((item) =>
    item.id === changeId ? transitionScopeChange(item, status) : item
  );
  if (status !== "accepted") {
    return { ...project, scopeChanges, updatedAt: new Date().toISOString() };
  }

  let approvedBaseline = project.approvedBaseline;
  if (change.kind === "added" && change.evidenceQuote) {
    if (!approvedBaseline.includes(change.evidenceQuote)) {
      approvedBaseline = `${approvedBaseline}\n${change.evidenceQuote}`;
    }
  } else if (change.kind === "modified" && change.evidenceQuote) {
    const previousConstraint = extractProjectConstraints(approvedBaseline).find(
      (item) => item.kind === change.feature
    );
    const previousRequirement = change.description.match(
      /Requirement changed from “([\s\S]*?)” to “/
    )?.[1];
    const previousText = previousConstraint?.evidenceQuote ?? previousRequirement;
    if (previousText && approvedBaseline.includes(previousText)) {
      approvedBaseline = approvedBaseline.replace(
        previousText,
        change.evidenceQuote
      );
    } else {
      const escapedFeature = change.feature.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const featurePattern = new RegExp(
        `[^.!?\\n]*\\b${escapedFeature}\\b[^.!?\\n]*[.!?]?`,
        "i"
      );
      const updatedBaseline = approvedBaseline.replace(
        featurePattern,
        change.evidenceQuote
      );
      approvedBaseline =
        updatedBaseline === approvedBaseline
          ? `${approvedBaseline}\n${change.evidenceQuote}`
          : updatedBaseline;
    }
  } else if (change.kind === "removed") {
    const featurePatterns: Record<string, RegExp> = {
      "Android application": /\bandroid(?:\s+(?:application|app))?\b/gi,
      "WhatsApp notifications": /\bwhats?app(?:\s+\w+){0,2}\s+notifications?\b/gi,
      "AI recommendations": /\bAI(?:[- ]powered)?\s+recommendations?\b|\bAI recommend\w*\b/gi,
      "Multilingual support": /\bmultilingual\b|\bmultiple languages\b/gi,
      "Loyalty points": /\bloyalty points?\b/gi,
    };
    const pattern = featurePatterns[change.feature];
    if (pattern) {
      approvedBaseline = approvedBaseline.replace(pattern, "");
    } else {
      const previousRequirement = change.description.match(
        /Requirement is absent from the complete revised brief: ([\s\S]+)$/
      )?.[1];
      if (previousRequirement) {
        approvedBaseline = approvedBaseline.replace(previousRequirement, "");
      }
    }
  }
  return {
    ...project,
    scopeChanges,
    approvedBaseline,
    updatedAt: new Date().toISOString(),
  };
}

export function updateProjectAcceptanceCriteria(
  project: WorkspaceProject,
  criteria: AcceptanceCriterion[]
): WorkspaceProject {
  return {
    ...project,
    acceptanceCriteria: criteria,
    updatedAt: new Date().toISOString(),
  };
}

export function createWorkspaceStore(
  projects: WorkspaceProject[] = [],
  activeProjectId: string | null = projects[0]?.id ?? null
): WorkspaceStore {
  return { version: 1, projects, activeProjectId };
}

export function readWorkspaceStore(): WorkspaceReadResult {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { success: true, store: createWorkspaceStore() };
    const parsedJson: unknown = JSON.parse(raw);
    const parsedStore = WorkspaceStoreSchema.safeParse(parsedJson);
    if (!parsedStore.success) {
      return {
        success: false,
        error: "Saved BriefReady project data is invalid and was not loaded.",
      };
    }
    return { success: true, store: parsedStore.data };
  } catch (error) {
    return {
      success: false,
      error:
        error instanceof Error
          ? `Could not read locally saved projects: ${error.message}`
          : "Could not read locally saved projects.",
    };
  }
}

export function writeWorkspaceStore(
  store: WorkspaceStore
): WorkspaceWriteResult {
  const parsedStore = WorkspaceStoreSchema.safeParse(store);
  if (!parsedStore.success) {
    return {
      success: false,
      error: "Project state failed validation and was not saved.",
    };
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(parsedStore.data));
    return { success: true };
  } catch (error) {
    return {
      success: false,
      error:
        error instanceof Error
          ? `Could not save this project locally: ${error.message}`
          : "Could not save this project locally.",
    };
  }
}

export function clearWorkspaceStore(): WorkspaceWriteResult {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
    return { success: true };
  } catch (error) {
    return {
      success: false,
      error:
        error instanceof Error
          ? `Could not remove locally saved project data: ${error.message}`
          : "Could not remove locally saved project data.",
    };
  }
}

export function replaceProject(
  store: WorkspaceStore,
  project: WorkspaceProject
): WorkspaceStore {
  return {
    ...store,
    activeProjectId: project.id,
    projects: [
      project,
      ...store.projects.filter((item) => item.id !== project.id),
    ],
  };
}

export function selectProject(
  store: WorkspaceStore,
  projectId: string
): WorkspaceStore {
  return store.projects.some((project) => project.id === projectId)
    ? { ...store, activeProjectId: projectId }
    : store;
}

export function findActiveProject(
  store: WorkspaceStore
): WorkspaceProject | undefined {
  return store.projects.find(
    (project) => project.id === store.activeProjectId
  );
}
