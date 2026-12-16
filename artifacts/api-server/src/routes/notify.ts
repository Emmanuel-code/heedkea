import { Router } from "express";
import { logger } from "../lib/logger.js";
import { normalizeValidPhone, sendSms } from "../lib/sms.js";
import { createAuthedSupabaseClient, createServiceSupabaseClient } from "../lib/supabase.js";
import { sendExpoPush } from "../lib/push.js";
import {
  asyncHandler,
  boundedString,
  escapeHtml,
  fetchWithTimeout,
  fieldTooLong,
  hasProEntitlement,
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
 *   case (provider timeouts) is well under the client timeout.
 * - Channels (12 Dec direction): in-app Expo push to ACCEPTED caregiver
 *   links + email (Resend) fallback; SMS is optional Arkesel only.
 *   Per-channel status (sent/failed/no_app/not_configured) is returned
 *   and recorded in alert_deliveries — never a blended fake "sent".
 * - Recipients are normalized (Ghana local 0… -> 233…) and BOUND,
 *   fail-closed (audit P0): a caller-supplied recipient is messaged only
 *   if they are a caregiver saved in user_profiles or an ACCEPTED
 *   caregiver link (pending invites have not consented to alerts). No
 *   stored caregivers, or the binding lookup failing, REFUSES
 *   caller-supplied recipients — never an arbitrary-recipient fallback.
 *   Accepted links merged server-side in dispatchContacts are bound by
 *   construction and still alert. The ONLY arbitrary-recipient path is
 *   /caregivers/invite (an invitation, capped, no health data).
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
  phones: Set<string>;
  emails: Set<string>;
  /** false = lookup failed/no profile: caller-supplied recipients refused. */
  verified: boolean;
}

