import { supabase } from "./supabase";
import type { HelperPermission, DoctorSummary } from "./smartConnect";

async function call(path: string, body: unknown) {
  const apiUrl = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, "");
  const { data } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
  const token = data.session?.access_token;
  if (!token) return { ok: false, message: "Sign in first. My Helper needs your account so your helper can be linked safely." };
  if (!apiUrl) return { ok: false, message: "The server is not set up in this build yet." };
  try {
    const resp = await fetch(`${apiUrl}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    const payload = await resp.json().catch(() => null);
    if (!resp.ok || !payload?.ok) {
      return { ok: false, message: payload?.message || "It did not work. Check your internet and try again." };
    }
    return payload;
  } catch {
    return { ok: false, message: "No internet. Nothing was sent. Try again when you have internet." };
  }
}

export function createHelperInvite(permission: HelperPermission, patientName: string) {
  return call("/api/smart/helper-invite", { permission, patientName });
}

export function acceptHelperCode(code: string) {
  return call("/api/smart/helper-accept", { code });
}

export function createDoctorShare(summary: DoctorSummary) {
  return call("/api/smart/doctor-share", { summary });
}

export function revokeDoctorShare(shareId: string) {
  return call("/api/smart/doctor-share/revoke", { shareId });
}
