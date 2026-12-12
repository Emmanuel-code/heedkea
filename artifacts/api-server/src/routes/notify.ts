import { Router } from "express";
import { logger } from "../lib/logger.js";
import { sendSms } from "../lib/sms.js";
import {
  asyncHandler,
  boundedString,
  escapeHtml,
  fetchWithTimeout,
  headerSafe,
  isValidEmail,
  isValidPhone,
  rateLimit,
  requireAuth,
} from "../lib/security.js";

const router = Router();

/**
 * Caregiver / emergency dispatch (audit #5).
 *
 * Both endpoints REQUIRE a Supabase JWT — server-side SMS/email alerts need
 * an account. Local-mode users get an honest 401 and the app falls back to
 * on-device WhatsApp/SMS compose. No anonymous path, no shared-secret path,
 * no dev bypass: an unauthenticated endpoint here is an SMS/email cannon
 * that burns Arkesel/Resend balance and spams fake emergencies.
 *
 * Contacts are capped at 5, payloads are validated and length-bounded, all
 * caller text is HTML-escaped into email bodies and CR/LF-stripped from
 * subjects, and responses never echo contact details back.
 */

const MAX_CONTACTS = 5;
const LEVELS = new Set(["normal", "low", "medium", "high", "critical", "alert", "emergency"]);

// ─── Resend email via REST (no SDK dependency) ──────────────────────────────
// Set RESEND_API_KEY and RESEND_FROM_EMAIL (a verified-domain sender;
// onboarding@resend.dev only delivers to the Resend account owner).
export function emailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY);
}

export async function sendResendEmail(args: {
  to: string;
  subject: string;
  html: string;
  from?: string;
}): Promise<{ ok: boolean; id?: string; error?: string }> {
  if (!emailConfigured()) return { ok: false, error: "email_not_configured" };
  try {
    const resp = await fetchWithTimeout(
      "https://api.resend.com/emails",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: args.from || process.env.RESEND_FROM_EMAIL || "HEEDKEA Alerts <onboarding@resend.dev>",
          to: [args.to],
          subject: headerSafe(args.subject).slice(0, 200),
          html: args.html,
        }),
      },
      10_000,
    );
    const data: unknown = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      logger.warn({ status: resp.status }, "Resend email rejected");
      return { ok: false, error: `email_http_${resp.status}` };
    }
    const id = (data as { id?: string })?.id;
    return { ok: true, id };
  } catch (err) {
    logger.warn({ err }, "Resend email request failed");
    return { ok: false, error: "email_network_error" };
  }
}

function alertEmailHtml(args: {
  caregiverName: string;
  patientName: string;
  message: string;
  readingValue?: string;
  locationAddress?: string;
  emergency: boolean;
}): string {
  const accent = args.emergency ? "#DC2626" : "#4F46E5";
  const heading = args.emergency ? "URGENT MEDICAL EMERGENCY" : "HEEDKEA Health Alert";
  return `
    <div style="font-family: sans-serif; max-width: 600px; margin: auto; border: 1px solid #e5e7eb; border-radius: 12px; overflow: hidden;">
      <div style="background: ${accent}; padding: 24px; text-align: center;">
        <h1 style="color: white; margin: 0; font-size: 22px;">${heading}</h1>
      </div>
      <div style="padding: 24px;">
        <p>Hi <strong>${escapeHtml(args.caregiverName)}</strong>,</p>
        <p>This is an automated alert from <strong>HEEDKEA</strong> regarding <strong>${escapeHtml(args.patientName)}</strong>.</p>
        <div style="background: #FEF2F2; border-left: 4px solid #EF4444; padding: 16px; border-radius: 8px; margin: 16px 0;">
          ${args.readingValue ? `<p style="margin: 0 0 6px; font-weight: bold; color: #991B1B;">Critical vital: ${escapeHtml(args.readingValue)}</p>` : ""}
          <p style="margin: 0; color: #991B1B; font-weight: 600;">${escapeHtml(args.message)}</p>
          ${args.locationAddress ? `<p style="margin: 8px 0 0; color: #7F1D1D;">Location: ${escapeHtml(args.locationAddress)}</p>` : ""}
        </div>
        <p>Please contact ${escapeHtml(args.patientName)} immediately${args.emergency ? " or call your local emergency number (112 in Ghana)" : " if needed"}.</p>
        <p style="color: #6B7280; font-size: 12px; margin-top: 32px;">This alert was sent by HEEDKEA. Do not reply to this email.</p>
      </div>
    </div>`;
}

const caregiverLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  maxAuthed: 30,
  message: "Too many caregiver alerts this hour. Please wait before sending more.",
});
const emergencyLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  maxAuthed: 10,
  message: "Too many emergency dispatches this hour. Call your contacts or local emergency number (112 in Ghana) directly.",
});

/**
 * POST /api/notify/caregiver — one caregiver, email and/or SMS. JWT required.
 */
router.post(
  "/notify/caregiver",
  requireAuth("Server caregiver alerts need an account. Sign in, or message your caregiver from the app."),
  caregiverLimit,
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const caregiverName = boundedString(body.caregiverName, 120) ?? "Caregiver";
    const caregiverEmail = boundedString(body.caregiverEmail, 254);
    const caregiverPhone = boundedString(body.caregiverPhone, 25);
    const patientName = boundedString(body.patientName, 120) ?? "your patient";
    const message = boundedString(body.message, 1000);
    const levelRaw = boundedString(body.level, 20)?.toLowerCase();
    const level = levelRaw && LEVELS.has(levelRaw) ? levelRaw : "alert";

    if (!message) {
      return res.status(400).json({ ok: false, error: "invalid_payload", message: "message is required." });
    }
    if (!caregiverEmail && !caregiverPhone) {
      return res
        .status(400)
        .json({ ok: false, error: "invalid_payload", message: "Caregiver email or phone is required." });
    }
    if (caregiverEmail && !isValidEmail(caregiverEmail)) {
      return res.status(400).json({ ok: false, error: "invalid_payload", message: "Caregiver email is not valid." });
    }
    if (caregiverPhone && !isValidPhone(caregiverPhone)) {
      return res.status(400).json({ ok: false, error: "invalid_payload", message: "Caregiver phone is not valid." });
    }

    const subject = `[HEEDKEA] ${level.toUpperCase()} alert for ${patientName}`;
    const channels: string[] = [];
    const failures: string[] = [];

    if (caregiverEmail) {
      const email = await sendResendEmail({
        to: caregiverEmail,
        subject,
        html: alertEmailHtml({ caregiverName, patientName, message, emergency: level === "critical" }),
      });
      if (email.ok) channels.push("email");
      else failures.push(email.error ?? "email_failed");
    }
    if (caregiverPhone) {
      const sms = await sendSms(caregiverPhone, `[HEEDKEA] ${subject}: ${message}`);
      if (sms.ok) channels.push("sms");
      else failures.push(sms.error ?? "sms_failed");
    }

    if (channels.length === 0) {
      const notConfigured = failures.every((f) => f.endsWith("not_configured"));
      return res.status(notConfigured ? 503 : 502).json({
        ok: false,
        error: notConfigured ? "not_configured" : "delivery_failed",
        message: notConfigured
          ? "Notification channels are not configured on the server (RESEND_API_KEY and/or ARKESEL_API_KEY + ARKESEL_SENDER_ID)."
          : "Notification delivery failed.",
        failures,
      });
    }
    logger.info({ userId: req.authUserId, channels, level }, "Caregiver notification sent");
    return res.json({ ok: true, via: channels.join("+"), channels, failures });
  }),
);

/**
 * POST /api/notify/emergency — up to 5 contacts, email + SMS. JWT required.
 */
