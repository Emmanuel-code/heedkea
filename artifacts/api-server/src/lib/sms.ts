import crypto from "crypto";
import { logger } from "./logger.js";
import { fetchWithTimeout } from "./security.js";

/**
 * SMS provider (Emmanuel's call, 12 Dec: Arkesel primary — Ghana pricing,
 * MoMo top-up; Twilio only as an optional fallback if its env is set).
 *
 * Arkesel v2 send shape verified against Arkesel's public docs
 * (developers.arkesel.com + arkesel.com developer guides, Dec 2026):
 *   POST https://sms.arkesel.com/api/v2/sms/send
 *   header: api-key: <ARKESEL_API_KEY>
 *   body: { sender, message, recipients: ["233..."] }
 *   success: HTTP 200, { status: "success", data: [{ recipient, id }] }
 * Sender ID must be registered/approved in the Arkesel dashboard
 * (<= 11 characters). OTP codes are generated server-side and delivered
 * via this SMS path (Arkesel's own OTP endpoints exist, but their public
 * field naming was inconsistent across guides, so we do not depend on it).
 *
 * Without ARKESEL_API_KEY + ARKESEL_SENDER_ID (and no Twilio fallback env)
 * sends return an honest sms_not_configured error — never fake success.
 */

export interface SmsResult {
  ok: boolean;
  provider?: "arkesel" | "twilio";
  id?: string;
  error?: string;
}

export function arkeselConfigured(): boolean {
  return Boolean(process.env.ARKESEL_API_KEY && process.env.ARKESEL_SENDER_ID);
}

export function twilioConfigured(): boolean {
  return Boolean(
    process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM_NUMBER,
  );
}

export function smsConfigured(): boolean {
  return arkeselConfigured() || twilioConfigured();
}

/** Arkesel expects international format; accept +233…, 233…, or local 0…. */
export function normalizePhone(to: string): string {
  const digits = to.replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) return digits.slice(1);
  if (digits.startsWith("0") && digits.length === 10) return `233${digits.slice(1)}`; // Ghana local
  return digits;
}

async function sendViaArkesel(to: string, body: string): Promise<SmsResult> {
  try {
    const resp = await fetchWithTimeout(
      "https://sms.arkesel.com/api/v2/sms/send",
      {
        method: "POST",
        headers: {
          "api-key": process.env.ARKESEL_API_KEY!,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          sender: process.env.ARKESEL_SENDER_ID,
          message: body.slice(0, 1000),
          recipients: [normalizePhone(to)],
        }),
      },
      10_000,
    );
    const data: unknown = await resp.json().catch(() => null);
    const payload = data as { status?: unknown; data?: Array<{ id?: unknown }> } | null;
    if (!resp.ok || payload?.status !== "success") {
      logger.warn({ status: resp.status }, "Arkesel SMS rejected");
      return { ok: false, provider: "arkesel", error: `sms_http_${resp.status}` };
    }
    const id = payload.data?.[0]?.id;
    return { ok: true, provider: "arkesel", id: typeof id === "string" ? id : undefined };
  } catch (err) {
    logger.warn({ err }, "Arkesel SMS request failed");
    return { ok: false, provider: "arkesel", error: "sms_network_error" };
  }
}

async function sendViaTwilio(to: string, body: string): Promise<SmsResult> {
  const sid = process.env.TWILIO_ACCOUNT_SID!;
  const auth = Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString("base64");
  try {
    const resp = await fetchWithTimeout(
      `https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`,
      {
        method: "POST",
        headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          To: to.startsWith("+") ? to : `+${normalizePhone(to)}`,
          From: process.env.TWILIO_FROM_NUMBER!,
          Body: body.slice(0, 1000),
        }).toString(),
      },
      10_000,
    );
    const data: unknown = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      logger.warn({ status: resp.status }, "Twilio SMS rejected");
      return { ok: false, provider: "twilio", error: `sms_http_${resp.status}` };
    }
    return { ok: true, provider: "twilio", id: (data as { sid?: string })?.sid };
  } catch (err) {
    logger.warn({ err }, "Twilio SMS request failed");
    return { ok: false, provider: "twilio", error: "sms_network_error" };
  }
}

/**
 * Send one SMS: Arkesel first; Twilio only if Arkesel is unconfigured or
 * the Arkesel send fails AND Twilio env is present.
 */
export async function sendSms(to: string, body: string): Promise<SmsResult> {
  if (arkeselConfigured()) {
    const result = await sendViaArkesel(to, body);
    if (result.ok) return result;
    if (!twilioConfigured()) return result;
    logger.warn("Arkesel send failed; trying Twilio fallback");
    return sendViaTwilio(to, body);
  }
  if (twilioConfigured()) return sendViaTwilio(to, body);
  return { ok: false, error: "sms_not_configured" };
}

// ─── OTP (server-generated, delivered by SMS) ────────────────────────────────

interface OtpEntry {
  /** HMAC of the code — the plaintext code is never stored. */
  codeHash: Buffer;
  expiresAt: number;
  attempts: number;
}

const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const otpStore = new Map<string, OtpEntry>();

function hashCode(phone: string, code: string): Buffer {
  const secret = process.env.OTP_HMAC_SECRET || process.env.ARKESEL_API_KEY || "heedkea-otp";
  return crypto.createHmac("sha256", secret).update(`${phone}:${code}`).digest();
}

/** Generate + SMS a 6-digit code. Stored only after the SMS actually sends. */
export async function requestOtp(phone: string): Promise<SmsResult> {
  if (!smsConfigured()) return { ok: false, error: "sms_not_configured" };
  const code = String(crypto.randomInt(100000, 1000000)); // 100000–999999 inclusive
  const result = await sendSms(
    phone,
    `Your HEEDKEA verification code is ${code}. It expires in 10 minutes. Do not share it.`,
  );
  if (!result.ok) return result;
  otpStore.set(normalizePhone(phone), {
    codeHash: hashCode(normalizePhone(phone), code),
    expiresAt: Date.now() + OTP_TTL_MS,
    attempts: 0,
  });
  return result;
}

export type OtpVerifyResult =
  | { ok: true }
  | { ok: false; error: "invalid_otp" | "expired_otp" | "too_many_attempts" };

/**
 * Verify a code: constant-time compare, single use, and the code is burned
 * after 5 failed attempts (audit #5 — previously brute-forceable).
 */
export function verifyOtp(phone: string, code: string): OtpVerifyResult {
  const key = normalizePhone(phone);
  const entry = otpStore.get(key);
  if (!entry) return { ok: false, error: "invalid_otp" };
  if (Date.now() > entry.expiresAt) {
    otpStore.delete(key);
    return { ok: false, error: "expired_otp" };
  }
  const candidate = hashCode(key, code.trim());
  if (candidate.length === entry.codeHash.length && crypto.timingSafeEqual(candidate, entry.codeHash)) {
    otpStore.delete(key); // single use
    return { ok: true };
  }
  entry.attempts += 1;
  if (entry.attempts >= OTP_MAX_ATTEMPTS) {
    otpStore.delete(key); // burned
    return { ok: false, error: "too_many_attempts" };
  }
  return { ok: false, error: "invalid_otp" };
}
