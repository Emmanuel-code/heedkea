import type { NextFunction, Request, RequestHandler, Response } from "express";
import { createAuthedSupabaseClient, verifySupabaseJwt } from "./supabase.js";
import { logger } from "./logger.js";

/**
 * Shared security primitives: auth, rate limiting, validation, escaping.
 *
 * Auth model (audit #5):
 * - Caregiver / emergency dispatch: Supabase JWT REQUIRED. Server-side
 *   SMS/email alerts need an account; local-mode users get an honest 401
 *   and must use the on-device WhatsApp/SMS compose fallback. There is no
 *   anonymous or shared-secret path — that was the SMS cannon.
 * - AI proxy: JWT REQUIRED on every route (audit P0 — the former anonymous
 *   path was an open LLM/vision proxy billed to the server keys; local-mode
 *   users must sign in to use AI). PRO features additionally require a
 *   server-verified entitlement (requirePro below).
 */

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      authUserId?: string;
      authUserEmail?: string | null;
      authEmailConfirmed?: boolean;
    }
  }
}

function bearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) return null;
  const token = header.slice(7).trim();
  return token.length > 0 ? token : null;
}

/** JWT required. Use for anything that spends money or sends messages. */
export function requireAuth(message = "Sign in required. Server alerts need an account."): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction) => {
    const token = bearerToken(req);
    if (!token) {
      res.status(401).json({ ok: false, error: "unauthorized", message });
      return;
    }
    const result = await verifySupabaseJwt(token);
    if (!result.ok) {
      if (result.reason === "not_configured") {
        res.status(503).json({
          ok: false,
          error: "auth_not_configured",
          message: "Server sign-in is not configured (SUPABASE_URL / SUPABASE_ANON_KEY).",
        });
        return;
      }
      res.status(401).json({ ok: false, error: "unauthorized", message });
      return;
    }
    req.authUserId = result.user.id;
    req.authUserEmail = result.user.email ?? null;
    req.authEmailConfirmed = Boolean(result.user.email_confirmed_at);
    next();
  };
}

// ─── PRO entitlement (server-verified, never client-asserted) ───────────────
// Entitlement is an OR of two server-verified sources (either grants):
//  1. RevenueCat REST when REVENUECAT_SECRET_API_KEY is set server-side.
//     The app configures RevenueCat with appUserID = Supabase user id
//     (lib/purchases.ts logIn), so the subscriber lookup is keyed by the
//     JWT user id. Entitlement id "pro" must be active/unexpired.
//  2. user_profiles.is_pro — set server-side only (promo-code redemption
//     RPC, RevenueCat webhook, dashboard). Trustworthy ONLY because
//     supabase_schema.sql
//     pins that column with a trigger (clients cannot set it; service role
//     / dashboard only). Until that schema is re-run in Supabase AND a
//     RevenueCat webhook (or the secret key above) writes entitlement
//     server-side, is_pro may be stale/false for real subscribers — see
//     the schema header. A client-sent isPro/is_pro field is NEVER read.
const proCache = new Map<string, { pro: boolean; expiresAt: number }>();
const PRO_CACHE_MS = 5 * 60 * 1000;

export async function hasProEntitlement(req: Request): Promise<boolean> {
  const userId = req.authUserId;
  if (!userId) return false;
  const cached = proCache.get(userId);
  if (cached && Date.now() < cached.expiresAt) return cached.pro;
  let pro: boolean | null = null;
  const rcKey = process.env.REVENUECAT_SECRET_API_KEY;
  if (rcKey) {
    try {
      const resp = await fetchWithTimeout(
        `https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(userId)}`,
        { headers: { Authorization: `Bearer ${rcKey}`, "Content-Type": "application/json" } },
        6_000,
      );
      if (resp.ok) {
        const data: unknown = await resp.json().catch(() => null);
        const ent = (data as { subscriber?: { entitlements?: Record<string, { expires_date?: string | null }> } })
          ?.subscriber?.entitlements?.pro;
        pro = Boolean(ent && (!ent.expires_date || Date.parse(ent.expires_date) > Date.now()));
      } else {
        logger.warn({ status: resp.status }, "RevenueCat entitlement lookup rejected; falling back to is_pro");
      }
    } catch (err) {
      logger.warn({ err }, "RevenueCat entitlement lookup failed; falling back to is_pro");
    }
  }
  if (pro !== true) {
    // RevenueCat said no (or could not answer): a promo-code grant lives
    // in is_pro and must still count. Store expiry therefore never
    // strips promo PRO, and promo never fakes a store subscription.
    try {
      const token = bearerToken(req);
      if (!token) return false;
      const { data, error } = await createAuthedSupabaseClient(token)
        .from("user_profiles")
        .select("is_pro")
        .eq("id", userId)
        .maybeSingle();
      pro = pro === true || (!error && data?.is_pro === true);
    } catch {
      pro = pro === true; // fail closed unless the store already granted
    }
  }
  if (proCache.size > 10_000) proCache.clear();
  proCache.set(userId, { pro, expiresAt: Date.now() + PRO_CACHE_MS });
  return pro;
}

/** Drop a cached entitlement (e.g. right after a promo redemption). */
export function clearProCache(userId: string): void {
  proCache.delete(userId);
}

