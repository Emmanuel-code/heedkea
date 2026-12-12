import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { logger } from "./logger.js";

/**
 * Server-side Supabase config.
 *
 * Prefer SUPABASE_URL / SUPABASE_ANON_KEY on the server; the EXPO_PUBLIC_*
 * names are accepted as a fallback so an existing deployment keeps working.
 * These are the public anon credentials — Row-Level Security is the guard,
 * and per-request clients carry the caller's JWT. The service-role key
 * (SUPABASE_SERVICE_ROLE_KEY, server env only, never shipped to clients) is
 * used solely for complete account deletion; see createServiceSupabaseClient.
 *
 * Missing config must NOT crash-loop the process: the server still boots,
 * /api/healthz reports "degraded", and authenticated routes return an
 * honest 503 until the env vars are set.
 */
const supabaseUrl = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL || "";
const supabaseAnonKey =
  process.env.SUPABASE_ANON_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || "";

export const supabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

if (!supabaseConfigured) {
  logger.error(
    "SUPABASE_URL / SUPABASE_ANON_KEY are not set — authenticated routes " +
      "(caregiver/emergency alerts) will return 503 until they are. " +
      "The server will keep running so /api/healthz can report this instead of crash-looping.",
  );
}

export const supabase: SupabaseClient | null = supabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, { auth: { persistSession: false } })
  : null;

/**
 * Returns a per-request Supabase client authenticated with the caller's JWT
 * so Row-Level Security (auth.uid() = user_id) policies succeed on server routes.
 */
export function createAuthedSupabaseClient(accessToken: string): SupabaseClient {
  if (!supabaseConfigured) {
    throw new Error("Supabase is not configured on the server (SUPABASE_URL / SUPABASE_ANON_KEY)");
  }
  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false },
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  });
}

export type JwtVerification =
  | { ok: true; user: User }
  | { ok: false; reason: "not_configured" | "invalid" };

/** Verify a Supabase access token against the Auth server. Never throws. */
export async function verifySupabaseJwt(token: string): Promise<JwtVerification> {
  if (!supabase) return { ok: false, reason: "not_configured" };
  try {
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user) return { ok: false, reason: "invalid" };
    return { ok: true, user: data.user };
  } catch (err) {
    logger.warn({ err }, "Supabase JWT verification request failed");
    return { ok: false, reason: "invalid" };
  }
}

/** Real reachability probe for /api/healthz. Never throws. */
export async function probeSupabase(
  timeoutMs = 2500,
): Promise<"not_configured" | "reachable" | "unreachable"> {
  if (!supabaseConfigured) return "not_configured";
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${supabaseUrl.replace(/\/$/, "")}/auth/v1/health`, {
        headers: { apikey: supabaseAnonKey },
        signal: controller.signal,
      });
      return res.ok ? "reachable" : "unreachable";
    } finally {
      clearTimeout(timeoutId);
    }
  } catch {
    return "unreachable";
  }
}

/**
 * Service-role client for account deletion ONLY (bypasses RLS so shops /
 * inventory / auth user can be removed completely). Null when
 * SUPABASE_SERVICE_ROLE_KEY is unset — deletion then reports honestly what
 * remains instead of claiming completeness.
 */
export function createServiceSupabaseClient(): SupabaseClient | null {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseConfigured || !serviceKey) return null;
  return createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
}
