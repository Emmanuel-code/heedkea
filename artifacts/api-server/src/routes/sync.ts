import { Router } from "express";
import { supabase, createAuthedSupabaseClient } from "../lib/supabase.js";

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
  const authedDb = createAuthedSupabaseClient(token);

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
    // 1. Upsert profile
    if (payload.profile) {
      const p = payload.profile;
      const { error } = await authedDb.from("user_profiles").upsert({
        id: user.id,
        condition: payload.condition,
        ...p,
        updated_at: new Date().toISOString(),
      }, { onConflict: "id" });
      if (error) throw error;
    }

    // 2. Batch upsert glucose readings
    if (Array.isArray(payload.glucoseReadings) && payload.glucoseReadings.length > 0) {
      const records = (payload.glucoseReadings as any[]).map((r) => ({
        id: r.id,
        user_id: user.id,
        value: r.value,
        timestamp: r.timestamp,
        meal_context: r.mealContext ?? null,
        notes: r.notes ?? null,
        insulin_dose: r.insulinDose ?? null,
        carbs_grams: r.carbsGrams ?? null,
      }));
      const { error } = await authedDb.from("glucose_readings").upsert(records, { onConflict: "id" });
      if (error) throw error;
    }

    // 3. Batch upsert BP readings
    if (Array.isArray(payload.bpReadings) && payload.bpReadings.length > 0) {
      const records = (payload.bpReadings as any[]).map((r) => ({
        id: r.id,
        user_id: user.id,
        systolic: r.systolic,
        diastolic: r.diastolic,
        pulse: r.pulse ?? null,
        timestamp: r.timestamp,
        notes: r.notes ?? null,
        arm: r.arm ?? null,
        position: r.position ?? "sitting",
      }));
      const { error } = await authedDb.from("bp_readings").upsert(records, { onConflict: "id" });
      if (error) throw error;
    }

    // 4. Batch upsert medications
    if (Array.isArray(payload.medications) && payload.medications.length > 0) {
      const records = (payload.medications as any[]).map((m) => ({
        id: m.id,
        user_id: user.id,
        name: m.name,
        dosage: m.dosage,
        frequency: m.frequency,
        times: m.times,
        taken: m.taken ?? {},
        type: m.type ?? null,
        updated_at: new Date().toISOString(),
      }));
      const { error } = await authedDb.from("medications").upsert(records, { onConflict: "id" });
      if (error) throw error;
    }

    // 5. Batch upsert symptoms
    if (Array.isArray(payload.symptomEntries) && payload.symptomEntries.length > 0) {
      const records = (payload.symptomEntries as any[]).map((s) => ({
        id: s.id,
        user_id: user.id,
        symptoms: s.symptoms,
        severity: s.severity,
        timestamp: s.timestamp,
        notes: s.notes ?? null,
      }));
      const { error } = await authedDb.from("symptom_entries").upsert(records, { onConflict: "id" });
      if (error) throw error;
    }

    // 6. Batch upsert alerts
    if (Array.isArray(payload.alerts) && payload.alerts.length > 0) {
      const records = (payload.alerts as any[]).map((a) => ({
        id: a.id,
        user_id: user.id,
        level: a.level,
        message: a.message,
        timestamp: a.timestamp,
        read: a.read ?? false,
        glucose_value: a.glucoseValue ?? null,
        systolic: a.systolic ?? null,
        diastolic: a.diastolic ?? null,
      }));
      const { error } = await authedDb.from("alerts").upsert(records, { onConflict: "id" });
      if (error) throw error;
    }

    req.log.info({ userId: user.id }, "Sync push completed across all entities");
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

  const authedDb = createAuthedSupabaseClient(token);
  try {
    const [profileRes, glucoseRes, bpRes, medsRes, symptomsRes, alertsRes] = await Promise.all([
      authedDb.from("user_profiles").select("*").eq("id", user.id).single(),
      authedDb.from("glucose_readings").select("*").eq("user_id", user.id).order("timestamp", { ascending: false }).limit(200),
      authedDb.from("bp_readings").select("*").eq("user_id", user.id).order("timestamp", { ascending: false }).limit(200),
      authedDb.from("medications").select("*").eq("user_id", user.id),
      authedDb.from("symptom_entries").select("*").eq("user_id", user.id).order("timestamp", { ascending: false }).limit(100),
      authedDb.from("alerts").select("*").eq("user_id", user.id).order("timestamp", { ascending: false }).limit(100),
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