/** Require a server-verified PRO entitlement. Must run after requireAuth. */
export function requirePro(feature = "This AI feature"): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!req.authUserId) {
      res.status(401).json({ ok: false, error: "unauthorized", message: "Sign in to use AI features." });
      return;
    }
    if (!(await hasProEntitlement(req))) {
      res.status(403).json({
        ok: false,
        success: false,
        error: "pro_required",
        message: `${feature} is a HEEDKEA PRO feature. Upgrade to PRO to use it.`,
      });
      return;
    }
    next();
  };
}

// ─── Rate limiting (in-memory fixed window, no new dependencies) ────────────

interface Bucket {
  count: number;
  resetAt: number;
}

const MAX_BUCKETS = 10_000;

export interface RateLimitOptions {
  windowMs: number;
  /** Limit for authenticated callers (keyed by user id). */
  maxAuthed: number;
  /** Limit for anonymous callers (keyed by device id if sent, else req.ip). Defaults to maxAuthed. */
  maxAnonymous?: number;
  /**
   * Anonymous per-IP ceiling applied IN ADDITION to the per-device limit
   * when an x-device-id header is present. Ghana mobile traffic sits behind
   * carrier-grade NAT, so one IP can be many real users: the device bucket
   * is the fair per-user cap, this ceiling only bounds total abuse from one
   * IP (device ids are client-chosen and rotatable, so they cannot be the
   * only key). Ignored for authenticated callers.
   */
  maxAnonymousIpCeiling?: number;
  message?: string;
}

/**
 * Fixed-window limiter. Keyed by authenticated user id when present; else by
 * x-device-id (when a well-formed one is sent) plus a per-IP ceiling; else
 * req.ip — which Express derives using the `trust proxy` setting in app.ts
 * (default 0 = socket address), NOT the raw spoofable x-forwarded-for.
 *
 * In-memory: correct for a single instance. If the API is ever scaled to
 * multiple instances, move this to Redis/Upstash — noted in the checklist.
 */
export function rateLimit(options: RateLimitOptions): RequestHandler {
  const buckets = new Map<string, Bucket>();
  const maxAnonymous = options.maxAnonymous ?? options.maxAuthed;

  function take(key: string, max: number, now: number): { allowed: boolean; count: number; resetAt: number } | null {
    let bucket = buckets.get(key);
    if (!bucket || now >= bucket.resetAt) {
      if (buckets.size >= MAX_BUCKETS) {
        for (const [k, b] of buckets) {
          if (now >= b.resetAt) buckets.delete(k);
        }
        if (buckets.size >= MAX_BUCKETS) return null; // saturated: fail closed
      }
      bucket = { count: 0, resetAt: now + options.windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    return { allowed: bucket.count <= max, count: bucket.count, resetAt: bucket.resetAt };
  }

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const authed = Boolean(req.authUserId);
    const ip = req.ip ?? req.socket.remoteAddress ?? "unknown";
    const deviceRaw = req.headers["x-device-id"];
    const deviceId =
      typeof deviceRaw === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(deviceRaw) ? deviceRaw : null;

    const checks: Array<{ key: string; max: number; scope: string }> = authed
      ? [{ key: `user:${req.authUserId}`, max: options.maxAuthed, scope: "account" }]
      : deviceId
        ? [
            { key: `device:${deviceId}`, max: maxAnonymous, scope: "device" },
            ...(options.maxAnonymousIpCeiling
              ? [{ key: `ip:${ip}`, max: options.maxAnonymousIpCeiling, scope: "network" }]
              : []),
          ]
        : [{ key: `ip:${ip}`, max: maxAnonymous, scope: "network" }];

    for (const check of checks) {
      const result = take(check.key, check.max, now);
      const retryAfterSec = result
        ? Math.max(1, Math.ceil((result.resetAt - now) / 1000))
        : Math.ceil(options.windowMs / 1000);
      res.setHeader("RateLimit-Limit", String(check.max));
      res.setHeader("RateLimit-Remaining", String(result ? Math.max(0, check.max - result.count) : 0));
      res.setHeader("RateLimit-Reset", String(retryAfterSec));
      if (!result || !result.allowed) {
        res.setHeader("Retry-After", String(retryAfterSec));
        res.status(429).json({
          ok: false,
          error: "too_many_requests",
          message: options.message ?? "Too many requests. Please wait and try again.",
          limit: check.max,
          scope: check.scope,
          retryAfterSeconds: retryAfterSec,
        });
        return;
      }
    }
    next();
  };
}

// ─── Validation / escaping helpers ──────────────────────────────────────────

/** Coerce to a bounded string; returns null for non-strings. Never throws. */
export function boundedString(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  return trimmed.slice(0, maxLength);
}

/** True when a present string field exceeds its cap (reject, don't truncate). */
export function fieldTooLong(value: unknown, maxLength: number): boolean {
  return typeof value === "string" && value.trim().length > maxLength;
}

export function isValidEmail(value: string): boolean {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function isValidPhone(value: string): boolean {
  return /^\+?[0-9][0-9\s\-()]{5,19}$/.test(value.trim());
}

/** Escape caller-supplied text before it goes into an HTML email. */
export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Strip CR/LF so caller text cannot inject email headers via a subject. */
export function headerSafe(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

/** Wrap an async handler so rejections reach the error handler. */
export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
): RequestHandler {
  return (req, res, next) => {
    fn(req, res, next).catch(next);
  };
}

/** fetch with a hard timeout; always clears its timer. */
export async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeoutId);
  }
}
