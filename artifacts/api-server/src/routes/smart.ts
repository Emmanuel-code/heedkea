import { Router } from "express";
import { createHash, randomBytes, randomInt } from "node:crypto";
import { asyncHandler, escapeHtml, rateLimit, requireAuth } from "../lib/security.js";
import { createServiceSupabaseClient } from "../lib/supabase.js";
import { logger } from "../lib/logger.js";

/**
 * Smart Connect: My Helper invites + Doctor share.
 * - Helper invite: patient picks a permission, gets a 6-digit code
 *   (stored only as a hash, 7-day expiry, single use). Helper accepts
 *   signed-in; a caregiver_links row is created accepted with the
 *   chosen permission. Patient revokes any time (existing flow).
 * - Doctor share: view-only summary behind a long random token
 *   (hash stored), 7-day expiry, no doctor account, revocable.
 * - /helper?code= landing: tries the app deep link, else sends the
 *   helper to the Play Store with the code in the install referrer so
 *   first open can auto-connect (manual code entry is the fallback).
 *   NOTE: until HEEDKEA is live on Play, that store link will not
 *   resolve to the app — the manual code still works in any build.
 */
const router = Router();
const PERMISSIONS = ["danger_only", "see_readings", "help_medicines"];
const PLAY_URL = "https://play.google.com/store/apps/details?id=com.heedkea.app";
const hash = (v: string) => createHash("sha256").update(v, "utf8").digest("hex");
const baseUrl = (req: any) => `${req.protocol}://${req.get("host")}`;

router.post(
  "/smart/helper-invite",
  requireAuth("Sign in first. My Helper needs your account."),
  rateLimit({ windowMs: 60 * 60 * 1000, maxAuthed: 20 }),
  asyncHandler(async (req, res) => {
    const service = createServiceSupabaseClient();
    if (!service) return res.status(503).json({ ok: false, message: "Server not set up yet." });
    const permission = PERMISSIONS.includes(req.body?.permission) ? req.body.permission : "danger_only";
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    const { error } = await service.from("helper_invites").insert({
      patient_id: req.authUserId!,
      patient_name: String(req.body?.patientName ?? "").slice(0, 80),
      code_hash: hash(code),
      permission,
      expires_at: new Date(Date.now() + 7 * 86400000).toISOString(),
    });
    if (error) {
      logger.warn({ err: error.message }, "helper invite failed");
      return res.status(503).json({ ok: false, message: "Could not make the code. The database update may not be applied yet." });
    }
    return res.json({ ok: true, code, link: `${baseUrl(req)}/api/smart/helper?code=${code}` });
  })
);

router.post(
  "/smart/helper-accept",
  requireAuth("Sign in first, then type the code."),
  rateLimit({ windowMs: 60 * 60 * 1000, maxAuthed: 10, message: "Too many tries. Wait a while." }),
  asyncHandler(async (req, res) => {
    const service = createServiceSupabaseClient();
    if (!service) return res.status(503).json({ ok: false, message: "Server not set up yet." });
    const code = String(req.body?.code ?? "").trim();
    if (!/^\d{6}$/.test(code)) return res.status(400).json({ ok: false, message: "Type the 6 numbers." });
    const { data: invite } = await service
      .from("helper_invites")
      .select("id, patient_id, patient_name, permission, expires_at, used_at")
      .eq("code_hash", hash(code))
      .maybeSingle();
    if (!invite || invite.used_at || new Date(invite.expires_at).getTime() < Date.now()) {
      return res.status(404).json({ ok: false, message: "That code is not working. Ask for a new code." });
    }
    if (invite.patient_id === req.authUserId) {
      return res.status(400).json({ ok: false, message: "This is your own code. Give it to your helper." });
    }
    const { data: me } = await service.auth.admin.getUserById(req.authUserId!);
    const email = (me?.user?.email ?? "").toLowerCase();
    const { error } = await service.from("caregiver_links").insert({
      patient_id: invite.patient_id,
      patient_name: invite.patient_name,
      caregiver_email: email || `helper-${req.authUserId}@heedkea.local`,
      caregiver_user_id: req.authUserId!,
      status: "accepted",
      permission: invite.permission,
      responded_at: new Date().toISOString(),
    });
    if (error) {
      logger.warn({ err: error.message }, "helper accept failed");
      return res.status(503).json({ ok: false, message: "Could not connect. You may already be their helper." });
    }
    await service.from("helper_invites").update({ used_at: new Date().toISOString() }).eq("id", invite.id);
    return res.json({
      ok: true,
      permission: invite.permission,
      message: `You are now helping ${invite.patient_name || "your person"}. Danger alerts will reach you here and by email.`,
    });
  })
);