async function loadBoundRecipients(req: { headers: { authorization?: string }; authUserId?: string }): Promise<BoundRecipients> {
  const fail: BoundRecipients = { phones: new Set(), emails: new Set(), verified: false };
  try {
    const token = (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
    const client = createAuthedSupabaseClient(token);
    const { data, error } = await client
      .from("user_profiles")
      .select("caregiver_phone, caregiver_email, caregivers")
      .maybeSingle();
    if (error || !data) return fail;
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
    // ACCEPTED links only: a pending invite has not consented to alerts.
    const { data: links, error: linksError } = await client
      .from("caregiver_links")
      .select("caregiver_email")
      .eq("patient_id", req.authUserId ?? "")
      .eq("status", "accepted");
    if (linksError) return fail;
    for (const l of links ?? []) {
      if (typeof l.caregiver_email === "string") emails.add(l.caregiver_email.toLowerCase());
    }
    return { phones, emails, verified: true };
  } catch (err) {
    logger.warn({ err }, "Caregiver binding lookup failed; refusing caller-supplied recipients (fail-closed)");
    return fail;
  }
}

type ChannelStatus = "sent" | "failed" | "no_app" | "not_configured" | "skipped";

interface ContactResult {
  name: string;
  status: "sent" | "failed" | "skipped";
  channels: string[];
  failures: string[];
  /** Honest per-channel outcome, e.g. { push: "no_app", email: "sent" }. */
  channelStatus: Partial<Record<"push" | "email" | "sms", ChannelStatus>>;
}

interface DispatchContact {
  name: string;
  phone?: string; // normalized 233… when valid
  email?: string;
  invalid?: string;
  /** Server-merged ACCEPTED link: bound by construction, skips the
   *  caller-supplied recipient binding check. Never set from request data. */
  trusted?: boolean;
}

/**
 * Send to every contact in parallel. Each channel is cap-reserved, then
 * email+SMS for a contact also run in parallel. Never throws.
 */
async function dispatchContacts(args: {
  userId: string;
  authToken?: string;
  contacts: DispatchContact[];
  bound: BoundRecipients;
  subject: string;
  smsText: string;
  pushTitle: string;
  pushBody: string;
  level: string;
  emailHtmlFor: (contact: DispatchContact) => string;
  emailFrom?: string;
}): Promise<ContactResult[]> {
  // Accepted in-app caregivers are recipients even if the patient never
  // duplicated them as a saved contact (invite -> accept must alert).
  try {
    const client = createServiceSupabaseClient() ??
      (args.authToken ? createAuthedSupabaseClient(args.authToken) : null);
    if (client) {
      const { data: links } = await client
        .from("caregiver_links")
        .select("caregiver_email, caregiver_name")
        .eq("patient_id", args.userId)
        .eq("status", "accepted");
      const have = new Set(args.contacts.map((c) => (c.email ?? "").toLowerCase()));
      for (const l of links ?? []) {
        const email = typeof l.caregiver_email === "string" ? l.caregiver_email.toLowerCase() : "";
        if (!email) continue;
        if (have.has(email)) {
          // Caller named an accepted caregiver: the server-verified link
          // binds that email even if the profile lookup failed. (Phone on
          // the same contact stays bound-checked separately — trusted
          // only waives the check for channels present here: email/push.
          // To keep that exact, only mark trusted when no phone is set.)
          for (const c of args.contacts) {
            if ((c.email ?? "").toLowerCase() === email && !c.phone) c.trusted = true;
          }
        } else {
          args.contacts.push({ name: l.caregiver_name || "Caregiver", email, trusted: true });
          have.add(email);
        }
      }
    }
  } catch (err) { logger.warn({ err }, "Accepted-link merge failed"); }
  // Cap AFTER merging so linked caregivers cannot push dispatch past the
  // per-alert contact limit; extras fail honestly, never silently.
  args.contacts = args.contacts.map((c, i) =>
    i >= MAX_CONTACTS && !c.invalid ? { ...c, invalid: `over_${MAX_CONTACTS}_contact_limit` } : c);
  const settled = await Promise.allSettled(
    args.contacts.map(async (contact): Promise<ContactResult> => {
      const result: ContactResult = { name: contact.name, status: "failed", channels: [], failures: [], channelStatus: {} };
      if (contact.invalid) {
        result.failures.push(contact.invalid);
        return result;
      }
      const jobs: Array<Promise<void>> = [];
      if (contact.email) {
        const email = contact.email;
        jobs.push(
          (async () => {
            if (!contact.trusted && !args.bound.emails.has(email.toLowerCase())) {
              result.channelStatus.email = "skipped";
              result.failures.push(
                args.bound.verified ? "recipient_not_a_stored_caregiver" : "recipient_binding_unavailable",
              );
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
            if (sent.ok) {
              result.channels.push("email");
              result.channelStatus.email = "sent";
            } else {
              result.channelStatus.email =
                sent.error === "email_not_configured" ? "not_configured" : "failed";
              result.failures.push(sent.error ?? "email_failed");
            }
          })(),
        );
      }
      if (contact.phone) {
        const phone = contact.phone;
        jobs.push(
          (async () => {
            if (!contact.trusted && !args.bound.phones.has(phone)) {
              result.channelStatus.sms = "skipped";
              result.failures.push(
                args.bound.verified ? "recipient_not_a_stored_caregiver" : "recipient_binding_unavailable",
              );
              return;
            }
            const cap = reserveMessage(args.userId, `sms:${phone}`);
            if (cap) {
              result.failures.push(cap);
              return;
            }
            const sent = await sendSms(phone, args.smsText);
            if (sent.ok) {
              result.channels.push("sms");
              result.channelStatus.sms = "sent";
            } else {
              result.channelStatus.sms =
                sent.error === "sms_not_configured" ? "not_configured" : "failed";
              result.failures.push(sent.error ?? "sms_failed");
            }
          })(),
        );
      }
      if (contact.email) {
        const email = contact.email.toLowerCase();
        jobs.push(
          (async () => {
            // Push needs the service-role client to read the caregiver's
            // tokens (RLS keeps tokens private to their owner). Without
            // it, say so — email remains the working channel.
            const service = createServiceSupabaseClient();
            if (!service) {
              result.channelStatus.push = "not_configured";
              result.failures.push("push_not_configured");
              return;
            }
            try {
              const { data: link } = await service
                .from("caregiver_links")
                .select("id, caregiver_user_id")
                .eq("patient_id", args.userId)
                .eq("caregiver_email", email)
                .eq("status", "accepted")
                .maybeSingle();
              if (!link?.caregiver_user_id) {
                result.channelStatus.push = "no_app";
                result.failures.push("push_no_app");
                return;
              }
              const { data: tokenRows } = await service
                .from("push_tokens")
                .select("token")
                .eq("user_id", link.caregiver_user_id);
              const tokens = (tokenRows ?? []).map((r) => r.token).filter(Boolean);
              if (tokens.length === 0) {
                result.channelStatus.push = "no_app";
                result.failures.push("push_no_app");
                return;
              }
              const cap = reserveMessage(args.userId, `push:${email}`);
              if (cap) {
                result.channelStatus.push = "skipped";
                result.failures.push(cap);
                return;
              }
              const sent = await sendExpoPush({
                tokens,
                title: args.pushTitle,
                body: args.pushBody,
                data: { type: "caregiver_alert", level: args.level },
              });
              if (sent.deadTokens.length > 0) {
                await service.from("push_tokens").delete().in("token", sent.deadTokens)
                  .then(() => {}, () => {});
              }
              if (sent.ok) {
                result.channels.push("push");
                result.channelStatus.push = "sent";
              } else {
                result.channelStatus.push = "failed";
                result.failures.push(sent.error ?? "push_failed");
              }
            } catch (err) {
              logger.warn({ err }, "Caregiver push lookup/send failed");
              result.channelStatus.push = "failed";
              result.failures.push("push_failed");
            }
          })(),
        );
      }
      await Promise.allSettled(jobs);
      result.status = result.channels.length > 0 ? "sent" : "failed";
      return result;
    }),
  );
  const results = settled.map((s, i) =>
    s.status === "fulfilled"
      ? s.value
      : { name: args.contacts[i].name, status: "failed" as const, channels: [], failures: ["dispatch_error"], channelStatus: {} },
  );
  // Alert history: one row per attempted channel, honest status.
  // Best-effort — history must never break the alert itself.
  try {
    const rows = results.flatMap((r, i) =>
      (Object.entries(r.channelStatus) as Array<[string, ChannelStatus]>).map(([channel, status]) => ({
        patient_id: args.userId,
        caregiver_email: (args.contacts[i].email ?? "").toLowerCase(),
        caregiver_name: r.name,
        channel,
        status,
        detail: r.failures.join(",").slice(0, 300),
        level: args.level,
      })),
    );
    if (rows.length > 0) {
      const client =
        createServiceSupabaseClient() ??
        (args.authToken ? createAuthedSupabaseClient(args.authToken) : null);
      if (client) {
        const { error } = await client.from("alert_deliveries").insert(rows);
        if (error) logger.warn({ err: error.message }, "alert_deliveries insert failed (schema re-run needed?)");
      }
    }
  } catch (err) {
    logger.warn({ err }, "alert_deliveries recording failed");
  }
  return results;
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
    if (
      fieldTooLong(body.caregiverName, 120) || fieldTooLong(body.caregiverEmail, 254) ||
      fieldTooLong(body.caregiverPhone, 25) || fieldTooLong(body.patientName, 120) ||
      fieldTooLong(body.message, 1000) || fieldTooLong(body.level, 20)
    ) {
      return res.status(400).json({ ok: false, error: "invalid_payload", message: "A field is too long (names up to 120 characters, message up to 1000)." });
    }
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
      authToken: (req.headers.authorization ?? "").replace(/^Bearer\s+/i, ""),
      contacts: [{ name: caregiverName, phone: caregiverPhone, email: caregiverEmail }],
      bound,
      subject,
      smsText: `[HEEDKEA] ${subject}: ${message}`,
      pushTitle: level === "critical" ? "🚨 HEEDKEA critical alert" : "HEEDKEA health alert",
      pushBody: `${patientName}: ${message}`,
      level,
      emailHtmlFor: () =>
        alertEmailHtml({ caregiverName, patientName, message, emergency: level === "critical" }),
    });

    if (result.channels.length === 0) {
      const notConfigured = result.failures.length > 0 && result.failures.every((f) => f.endsWith("not_configured"));
      const capped = result.failures.some((f) => f.endsWith("_cap"));
      const unbound = result.failures.includes("recipient_not_a_stored_caregiver") || result.failures.includes("recipient_binding_unavailable");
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
          ? "Notification channels are not configured on the server (RESEND_API_KEY for email, SUPABASE_SERVICE_ROLE_KEY for in-app push; SMS is optional Arkesel)."
          : capped
            ? "Alert message limit reached for this account or recipient. Please wait before sending more, or contact your caregiver directly."
            : unbound
              ? "That recipient is not one of your stored or accepted caregivers, so the server will not message them. Add them as a caregiver in the app first (and make sure your caregivers have synced)."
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
    if (
      fieldTooLong(body.patientName, 120) || fieldTooLong(body.message, 1000) ||
      fieldTooLong(body.readingValue, 200) || fieldTooLong(body.locationAddress, 300) ||
      (Array.isArray(body.contacts) && body.contacts.length > 50)
    ) {
      return res.status(400).json({ ok: false, error: "invalid_payload", message: "A field is too long (name up to 120 characters, message up to 1000, at most 50 contacts listed)." });
    }
    const patientName = boundedString(body.patientName, 120) ?? "Patient";
    const message = boundedString(body.message, 1000) ?? "Immediate attention required.";
    const readingValue = boundedString(body.readingValue, 200) ?? undefined;
    const locationAddress = boundedString(body.locationAddress, 300) ?? undefined;

    // Contacts may be empty when the patient's only caregivers are
    // accepted in-app links — dispatchContacts merges those server-side.
    if (body.contacts !== undefined && !Array.isArray(body.contacts)) {
      return res
        .status(400)
        .json({ ok: false, error: "invalid_payload", message: "contacts must be a list." });
    }
    if (!Array.isArray(body.contacts)) body.contacts = [];

    // Validate per contact; a bad contact fails alone, the rest still send.
    const parsed: DispatchContact[] = (body.contacts as unknown[]).map((raw) => {
      if (!raw || typeof raw !== "object") return { name: "Emergency contact", invalid: "contact_not_an_object" };
      const c = raw as Record<string, unknown>;
      if (fieldTooLong(c.name, 120) || fieldTooLong(c.phone, 25) || fieldTooLong(c.email, 254))
        return { name: "Emergency contact", invalid: "contact_field_too_long" };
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
      channelStatus: {},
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
      authToken: (req.headers.authorization ?? "").replace(/^Bearer\s+/i, ""),
      contacts: toDispatch,
      bound,
      subject: `CRITICAL EMERGENCY ALERT: ${patientName}`,
      pushTitle: "🚨 HEEDKEA EMERGENCY",
      pushBody: `${patientName} needs immediate attention. ${readingValue || message}`,
      level: "critical",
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


/**
 * POST /api/caregivers/invite — invite a caregiver by email.
 * Creates/refreshes a pending caregiver_links row (RLS: patient-owned)
 * and emails them (Resend) how to accept in the app: install HEEDKEA,
 * sign in with THIS email, Circle of Care → accept. Email failure is
 * reported honestly; the pending invite still exists in-app.
 */
router.post(
  "/caregivers/invite",
  requireAuth("Inviting a caregiver needs an account. Sign in first."),
  caregiverLimit,
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (fieldTooLong(body.email, 254) || fieldTooLong(body.name, 120) || fieldTooLong(body.patientName, 120)) {
      return res.status(400).json({ ok: false, error: "invalid_payload", message: "A field is too long (names up to 120 characters)." });
    }
    const emailRaw = boundedString(body.email, 254) ?? "";
    const email = emailRaw.trim().toLowerCase();
    const caregiverName = boundedString(body.name, 120) ?? "";
    const patientName = boundedString(body.patientName, 120) ?? "A HEEDKEA user";
    if (!isValidEmail(email)) {
      return res.status(400).json({ ok: false, error: "invalid_payload", message: "Enter a valid caregiver email address." });
    }
    const token = (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
    let client;
    try {
      client = createAuthedSupabaseClient(token);
    } catch {
      return res.status(503).json({ ok: false, error: "not_configured", message: "Server is not configured for caregiver invites yet." });
    }
    // Self-invite is meaningless and would double-alert the patient.
    const { data: me } = await client.auth.getUser().catch(() => ({ data: { user: null } }));
    if (me.user?.email && me.user.email.toLowerCase() === email) {
      return res.status(400).json({ ok: false, error: "self_invite", message: "That is your own email. Invite your caregiver's email instead." });
    }
    const { data: existing, error: lookupError } = await client
      .from("caregiver_links")
      .select("id, status")
      .eq("patient_id", req.authUserId!)
      .eq("caregiver_email", email)
      .in("status", ["pending", "accepted"])
      .maybeSingle();
    if (lookupError) {
      return res.status(503).json({
        ok: false, error: "schema_missing",
        message: "Caregiver invites are not set up on the database yet (re-run supabase_schema.sql).",
      });
    }
    if (existing?.status === "accepted") {
      return res.json({ ok: true, status: "accepted", emailSent: false, message: "This caregiver already accepted and receives in-app alerts." });
    }
    // Free plan = 1 caregiver total (saved contacts + invites). PRO lifts
    // it; entitlement is server-verified (RevenueCat / trigger-pinned
    // is_pro — never a client-asserted field).
    if (!existing) {
      const { data: prof } = await client
        .from("user_profiles")
        .select("caregiver_phone, caregiver_email, caregivers")
        .maybeSingle();
      if (!(await hasProEntitlement(req))) {
        const identities = new Set<string>();
        const addId = (phone: unknown, email: unknown) => {
          const e = typeof email === "string" ? email.trim().toLowerCase() : "";
          const ph = typeof phone === "string" ? phone.replace(/\D/g, "") : "";
          if (e) identities.add(e); else if (ph) identities.add(ph);
        };
        addId(prof?.caregiver_phone, prof?.caregiver_email);
        if (Array.isArray(prof?.caregivers)) {
          for (const cg of prof.caregivers as Array<Record<string, unknown>>) {
            if (cg && typeof cg === "object") addId(cg.phone, cg.email);
          }
        }
        const { data: links } = await client
          .from("caregiver_links")
          .select("caregiver_email")
          .eq("patient_id", req.authUserId!)
          .in("status", ["pending", "accepted"]);
        for (const l of links ?? []) {
          if (typeof l.caregiver_email === "string") identities.add(l.caregiver_email.toLowerCase());
        }
        if (!identities.has(email) && identities.size >= 1) {
          return res.status(403).json({
            ok: false, error: "pro_required",
            message: "The free plan includes 1 caregiver. Upgrade to HEEDKEA PRO for unlimited caregivers, or remove your current caregiver first.",
          });
        }
      }
    }
    let linkId = existing?.id as string | undefined;
    if (!linkId) {
      const { data: inserted, error: insertError } = await client
        .from("caregiver_links")
        .insert({
          patient_id: req.authUserId!,
          patient_name: patientName,
          caregiver_email: email,
          caregiver_name: caregiverName,
          status: "pending",
        })
        .select("id")
        .single();
      if (insertError || !inserted) {
        return res.status(502).json({ ok: false, error: "invite_failed", message: "The invite could not be created. Please try again." });
      }
      linkId = inserted.id;
    } else {
      await client.from("caregiver_links")
        .update({ caregiver_name: caregiverName, patient_name: patientName })
        .eq("id", linkId).then(() => {}, () => {});
    }
    const cap = reserveMessage(req.authUserId!, `email:${email}`);
    let emailSent = false;
    let emailError: string | undefined;
    if (cap) {
      emailError = cap;
    } else {
      const sent = await sendResendEmail({
        to: email,
        subject: `${patientName} invited you as their HEEDKEA caregiver`,
        html: `
          <div style="font-family: sans-serif; max-width: 600px; margin: auto; padding: 24px;">
            <h2>${escapeHtml(patientName)} invited you as their caregiver on HEEDKEA</h2>
            <p>Hi ${escapeHtml(caregiverName || "there")},</p>
            <p>If you accept, HEEDKEA will alert you in the app (and by email) when
            ${escapeHtml(patientName)} logs a critical glucose or blood-pressure reading, or presses SOS.
            Alerts can include the reading and, during SOS, their location.</p>
            <p><strong>To accept:</strong></p>
            <ol>
              <li>Install HEEDKEA on your phone.</li>
              <li>Sign in with this exact email address: <strong>${escapeHtml(email)}</strong></li>
              <li>Open <strong>Circle of Care</strong> and tap <strong>Accept</strong> on the invite.</li>
            </ol>
            <p>Only accept if you know ${escapeHtml(patientName)} and agree to receive these alerts.
            You can decline in the app, and ${escapeHtml(patientName)} can remove you at any time.</p>
            <p style="color:#6B7280;font-size:12px;">Sent by HEEDKEA. Do not reply to this email.</p>
          </div>`,
      });
      emailSent = sent.ok;
      if (!sent.ok) emailError = sent.error ?? "email_failed";
    }
    return res.json({
      ok: true,
      status: "pending",
      linkId,
      emailSent,
      ...(emailError ? { emailError } : {}),
      message: emailSent
        ? `Invite sent to ${email}. They accept in the app after signing in with that email.`
        : `Invite created for ${email}, but the invite email could not be sent (${emailError}). Tell them to install HEEDKEA, sign in with that email, and accept in Circle of Care.`,
    });
  }),
);

export default router;
