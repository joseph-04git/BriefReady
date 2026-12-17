import { acquireAiSlot, BodyTooLargeError, readBoundedJson } from "@/lib/api-guard";
import { NextResponse } from "next/server";
import {
  analyzeSemanticReview,
  SemanticReviewError,
} from "@/lib/review-analyzer";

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
      { error: "Invalid JSON request body.", code: "INVALID_REQUEST_JSON" },
      { status: 400 }
    );
  }

  const release = acquireAiSlot();
  if (!release) return NextResponse.json({ error: "BriefReady is busy. Wait a moment and try again.", code: "APP_RATE_LIMIT" }, { status: 429, headers: { "Retry-After": "60" } });
  try {
    const result = await analyzeSemanticReview(body, request.signal);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof SemanticReviewError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    return NextResponse.json(
      {
        error: "An unexpected error occurred during semantic review.",
        code: "INTERNAL_SERVER_ERROR",
      },
      { status: 500 }
    );
  } finally {
    release();
  }
}
