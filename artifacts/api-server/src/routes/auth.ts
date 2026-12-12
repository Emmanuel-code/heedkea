import { Router } from "express";
import { asyncHandler, requireAuth } from "../lib/security.js";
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
 * Deletion completeness:
 * - With SUPABASE_SERVICE_ROLE_KEY set: every row the user owns is deleted
 *   with the service-role client (health tables, shop inventory, shops,
 *   profile) and the Supabase auth user itself is removed via the Admin
 *   API. Response ok:true only if all of that succeeded.
 * - Without it: rows are deleted RLS-scoped to the caller's JWT (health
 *   tables, own shops + their inventory, profile), but the auth identity
 *   cannot be removed from here. The response is an honest partial:
 *   ok:false, partial:true, remaining:["auth_user", ...]. HTTP stays 200
 *   because the health data IS gone and the client should still wipe local
 *   data; row-deletion failures are 502 so the client stops and retries.
 */
router.delete(
  "/auth/account",
  requireAuth("Sign in required to delete your account."),
  asyncHandler(async (req, res) => {
    const userId = req.authUserId!;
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

    const tables = ["glucose_readings", "bp_readings", "symptom_entries", "medications", "alerts"];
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
          ? "Health records, shops and profile deleted, but the sign-in identity could not be removed. Contact support to finish deletion."
          : "Health records, shops and profile deleted. The sign-in identity could not be removed automatically (server admin key SUPABASE_SERVICE_ROLE_KEY not configured) — contact support to finish deletion.",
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
