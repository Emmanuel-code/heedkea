import { supabase } from "@/lib/supabase";

/**
 * Single door to the HEEDKEA api-server AI proxy (audit #6).
 *
 * No provider API key ever ships in the app: Groq/Gemini keys live only in
 * server env (GROQ_API_KEY / GEMINI_API_KEY). The server REQUIRES the
 * Supabase JWT on every AI route (no anonymous path) and verifies PRO
 * entitlement server-side for PRO features — a client isPro flag is never
 * sent or trusted. Local-mode (no account) AI therefore returns 401
 * "Sign in to use AI features." When EXPO_PUBLIC_API_URL is not set, AI is
 * honestly unavailable — callers must show that, not fake a result.
 */

export class AiUnavailableError extends Error {
  readonly code: string;
  constructor(message: string, code = "ai_unavailable") {
    super(message);
    this.name = "AiUnavailableError";
    this.code = code;
  }
}

export function getApiUrl(): string | null {
  const url = process.env.EXPO_PUBLIC_API_URL?.trim();
  return url ? url.replace(/\/$/, "") : null;
}

export const AI_NOT_CONFIGURED_MESSAGE =
  "AI is not available in this build yet. Your tracking, alerts and SOS still work.";

async function authHeaders(): Promise<Record<string, string>> {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

/**
 * POST JSON to an /api/ai/* route with a hard timeout.
 * Throws AiUnavailableError with a user-honest message on any failure.
 */
export async function aiPost<T = Record<string, unknown>>(
  path: string,
  body: Record<string, unknown>,
  timeoutMs = 25_000,
): Promise<T> {
  const apiUrl = getApiUrl();
  if (!apiUrl) throw new AiUnavailableError(AI_NOT_CONFIGURED_MESSAGE, "ai_not_configured");

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(`${apiUrl}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(await authHeaders()) },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new AiUnavailableError("AI request timed out. Check your connection and try again.", "ai_timeout");
    }
    throw new AiUnavailableError(
      "AI unavailable — could not reach the HEEDKEA server. Check your connection and try again.",
      "ai_unreachable",
    );
  } finally {
    clearTimeout(timeoutId);
  }

  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const payload = data as { message?: unknown; error?: unknown } | null;
    const message =
      res.status === 413
        ? "That photo or document is too large to send. Try a smaller JPG/PNG photo (crop to just the screen or results page) or a smaller PDF, then try again. Nothing was analyzed."
        : res.status === 400
          ? "The server could not read that file. Please use a JPG or PNG photo (PDF only for lab results); HEIC photos need converting to JPG/PNG first. Nothing was analyzed."
          : typeof payload?.message === "string" && payload.message
            ? payload.message
            : res.status === 401
              ? "Sign in to use AI features. AI needs a HEEDKEA account."
              : res.status === 429
                ? "AI request limit reached. Please wait and try again."
                : "AI unavailable right now. Please try again in a moment.";
    throw new AiUnavailableError(message, typeof payload?.error === "string" ? payload.error : "ai_error");
  }
  if (!data || typeof data !== "object") {
    throw new AiUnavailableError("AI returned an unreadable response. Please try again.", "ai_bad_response");
  }
  return data as T;
}