router.post(
  "/notify/emergency",
  requireAuth("Server emergency dispatch needs an account. Sign in, or use the on-device SOS message/call options."),
  emergencyLimit,
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const patientName = boundedString(body.patientName, 120) ?? "Patient";
    const message = boundedString(body.message, 1000) ?? "Immediate attention required.";
    const readingValue = boundedString(body.readingValue, 200) ?? undefined;
    const locationAddress = boundedString(body.locationAddress, 300) ?? undefined;

    if (!Array.isArray(body.contacts) || body.contacts.length === 0) {
      return res
        .status(400)
        .json({ ok: false, error: "invalid_payload", message: "At least one emergency contact is required." });
    }
    if (body.contacts.length > MAX_CONTACTS) {
      return res.status(400).json({
        ok: false,
        error: "invalid_payload",
        message: `At most ${MAX_CONTACTS} emergency contacts per dispatch.`,
      });
    }

    const contacts: Array<{ name: string; phone?: string; email?: string }> = [];
    for (const raw of body.contacts) {
      if (!raw || typeof raw !== "object") {
        return res.status(400).json({ ok: false, error: "invalid_payload", message: "Each contact must be an object." });
      }
      const c = raw as Record<string, unknown>;
      const name = boundedString(c.name, 120) ?? "Emergency contact";
      const phone = boundedString(c.phone, 25) ?? undefined;
      const email = boundedString(c.email, 254) ?? undefined;
      if (!phone && !email) {
        return res
          .status(400)
          .json({ ok: false, error: "invalid_payload", message: "Each contact needs a phone or email." });
      }
      if (email && !isValidEmail(email)) {
        return res.status(400).json({ ok: false, error: "invalid_payload", message: "A contact email is not valid." });
      }
      if (phone && !isValidPhone(phone)) {
        return res.status(400).json({ ok: false, error: "invalid_payload", message: "A contact phone is not valid." });
      }
      contacts.push({ name, phone, email });
    }

    const incidentId = `inc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const now = new Date().toISOString();
    logger.warn(
      { incidentId, userId: req.authUserId, contactsCount: contacts.length },
      "Emergency SOS dispatch requested",
    );

    let notifiedCount = 0;
    const channels = new Set<string>();
    const failures: string[] = [];

    for (const contact of contacts) {
      let reached = false;
      if (contact.email) {
        const email = await sendResendEmail({
          to: contact.email,
          subject: `CRITICAL EMERGENCY ALERT: ${patientName}`,
          html: alertEmailHtml({
            caregiverName: contact.name,
            patientName,
            message,
            readingValue,
            locationAddress,
            emergency: true,
          }),
          from: process.env.RESEND_EMERGENCY_FROM_EMAIL || undefined,
        });
        if (email.ok) {
          reached = true;
          channels.add("email");
        } else {
          failures.push(email.error ?? "email_failed");
        }
      }
      if (contact.phone) {
        const sms = await sendSms(
          contact.phone,
          `HEEDKEA EMERGENCY: ${patientName} — ${readingValue || "critical reading"}. ${message}` +
            (locationAddress ? ` Location: ${locationAddress}` : ""),
        );
        if (sms.ok) {
          reached = true;
          channels.add("sms");
        } else {
          failures.push(sms.error ?? "sms_failed");
        }
      }
      if (reached) notifiedCount += 1;
    }

    const dispatched = notifiedCount > 0;
    return res.status(dispatched ? 200 : 503).json({
      ok: dispatched,
      error: dispatched ? undefined : "delivery_failed",
      message: dispatched
        ? undefined
        : "No emergency contact could be reached by the server. Call them or your local emergency number (112 in Ghana) directly.",
      failures: [...new Set(failures)],
      incidentId,
      timestamp: now,
      contactsNotified: notifiedCount,
      deliveryChannels: [...channels],
      serverDispatched: dispatched,
    });
  }),
);

export default router;
