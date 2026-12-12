import { supabase } from "./supabase";
import { normalizeEmail, validateEmail } from "./emailAuth";
import type {
  CaregiverLinkStatus, DeliveryChannel, DeliveryStatus,
} from "./caregiverAlertStatus";
export {
  deliveryStatusLabel, linkStatusLabel, summarizeChannelStatus,
} from "./caregiverAlertStatus";
export type { CaregiverLinkStatus, DeliveryChannel, DeliveryStatus };

/**
 * Caregiver email invites + in-app alert links (12 Dec direction:
 * email + in-app push, SMS optional Arkesel later, no Twilio).
 *
 * Flow: patient invites by email (server creates pending caregiver_links
 * row + Resend invite email) -> caregiver signs in with that email ->
 * pending invite appears in Circle of Care -> accept links their account
 * -> critical/SOS alerts push to their app, email stays the fallback.
 * Alerting is free on every plan; PRO only lifts the caregiver count.
 */


export interface CaregiverLink {
  id: string;
  patient_id: string;
  patient_name: string;
  caregiver_email: string;
  caregiver_name: string;
  caregiver_user_id: string | null;
  status: CaregiverLinkStatus;
  created_at: string;
}


export interface AlertDelivery {
  id: string;
  caregiver_email: string;
  caregiver_name: string;
  channel: DeliveryChannel;
  status: DeliveryStatus;
  detail: string;
  level: string;
  created_at: string;
}

const LINK_COLUMNS =
  "id, patient_id, patient_name, caregiver_email, caregiver_name, caregiver_user_id, status, created_at";

export async function fetchMyCaregiverLinks(patientId: string): Promise<CaregiverLink[]> {
  const { data, error } = await supabase
    .from("caregiver_links")
    .select(LINK_COLUMNS)
    .eq("patient_id", patientId)
    .in("status", ["pending", "accepted"])
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as CaregiverLink[];
}

/** Accepted links where I am the caregiver (people I care for). */
export async function fetchAcceptedLinksForMe(): Promise<CaregiverLink[]> {
  const { data: sessionData } = await supabase.auth.getSession();
  const myId = sessionData.session?.user?.id;
  if (!myId) return [];
  const { data, error } = await supabase
    .from("caregiver_links")
    .select(LINK_COLUMNS)
    .eq("caregiver_user_id", myId)
    .eq("status", "accepted")
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as CaregiverLink[];
}

/** Pending invites addressed to the signed-in user's email. */
export async function fetchPendingInvitesForMe(): Promise<CaregiverLink[]> {
  const { data, error } = await supabase
    .from("caregiver_links")
    .select(LINK_COLUMNS)
    .eq("status", "pending")
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  // RLS already scopes rows to patient-or-invited-email; drop own invites.
  const { data: sessionData } = await supabase.auth.getSession();
  const myId = sessionData.session?.user?.id;
  return ((data ?? []) as CaregiverLink[]).filter((l) => l.patient_id !== myId);
}

export async function respondToInvite(
  linkId: string,
  accept: boolean,
): Promise<{ ok: boolean; message: string }> {
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user?.id;
  if (!userId) return { ok: false, message: "Sign in with the invited email first." };
  const { data: updated, error } = await supabase
    .from("caregiver_links")
    .update({
      status: accept ? "accepted" : "declined",
      caregiver_user_id: userId,
      responded_at: new Date().toISOString(),
    })
    .eq("id", linkId)
    .eq("status", "pending")
    .select("id");
  if (!error && (!updated || updated.length === 0)) {
    return { ok: false, message: "This invite is no longer open — it may have been removed. Ask them to invite you again." };
  }
  if (error) {
    return { ok: false, message: "Could not save your answer. Check your connection and try again." };
  }
  return {
    ok: true,
    message: accept
      ? "You're linked. Critical and SOS alerts will now reach you in the app and by email."
      : "Invite declined. You will not receive their alerts.",
  };
}

export async function revokeCaregiverLink(linkId: string): Promise<{ ok: boolean; message: string }> {
  const { data: updated, error } = await supabase
    .from("caregiver_links")
    .update({ status: "revoked", responded_at: new Date().toISOString() })
    .eq("id", linkId)
    .select("id");
  if (error || !updated || updated.length === 0) return { ok: false, message: "Could not remove that caregiver link. Try again." };
  return { ok: true, message: "Caregiver link removed. They will no longer get in-app alerts." };
}

export interface InviteResult {
  ok: boolean;
  status?: string;
  emailSent?: boolean;
  message: string;
}

/** Invite via the api-server (creates the link + sends the invite email). */
export async function inviteCaregiverByEmail(args: {
  email: string;
  name: string;
  patientName: string;
}): Promise<InviteResult> {
  const email = normalizeEmail(args.email);
  const emailError = validateEmail(email);
  if (emailError) return { ok: false, message: emailError };
  const apiUrl = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, "");
  const { data: sessionData } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
  const token = sessionData.session?.access_token;
  if (!token) {
    return { ok: false, message: "Inviting a caregiver needs a HEEDKEA account. Sign in first." };
  }
  if (!apiUrl) {
    return { ok: false, message: "The alert server isn't configured in this build, so invites can't be sent yet." };
  }
  try {
    const resp = await fetch(`${apiUrl}/api/caregivers/invite`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ email, name: args.name.trim(), patientName: args.patientName }),
    });
    const payload = await resp.json().catch(() => null);
    if (!resp.ok || !payload?.ok) {
      return { ok: false, message: payload?.message || "The invite could not be sent. Please try again." };
    }
    return {
      ok: true,
      status: payload.status,
      emailSent: Boolean(payload.emailSent),
      message: payload.message || `Invite sent to ${email}.`,
    };
  } catch {
    return { ok: false, message: "No connection. The invite was not sent — check your internet and try again." };
  }
}

export async function fetchAlertDeliveries(patientId: string, limit = 20): Promise<AlertDelivery[]> {
  const { data, error } = await supabase
    .from("alert_deliveries")
    .select("id, caregiver_email, caregiver_name, channel, status, detail, level, created_at")
    .eq("patient_id", patientId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return (data ?? []) as AlertDelivery[];
}

/** Upsert this device's Expo push token for the signed-in user. */
export async function savePushToken(userId: string, token: string, platform: string): Promise<boolean> {
  const { error } = await supabase.from("push_tokens").upsert(
    { token, user_id: userId, platform, updated_at: new Date().toISOString() },
    { onConflict: "token" },
  );
  return !error;
}

export async function deletePushToken(token: string): Promise<void> {
  await supabase.from("push_tokens").delete().eq("token", token).then(() => {}, () => {});
}
