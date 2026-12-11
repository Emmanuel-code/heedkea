import { Router } from "express";
import { logger } from "../lib/logger.js";
import { supabase } from "../lib/supabase.js";

const router = Router();

// ─── Resend Email Client ──────────────────────────────────────────────────────
// Sign up FREE at https://resend.com and add RESEND_API_KEY to your .env
let resendClient: any = null;
async function getResend() {
  if (resendClient) return resendClient;
  try {
    const pkg = "resend";
    const { Resend } = await import(pkg);
    resendClient = new Resend(process.env.RESEND_API_KEY);
    return resendClient;
  } catch {
    return null;
  }
}

// ─── Twilio SMS (real dispatch, env-gated) ──────────────────────────────────
// Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER on the server.
// Without them SMS returns an honest "not configured" error — never fake success.
export function twilioConfigured(): boolean {
  return Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM_NUMBER);
}

export async function sendTwilioSms(to: string, body: string): Promise<{ ok: boolean; sid?: string; error?: string }> {
  if (!twilioConfigured()) return { ok: false, error: "sms_not_configured" };
  const sid = process.env.TWILIO_ACCOUNT_SID!;
  const auth = Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString("base64");
  try {
    const resp = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: "POST",
      headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ To: to, From: process.env.TWILIO_FROM_NUMBER!, Body: body }).toString(),
    });
    const data: any = await resp.json().catch(() => ({}));
    if (!resp.ok) return { ok: false, error: data?.message || `twilio_http_${resp.status}` };
    return { ok: true, sid: data.sid };
  } catch (err: any) {
    return { ok: false, error: err?.message || "twilio_network_error" };
  }
}

/**
 * Sends a caregiver notification via email (Resend) and/or SMS (Twilio).
 * Honest errors when a channel is not configured — no simulated success.
 */
router.post("/notify/caregiver", async (req, res) => {
  // ── Auth guard: accept either internal API key or valid Supabase user JWT ──
  const internalKey = req.headers["x-heedkea-key"];
  const authHeader = req.headers.authorization;
  let authorized = false;

  if (process.env.INTERNAL_API_KEY && internalKey === process.env.INTERNAL_API_KEY) {
    authorized = true;
  } else if (authHeader?.startsWith("Bearer ")) {
    const token = authHeader.slice(7);
    const { data: { user }, error } = await supabase.auth.getUser(token);
    if (!error && user) authorized = true;
  } else if (!process.env.INTERNAL_API_KEY && process.env.NODE_ENV !== "production") {
    authorized = true;
  }

  if (!authorized) {
    return res.status(401).json({ ok: false, message: "Unauthorized" });
  }

  const { caregiverName, caregiverEmail, caregiverPhone, patientName, message, level } = req.body;

  if (!caregiverEmail && !caregiverPhone) {
    return res.status(400).json({ ok: false, message: "Caregiver email or phone is required" });
  }

  const subject = `[HEEDKEA] ${(level ?? "alert").toUpperCase()} Alert for ${patientName ?? "your patient"}`;
  const htmlBody = `
    <div style="font-family: sans-serif; max-width: 600px; margin: auto; border: 1px solid #e5e7eb; border-radius: 12px; overflow: hidden;">
      <div style="background: linear-gradient(135deg, #6366F1, #8B5CF6); padding: 24px; text-align: center;">
        <h1 style="color: white; margin: 0; font-size: 22px;">⚠️ HEEDKEA Health Alert</h1>
      </div>
      <div style="padding: 24px;">
        <p>Hi <strong>${caregiverName ?? "Caregiver"}</strong>,</p>
        <p>This is an automated alert from <strong>HEEDKEA</strong> regarding <strong>${patientName ?? "your patient"}</strong>.</p>
        <div style="background: #FEF2F2; border-left: 4px solid #EF4444; padding: 16px; border-radius: 8px; margin: 16px 0;">
          <p style="margin: 0; color: #991B1B; font-weight: 600;">${message}</p>
        </div>
        <p>Please check on ${patientName ?? "them"} as soon as possible if needed.</p>
        <p style="color: #6B7280; font-size: 12px; margin-top: 32px;">
          This alert was sent by HEEDKEA. Do not reply to this email.
        </p>
      </div>
    </div>
  `;

  const channels: string[] = [];
  const failures: string[] = [];

  if (caregiverEmail) {
    const resend = await getResend();
    if (resend && process.env.RESEND_API_KEY) {
      try {
        await resend.emails.send({
          from: "HEEDKEA Alerts <onboarding@resend.dev>",
          to: [caregiverEmail],
          subject,
          html: htmlBody,
        });
        channels.push("email");
      } catch (err: any) {
        logger.error({ err: err?.message }, "Resend email failed");
        failures.push("email_delivery_failed");
      }
    } else {
      failures.push("email_not_configured");
    }
  }

  if (caregiverPhone) {
    const sms = await sendTwilioSms(caregiverPhone, `[HEEDKEA] ${subject}: ${message}`);
    if (sms.ok) channels.push("sms");
    else failures.push(sms.error || "sms_failed");
  }

  if (channels.length === 0) {
    const notConfigured = failures.every((f) => f.endsWith("not_configured"));
    return res.status(notConfigured ? 503 : 500).json({
      ok: false,
      message: notConfigured
        ? "Notification channels not configured on server (set RESEND_API_KEY and/or TWILIO_* env vars)"
        : "Notification delivery failed",
      failures,
    });
  }
  logger.info({ channels, level }, "Caregiver notification sent");
  return res.json({ ok: true, via: channels.join("+"), channels, failures });
});

