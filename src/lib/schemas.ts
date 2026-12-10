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

export interface VerifiedRequirement {
  id: string;
  requirement: string;
  category: string;
  evidenceQuote: string;
  scopeClarification?: string;
  quoteVerified: true;
  matchStatus: "exact" | "normalized";
}

export interface FlaggedAssumption {
  id: string;
  claim: string;
  category: string;
  claimedQuote: string;
  reason: string;
  matchStatus: QuoteMatchStatus;
}

export interface VerifiedUnclearWording {
  id: string;
  phrase: string;
  quoteVerified: boolean;
  matchStatus: QuoteMatchStatus;
  issue: string;
  clarificationNeeded: string;
}

export interface VerifiedMissingInformation {
  id: string;
  topic: string;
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
  evidenceQuote: string;
  quoteVerified: boolean;
  matchStatus: QuoteMatchStatus;
  source: "explicit_request" | "ai_suggested";
  completed: boolean;
}

export interface VerifiedClientQuestion {
  id: string;
  question: string;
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
