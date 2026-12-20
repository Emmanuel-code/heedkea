import { Router, type IRouter } from "express";
import healthRouter from "./health.js";
import notifyRouter from "./notify.js";
import authRouter from "./auth.js";
import aiRouter from "./ai.js";
import promoRouter from "./promo.js";
import smartRouter from "./smart.js";

// The former sync (sync.ts) and portal (portal.ts) routers had zero client
// callers and were pure attack surface (audit #5) — deleted. The app syncs
// directly to Supabase under RLS and signs in via Supabase Auth (incl.
// phone OTP — there are no server OTP endpoints). auth.ts now carries
// only authenticated account deletion.
const router: IRouter = Router();

router.use(healthRouter);
router.use(notifyRouter);
router.use(authRouter);
router.use(aiRouter);
router.use(promoRouter);
router.use(smartRouter);

export default router;