router.post(
  "/smart/doctor-share",
  requireAuth("Sign in first to share with your doctor."),
  rateLimit({ windowMs: 60 * 60 * 1000, maxAuthed: 20 }),
  asyncHandler(async (req, res) => {
    const service = createServiceSupabaseClient();
    if (!service) return res.status(503).json({ ok: false, message: "Server not set up yet." });
    const summary = req.body?.summary;
    if (!summary || typeof summary !== "object") {
      return res.status(400).json({ ok: false, message: "No summary to share." });
    }
    const token = randomBytes(24).toString("base64url");
    const expiresAt = new Date(Date.now() + 7 * 86400000).toISOString();
    const { data, error } = await service
      .from("doctor_shares")
      .insert({
        patient_id: req.authUserId!,
        token_hash: hash(token),
        summary,
        expires_at: expiresAt,
      })
      .select("id")
      .single();
    if (error) {
      logger.warn({ err: error.message }, "doctor share failed");
      return res.status(503).json({ ok: false, message: "Could not make the link. The database update may not be applied yet." });
    }
    return res.json({ ok: true, shareId: data.id, link: `${baseUrl(req)}/api/smart/doctor/${token}`, expiresAt });
  })
);

router.post(
  "/smart/doctor-share/revoke",
  requireAuth("Sign in first."),
  asyncHandler(async (req, res) => {
    const service = createServiceSupabaseClient();
    if (!service) return res.status(503).json({ ok: false, message: "Server not set up yet." });
    await service
      .from("doctor_shares")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", String(req.body?.shareId ?? ""))
      .eq("patient_id", req.authUserId!);
    return res.json({ ok: true, message: "Doctor link stopped." });
  })
);

/** Doctor view-only page. No account. Expired/revoked = plain refusal. */
router.get(
  "/smart/doctor/:token",
  rateLimit({ windowMs: 60 * 1000, maxAuthed: 60 }),
  asyncHandler(async (req, res) => {
    const service = createServiceSupabaseClient();
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    if (!service) return res.status(503).send("<h1>Not available right now.</h1>");
    const { data } = await service
      .from("doctor_shares")
      .select("summary, expires_at, revoked_at")
      .eq("token_hash", hash(String(req.params.token)))
      .maybeSingle();
    if (!data || data.revoked_at || new Date(data.expires_at).getTime() < Date.now()) {
      return res.status(410).send("<h1>This link has stopped working.</h1><p>Ask the patient for a new link.</p>");
    }
    const s: any = data.summary;
    const row = (k: string, v: unknown) => `<tr><td>${escapeHtml(k)}</td><td><b>${escapeHtml(String(v ?? "—"))}</b></td></tr>`;
    return res.send(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<title>HEEDKEA summary</title>
<body style="font-family:sans-serif;max-width:560px;margin:24px auto;padding:0 16px;font-size:18px;line-height:1.5">
<h1>HEEDKEA summary — ${escapeHtml(String(s.name ?? "Patient"))}</h1>
<p>Last ${escapeHtml(String(s.days ?? 7))} days. View only — nothing here can be changed.</p>
<table style="width:100%;border-collapse:collapse">
${row("Sugar readings", s.sugar?.count)}
${row("Sugar average (mg/dL)", s.sugar?.average)}
${row("Low sugar times", s.sugar?.low)}
${row("Very high sugar times", s.sugar?.high)}
${row("Blood pressure readings", s.bp?.count)}
${row("Blood pressure average", `${s.bp?.averageTop ?? "—"}/${s.bp?.averageBottom ?? "—"}`)}
${row("Medicines", Array.isArray(s.medicines) ? s.medicines.join(", ") || "none listed" : "—")}
${row("Insulin doses logged", s.insulinDoses)}
${row("Danger days", s.dangerDays)}
</table>
<p>This link stops working on ${escapeHtml(new Date(data.expires_at).toLocaleDateString())}.</p>
</body>`);
  })
);

/** Helper landing: open app if installed, else Play Store with code preserved. */
router.get("/smart/helper", (req, res) => {
  const code = /^\d{6}$/.test(String(req.query.code ?? "")) ? String(req.query.code) : "";
  const deep = `heedkea://my-helper?code=${code}`;
  const play = `${PLAY_URL}&referrer=${encodeURIComponent(`helper_code=${code}`)}`;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  return res.send(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Be a HEEDKEA helper</title>
<body style="font-family:sans-serif;max-width:480px;margin:32px auto;padding:0 16px;font-size:19px;line-height:1.5;text-align:center">
<h1>Be a HEEDKEA helper</h1>
<p>Your code is</p><p style="font-size:48px;font-weight:800;letter-spacing:6px">${escapeHtml(code)}</p>
<p><a href="${deep}" style="display:block;background:#0f766e;color:#fff;padding:18px;border-radius:14px;text-decoration:none;font-weight:700">I have the app — connect me</a></p>
<p><a href="${play}" style="display:block;border:2px solid #0f766e;color:#0f766e;padding:18px;border-radius:14px;text-decoration:none;font-weight:700">Get HEEDKEA on Google Play</a></p>
<p>After installing, open HEEDKEA and type the code above in My Helper.</p>
</body>`);
});

export default router;
