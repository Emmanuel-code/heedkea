import { Router, type IRouter } from "express";
import healthRouter from "./health.js";
import authRouter from "./auth.js";
import syncRouter from "./sync.js";
import notifyRouter from "./notify.js";
import portalRouter from "./portal.js";
import aiRouter from "./ai.js";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(syncRouter);
router.use(notifyRouter);
router.use(portalRouter);
router.use(aiRouter);

export default router;
