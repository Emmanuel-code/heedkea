import { Router } from "express";
import { logger } from "../lib/logger.js";
import { normalizeValidPhone, sendSms } from "../lib/sms.js";
import { createAuthedSupabaseClient } from "../lib/supabase.js";
import {
  asyncHandler,
  boundedString,
  escapeHtml,
  fetchWithTimeout,
  headerSafe,
  isValidEmail,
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
 * Dispatch rules (final audit §2-3):
 * - Up to 10 contacts per emergency dispatch, all sent IN PARALLEL
 *   (Promise.allSettled); contacts beyond 10 are reported as skipped in a
 *   partial result — never a 400 that kills the whole dispatch. Invalid or
 *   unbound contacts fail individually; the rest still send. Per-contact
 *   sent/failed is reported honestly. Provider timeouts are 6s, so worst
 *   case (Arkesel timeout + Twilio fallback timeout) is ~12s, well under
 *   the client timeout.
 * - Recipients are normalized (Ghana local 0… -> 233…) and, when the
 *   account has caregivers stored in user_profiles, BOUND to them: a
 *   recipient that is not a stored caregiver is refused. When no stored
 *   caregivers exist (not yet synced) binding cannot be verified, so the
 *   strict caps below are the guard — residual risk: a signed-in account
 *   with no stored caregivers can message arbitrary recipients up to the
 *   caps until caregivers sync.
 * - Caps per account (in-memory, single-instance; reset on restart):
 *   <=20 messages/hour, <=50/day, <=10 unique recipients/day, and per
 *   recipient <=5/hour and <=10/day. A "message" is one SMS or one email.
 * - Payloads validated/length-bounded, caller text HTML-escaped into email
 *   bodies and CR/LF-stripped from subjects; responses never echo full
 *   contact details back (name + channel status only).
 */

const MAX_CONTACTS = 10;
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
      6_000,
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

// ─── Per-account / per-recipient message caps (in-memory) ───────────────────
// Limitation, honestly: in-memory means caps reset on restart and are
// per-instance. Acceptable for a single-instance deployment; move to a
// shared store before scaling out.
const CAPS = {
  perAccountHour: 20,
  perAccountDay: 50,
  uniqueRecipientsDay: 10,
  perRecipientHour: 5,
  perRecipientDay: 10,
} as const;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

interface AccountUsage {
  hourCount: number;
  hourResetAt: number;
  dayCount: number;
  dayResetAt: number;
  recipientsDay: Map<string, number>; // recipient key -> messages today
  recipientsHour: Map<string, { count: number; resetAt: number }>;
}
const usageByAccount = new Map<string, AccountUsage>();

function usageFor(userId: string, now: number): AccountUsage {
  let u = usageByAccount.get(userId);
  if (!u) {
    if (usageByAccount.size > 10_000) {
      for (const [k, v] of usageByAccount) if (now >= v.dayResetAt) usageByAccount.delete(k);
    }
    u = {
      hourCount: 0,
      hourResetAt: now + HOUR_MS,
      dayCount: 0,
      dayResetAt: now + DAY_MS,
      recipientsDay: new Map(),
      recipientsHour: new Map(),
    };
    usageByAccount.set(userId, u);
  }
  if (now >= u.hourResetAt) {
    u.hourCount = 0;
    u.hourResetAt = now + HOUR_MS;
    u.recipientsHour.clear();
  }
  if (now >= u.dayResetAt) {
    u.dayCount = 0;
    u.dayResetAt = now + DAY_MS;
    u.recipientsDay.clear();
  }
  return u;
}

/**
 * Reserve one message to `recipientKey` ("sms:233…" / "email:a@b.c").
 * Returns null when allowed (and counted), else the cap error code.
 * Reserved before sending so parallel dispatch cannot race past a cap;
 * a failed provider send still counts (it may have been billed).
 */
function reserveMessage(userId: string, recipientKey: string): string | null {
  const now = Date.now();
  const u = usageFor(userId, now);
  const dayForRecipient = u.recipientsDay.get(recipientKey) ?? 0;
  const hourEntry = u.recipientsHour.get(recipientKey);
  const hourForRecipient = hourEntry && now < hourEntry.resetAt ? hourEntry.count : 0;
  if (u.hourCount >= CAPS.perAccountHour) return "account_hourly_cap";
  if (u.dayCount >= CAPS.perAccountDay) return "account_daily_cap";
  if (dayForRecipient === 0 && u.recipientsDay.size >= CAPS.uniqueRecipientsDay)
    return "unique_recipient_daily_cap";
  if (hourForRecipient >= CAPS.perRecipientHour) return "recipient_hourly_cap";
  if (dayForRecipient >= CAPS.perRecipientDay) return "recipient_daily_cap";
  u.hourCount += 1;
  u.dayCount += 1;
  u.recipientsDay.set(recipientKey, dayForRecipient + 1);
  u.recipientsHour.set(recipientKey, { count: hourForRecipient + 1, resetAt: u.hourResetAt });
  return null;
}

// ─── Caregiver binding ───────────────────────────────────────────────────────
interface BoundRecipients {
  /** null = binding unverifiable (no stored caregivers / lookup failed). */
  phones: Set<string> | null;
  emails: Set<string> | null;
}

async function loadBoundRecipients(req: { headers: { authorization?: string } }): Promise<BoundRecipients> {
  try {
    const token = (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
    const client = createAuthedSupabaseClient(token);
    const { data, error } = await client
      .from("user_profiles")
      .select("caregiver_phone, caregiver_email, caregivers")
      .maybeSingle();
    if (error || !data) return { phones: null, emails: null };
    const phones = new Set<string>();
    const emails = new Set<string>();
    const add = (phone: unknown, email: unknown) => {
      if (typeof phone === "string" && phone.trim()) {
        const n = normalizeValidPhone(phone);
        if (n) phones.add(n);
      }
      if (typeof email === "string" && email.trim()) emails.add(email.trim().toLowerCase());
    };
    add(data.caregiver_phone, data.caregiver_email);
    if (Array.isArray(data.caregivers)) {
      for (const cg of data.caregivers as Array<Record<string, unknown>>) {
        if (cg && typeof cg === "object") add(cg.phone, cg.email);
      }
    }
    if (phones.size === 0 && emails.size === 0) return { phones: null, emails: null };
    return { phones, emails };
  } catch (err) {
    logger.warn({ err }, "Caregiver binding lookup failed; caps-only dispatch");
    return { phones: null, emails: null };
  }
}

interface ContactResult {
  name: string;
  status: "sent" | "failed" | "skipped";
  channels: string[];
  failures: string[];
}

interface DispatchContact {
  name: string;
  phone?: string; // normalized 233… when valid
  email?: string;
  invalid?: string;
}

/**
 * Send to every contact in parallel. Each channel is cap-reserved, then
 * email+SMS for a contact also run in parallel. Never throws.
 */
async function dispatchContacts(args: {
  userId: string;
  contacts: DispatchContact[];
  bound: BoundRecipients;
  subject: string;
  smsText: string;
  emailHtmlFor: (contact: DispatchContact) => string;
  emailFrom?: string;
}): Promise<ContactResult[]> {
  const settled = await Promise.allSettled(
    args.contacts.map(async (contact): Promise<ContactResult> => {
      const result: ContactResult = { name: contact.name, status: "failed", channels: [], failures: [] };
      if (contact.invalid) {
        result.failures.push(contact.invalid);
        return result;
      }
      const jobs: Array<Promise<void>> = [];
      if (contact.email) {
        const email = contact.email;
        jobs.push(
          (async () => {
            if (args.bound.emails && !args.bound.emails.has(email.toLowerCase())) {
              result.failures.push("recipient_not_a_stored_caregiver");
              return;
            }
            const cap = reserveMessage(args.userId, `email:${email.toLowerCase()}`);
            if (cap) {
              result.failures.push(cap);
              return;
            }
            const sent = await sendResendEmail({
              to: email,
              subject: args.subject,
              html: args.emailHtmlFor(contact),
              from: args.emailFrom,
            });
            if (sent.ok) result.channels.push("email");
            else result.failures.push(sent.error ?? "email_failed");
          })(),
        );
      }
      if (contact.phone) {
        const phone = contact.phone;
        jobs.push(
          (async () => {
            if (args.bound.phones && !args.bound.phones.has(phone)) {
              result.failures.push("recipient_not_a_stored_caregiver");
              return;
            }
            const cap = reserveMessage(args.userId, `sms:${phone}`);
            if (cap) {
              result.failures.push(cap);
              return;
            }
            const sent = await sendSms(phone, args.smsText);
            if (sent.ok) result.channels.push("sms");
            else result.failures.push(sent.error ?? "sms_failed");
          })(),
        );
      }
      await Promise.allSettled(jobs);
      result.status = result.channels.length > 0 ? "sent" : "failed";
      return result;
    }),
  );
  return settled.map((s, i) =>
    s.status === "fulfilled"
      ? s.value
      : { name: args.contacts[i].name, status: "failed" as const, channels: [], failures: ["dispatch_error"] },
  );
}

/**
 * POST /api/notify/caregiver — one caregiver, email and/or SMS in parallel.
 * JWT required; recipient bound to stored caregivers when verifiable.
 */
router.post(
  "/notify/caregiver",
  requireAuth("Server caregiver alerts need an account. Sign in, or message your caregiver from the app."),
  caregiverLimit,
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const caregiverName = boundedString(body.caregiverName, 120) ?? "Caregiver";
    const caregiverEmail = boundedString(body.caregiverEmail, 254) ?? undefined;
    const caregiverPhoneRaw = boundedString(body.caregiverPhone, 25) ?? undefined;
    const patientName = boundedString(body.patientName, 120) ?? "your patient";
    const message = boundedString(body.message, 1000);
    const levelRaw = boundedString(body.level, 20)?.toLowerCase();
    const level = levelRaw && LEVELS.has(levelRaw) ? levelRaw : "alert";

    if (!message) {
      return res.status(400).json({ ok: false, error: "invalid_payload", message: "message is required." });
    }
    if (!caregiverEmail && !caregiverPhoneRaw) {
      return res
        .status(400)
        .json({ ok: false, error: "invalid_payload", message: "Caregiver email or phone is required." });
    }
    if (caregiverEmail && !isValidEmail(caregiverEmail)) {
      return res.status(400).json({ ok: false, error: "invalid_payload", message: "Caregiver email is not valid." });
    }
    const caregiverPhone = caregiverPhoneRaw ? (normalizeValidPhone(caregiverPhoneRaw) ?? undefined) : undefined;
    if (caregiverPhoneRaw && !caregiverPhone) {
      return res.status(400).json({
        ok: false,
        error: "invalid_payload",
        message: "Caregiver phone is not valid. Use Ghana local 0XXXXXXXXX or international +233… format.",
      });
    }

    const subject = `[HEEDKEA] ${level.toUpperCase()} alert for ${patientName}`;
    const bound = await loadBoundRecipients(req);
    const [result] = await dispatchContacts({
      userId: req.authUserId!,
      contacts: [{ name: caregiverName, phone: caregiverPhone, email: caregiverEmail }],
      bound,
      subject,
      smsText: `[HEEDKEA] ${subject}: ${message}`,
      emailHtmlFor: () =>
        alertEmailHtml({ caregiverName, patientName, message, emergency: level === "critical" }),
    });

    if (result.channels.length === 0) {
      const notConfigured = result.failures.length > 0 && result.failures.every((f) => f.endsWith("not_configured"));
      const capped = result.failures.some((f) => f.endsWith("_cap"));
      const unbound = result.failures.includes("recipient_not_a_stored_caregiver");
      return res.status(notConfigured ? 503 : capped ? 429 : unbound ? 403 : 502).json({
        ok: false,
        error: notConfigured
          ? "not_configured"
          : capped
            ? "too_many_requests"
            : unbound
              ? "recipient_not_a_stored_caregiver"
              : "delivery_failed",
        message: notConfigured
          ? "Notification channels are not configured on the server (RESEND_API_KEY and/or ARKESEL_API_KEY + ARKESEL_SENDER_ID)."
          : capped
            ? "Alert message limit reached for this account or recipient. Please wait before sending more, or contact your caregiver directly."
            : unbound
              ? "That recipient is not one of your stored caregivers, so the server will not message them. Add them as a caregiver in the app first."
              : "Notification delivery failed.",
        failures: result.failures,
        results: [result],
      });
    }
    logger.info({ userId: req.authUserId, channels: result.channels, level }, "Caregiver notification sent");
    return res.json({
      ok: true,
      via: result.channels.join("+"),
      channels: result.channels,
      failures: result.failures,
      results: [result],
    });
  }),
);

