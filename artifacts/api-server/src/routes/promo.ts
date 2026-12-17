import { Router } from "express";
import { createHash } from "node:crypto";
import { asyncHandler, rateLimit, requireAuth } from "../lib/security.js";
import { createServiceSupabaseClient } from "../lib/supabase.js";
import { clearProCache } from "../lib/security.js";
import { logger } from "../lib/logger.js";

/**
 * Promo-code PRO unlock (developer-shared codes).
 *
 * Security model:
 * - No code (plaintext or hashed) ships in the app or this repo. Codes
 *   live only as SHA-256 hashes in public.promo_codes, inserted by the
 *   developer in the Supabase SQL editor (see supabase_schema.sql).
 * - Redemption requires a signed-in account (JWT) and is rate-limited
 *   per account, so guessing is throttled; codes must still be long
 *   (min 8 chars enforced here, longer recommended in the schema docs).
 * - The grant runs through the redeem_promo_code() RPC, executable ONLY
 *   by the service role — clients cannot call it directly to bypass the
 *   rate limit, cannot read promo_codes (RLS, no policies), and cannot
 *   insert their own promo_redemptions row.
 * - The RPC records the redemption (audit + revocation) and sets
 *   user_profiles.is_pro, which the protect_is_pro trigger allows for
 *   service-role writes. hasProEntitlement() treats is_pro as an
 *   entitlement source alongside RevenueCat, so server AI gates open.
 * - Without SUPABASE_SERVICE_ROLE_KEY the route reports 503 honestly
 *   instead of pretending a code was checked.
 */

const router = Router();

export function normalizePromoCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const code = raw.trim().toUpperCase().replace(/\s+/g, "");
  if (code.length < 8 || code.length > 64) return null;
  if (!/^[A-Z0-9-]+$/.test(code)) return null;
  return code;
}

export function hashPromoCode(code: string): string {
  return createHash("sha256").update(code, "utf8").digest("hex");
}

router.post(
  "/promo/redeem",
  requireAuth("Sign in first, then enter your promo code. Promo PRO is tied to your HEEDKEA account."),
  rateLimit({
    windowMs: 60 * 60 * 1000,
    maxAuthed: 10,
    message: "Too many promo attempts. Please wait a while and try again.",
  }),
  asyncHandler(async (req, res) => {
    const code = normalizePromoCode((req.body as { code?: unknown } | undefined)?.code);
    if (!code) {
      return res.status(400).json({
        ok: false,
        error: "invalid_promo_code",
        message: "That promo code is not valid. Check it and try again.",
      });
    }
    const service = createServiceSupabaseClient();
    if (!service) {
      return res.status(503).json({
        ok: false,
        error: "promo_not_configured",
        message: "Promo codes are not available right now. Please try again later.",
      });
    }
    const { data, error } = await service.rpc("redeem_promo_code", {
      p_user_id: req.authUserId!,
      p_code_hash: hashPromoCode(code),
    });
    if (error) {
      // Most likely the schema re-run (promo tables/RPC) has not happened.
      logger.warn({ err: error.message }, "promo redeem RPC failed");
      return res.status(503).json({
        ok: false,
        error: "promo_unavailable",
        message: "Promo codes are not available right now. Please try again later.",
      });
    }
    const result = data as { ok?: boolean; already_redeemed?: boolean; reason?: string } | null;
    if (!result?.ok) {
      const exhausted = result?.reason === "exhausted" || result?.reason === "expired";
      return res.status(404).json({
        ok: false,
        error: exhausted ? "promo_no_longer_valid" : "invalid_promo_code",
        message: exhausted
          ? "That promo code is no longer valid."
          : "That promo code is not valid. Check it and try again.",
      });
    }
    clearProCache(req.authUserId!);
    return res.json({ ok: true, isPro: true, alreadyRedeemed: Boolean(result.already_redeemed) });
  }),
);

/** Does this account hold a promo unlock? (New phone / reinstall check.) */
router.get(
  "/promo/status",
  requireAuth("Sign in to check promo PRO."),
  rateLimit({ windowMs: 60 * 1000, maxAuthed: 30 }),
  asyncHandler(async (req, res) => {
    const service = createServiceSupabaseClient();
    if (!service) {
      return res.status(503).json({ ok: false, error: "promo_not_configured" });
    }
    const { data, error } = await service
      .from("promo_redemptions")
      .select("user_id")
      .eq("user_id", req.authUserId!)
      .maybeSingle();
    if (error) {
      logger.warn({ err: error.message }, "promo status lookup failed");
      return res.status(503).json({ ok: false, error: "promo_unavailable" });
    }
    return res.json({ ok: true, promoPro: Boolean(data) });
  }),
);

export default router;
