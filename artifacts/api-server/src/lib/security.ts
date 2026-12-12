import type { NextFunction, Request, RequestHandler, Response } from "express";
import { verifySupabaseJwt } from "./supabase.js";

/**
 * Shared security primitives: auth, rate limiting, validation, escaping.
 *
 * Auth model (audit #5):
 * - Caregiver / emergency dispatch: Supabase JWT REQUIRED. Server-side
 *   SMS/email alerts need an account; local-mode users get an honest 401
 *   and must use the on-device WhatsApp/SMS compose fallback. There is no
 *   anonymous or shared-secret path — that was the SMS cannon.
 * - AI proxy: JWT preferred (higher limits, keyed by user id). The app's
 *   local mode has no account, so a documented anonymous path remains with
 *   strict per-IP caps and small payloads so local-mode AI keeps working
 *   without handing out an open LLM proxy. If an Authorization header IS
 *   sent it must be valid — a bad token is a 401, never a silent downgrade.
 */

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      authUserId?: string;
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
    next();
  };
}

/** JWT if presented (must be valid); anonymous otherwise. AI routes only. */
export function optionalAuth(): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction) => {
    const token = bearerToken(req);
    if (!token) {
      next();
      return;
    }
    const result = await verifySupabaseJwt(token);
    if (!result.ok) {
      // A presented-but-invalid token must not silently become anonymous.
      // If Supabase is unconfigured server-side, fall through to the strict
      // anonymous caps rather than breaking local-mode AI entirely.
      if (result.reason === "invalid") {
        res.status(401).json({
          ok: false,
          error: "unauthorized",
          message: "Your session has expired. Sign in again.",
        });
        return;
      }
      next();
      return;
    }
    req.authUserId = result.user.id;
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
  /** Limit for anonymous callers (keyed by req.ip). Defaults to maxAuthed. */
  maxAnonymous?: number;
  message?: string;
}

/**
 * Fixed-window limiter. Keyed by authenticated user id when present, else
 * req.ip — which Express derives using the `trust proxy` setting in app.ts,
 * NOT the raw spoofable x-forwarded-for header.
 *
 * In-memory: correct for a single instance. If the API is ever scaled to
 * multiple instances, move this to Redis/Upstash — noted in the checklist.
 */
export function rateLimit(options: RateLimitOptions): RequestHandler {
  const buckets = new Map<string, Bucket>();
  const maxAnonymous = options.maxAnonymous ?? options.maxAuthed;

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const authed = Boolean(req.authUserId);
    const key = authed ? `user:${req.authUserId}` : `ip:${req.ip ?? req.socket.remoteAddress ?? "unknown"}`;
    const max = authed ? options.maxAuthed : maxAnonymous;

    let bucket = buckets.get(key);
    if (!bucket || now >= bucket.resetAt) {
      if (buckets.size >= MAX_BUCKETS) {
        // Bound memory under IP-spray: drop expired buckets first.
        for (const [k, b] of buckets) {
          if (now >= b.resetAt) buckets.delete(k);
        }
        if (buckets.size >= MAX_BUCKETS) {
          res.status(429).json({ ok: false, error: "too_many_requests", message: "Too many requests. Try again later." });
          return;
        }
      }
      bucket = { count: 0, resetAt: now + options.windowMs };
      buckets.set(key, bucket);
    }

    bucket.count += 1;
    const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    res.setHeader("RateLimit-Limit", String(max));
    res.setHeader("RateLimit-Remaining", String(Math.max(0, max - bucket.count)));
    res.setHeader("RateLimit-Reset", String(retryAfterSec));

    if (bucket.count > max) {
      res.setHeader("Retry-After", String(retryAfterSec));
      res.status(429).json({
        ok: false,
        error: "too_many_requests",
        message: options.message ?? "Too many requests. Please wait and try again.",
      });
      return;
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
