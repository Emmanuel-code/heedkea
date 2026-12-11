import { Router } from "express";
import crypto from "crypto";
import { sendTwilioSms, twilioConfigured } from "./notify.js";

const router = Router();

// In-memory OTP store: phone → { otp, userId, expiresAt }
const otpStore = new Map<string, { otp: string; userId: string; expiresAt: number }>();

// Rate limiting: OTP requests per phone (max 5 per 15 min)
const otpRequestLimiter = new Map<string, { count: number; resetAt: number }>();
// Rate limiting: verify attempts per IP (max 10 per 15 min)
const otpVerifyLimiter = new Map<string, { count: number; resetAt: number }>();

const RATE_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_OTP_REQUESTS = 5;
const MAX_VERIFY_ATTEMPTS = 10;

function checkRateLimit(
  map: Map<string, { count: number; resetAt: number }>,
  key: string,
  maxCount: number,
): boolean {
  const now = Date.now();
  const entry = map.get(key);
  if (!entry || now > entry.resetAt) {
    map.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true; // within limit
  }
  if (entry.count >= maxCount) return false; // rate limited
  entry.count++;
  return true;
}

router.post("/auth/otp/request", async (req, res) => {
  const { phone } = req.body as { phone?: string };
  if (!phone) {
    res.status(400).json({ error: "phone required" });
    return;
  }

  // Rate limit by phone number
  if (!checkRateLimit(otpRequestLimiter, phone, MAX_OTP_REQUESTS)) {
    res.status(429).json({ error: "too_many_requests", message: "Too many OTP requests. Try again in 15 minutes." });
    return;
  }

  if (!twilioConfigured()) {
    // Honest failure: no SMS provider configured. Use Supabase phone OTP,
    // or set TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN / TWILIO_FROM_NUMBER.
    res.status(503).json({ error: "sms_not_configured", message: "SMS sending is not configured on the server." });
    return;
  }

  // Generate cryptographically random 6-digit OTP
  const otp = String(crypto.randomInt(100000, 999999));
  const userId = "usr_" + crypto.createHash("sha256").update(phone).digest("hex").slice(0, 16);

  const sms = await sendTwilioSms(phone, `Your HEEDKEA verification code is ${otp}. It expires in 10 minutes.`);
  if (!sms.ok) {
    req.log.error({ error: sms.error }, "OTP SMS dispatch failed");
    res.status(502).json({ error: "sms_delivery_failed", message: "Could not send the code. Please try again." });
    return;
  }
  // Store only after the SMS actually went out.
  otpStore.set(phone, { otp, userId, expiresAt: Date.now() + 10 * 60 * 1000 });
  req.log.info({ phone: phone.slice(-4) }, "OTP sent via Twilio");

  res.json({ ok: true, message: "OTP sent. Check your messages." });
});

router.post("/auth/otp/verify", (req, res) => {
  const { phone, otp } = req.body as { phone?: string; otp?: string };
  if (!phone || !otp) {
    res.status(400).json({ error: "phone and otp required" });
    return;
  }

  // Rate limit verify attempts by IP
  const ip = (req.headers["x-forwarded-for"] as string | undefined)?.split(",")[0]?.trim() ?? req.socket.remoteAddress ?? "unknown";
  if (!checkRateLimit(otpVerifyLimiter, ip, MAX_VERIFY_ATTEMPTS)) {
    res.status(429).json({ error: "too_many_attempts", message: "Too many verification attempts. Try again in 15 minutes." });
    return;
  }

  const entry = otpStore.get(phone);
  if (!entry) {
    res.status(401).json({ error: "invalid_otp", message: "No OTP found for this number. Please request a new code." });
    return;
  }
  if (Date.now() > entry.expiresAt) {
    otpStore.delete(phone);
    res.status(401).json({ error: "expired_otp", message: "OTP has expired. Please request a new code." });
    return;
  }
  if (entry.otp !== otp) {
    res.status(401).json({ error: "invalid_otp", message: "Invalid code. Please check and try again." });
    return;
  }

  // OTP verified — delete it to prevent reuse
  otpStore.delete(phone);
  req.log.info({ userId: entry.userId }, "OTP verified");

  // Return the userId; the client should authenticate via Supabase phone auth for a real JWT.
  // This endpoint issues a short-lived session reference only.
  res.json({ ok: true, userId: entry.userId });
});

export default router;
