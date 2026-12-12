import { logger } from "./logger.js";
import { fetchWithTimeout } from "./security.js";

/**
 * Expo push delivery for accepted caregiver links (Emmanuel's direction,
 * 12 Dec: in-app push + email fallback; SMS optional Arkesel later; no
 * Twilio dependency).
 *
 * Sending uses Expo's push service: POST https://exp.host/--/api/v2/push/send
 * No Expo access token is required for basic sends; set EXPO_ACCESS_TOKEN
 * (from expo.dev → account → access tokens) to enable Expo's enhanced
 * push security, then the same token must be present or sends are refused
 * by Expo — reported honestly as push_http_401/403, never fake success.
 *
 * A ticket "ok" means Expo accepted the message for APNs/FCM. It is NOT
 * proof the caregiver saw it — copy everywhere says "sent", never "read".
 * DeviceNotRegistered tickets return the dead token so the caller can
 * prune it from push_tokens.
 */

export interface PushResult {
  ok: boolean;
  /** Tokens Expo says are dead (app uninstalled / token rotated). */
  deadTokens: string[];
  error?: string;
}

export function isExpoPushToken(token: unknown): token is string {
  return (
    typeof token === "string" &&
    (token.startsWith("ExponentPushToken[") || token.startsWith("ExpoPushToken["))
  );
}

/** Parse Expo ticket array into ok/deadTokens. Pure — unit-tested. */
export function parseExpoTickets(
  tickets: unknown,
  tokens: string[],
): { anyOk: boolean; deadTokens: string[]; firstError?: string } {
  const deadTokens: string[] = [];
  let anyOk = false;
  let firstError: string | undefined;
  if (!Array.isArray(tickets)) return { anyOk: false, deadTokens, firstError: "push_bad_response" };
  tickets.forEach((ticket, i) => {
    const t = ticket as { status?: string; details?: { error?: string }; message?: string };
    if (t?.status === "ok") {
      anyOk = true;
      return;
    }
    const err = t?.details?.error ?? "push_ticket_error";
    if (err === "DeviceNotRegistered" && tokens[i]) deadTokens.push(tokens[i]);
    if (!firstError) firstError = err;
  });
  return { anyOk, deadTokens, firstError };
}

export async function sendExpoPush(args: {
  tokens: string[];
  title: string;
  body: string;
  data?: Record<string, string>;
}): Promise<PushResult> {
  const tokens = args.tokens.filter(isExpoPushToken);
  if (tokens.length === 0) return { ok: false, deadTokens: [], error: "no_valid_push_token" };
  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json",
    };
    if (process.env.EXPO_ACCESS_TOKEN) {
      headers.Authorization = `Bearer ${process.env.EXPO_ACCESS_TOKEN}`;
    }
    const resp = await fetchWithTimeout(
      "https://exp.host/--/api/v2/push/send",
      {
        method: "POST",
        headers,
        body: JSON.stringify(
          tokens.map((to) => ({
            to,
            title: args.title.slice(0, 120),
            body: args.body.slice(0, 500),
            sound: "default",
            priority: "high",
            channelId: "alerts",
            data: args.data ?? {},
          })),
        ),
      },
      8_000,
    );
    const data: unknown = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      logger.warn({ status: resp.status }, "Expo push rejected");
      return { ok: false, deadTokens: [], error: `push_http_${resp.status}` };
    }
    const tickets = (data as { data?: unknown })?.data;
    const parsed = parseExpoTickets(tickets, tokens);
    return {
      ok: parsed.anyOk,
      deadTokens: parsed.deadTokens,
      error: parsed.anyOk ? undefined : (parsed.firstError ?? "push_failed"),
    };
  } catch (err) {
    logger.warn({ err }, "Expo push request failed");
    return { ok: false, deadTokens: [], error: "push_network_error" };
  }
}
