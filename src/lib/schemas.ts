import { z } from "zod";

export const MIN_REQUEST_LENGTH = 20;
export const MAX_REQUEST_LENGTH = 12000;

export const ProjectTypeSchema = z.enum([
  "Website",
  "Web application",
  "Mobile application",
  "AI/ML Project",
  "IoT/Hardware",
  "General Project",
  "General software",
]);
export type ProjectType = z.infer<typeof ProjectTypeSchema>;

export const ClientClarificationSchema = z.object({
  id: z.string().trim().min(1).max(120),
  question: z.string().trim().min(1).max(1000),
  answer: z.string().trim().min(1).max(2000),
});
export type ClientClarification = z.infer<typeof ClientClarificationSchema>;

export const AnalyzeRequestSchema = z.object({
  projectType: ProjectTypeSchema.default("General software"),
  projectRequest: z
    .string({ error: "Project request text is required." })
    .trim()
    .min(
      MIN_REQUEST_LENGTH,
      `Please enter at least ${MIN_REQUEST_LENGTH} characters describing the client request.`
    )
    .max(
      MAX_REQUEST_LENGTH,
      `Project request must be ${MAX_REQUEST_LENGTH.toLocaleString()} characters or fewer.`
    ),
  clarifications: z
    .array(ClientClarificationSchema)
    .max(20, "No more than 20 client clarification answers may be analyzed.")
    .default([]),
}).superRefine((request, context) => {
  const clarificationLength = request.clarifications.reduce(
    (total, item) => total + item.question.length + item.answer.length,
    0
  );
  if (clarificationLength > MAX_REQUEST_LENGTH) {
    context.addIssue({
      code: "custom",
      path: ["clarifications"],
      message: `Client clarification context must be ${MAX_REQUEST_LENGTH.toLocaleString()} characters or fewer.`,
    });
  }
});

const PrioritySchema = z.preprocess(
  (value) => (typeof value === "string" ? value.trim().toLowerCase() : value),
  z.enum(["high", "medium", "low"])
);

export const AiConfirmedRequirementSchema = z.object({
  id: z.string().trim().optional(),
  requirement: z.string().trim().min(1),
  category: z.string().trim().min(1).default("Functional"),
  evidenceQuote: z.string().trim().default(""),
});

export const AiUnclearWordingSchema = z.object({
  id: z.string().trim().optional(),
  phrase: z.string().trim().min(1),
  issue: z.string().trim().min(1),
  clarificationNeeded: z.string().trim().min(1),
});

export const AiMissingInformationSchema = z.object({
  id: z.string().trim().optional(),
  topic: z.string().trim().min(1),
  whyItMatters: z.string().trim().min(1),
  suggestedDecision: z.string().trim().min(1),
  priority: PrioritySchema.default("medium"),
});

export const AiDeliverableSchema = z.object({
  id: z.string().trim().optional(),
  title: z.string().trim().min(1),
  description: z.string().trim().min(1),
  evidenceQuote: z.string().trim().default(""),
});

export const AiClientQuestionSchema = z.object({
  id: z.string().trim().optional(),
  question: z.string().trim().min(1),
  priority: PrioritySchema.default("medium"),
  category: z.string().trim().min(1).default("Scope"),
  rationale: z.string().trim().min(1),
});

export const AiBriefResponseSchema = z.object({
  projectTitle: z.string().trim().min(1),
  projectSummary: z.string().trim().min(1),
  confirmedRequirements: z.array(AiConfirmedRequirementSchema).default([]),
  unclearWording: z.array(AiUnclearWordingSchema).default([]),
  missingInformation: z.array(AiMissingInformationSchema).default([]),
  deliverables: z.array(AiDeliverableSchema).default([]),
  clientQuestions: z.array(AiClientQuestionSchema).default([]),
});

export type PriorityLevel = z.infer<typeof PrioritySchema>;
export type AiConfirmedRequirement = z.infer<typeof AiConfirmedRequirementSchema>;
export type AiUnclearWording = z.infer<typeof AiUnclearWordingSchema>;
export type AiMissingInformation = z.infer<typeof AiMissingInformationSchema>;
export type AiDeliverable = z.infer<typeof AiDeliverableSchema>;
export type AiClientQuestion = z.infer<typeof AiClientQuestionSchema>;
export type AiBriefResponse = z.infer<typeof AiBriefResponseSchema>;

