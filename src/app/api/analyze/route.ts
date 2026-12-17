import { acquireAiSlot, BodyTooLargeError, readBoundedJson } from "@/lib/api-guard";
import { NextResponse } from "next/server";
import { analyzeProjectRequest, BriefAnalysisError } from "@/lib/groq-analyzer";
import { AnalyzeRequestSchema } from "@/lib/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await readBoundedJson(request);
  } catch (error) {
    if (error instanceof BodyTooLargeError) return NextResponse.json({ error: "Request is too large.", code: "PAYLOAD_TOO_LARGE" }, { status: 413 });
    return NextResponse.json(
      {
        error: "Invalid JSON request body.",
        code: "INVALID_REQUEST_JSON",
      },
      { status: 400 }
    );
  }

  const parsedInput = AnalyzeRequestSchema.safeParse(body);
  if (!parsedInput.success) {
    const details = parsedInput.error.issues.map((issue) => issue.message);
    return NextResponse.json(
      {
        error: details[0] ?? "Invalid project request input.",
        code: "VALIDATION_ERROR",
        details,
      },
      { status: 400 }
    );
  }

  const release = acquireAiSlot();
  if (!release) return NextResponse.json({ error: "BriefReady is busy. Wait a moment and try again.", code: "APP_RATE_LIMIT" }, { status: 429, headers: { "Retry-After": "60" } });
  try {
    const result = await analyzeProjectRequest(
      parsedInput.data.projectRequest,
      parsedInput.data.projectType,
      parsedInput.data.clarifications, request.signal
    );
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    if (error instanceof BriefAnalysisError) {
      return NextResponse.json(
        {
          error: error.message,
          code: error.code,
          details: error.details,
        },
        { status: error.status }
      );
    }

    return NextResponse.json(
      {
        error: "An unexpected error occurred while analyzing the project request.",
        code: "INTERNAL_SERVER_ERROR",
      },
      { status: 500 }
    );
  } finally {
    release();
  }
}
