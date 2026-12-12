import { Router, type IRouter } from "express";
import { probeSupabase } from "../lib/supabase.js";
import { asyncHandler } from "../lib/security.js";
import { arkeselConfigured, twilioConfigured } from "../lib/sms.js";

const router: IRouter = Router();

/**
 * Real health check: probes Supabase Auth and reports which optional
 * integrations are configured (booleans only — never key material).
 * Always 200 while the process serves, with status "degraded" when a
 * dependency is missing/unreachable, so the platform does not restart-loop
 * a server that is correctly reporting its own misconfiguration.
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
      sms: arkeselConfigured()
        ? "arkesel"
        : twilioConfigured()
          ? "twilio_fallback"
          : "not_configured",
    } as const;
    const degraded = supabase !== "reachable";
    res.json({ status: degraded ? "degraded" : "ok", checks });
  }),
);

export default router;
