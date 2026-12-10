import { NextResponse } from "next/server";
import { analyzeProjectRequest, BriefAnalysisError } from "@/lib/groq-analyzer";
import { AnalyzeRequestSchema } from "@/lib/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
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

  try {
    const result = await analyzeProjectRequest(parsedInput.data.projectRequest, parsedInput.data.projectType);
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
  }
}
