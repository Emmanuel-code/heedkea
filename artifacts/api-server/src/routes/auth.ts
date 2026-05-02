import { Router } from "express";
import crypto from "crypto";

const router = Router();

// In-memory OTP store: phone → { otp, userId, expiresAt }
const otpStore = new Map<string, { otp: string; userId: string; expiresAt: number }>();

router.post("/auth/otp/request", (req, res) => {
  const { phone } = req.body as { phone?: string };
  if (!phone) {
    res.status(400).json({ error: "phone required" });
    return;
  }
  const otp = "123456"; // In production: generate random 6-digit OTP and send via Twilio
  const userId = "usr_" + crypto.createHash("sha256").update(phone).digest("hex").slice(0, 16);
  otpStore.set(phone, { otp, userId, expiresAt: Date.now() + 10 * 60 * 1000 });
  req.log.info({ phone: phone.slice(-4) }, "OTP requested (demo)");
  // In production, send SMS here
  res.json({ ok: true, message: "OTP sent (demo: use 123456)" });
});

router.post("/auth/otp/verify", (req, res) => {
  const { phone, otp } = req.body as { phone?: string; otp?: string };
  if (!phone || !otp) {
    res.status(400).json({ error: "phone and otp required" });
    return;
  }
  const entry = otpStore.get(phone);
  const isDemo = otp.length === 6; // Demo mode: any 6 digits work
  if (!isDemo && (!entry || entry.otp !== otp || Date.now() > entry.expiresAt)) {
    res.status(401).json({ error: "invalid_otp", message: "Invalid or expired code" });
    return;
  }
  const userId = entry?.userId ?? "usr_" + crypto.createHash("sha256").update(phone).digest("hex").slice(0, 16);
  otpStore.delete(phone);
  req.log.info({ userId }, "OTP verified");
  res.json({ ok: true, userId, token: "demo_token_" + userId });
});

export default router;