/**
 * POST /api/notify/emergency — up to 10 contacts in parallel (extras are
 * reported skipped, never a whole-dispatch 400). JWT required.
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

    // Validate per contact; a bad contact fails alone, the rest still send.
    const parsed: DispatchContact[] = body.contacts.map((raw) => {
      if (!raw || typeof raw !== "object") return { name: "Emergency contact", invalid: "contact_not_an_object" };
      const c = raw as Record<string, unknown>;
      const name = boundedString(c.name, 120) ?? "Emergency contact";
      const phoneRaw = boundedString(c.phone, 25) ?? undefined;
      const email = boundedString(c.email, 254) ?? undefined;
      if (!phoneRaw && !email) return { name, invalid: "contact_needs_phone_or_email" };
      if (email && !isValidEmail(email)) return { name, invalid: "contact_email_invalid" };
      const phone = phoneRaw ? (normalizeValidPhone(phoneRaw) ?? undefined) : undefined;
      if (phoneRaw && !phone) return { name, invalid: "contact_phone_invalid_use_0XXXXXXXXX_or_+233" };
      return { name, phone, email };
    });

    // Dedupe identical recipients (same phone+email) so nobody is billed twice.
    const seen = new Set<string>();
    const deduped = parsed.filter((c) => {
      if (c.invalid) return true;
      const key = `${c.phone ?? ""}|${(c.email ?? "").toLowerCase()}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    const toDispatch = deduped.slice(0, MAX_CONTACTS);
    const skipped: ContactResult[] = deduped.slice(MAX_CONTACTS).map((c) => ({
      name: c.name,
      status: "skipped" as const,
      channels: [],
      failures: [`over_${MAX_CONTACTS}_contact_limit`],
    }));

    const incidentId = `inc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const now = new Date().toISOString();
    logger.warn(
      { incidentId, userId: req.authUserId, contactsCount: toDispatch.length, skipped: skipped.length },
      "Emergency SOS dispatch requested",
    );

    const bound = await loadBoundRecipients(req);
    const results = await dispatchContacts({
      userId: req.authUserId!,
      contacts: toDispatch,
      bound,
      subject: `CRITICAL EMERGENCY ALERT: ${patientName}`,
      smsText:
        `HEEDKEA EMERGENCY: ${patientName} — ${readingValue || "critical reading"}. ${message}` +
        (locationAddress ? ` Location: ${locationAddress}` : ""),
      emailHtmlFor: (contact) =>
        alertEmailHtml({
          caregiverName: contact.name,
          patientName,
          message,
          readingValue,
          locationAddress,
          emergency: true,
        }),
      emailFrom: process.env.RESEND_EMERGENCY_FROM_EMAIL || undefined,
    });

    const allResults = [...results, ...skipped];
    const notifiedCount = results.filter((r) => r.status === "sent").length;
    const channels = [...new Set(results.flatMap((r) => r.channels))];
    const failures = [...new Set(allResults.flatMap((r) => r.failures))];
    const dispatched = notifiedCount > 0;
    const partial = dispatched && allResults.some((r) => r.status !== "sent");
    return res.status(dispatched ? 200 : 503).json({
      ok: dispatched,
      partial,
      error: dispatched ? undefined : "delivery_failed",
      message: dispatched
        ? partial
          ? `Emergency alert sent to ${notifiedCount} of ${allResults.length} contacts. The others could not be reached by the server — call them or 112 directly.`
          : undefined
        : "No emergency contact could be reached by the server. Call them or your local emergency number (112 in Ghana) directly.",
      failures,
      results: allResults,
      incidentId,
      timestamp: now,
      contactsNotified: notifiedCount,
      contactsTotal: allResults.length,
      deliveryChannels: channels,
      serverDispatched: dispatched,
    });
  }),
);

export default router;
