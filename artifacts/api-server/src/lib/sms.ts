import { logger } from "./logger.js";
import { fetchWithTimeout } from "./security.js";

/**
 * SMS provider (Emmanuel's call, 12 Dec: alerts go by email + in-app push
 * for now; SMS is OPTIONAL Arkesel later — Ghana pricing, MoMo top-up.
 * No Twilio dependency anywhere.)
 *
 * Arkesel v2 send shape verified against Arkesel's public docs
 * (developers.arkesel.com + arkesel.com developer guides, Dec 2026):
 *   POST https://sms.arkesel.com/api/v2/sms/send
 *   header: api-key: <ARKESEL_API_KEY>
 *   body: { sender, message, recipients: ["233..."] }
 *   success: HTTP 200, { status: "success", data: [{ recipient, id }] }
 * Sender ID must be registered/approved in the Arkesel dashboard
 * (<= 11 characters). There are NO server OTP endpoints (deleted: zero app
 * callers, unauthenticated SMS-bomb surface) — phone sign-in codes are
 * Supabase Auth's, delivered by Supabase's own provider config.
 *
 * Without ARKESEL_API_KEY + ARKESEL_SENDER_ID sends return an honest
 * sms_not_configured error — never fake success. Email/push still work.
 */

export interface SmsResult {
  ok: boolean;
  provider?: "arkesel";
  id?: string;
  error?: string;
}

export function arkeselConfigured(): boolean {
  return Boolean(process.env.ARKESEL_API_KEY && process.env.ARKESEL_SENDER_ID);
}


export function smsConfigured(): boolean {
  return arkeselConfigured();
}

/** Arkesel expects international format; accept +233…, 233…, or local 0…. */
export function normalizePhone(to: string): string {
  const digits = to.replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) return digits.slice(1);
  if (digits.startsWith("00")) return digits.slice(2);
  if (digits.startsWith("0") && digits.length === 10) return `233${digits.slice(1)}`; // Ghana local
  return digits;
}

/**
 * Validate + normalize a recipient, or null. Ghana numbers must end up as
 * 233 + 9 digits (local 0XXXXXXXXX is converted); other international
 * numbers are 7–15 digits (E.164 bounds). Bare 9-digit numbers are rejected
 * as ambiguous rather than guessed.
 */
export function normalizeValidPhone(to: string): string | null {
  const n = normalizePhone(to.trim());
  if (!/^[1-9]\d{6,14}$/.test(n)) return null;
  if (n.startsWith("233") && n.length !== 12) return null;
  return n;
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
      6_000,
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

/**
 * Send one SMS via Arkesel when configured; honest sms_not_configured
 * otherwise (email + in-app push are the primary alert channels).
 */
export async function sendSms(to: string, body: string): Promise<SmsResult> {
  if (!arkeselConfigured()) return { ok: false, error: "sms_not_configured" };
  return sendViaArkesel(to, body);
}
