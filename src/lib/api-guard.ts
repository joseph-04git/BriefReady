// Lightweight per-process guard, not a distributed security boundary.
// Configure deployment-level rate limiting for larger/public production use.
const WINDOW_MS = 60_000;
const MAX_REQUESTS = 30;
const MAX_IN_FLIGHT = 4;
export const MAX_BODY_BYTES = 120_000;
let windowStart = Date.now();
let count = 0;
let active = 0;

export function acquireAiSlot(now = Date.now()): (() => void) | null {
  if (now - windowStart >= WINDOW_MS) {
    windowStart = now;
    count = 0;
  }
  if (count >= MAX_REQUESTS || active >= MAX_IN_FLIGHT) return null;
  count++;
  active++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    active = Math.max(0, active - 1);
  };
}

export class BodyTooLargeError extends Error {}

export async function readBoundedJson(request: Request): Promise<unknown> {
  const length = Number(request.headers.get("content-length"));
  if (Number.isFinite(length) && length > MAX_BODY_BYTES) throw new BodyTooLargeError();
  if (!request.body) throw new SyntaxError("Missing request body");
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BODY_BYTES) {
        await reader.cancel();
        throw new BodyTooLargeError();
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return JSON.parse(text);
  } finally {
    reader.releaseLock();
  }
}

export function providerErrorInfo(error: unknown): { status?: number; code?: string; timedOut: boolean } {
  if (!error || typeof error !== "object") return { timedOut: false };
  const outer = error as { status?: unknown; code?: unknown; name?: unknown; error?: unknown };
  const body = outer.error && typeof outer.error === "object" ? outer.error as { code?: unknown; error?: unknown } : {};
  const nested = body.error && typeof body.error === "object" ? body.error as { code?: unknown } : {};
  const code = outer.code ?? body.code ?? nested.code;
  return {
    status: typeof outer.status === "number" ? outer.status : undefined,
    code: typeof code === "string" ? code : undefined,
    timedOut: ["TimeoutError", "AbortError", "APIConnectionTimeoutError", "APIUserAbortError"].includes(String(outer.name)) ||
      (error instanceof Error && ["APIConnectionTimeoutError", "APIUserAbortError"].includes(error.constructor.name)),
  };
}
