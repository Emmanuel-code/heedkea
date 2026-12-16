import { Router, type IRouter } from "express";
import { probeSupabase } from "../lib/supabase.js";
import { asyncHandler } from "../lib/security.js";
import { arkeselConfigured } from "../lib/sms.js";
import { logger } from "../lib/logger.js";

const router: IRouter = Router();

/**
 * Health check: probes Supabase Auth, but discloses NOTHING about server
 * configuration to callers (audit P1 — which integrations/keys are missing
 * is an attacker's shopping list). Detail goes to the server log only.
 * Always 200 while the process serves, status "degraded" when a dependency
 * is missing/unreachable, so the platform does not restart-loop a server
 * that is correctly reporting its own misconfiguration.
 */
router.get(
  "/healthz",
  asyncHandler(async (_req, res) => {
    const supabase = await probeSupabase();
    const checks = {
      supabase,
      aiChat: process.env.GROQ_API_KEY ? "configured" : "not_configured",
      aiVision: process.env.GEMINI_API_KEY ? "configured" : "not_configured",
      email: process.env.RESEND_API_KEY ? "configured" : "not_configured",
      sms: arkeselConfigured() ? "arkesel" : "not_configured_optional",
      push: process.env.SUPABASE_SERVICE_ROLE_KEY
        ? "configured"
        : "not_configured_no_service_role",
      accountDeletion: process.env.SUPABASE_SERVICE_ROLE_KEY ? "complete" : "partial_no_service_role",
    } as const;
    // Honest status: "ok" only when Supabase is reachable AND every
    // integration is configured. Any missing piece is "degraded" with the
    // reasons named (still HTTP 200 so platforms don't restart-loop a
    // server that is correctly reporting its own misconfiguration).
    const degradedReasons: string[] = [];
    if (supabase !== "reachable") degradedReasons.push(`supabase_${supabase}`);
    if (checks.aiChat === "not_configured") degradedReasons.push("groq_not_configured");
    if (checks.aiVision === "not_configured") degradedReasons.push("gemini_not_configured");
    if (checks.email === "not_configured") degradedReasons.push("resend_not_configured");
    // SMS is optional (email + push are primary): not a degraded reason.
    if (checks.push !== "configured") degradedReasons.push("push_not_configured");
    if (checks.accountDeletion !== "complete") degradedReasons.push("supabase_service_role_not_configured");
    if (degradedReasons.length > 0) {
      logger.warn({ checks, degradedReasons }, "healthz degraded");
    }
    res.json({ status: degradedReasons.length > 0 ? "degraded" : "ok" });
  }),
);

export default router;