export type QuoteMatchStatus = "exact" | "normalized" | "not_found" | "missing";
export type EvidenceSourceKind = "original_request" | "client_clarification";

export interface VerificationSource {
  id: string;
  label: string;
  text: string;
  kind: EvidenceSourceKind;
}

export interface VerifiedRequirement {
  id: string;
  requirement: string;
  userSuggestedWording?: string;
  category: string;
  evidenceQuote: string;
  evidenceSource?: EvidenceSourceKind;
  scopeClarification?: string;
  clarificationQuestion?: string;
  quoteVerified: true;
  matchStatus: "exact" | "normalized";
}

export interface FlaggedAssumption {
  id: string;
  claim: string;
  category: string;
  claimedQuote: string;
  claimedSource?: EvidenceSourceKind;
  reason: string;
  matchStatus: QuoteMatchStatus;
}

export interface VerifiedUnclearWording {
  id: string;
  phrase: string;
  userSuggestedClarification?: string;
  quoteVerified: boolean;
  matchStatus: QuoteMatchStatus;
  issue: string;
  clarificationNeeded: string;
}

export interface VerifiedMissingInformation {
  id: string;
  topic: string;
  userSuggestedDecision?: string;
  whyItMatters: string;
  suggestedDecision: string;
  priority: PriorityLevel;
  source: "ai" | "deterministic_check";
  questionKey?: string;
}

export interface VerifiedDeliverable {
  id: string;
  title: string;
  description: string;
  userSuggestedTitle?: string;
  userSuggestedDescription?: string;
  evidenceQuote: string;
  evidenceSource?: EvidenceSourceKind;
  quoteVerified: boolean;
  matchStatus: QuoteMatchStatus;
  source: "explicit_request" | "ai_suggested";
  completed: boolean;
}

export interface VerifiedClientQuestion {
  id: string;
  relatedMissingId?: string;
  relatedUnclearId?: string;
  relatedRequirementId?: string;
  questionKey?: string;
  question: string;
  userSuggestedQuestion?: string;
  priority: PriorityLevel;
  category: string;
  rationale: string;
}

export interface VerificationSummary {
  totalClaimsEvaluated: number;
  verifiedRequirementsCount: number;
  flaggedAssumptionsCount: number;
  verifiedQuotesCount: number;
  unverifiedQuotesCount: number;
  deterministicGapsAdded: number;
  filteredQuestionsCount: number;
  warnings: string[];
}

export interface VerifiedProjectBrief {
  projectTitle: string;
  projectSummary: string;
  confirmedRequirements: VerifiedRequirement[];
  flaggedAssumptions: FlaggedAssumption[];
  unclearWording: VerifiedUnclearWording[];
  missingInformation: VerifiedMissingInformation[];
  deliverables: VerifiedDeliverable[];
  clientQuestions: VerifiedClientQuestion[];
  verification: VerificationSummary;
}

export interface AnalyzeApiSuccess {
  brief: VerifiedProjectBrief;
  meta: {
    model: string;
    projectType: ProjectType;
    analyzedAt: string;
  };
}

export interface AnalyzeApiError {
  error: string;
  code: string;
  details?: string[];
}

export const SemanticReviewApiResponseSchema = z.object({
  findings: z.array(
    z.object({
      kind: z.string(),
      explanation: z.string(),
      evidenceQuote: z.string(),
      evidenceSource: z.string(),
      requirementIds: z.array(z.string()),
    })
  ),
  dependencies: z.array(
    z.object({
      fromId: z.string(),
      toId: z.string(),
      reason: z.string(),
    })
  ),
  criteria: z.array(
    z.object({
      requirementId: z.string(),
      criterion: z.string(),
    })
  ),
  scopeNotes: z.array(z.string()),
});
export type SemanticReviewApiResponse = z.infer<
  typeof SemanticReviewApiResponseSchema
>;
