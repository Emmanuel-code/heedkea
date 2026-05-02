/**
 * Supabase data layer — all reads/writes for health data.
 * Falls back gracefully: if no session, returns empty data (AsyncStorage cache still works).
 */
import { supabase } from "@/lib/supabase";
import type {
  GlucoseReading,
  BPReading,
  SymptomEntry,
  Medication,
  Alert,
  UserProfile,
} from "@/context/AppContext";

// ─── Helpers ─────────────────────────────────────────────────────────────────

async function getUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

// ─── Profile ─────────────────────────────────────────────────────────────────

export async function upsertProfile(profile: UserProfile, condition: string | null): Promise<void> {
  const userId = await getUserId();
  if (!userId) return;
  await supabase.from("user_profiles").upsert({
    id: userId,
    condition,
    name: profile.name,
    age: profile.age,
    weight: profile.weight,
    height: profile.height,
    diagnosis_year: profile.diagnosisYear,
    glucose_baseline: profile.glucoseBaseline,
    low_threshold: profile.lowThreshold,
    high_threshold: profile.highThreshold,
    bp_systolic_target: profile.bpSystolicTarget,
    bp_diastolic_target: profile.bpDiastolicTarget,
    alert_sensitivity: profile.alertSensitivity,
    caregiver_name: profile.caregiverName,
    caregiver_phone: profile.caregiverPhone,
    caregiver_contact_method: profile.caregiverContactMethod,
    doctor_name: profile.doctorName,
    condition_answers: profile.conditionAnswers,
    pin_enabled: profile.pinEnabled,
    notifications_enabled: profile.notificationsEnabled,
    updated_at: new Date().toISOString(),
  }, { onConflict: "id" });
}

export async function fetchProfile(): Promise<{ profile: Partial<UserProfile>; condition: string | null } | null> {
  const userId = await getUserId();
  if (!userId) return null;
  const { data, error } = await supabase
    .from("user_profiles")
    .select("*")
    .eq("id", userId)
    .single();
  if (error || !data) return null;
  return {
    condition: data.condition,
    profile: {
      name: data.name,
      age: data.age,
      weight: data.weight,
      height: data.height,
      diagnosisYear: data.diagnosis_year,
      glucoseBaseline: data.glucose_baseline,
      lowThreshold: data.low_threshold,
      highThreshold: data.high_threshold,
      bpSystolicTarget: data.bp_systolic_target,
      bpDiastolicTarget: data.bp_diastolic_target,
      alertSensitivity: data.alert_sensitivity,
      caregiverName: data.caregiver_name,
      caregiverPhone: data.caregiver_phone,
      caregiverContactMethod: data.caregiver_contact_method,
      doctorName: data.doctor_name,
      conditionAnswers: data.condition_answers ?? {},
      pinEnabled: data.pin_enabled,
      notificationsEnabled: data.notifications_enabled,
    },
  };
}

// ─── Glucose readings ─────────────────────────────────────────────────────────

export async function insertGlucoseReading(reading: GlucoseReading): Promise<void> {
  const userId = await getUserId();
  if (!userId) return;
  await supabase.from("glucose_readings").insert({
    id: reading.id,
    user_id: userId,
    value: reading.value,
    timestamp: reading.timestamp,
    meal_context: reading.mealContext ?? null,
    notes: reading.notes ?? null,
    insulin_dose: reading.insulinDose ?? null,
    carbs_grams: reading.carbsGrams ?? null,
  });
}

export async function fetchGlucoseReadings(limit = 100): Promise<GlucoseReading[]> {
  const userId = await getUserId();
  if (!userId) return [];
  const { data, error } = await supabase
    .from("glucose_readings")
    .select("*")
    .eq("user_id", userId)
    .order("timestamp", { ascending: false })
    .limit(limit);
  if (error || !data) return [];
  return data.map((r) => ({
    id: r.id,
    value: r.value,
    timestamp: r.timestamp,
    mealContext: r.meal_context,
    notes: r.notes,
    insulinDose: r.insulin_dose,
    carbsGrams: r.carbs_grams,
  }));
}

// ─── BP readings ──────────────────────────────────────────────────────────────

export async function insertBPReading(reading: BPReading): Promise<void> {
  const userId = await getUserId();
  if (!userId) return;
  await supabase.from("bp_readings").insert({
    id: reading.id,
    user_id: userId,
    systolic: reading.systolic,
    diastolic: reading.diastolic,
    pulse: reading.pulse ?? null,
    timestamp: reading.timestamp,
    notes: reading.notes ?? null,
    arm: reading.arm ?? null,
    position: reading.position ?? "sitting",
  });
}