/**
 * Autonomous Multi-Channel Emergency SOS Dispatch
 * Dispatches emergency alerts to all designated caregivers via email and SMS,
 * logging a clinical emergency incident report.
 */
router.post("/notify/emergency", async (req, res) => {
  const {
    patientName,
    contacts,
    message,
    readingValue,
    locationAddress,
    condition,
  } = req.body as {
    patientName?: string;
    contacts?: Array<{ name: string; phone: string; email?: string }>;
    message?: string;
    readingValue?: string;
    locationAddress?: string;
    condition?: string;
  };

  const incidentId = "inc_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const now = new Date().toISOString();
  const safePatient = patientName || "Patient";
  const contactList = Array.isArray(contacts) ? contacts : [];

  logger.warn(
    { incidentId, patient: safePatient, reading: readingValue, contactsCount: contactList.length },
    "🚨 CRITICAL SOS INCIDENT INITIATED"
  );

  const deliveryChannels: string[] = [];
  let notifiedCount = 0;

  // 1. Email notification to all contacts with email addresses
  const resend = await getResend();
  for (const c of contactList) {
    if (c.email && resend && process.env.RESEND_API_KEY) {
      try {
        await resend.emails.send({
          from: "HEEDKEA SOS <emergency@heedkea.app>",
          to: [c.email],
          subject: `🚨 CRITICAL EMERGENCY ALERT: ${safePatient}`,
          html: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; border: 2px solid #EF4444; border-radius: 12px; overflow: hidden;">
              <div style="background: #DC2626; padding: 20px; text-align: center; color: white;">
                <h1 style="margin: 0; font-size: 24px;">🚨 URGENT MEDICAL EMERGENCY</h1>
                <p style="margin: 5px 0 0; font-size: 14px;">HEEDKEA Automated Patient Crisis Dispatch</p>
              </div>
              <div style="padding: 24px; color: #1F2937;">
                <p>Hello <strong>${c.name}</strong>,</p>
                <p>An urgent medical crisis alert was triggered for <strong>${safePatient}</strong>.</p>
                <div style="background: #FEE2E2; border-left: 4px solid #DC2626; padding: 14px; border-radius: 6px; margin: 16px 0;">
                  <p style="margin: 0 0 6px; font-weight: bold; color: #991B1B;">Critical Vital: ${readingValue || "Threshold Breached"}</p>
                  <p style="margin: 0; color: #B91C1C;">${message || "Immediate attention required."}</p>
                  ${locationAddress ? `<p style="margin: 8px 0 0; color: #7F1D1D;">📍 <strong>Location:</strong> ${locationAddress}</p>` : ""}
                </div>
                <p style="font-weight: 600; color: #DC2626;">Please contact ${safePatient} immediately or dial 911 / emergency services.</p>
                <p style="font-size: 12px; color: #9CA3AF; margin-top: 24px;">Incident ID: ${incidentId} · Logged at ${now}</p>
              </div>
            </div>
          `,
        });
        notifiedCount++;
        deliveryChannels.push(`email:${c.email}`);
      } catch (err: any) {
        logger.error({ err: err?.message, recipient: c.email }, "Emergency email dispatch failed");
      }
    }
  }

  // 2. Real Twilio SMS dispatch (env-gated; failures reported honestly)
  const failures: string[] = [];
  for (const c of contactList) {
    if (c.phone) {
      const sms = await sendTwilioSms(
        c.phone,
        `HEEDKEA EMERGENCY: ${safePatient} — ${readingValue || "critical reading"}. ${message || "Please contact them immediately."}${locationAddress ? ` Location: ${locationAddress}` : ""}`
      );
      if (sms.ok) {
        notifiedCount++;
        deliveryChannels.push(`sms:${c.phone}`);
      } else {
        failures.push(`sms:${c.phone}:${sms.error}`);
        logger.error({ incidentId, to: c.phone, error: sms.error }, "Emergency SMS failed");
      }
    }
  }
  if (!resend || !process.env.RESEND_API_KEY) {
    if (contactList.some((c) => c.email)) failures.push("email_not_configured");
  }

  res.status(notifiedCount > 0 ? 200 : 503).json({
    ok: notifiedCount > 0,
    failures,
    incidentId,
    timestamp: now,
    contactsNotified: notifiedCount,
    deliveryChannels,
    serverDispatched: true,
  });
});

export default router;
