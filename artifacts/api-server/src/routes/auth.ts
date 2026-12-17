import { Router } from "express";
import { asyncHandler, rateLimit, requireAuth } from "../lib/security.js";
import { createAuthedSupabaseClient, createServiceSupabaseClient } from "../lib/supabase.js";

const router = Router();

/**
 * Account deletion — the only route left in this file.
 *
 * The former server OTP endpoints (/auth/otp/request|verify) are DELETED:
 * zero app callers and an unauthenticated SMS-bomb surface billed to the
 * Arkesel balance. Phone sign-in codes are Supabase Auth's job; those
 * paths now 404 like any unknown route.
 *
 * Deletion completeness (audit P0 — ALL user tables, not just health):
 * health_events, caregiver_links (as patient AND as caregiver),
 * alert_deliveries (as patient AND as caregiver), push_tokens, shops +
 * inventory, the five health tables, profile, then the auth user.
 * - With SUPABASE_SERVICE_ROLE_KEY set: all of the above + auth user via
 *   Admin API. ok:true only if everything succeeded.
 * - Without it: RLS-scoped deletes (schema grants own-row delete on
 *   alert_deliveries/caregiver_links for this), auth identity remains —
 *   honest partial, HTTP 200 so the client still wipes local data;
 *   row failures are 502 so the client stops and retries.
 *
 * Re-auth: a Supabase access token alone cannot prove recent password
 * entry (iat is just token issue; silent refresh keeps it fresh), so
 * recent-auth MUST be enforced client-side before calling this (re-enter
 * password/PIN in Settings — client slice). Server-side we accept an
 * optional explicit confirmation ({confirm:"DELETE"} body or
 * X-Confirm-Delete: DELETE header); when sent it must match. It is not
 * yet required because the shipped client sends neither — requiring it
 * now would break deletion entirely. Tighten to required once the
 * client sends it.
 */
router.delete(
  "/auth/account",
  requireAuth("Sign in required to delete your account."),
  rateLimit({ windowMs: 60 * 60 * 1000, maxAuthed: 5, message: "Too many deletion attempts. Please wait and try again." }),
  asyncHandler(async (req, res) => {
    const userId = req.authUserId!;
    const confirmBody = (req.body as { confirm?: unknown } | undefined)?.confirm;
    const confirmHeader = req.headers["x-confirm-delete"];
    if (
      (confirmBody !== undefined && confirmBody !== "DELETE") ||
      (confirmHeader !== undefined && confirmHeader !== "DELETE")
    ) {
      return res.status(400).json({
        ok: false, error: "confirmation_mismatch",
        message: "Account deletion was not confirmed. Nothing was deleted.",
      });
    }
    const token = (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
    const serviceClient = createServiceSupabaseClient();
    const client = serviceClient ?? createAuthedSupabaseClient(token);
    const failures: string[] = [];

    // Shop inventory first (FK to shops), then shops, then health rows,
    // profile last among rows, auth user very last.
    const { data: shops, error: shopsReadError } = await client
      .from("shops")
      .select("id")
      .eq("owner_id", userId);
    if (shopsReadError) {
      failures.push("shops");
    } else if (shops && shops.length > 0) {
      const shopIds = shops.map((s: { id: string }) => s.id);
      const { error: inventoryError } = await client
        .from("shop_inventory")
        .delete()
        .in("shop_id", shopIds);
      if (inventoryError) failures.push("shop_inventory");
      const { error: shopsError } = await client.from("shops").delete().eq("owner_id", userId);
      if (shopsError) failures.push("shops");
    }

    // Alert history first (FK to caregiver_links), then links both ways.
    for (const column of ["patient_id", "caregiver_user_id"] as const) {
      const { error } = await client.from("alert_deliveries").delete().eq(column, userId);
      if (error && !failures.includes("alert_deliveries")) failures.push("alert_deliveries");
    }
    for (const column of ["patient_id", "caregiver_user_id"] as const) {
      const { error } = await client.from("caregiver_links").delete().eq(column, userId);
      if (error && !failures.includes("caregiver_links")) failures.push("caregiver_links");
    }
    const tables = [
      "glucose_readings", "bp_readings", "symptom_entries", "medications",
      "alerts", "health_events", "push_tokens", "promo_redemptions",
    ];
    for (const table of tables) {
      const { error } = await client.from(table).delete().eq("user_id", userId);
      if (error) failures.push(table);
    }
    const { error: profileError } = await client.from("user_profiles").delete().eq("id", userId);
    if (profileError) failures.push("user_profiles");

    let authUserDeleted = false;
    if (serviceClient) {
      try {
        const { error } = await serviceClient.auth.admin.deleteUser(userId);
        authUserDeleted = !error;
        if (error) req.log.warn({ err: error.message }, "Auth user deletion failed");
      } catch (err) {
        // deleteUser throws (not just errors) e.g. on a non-UUID id; that is
        // a partial deletion to report, never a 500.
        req.log.warn({ err }, "Auth user deletion threw");
      }
    }

    const remaining = [...failures, ...(authUserDeleted ? [] : ["auth_user"])];
    if (failures.length > 0) {
      return res.status(502).json({
        ok: false,
        partial: true,
        error: "deletion_incomplete",
        failures,
        remaining,
        authUserDeleted,
        message: "Some records could not be deleted. Please try again or contact support.",
      });
    }
    if (!authUserDeleted) {
      return res.json({
        ok: false,
        partial: true,
        remaining,
        authUserDeleted,
        message: serviceClient
          ? "Health records, caregiver links, alert history, push tokens, shops and profile deleted, but the sign-in identity could not be removed. Contact support to finish deletion."
          : "Health records, caregiver links, alert history, push tokens, shops and profile deleted. The sign-in identity could not be removed automatically (server admin key SUPABASE_SERVICE_ROLE_KEY not configured) — contact support to finish deletion.",
      });
    }
    return res.json({
      ok: true,
      partial: false,
      remaining: [],
      authUserDeleted,
      message: "Account and health records permanently deleted.",
    });
  }),
);

export default router;
