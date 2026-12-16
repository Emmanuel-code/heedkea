/**
 * Pure caregiver-alert status helpers (unit-tested, no RN/Supabase imports).
 * Honest wording: "sent" = channel accepted it, never proof it was seen.
 */

export type CaregiverLinkStatus = "pending" | "accepted" | "declined" | "revoked";
export type DeliveryChannel = "push" | "email" | "sms";
export type DeliveryStatus = "sent" | "failed" | "no_app" | "not_configured" | "skipped";

/** Plain-language per-channel outcome. Pure — unit-tested. */
export function deliveryStatusLabel(channel: DeliveryChannel, status: DeliveryStatus): string {
  const name = channel === "push" ? "In-app push" : channel === "email" ? "Email" : "SMS";
  switch (status) {
    case "sent": return `${name}: sent`;
    case "no_app": return `${name}: no app yet (invite not accepted)`;
    case "not_configured": return `${name}: not set up on server`;
    case "skipped": return `${name}: skipped`;
    default: return `${name}: failed`;
  }
}

export function linkStatusLabel(status: CaregiverLinkStatus): string {
  switch (status) {
    case "accepted": return "In-app alerts on";
    case "pending": return "Invite pending";
    case "declined": return "Declined";
    case "revoked": return "Removed";
  }
}

/** Summarize server channelStatus for the SOS/critical result message. */
export function summarizeChannelStatus(
  results: Array<{ channelStatus?: Partial<Record<DeliveryChannel, DeliveryStatus>> }> | undefined,
): string {
  if (!results?.length) return "";
  const counts = new Map<string, number>();
  for (const r of results) {
    for (const [channel, status] of Object.entries(r.channelStatus ?? {})) {
      if (status === "sent") counts.set(channel, (counts.get(channel) ?? 0) + 1);
    }
  }
  const parts: string[] = [];
  if (counts.get("push")) parts.push(`in-app push to ${counts.get("push")}`);
  if (counts.get("email")) parts.push(`email to ${counts.get("email")}`);
  if (counts.get("sms")) parts.push(`SMS to ${counts.get("sms")}`);
  return parts.length ? ` (${parts.join(", ")})` : "";
}


/**
 * Partial-delivery wording. A dispatch confirmed for only some contacts (or
 * with failed/not-configured channels) must never read as full success:
 * returns a plain note naming how many were NOT confirmed, or "" when every
 * attempted contact was confirmed with no failed channel.
 */
export function summarizePartialDelivery(
  results: Array<{ channelStatus?: Partial<Record<DeliveryChannel, DeliveryStatus>> }> | undefined,
  confirmed: number,
  attempted: number,
): string {
  const failedChannels: string[] = [];
  for (const r of results ?? []) {
    for (const [channel, status] of Object.entries(r.channelStatus ?? {})) {
      if (status === "failed" || status === "not_configured" || status === "no_app") {
        failedChannels.push(deliveryStatusLabel(channel as DeliveryChannel, status as DeliveryStatus));
      }
    }
  }
  const unconfirmed = Math.max(0, attempted - confirmed);
  if (unconfirmed === 0 && failedChannels.length === 0) return "";
  const parts: string[] = [];
  if (unconfirmed > 0) {
    parts.push(
      `only ${confirmed} of ${attempted} caregiver${attempted === 1 ? "" : "s"} confirmed — ${unconfirmed} ${unconfirmed === 1 ? "was" : "were"} NOT confirmed reached, contact ${unconfirmed === 1 ? "them" : "them"} yourself`,
    );
  }
  if (failedChannels.length) parts.push(`some channels did not deliver (${failedChannels.join(", ")})`);
  return ` Partial delivery: ${parts.join("; ")}.`;
}