export async function fetchBPReadings(limit = 100): Promise<BPReading[]> {
  const userId = await getUserId();
  if (!userId) return [];
  const { data, error } = await supabase
    .from("bp_readings")
    .select("*")
    .eq("user_id", userId)
    .order("timestamp", { ascending: false })
    .limit(limit);
  if (error || !data) return [];
  return data.map((r) => ({
    id: r.id,
    systolic: r.systolic,
    diastolic: r.diastolic,
    pulse: r.pulse,
    timestamp: r.timestamp,
    notes: r.notes,
    arm: r.arm,
    position: r.position,
  }));
}

// ─── Symptom entries ──────────────────────────────────────────────────────────

export async function insertSymptomEntry(entry: SymptomEntry): Promise<void> {
  const userId = await getUserId();
  if (!userId) return;
  await supabase.from("symptom_entries").insert({
    id: entry.id,
    user_id: userId,
    symptoms: entry.symptoms,
    severity: entry.severity,
    timestamp: entry.timestamp,
    notes: entry.notes ?? null,
  });
}

export async function fetchSymptomEntries(limit = 50): Promise<SymptomEntry[]> {
  const userId = await getUserId();
  if (!userId) return [];
  const { data, error } = await supabase
    .from("symptom_entries")
    .select("*")
    .eq("user_id", userId)
    .order("timestamp", { ascending: false })
    .limit(limit);
  if (error || !data) return [];
  return data.map((r) => ({
    id: r.id,
    symptoms: r.symptoms,
    severity: r.severity,
    timestamp: r.timestamp,
    notes: r.notes,
  }));
}

// ─── Medications ──────────────────────────────────────────────────────────────

export async function upsertMedications(medications: Medication[]): Promise<void> {
  const userId = await getUserId();
  if (!userId) return;
  if (!medications.length) return;
  await supabase.from("medications").upsert(
    medications.map((m) => ({
      id: m.id,
      user_id: userId,
      name: m.name,
      dosage: m.dosage,
      frequency: m.frequency,
      times: m.times,
      taken: m.taken,
      type: m.type ?? null,
      updated_at: new Date().toISOString(),
    })),
    { onConflict: "id" }
  );
}

export async function fetchMedications(): Promise<Medication[]> {
  const userId = await getUserId();
  if (!userId) return [];
  const { data, error } = await supabase
    .from("medications")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: true });
  if (error || !data) return [];
  return data.map((r) => ({
    id: r.id,
    name: r.name,
    dosage: r.dosage,
    frequency: r.frequency,
    times: r.times,
    taken: r.taken ?? {},
    type: r.type,
  }));
}

export async function deleteMedication(id: string): Promise<void> {
  const userId = await getUserId();
  if (!userId) return;
  await supabase.from("medications").delete().eq("id", id).eq("user_id", userId);
}

// ─── Alerts ───────────────────────────────────────────────────────────────────

export async function insertAlert(alert: Alert): Promise<void> {
  const userId = await getUserId();
  if (!userId) return;
  await supabase.from("alerts").insert({
    id: alert.id,
    user_id: userId,
    level: alert.level,
    message: alert.message,
    timestamp: alert.timestamp,
    read: alert.read,
    glucose_value: alert.glucoseValue ?? null,
    systolic: alert.systolic ?? null,
    diastolic: alert.diastolic ?? null,
  });
}

export async function fetchAlerts(limit = 50): Promise<Alert[]> {
  const userId = await getUserId();
  if (!userId) return [];
  const { data, error } = await supabase
    .from("alerts")
    .select("*")
    .eq("user_id", userId)
    .order("timestamp", { ascending: false })
    .limit(limit);
  if (error || !data) return [];
  return data.map((r) => ({
    id: r.id,
    level: r.level,
    message: r.message,
    timestamp: r.timestamp,
    read: r.read,
    glucoseValue: r.glucose_value,
    systolic: r.systolic,
    diastolic: r.diastolic,
  }));
}

export async function markAlertReadDB(id: string): Promise<void> {
  const userId = await getUserId();
  if (!userId) return;
  await supabase.from("alerts").update({ read: true }).eq("id", id).eq("user_id", userId);
}

export async function clearAlertsDB(): Promise<void> {
  const userId = await getUserId();
  if (!userId) return;
  await supabase.from("alerts").delete().eq("user_id", userId);
}

// ─── Full restore ─────────────────────────────────────────────────────────────

export async function fetchAllUserData() {
  const [profileRes, glucose, bp, symptoms, meds, alerts] = await Promise.all([
    fetchProfile(),
    fetchGlucoseReadings(),
    fetchBPReadings(),
    fetchSymptomEntries(),
    fetchMedications(),
    fetchAlerts(),
  ]);
  return { profileRes, glucose, bp, symptoms, meds, alerts };
}
