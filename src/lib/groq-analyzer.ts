import Groq from "groq-sdk";
import { AnalyzeApiSuccess, ProjectType } from "./schemas";
import { parseAndValidateAiResponse, verifyAiBrief } from "./verification";
import {
  getProjectTypeChecklist,
  resolveProjectType,
} from "./project-type";

export const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b";

export class BriefAnalysisError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: string[];

  constructor(
    message: string,
    status: number,
    code: string,
    details?: string[]
  ) {
    super(message);
    this.name = "BriefAnalysisError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const SYSTEM_PROMPT = `You are BriefReady, a senior technical product analyst helping freelancers and software teams turn vague client requests into structured, accurate project briefs.

You MUST respond with a single valid JSON object only (no markdown fences, no extra commentary).

STRICT ACCURACY & EVIDENCE RULES:
1. Never invent quotes. Every "evidenceQuote" in "confirmedRequirements" and "deliverables", and every "phrase" in "unclearWording", MUST be an exact, verbatim substring copied from the user's project request.
2. Never present assumptions, guesses, or implied features as confirmed requirements. Only put explicitly stated needs with direct verbatim quotes into "confirmedRequirements". Preserve a clearly stated intent as confirmed even when its measurable target is missing; put the target question in "unclearWording" rather than discarding the intent.
3. Extract vague, subjective, or open-ended wording (such as "modern", "clean and fast", "pretty soon", "flexible budget", "something simple") into "unclearWording".
4. Identify unstated project decisions (timeline, budget, user roles, integrations, hosting, design assets, success metrics, etc.) in "missingInformation".
5. Produce practical, concrete items in "deliverables". Include a verbatim evidenceQuote only when the client explicitly requested that deliverable; otherwise use an empty evidenceQuote so the UI can mark it as a suggestion that needs scope confirmation.
6. Do not convert vague adjectives (modern, clean, fast, simple, soon, user-friendly, scalable, secure, affordable) into standalone confirmed requirements. Place them in unclearWording and explain what measurable decision is missing.
7. Treat the selected project-type checklist as prompts for identifying missing decisions only. Never claim a checklist slot is a client requirement unless the request explicitly supports it.
8. Produce prioritized, specific, actionable questions in "clientQuestions".
9. Avoid duplicating one issue across "confirmedRequirements" and "unclearWording". A confirmed intent may have its missing measurable details clarified alongside it. For wildlife detection requests, ask which animal species must be detected.
10. Preserve the client's modal language (for example, "may", "can", "should", or "must") when paraphrasing a requirement; do not make a recommendation sound mandatory or a requirement sound optional.
11. Review the complete request when deciding whether deliverables are explicitly requested. Do not mark an inferred model, API, report, documentation, testing artifact, or design as client-requested without direct supporting text.
12. Surface missing project-specific decisions such as dataset and accuracy for AI/ML, hardware and safety for IoT, and platform and notification behavior for mobile. Do not treat checklist prompts as requested features.

Return JSON matching this exact structure:
{
  "projectTitle": "Short descriptive project title (4-8 words)",
  "projectSummary": "2-3 sentence objective summary based strictly on what the client wrote.",
  "confirmedRequirements": [
    {
      "id": "req-1",
      "requirement": "Clear statement of the confirmed requirement",
      "category": "Functional | Platform | Users | Integration | Timeline | Design | Content",
      "evidenceQuote": "exact verbatim substring from the original request"
    }
  ],
  "unclearWording": [
    {
      "id": "unclear-1",
      "phrase": "exact verbatim vague phrase from the original request",
      "issue": "Why this wording creates scope or estimation ambiguity",
      "clarificationNeeded": "What concrete detail is needed to resolve it"
    }
  ],
  "missingInformation": [
    {
      "id": "missing-1",
      "topic": "Short title of missing decision or info",
      "whyItMatters": "Impact on scope, architecture, timeline, or pricing",
      "suggestedDecision": "Recommended option or decision to agree on",
      "priority": "high | medium | low"
    }
  ],
  "deliverables": [
    {
      "id": "deliv-1",
      "title": "Concrete deliverable name",
      "description": "What this deliverable includes",
      "evidenceQuote": "exact verbatim substring supporting this deliverable, or empty string if derived from standard scope"
    }
  ],
  "clientQuestions": [
    {
      "id": "q-1",
      "question": "Specific, actionable question ending with a question mark?",
      "priority": "high | medium | low",
      "category": "Scope | Timeline | Budget | Users | Technical | Design",
      "rationale": "Why asking this protects scope or clarifies the build"
    }
  ]
}`;

export function getConfiguredGroqModel(): string {
  const configured = process.env.GROQ_MODEL?.trim();
  return configured && configured.length > 0 ? configured : DEFAULT_GROQ_MODEL;
}

/**
 * Sends a validated client request to Groq on the server, validates the JSON
 * output with Zod, and passes it through the deterministic verification engine.
 */
export async function analyzeProjectRequest(
  projectRequest: string,
  projectType: ProjectType = "General software"
): Promise<AnalyzeApiSuccess> {
  const resolvedProjectType = resolveProjectType(projectRequest, projectType);
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) {
    throw new BriefAnalysisError(
      "Groq API key is not configured on the server. Add GROQ_API_KEY to your .env.local file and restart the dev server.",
      503,
      "MISSING_API_KEY"
    );
  }

  const model = getConfiguredGroqModel();
  const groq = new Groq({ apiKey });

  let rawContent: string | null | undefined;
  try {
    const completion = await groq.chat.completions.create({
      model,
      temperature: 0.2,
      max_completion_tokens: 8192,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        {
          role: "user",
          content: `Project type: ${resolvedProjectType}. Use this project-type scoping checklist to identify missing decisions, but never treat checklist items as requested features:\n${getProjectTypeChecklist(resolvedProjectType, projectRequest).join("; ")}\n\nAnalyze the following client project request and return the structured JSON brief:\n\n"""\n${projectRequest}\n"""`,
        },
      ],
    });

    rawContent = completion.choices[0]?.message?.content;
  } catch (error) {
    if (error instanceof Groq.AuthenticationError) {
      throw new BriefAnalysisError(
        "Groq rejected the configured GROQ_API_KEY. Verify your server API key is valid and active.",
        401,
        "GROQ_AUTH_ERROR"
      );
    }
    if (error instanceof Groq.RateLimitError) {
      throw new BriefAnalysisError(
        "Groq API rate limit reached. Please wait a few seconds and try regenerating.",
        429,
        "GROQ_RATE_LIMIT"
      );
    }
    if (error instanceof Groq.BadRequestError) {
      throw new BriefAnalysisError(
        `Groq rejected the request for model "${model}". Check that GROQ_MODEL is a valid Groq model ID.`,
        400,
        "GROQ_BAD_REQUEST",
        [error.message]
      );
    }
    if (error instanceof Groq.APIConnectionError) {
      throw new BriefAnalysisError(
        "Could not reach the Groq API. Check your network connection and try again.",
        503,
        "GROQ_CONNECTION_ERROR"
      );
    }
    if (error instanceof Groq.APIError) {
      throw new BriefAnalysisError(
        "Groq API returned an unexpected error while generating the brief.",
        error.status ?? 502,
        "GROQ_API_ERROR",
        [error.message]
      );
    }
    throw new BriefAnalysisError(
      "Unexpected server error while contacting the Groq API.",
      500,
      "INTERNAL_SERVER_ERROR"
    );
  }

  if (!rawContent) {
    throw new BriefAnalysisError(
      "Groq returned an empty response. Please try generating again.",
      502,
      "EMPTY_AI_RESPONSE"
    );
  }

  const parsed = parseAndValidateAiResponse(rawContent);
  if (!parsed.success) {
    throw new BriefAnalysisError(
      parsed.error,
      502,
      "INVALID_AI_RESPONSE",
      parsed.issues
    );
  }

  const verifiedBrief = verifyAiBrief(
    parsed.data,
    projectRequest,
    resolvedProjectType
  );

  return {
    brief: verifiedBrief,
    meta: {
      model,
      projectType: resolvedProjectType,
      analyzedAt: new Date().toISOString(),
    },
  };
}
