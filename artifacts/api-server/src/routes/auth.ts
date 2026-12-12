import { Router } from "express";
import { requestOtp, smsConfigured, verifyOtp } from "../lib/sms.js";
import {
  asyncHandler,
  boundedString,
  isValidPhone,
  rateLimit,
  requireAuth,
} from "../lib/security.js";
import { createAuthedSupabaseClient } from "../lib/supabase.js";

const router = Router();

/**
 * Phone OTP verification via Arkesel SMS (Twilio fallback if configured).
 *
 * Scope, honestly: this verifies phone ownership only — it does NOT create
 * a session. App sign-in remains Supabase Auth. Codes are server-generated,
 * HMAC-stored, single-use, expire in 10 minutes, and burn after 5 failed
 * attempts (lib/sms.ts). Rate limits key on req.ip (Express trust-proxy
 * aware, not raw x-forwarded-for) AND on the phone number, so neither IP
 * rotation nor number spraying gets far.
 */

const requestIpLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  maxAuthed: 10,
  maxAnonymous: 10,
  message: "Too many code requests. Please wait and try again.",
});
const verifyIpLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  maxAuthed: 20,
  maxAnonymous: 20,
  message: "Too many verification attempts. Please wait and try again.",
});

// Per-phone request cap: 3 codes/hour/number regardless of source IP.
const phoneRequests = new Map<string, { count: number; resetAt: number }>();
function phoneRequestAllowed(phone: string): boolean {
  const now = Date.now();
  const entry = phoneRequests.get(phone);
  if (!entry || now >= entry.resetAt) {
    if (phoneRequests.size > 10_000) {
      for (const [key, value] of phoneRequests) {
        if (now >= value.resetAt) phoneRequests.delete(key);
      }
    }
    phoneRequests.set(phone, { count: 1, resetAt: now + 60 * 60 * 1000 });
    return true;
  }
  if (entry.count >= 3) return false;
  entry.count += 1;
  return true;
}

router.post(
  "/auth/otp/request",
  requestIpLimit,
  asyncHandler(async (req, res) => {
    const phone = boundedString((req.body as Record<string, unknown>)?.phone, 25);
    if (!phone || !isValidPhone(phone)) {
      return res
        .status(400)
        .json({ ok: false, error: "invalid_payload", message: "A valid phone number is required." });
    }
    if (!smsConfigured()) {
      return res.status(503).json({
        ok: false,
        error: "sms_not_configured",
        message:
          "SMS is not configured on the server (set ARKESEL_API_KEY + ARKESEL_SENDER_ID).",
      });
    }
    if (!phoneRequestAllowed(phone.replace(/[^\d+]/g, ""))) {
      return res.status(429).json({
        ok: false,
        error: "too_many_requests",
        message: "Too many codes requested for this number. Try again in an hour.",
      });
    }
    const result = await requestOtp(phone);
    if (!result.ok) {
      req.log.warn({ error: result.error }, "OTP SMS dispatch failed");
      return res.status(502).json({
        ok: false,
        error: "sms_delivery_failed",
        message: "Could not send the code. Please try again.",
      });
    }
    req.log.info({ phoneSuffix: phone.slice(-4), provider: result.provider }, "OTP sent");
    return res.json({ ok: true, message: "Code sent. Check your messages." });
  }),
);

router.post(
  "/auth/otp/verify",
  verifyIpLimit,
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const phone = boundedString(body.phone, 25);
    const code = boundedString(body.code ?? body.otp, 10);
    if (!phone || !isValidPhone(phone) || !code || !/^\d{6}$/.test(code)) {
      return res.status(400).json({
        ok: false,
        error: "invalid_payload",
        message: "Phone number and the 6-digit code are required.",
      });
    }
    const result = verifyOtp(phone, code);
    if (!result.ok) {
      const message =
        result.error === "expired_otp"
          ? "That code has expired. Request a new one."
          : result.error === "too_many_attempts"
            ? "Too many wrong attempts — that code is no longer valid. Request a new one."
            : "Invalid code. Please check and try again.";
      return res.status(401).json({ ok: false, error: result.error, message });
    }
    // Phone ownership confirmed. No session is issued here by design.
    return res.json({ ok: true, phoneVerified: true });
  }),
);

/**
 * Account deletion (audit #10): deletes the caller's health rows (RLS-scoped
 * to their JWT) and, when SUPABASE_SERVICE_ROLE_KEY is set on the server,
 * the Supabase auth user itself via the Admin API. Without the service-role
 * key the auth identity cannot be removed from here — the response says so
 * honestly instead of claiming full deletion.
 */
router.delete(
  "/auth/account",
  requireAuth("Sign in required to delete your account."),
  asyncHandler(async (req, res) => {
    const userId = req.authUserId!;
    const token = (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
    const client = createAuthedSupabaseClient(token);
    const tables = ["glucose_readings", "bp_readings", "symptom_entries", "medications", "alerts"];
    const failures: string[] = [];
    for (const table of tables) {
      const { error } = await client.from(table).delete().eq("user_id", userId);
      if (error) failures.push(table);
    }
    const { error: profileError } = await client.from("user_profiles").delete().eq("id", userId);
    if (profileError) failures.push("user_profiles");

    let authUserDeleted = false;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const supabaseUrl = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL;
    if (serviceKey && supabaseUrl) {
      try {
        const resp = await fetch(`${supabaseUrl.replace(/\/$/, "")}/auth/v1/admin/users/${userId}`, {
          method: "DELETE",
          headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
        });
        authUserDeleted = resp.ok;
      } catch { authUserDeleted = false; }
    }
    if (failures.length > 0) {
      return res.status(502).json({
        ok: false, error: "deletion_incomplete", failures, authUserDeleted,
        message: "Some records could not be deleted. Please try again or contact support.",
      });
    }
    return res.json({
      ok: true, authUserDeleted,
      message: authUserDeleted
        ? "Account and health records permanently deleted."
        : "Health records deleted. The sign-in identity could not be removed automatically (server admin key not configured) — contact support to finish deletion.",
    });
  }),
);

export default router;
