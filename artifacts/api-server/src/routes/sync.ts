import { Router } from "express";
import { supabase } from "../lib/supabase";

const router = Router();

router.post("/sync/push", async (req, res) => {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) {
    res.status(401).json({ error: "Missing auth token" });
    return;
  }
  const token = authHeader.slice(7);
  const { data: { user }, error: authError } = await supabase.auth.getUser(token);
  if (authError || !user) {
    res.status(401).json({ error: "Invalid token" });
    return;
  }

  const { payload } = req.body as { payload?: {
    condition?: string;
    profile?: Record<string, unknown>;
    glucoseReadings?: unknown[];
    bpReadings?: unknown[];
    medications?: unknown[];
    symptomEntries?: unknown[];
    alerts?: unknown[];
  }};
  if (!payload) {
    res.status(400).json({ error: "payload required" });
    return;
  }

  try {
    // Upsert profile
    if (payload.profile) {
      const p = payload.profile;
      await supabase.from("user_profiles").upsert({
        id: user.id,
        condition: payload.condition,
        ...p,
        updated_at: new Date().toISOString(),
      }, { onConflict: "id" });
    }
    req.log.info({ userId: user.id }, "Sync push received");
    res.json({ ok: true, syncedAt: Date.now() });
  } catch (e) {
    req.log.error({ err: e }, "Sync push failed");
    res.status(500).json({ error: "Sync failed" });
  }
});

router.post("/sync/pull", async (req, res) => {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) {
    res.status(401).json({ error: "Missing auth token" });
    return;
  }
  const token = authHeader.slice(7);
  const { data: { user }, error: authError } = await supabase.auth.getUser(token);
  if (authError || !user) {
    res.status(401).json({ error: "Invalid token" });
    return;
  }

  try {
    const [profileRes, glucoseRes, bpRes, medsRes, symptomsRes, alertsRes] = await Promise.all([
      supabase.from("user_profiles").select("*").eq("id", user.id).single(),
      supabase.from("glucose_readings").select("*").eq("user_id", user.id).order("timestamp", { ascending: false }).limit(200),
      supabase.from("bp_readings").select("*").eq("user_id", user.id).order("timestamp", { ascending: false }).limit(200),
      supabase.from("medications").select("*").eq("user_id", user.id),
      supabase.from("symptom_entries").select("*").eq("user_id", user.id).order("timestamp", { ascending: false }).limit(100),
      supabase.from("alerts").select("*").eq("user_id", user.id).order("timestamp", { ascending: false }).limit(100),
    ]);

    if (profileRes.error && !glucoseRes.data?.length && !bpRes.data?.length) {
      res.status(404).json({ error: "no_data", message: "No cloud data found" });
      return;
    }

    req.log.info({ userId: user.id }, "Sync pull served");
    res.json({
      ok: true,
      syncedAt: Date.now(),
      payload: {
        profile: profileRes.data,
        glucoseReadings: glucoseRes.data ?? [],
        bpReadings: bpRes.data ?? [],
        medications: medsRes.data ?? [],
        symptomEntries: symptomsRes.data ?? [],
        alerts: alertsRes.data ?? [],
      },
    });
  } catch (e) {
    req.log.error({ err: e }, "Sync pull failed");
    res.status(500).json({ error: "Pull failed" });
  }
});

export default router;
