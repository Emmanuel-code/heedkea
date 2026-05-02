import { Router } from "express";

const router = Router();

// In-memory store keyed by cloudUserId — replace with a real DB in production
const store = new Map<string, { data: unknown; updatedAt: number }>();

router.post("/sync/push", (req, res) => {
  const { userId, payload } = req.body as { userId?: string; payload?: unknown };
  if (!userId || !payload) {
    res.status(400).json({ error: "userId and payload required" });
    return;
  }
  store.set(userId, { data: payload, updatedAt: Date.now() });
  req.log.info({ userId }, "Sync push received");
  res.json({ ok: true, syncedAt: Date.now() });
});

router.post("/sync/pull", (req, res) => {
  const { userId } = req.body as { userId?: string };
  if (!userId) {
    res.status(400).json({ error: "userId required" });
    return;
  }
  const entry = store.get(userId);
  if (!entry) {
    res.status(404).json({ error: "no_data", message: "No cloud data found for this account" });
    return;
  }
  req.log.info({ userId }, "Sync pull served");
  res.json({ ok: true, payload: entry.data, syncedAt: entry.updatedAt });
});

export default router;
