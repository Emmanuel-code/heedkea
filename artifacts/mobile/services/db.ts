/**
 * Supabase data layer — all reads/writes for health data (audit #11).
 *
 * - Restore MERGES cloud + local by id instead of wholesale-overwriting
 *   local data, and fetches are paginated (no 100/50-row truncation caps).
 * - Deletes write local tombstones first, so a deleted record cannot be
 *   resurrected by the next restore; tombstones reconcile to the cloud
 *   (soft-delete via deleted_at, hard delete on pre-migration schemas).
 * - Medication/profile writes enqueue for offline sync like readings do,
 *   and every write returns a status. With a session, a failed write is
 *   enqueued AND thrown so the queue processor's retry counting works;
 *   without a session it is enqueued and reported as queued (local mode).
 * - Read errors throw. "DB error = empty list" silently wiped restores.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "@/lib/supabase";
import { addToSyncQueue, getSyncQueue, getSyncQueueStatus, LOCAL_OWNER } from "@/lib/syncQueue";
import type {
  GlucoseReading,
  BPReading,
  SymptomEntry,
  Medication,
  Alert,
  UserProfile,
} from "@/context/AppContext";

export interface DbWriteResult {
  ok: boolean;
  queued?: boolean;
  reason?: string;
}

const OK: DbWriteResult = { ok: true };
const PAGE_SIZE = 500;
const TOMBSTONE_KEY = "heedkea_tombstones";

type WithUpdatedAt<T> = T & { updatedAt?: number };

interface Tombstone {
  type: "glucose" | "bp" | "symptom" | "alert" | "medication" | "health_event";
  id: string;
  deletedAt: number;
}

const TOMBSTONE_TABLES: Record<Tombstone["type"], string> = {
  glucose: "glucose_readings",
  bp: "bp_readings",
  symptom: "symptom_entries",
  alert: "alerts",
  medication: "medications",
  health_event: "health_events",
};

/** Demo seed records are tagged isDemo and must never upload to an account. */
export const isDemoRecord = (r: unknown): boolean =>
  !!r && typeof r === "object" && ((r as any).isDemo === true || (r as any).demo === true);
const withoutDemo = <T,>(rows: T[]): T[] => rows.filter((r) => !isDemoRecord(r));

/** Preserve a corrupt storage blob under a side key before anything overwrites it. */
async function preserveCorrupt(key: string, raw: string | null): Promise<void> {
  if (!raw) return;
  const backupKey = `${key}_corrupt_backup`;
  const existing = await AsyncStorage.getItem(backupKey).catch(() => null);
  if (existing === raw) return;
  await AsyncStorage.setItem(existing ? `${backupKey}_${Date.now()}` : backupKey, raw).catch(() => {});
}

async function getUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

function isMissingColumnError(error: unknown): boolean {
  const message =
    error && typeof error === "object" && "message" in error
      ? String((error as { message: unknown }).message)
      : "";
  return /column|schema cache/i.test(message) && /updated_at|deleted_at/.test(message);
}

/**
 * Upsert that tolerates a database where the updated_at/deleted_at
 * migration (supabase_schema.sql) has not been run yet: retry once without
 * those fields rather than failing every write.
 */
async function upsertRows(
  table: string,
  rows: Record<string, unknown> | Record<string, unknown>[]
): Promise<void> {
  const { error } = await supabase.from(table).upsert(rows, { onConflict: "id" });
  if (!error) return;
  if (!isMissingColumnError(error)) throw error;
  const strip = (row: Record<string, unknown>) => {
    const { updated_at: _u, deleted_at: _d, ...rest } = row;
    return rest;
  };
  const retry = Array.isArray(rows) ? rows.map(strip) : strip(rows);
  const { error: retryError } = await supabase.from(table).upsert(retry, { onConflict: "id" });
  if (retryError) throw retryError;
}

async function enqueue(
  type: "glucose" | "bp" | "symptom" | "alert" | "medication" | "profile",
  data: unknown,
  ownerId: string = LOCAL_OWNER
): Promise<void> {
  if (isDemoRecord(data)) return; // demo seed data never uploads
  await addToSyncQueue({ type, action: "upsert", data, ownerId }).catch(() => {});
}

/**
 * Run a cloud write with offline-queue semantics.
 * - No session: enqueue, report queued (local mode is not an error).
 * - Session + failure: enqueue, then throw for retry counting / honest UI.
 */
async function writeWithQueue(
  type: "glucose" | "bp" | "symptom" | "alert" | "medication" | "profile",
  queueData: unknown,
  write: (userId: string) => Promise<void>
): Promise<DbWriteResult> {
  const userId = await getUserId();
  if (!userId) {
    await enqueue(type, queueData, LOCAL_OWNER);
    return { ok: false, queued: true, reason: "no_session" };
  }
  try {
    await write(userId);
    return OK;
  } catch (error) {
    await enqueue(type, queueData, userId);
    throw error;
  }
}

// ─── Tombstones ──────────────────────────────────────────────────────────────

async function readTombstones(): Promise<Tombstone[]> {
  const raw = await AsyncStorage.getItem(TOMBSTONE_KEY).catch(() => null);
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) throw new Error("tombstones not an array");
    return parsed.filter(
      (t): t is Tombstone =>
        Boolean(t) && typeof t === "object" && typeof (t as Tombstone).id === "string"
    );
  } catch {
    await preserveCorrupt(TOMBSTONE_KEY, raw);
    return [];
  }
}

async function recordTombstone(type: Tombstone["type"], id: string): Promise<void> {
  const tombstones = await readTombstones();
  const next = tombstones.filter((t) => !(t.type === type && t.id === id));
  next.push({ type, id, deletedAt: Date.now() });
  await AsyncStorage.setItem(TOMBSTONE_KEY, JSON.stringify(next)).catch(() => {});
}

async function clearTombstone(type: Tombstone["type"], id: string): Promise<void> {
  const tombstones = await readTombstones();
  await AsyncStorage.setItem(
    TOMBSTONE_KEY,
    JSON.stringify(tombstones.filter((t) => !(t.type === type && t.id === id)))
  ).catch(() => {});
}

async function deleteCloudRow(
  type: Tombstone["type"],
  id: string,
  userId: string
): Promise<void> {
  const table = TOMBSTONE_TABLES[type];
  const now = new Date().toISOString();
  const { error } = await supabase
    .from(table)
    .update({ deleted_at: now, updated_at: now })
    .eq("id", id)
    .eq("user_id", userId);
  if (!error) return;
  if (!isMissingColumnError(error)) throw error;
  // Pre-migration schema: hard delete is the only option.
  const { error: deleteError } = await supabase
    .from(table)
    .delete()
    .eq("id", id)
    .eq("user_id", userId);
  if (deleteError) throw deleteError;
}

async function deleteWithTombstone(
  type: Tombstone["type"],
  id: string
): Promise<DbWriteResult> {
  // Tombstone first: even offline/logged-out, the record stays deleted
  // locally and reconciles to the cloud on the next restore.
  await recordTombstone(type, id);
  const userId = await getUserId();
  if (!userId) return { ok: false, queued: true, reason: "no_session" };
  try {
    await deleteCloudRow(type, id, userId);
    await clearTombstone(type, id);
    return OK;
  } catch (error) {
    // Tombstone remains for reconciliation; surface the failure.
    throw error;
  }
}

/** Push pending tombstones to the cloud; returns those still pending. */
async function reconcileTombstones(userId: string): Promise<Tombstone[]> {
  const tombstones = await readTombstones();
  const remaining: Tombstone[] = [];
  for (const tombstone of tombstones) {
    try {
      await deleteCloudRow(tombstone.type, tombstone.id, userId);
    } catch {
      remaining.push(tombstone);
    }
  }
  await AsyncStorage.setItem(TOMBSTONE_KEY, JSON.stringify(remaining)).catch(() => {});
  return remaining;
}

// ─── Paginated fetch ─────────────────────────────────────────────────────────

async function fetchAllRows(
  table: string,
  userId: string,
  orderColumn: string,
  ascending: boolean,
  limit?: number
): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = [];
  let from = 0;
  for (;;) {
    const pageSize = limit ? Math.min(PAGE_SIZE, limit - rows.length) : PAGE_SIZE;
    if (pageSize <= 0) break;
    const { data, error } = await supabase
      .from(table)
      .select("*")
      .eq("user_id", userId)
      .order(orderColumn, { ascending })
      .range(from, from + pageSize - 1);
    if (error) throw error;
    const page = (data ?? []) as Record<string, unknown>[];
    rows.push(...page);
    if (page.length < pageSize) break;
    from += pageSize;
  }
  // Soft-deleted rows never come back (column may not exist pre-migration).
  return rows.filter((row) => !row.deleted_at);
}

function updatedAtMs(row: Record<string, unknown>): number | undefined {
  const raw = row.updated_at;
  if (typeof raw !== "string") return undefined;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : undefined;
}

// ─── Profile ─────────────────────────────────────────────────────────────────

export async function upsertProfile(
  profile: UserProfile,
  condition: string | null
): Promise<DbWriteResult> {
  return writeWithQueue("profile", { profile, condition }, async (userId) => {
    await upsertRows("user_profiles", {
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
      glucose_unit: profile.glucoseUnit,
      bp_systolic_target: profile.bpSystolicTarget,
      bp_diastolic_target: profile.bpDiastolicTarget,
      alert_sensitivity: profile.alertSensitivity,
      caregiver_name: profile.caregiverName,
      caregiver_phone: profile.caregiverPhone,
      caregiver_email: profile.caregiverEmail,
      caregivers: profile.caregivers ?? [],
      caregiver_contact_method: profile.caregiverContactMethod,
      doctor_name: profile.doctorName,
      doctor_phone: profile.doctorPhone,
      condition_answers: profile.conditionAnswers,
      pin_enabled: profile.pinEnabled,
      notifications_enabled: profile.notificationsEnabled,
      is_pro: profile.subscriptionType !== "free" && (!profile.subscriptionExpiry || profile.subscriptionExpiry > Date.now()),
      updated_at: new Date().toISOString(),
    });
  });
}

export async function fetchProfile(): Promise<{
  profile: Partial<UserProfile>;
  condition: string | null;
} | null> {
  const userId = await getUserId();
  if (!userId) return null;
  const { data, error } = await supabase
    .from("user_profiles")
    .select("*")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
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
      glucoseUnit: data.glucose_unit ?? undefined,
      bpSystolicTarget: data.bp_systolic_target,
      bpDiastolicTarget: data.bp_diastolic_target,
      alertSensitivity: data.alert_sensitivity,
      caregiverName: data.caregiver_name,
      caregiverPhone: data.caregiver_phone,
      caregiverEmail: data.caregiver_email ?? "",
      caregivers: Array.isArray(data.caregivers) ? data.caregivers : [],
      caregiverContactMethod: data.caregiver_contact_method,
      doctorName: data.doctor_name,
      doctorPhone: data.doctor_phone || "",
      conditionAnswers: data.condition_answers ?? {},
      pinEnabled: data.pin_enabled,
      notificationsEnabled: data.notifications_enabled,
    },
  };
}

// ─── Glucose readings ─────────────────────────────────────────────────────────

function glucoseRow(reading: GlucoseReading, userId: string): Record<string, unknown> {
  return {
    id: reading.id,
    user_id: userId,
    value: reading.value,
    timestamp: reading.timestamp,
    meal_context: reading.mealContext ?? null,
    notes: reading.notes ?? null,
    insulin_dose: reading.insulinDose ?? null,
    carbs_grams: reading.carbsGrams ?? null,
    updated_at: new Date().toISOString(),
    deleted_at: null,
  };
}

export async function insertGlucoseReading(reading: GlucoseReading): Promise<DbWriteResult> {
  return writeWithQueue("glucose", reading, async (userId) => {
    await upsertRows("glucose_readings", glucoseRow(reading, userId));
  });
}

export async function upsertGlucoseReadingsBatch(
  readings: GlucoseReading[]
): Promise<DbWriteResult> {
  const userId = await getUserId();
  if (!userId) return { ok: false, queued: false, reason: "no_session" };
  readings = withoutDemo(readings);
  readings = withoutDemo(readings);
  if (!readings.length) return OK;
  for (let i = 0; i < readings.length; i += PAGE_SIZE) {
    await upsertRows(
      "glucose_readings",
      readings.slice(i, i + PAGE_SIZE).map((r) => glucoseRow(r, userId))
    );
  }
  return OK;
}

export async function deleteGlucoseReadingDB(id: string): Promise<DbWriteResult> {
  return deleteWithTombstone("glucose", id);
}

export async function fetchGlucoseReadings(
  limit?: number
): Promise<Array<WithUpdatedAt<GlucoseReading>>> {
  const userId = await getUserId();
  if (!userId) return [];
  const rows = await fetchAllRows("glucose_readings", userId, "timestamp", false, limit);
  return rows.map((r) => ({
    id: String(r.id),
    value: Number(r.value),
    timestamp: Number(r.timestamp),
    mealContext: (r.meal_context as GlucoseReading["mealContext"]) ?? undefined,
    notes: (r.notes as string) ?? undefined,
    insulinDose: (r.insulin_dose as number) ?? undefined,
    carbsGrams: (r.carbs_grams as number) ?? undefined,
    updatedAt: updatedAtMs(r),
  }));
}

// ─── BP readings ──────────────────────────────────────────────────────────────

function bpRow(reading: BPReading, userId: string): Record<string, unknown> {
  return {
    id: reading.id,
    user_id: userId,
    systolic: reading.systolic,
    diastolic: reading.diastolic,
    pulse: reading.pulse ?? null,
    timestamp: reading.timestamp,
    notes: reading.notes ?? null,
    arm: reading.arm ?? null,
    position: reading.position ?? "sitting",
    updated_at: new Date().toISOString(),
    deleted_at: null,
  };
}

export async function insertBPReading(reading: BPReading): Promise<DbWriteResult> {
  return writeWithQueue("bp", reading, async (userId) => {
    await upsertRows("bp_readings", bpRow(reading, userId));
  });
}

export async function upsertBPReadingsBatch(readings: BPReading[]): Promise<DbWriteResult> {
  const userId = await getUserId();
  if (!userId) return { ok: false, queued: false, reason: "no_session" };
  if (!readings.length) return OK;
  for (let i = 0; i < readings.length; i += PAGE_SIZE) {
    await upsertRows(
      "bp_readings",
      readings.slice(i, i + PAGE_SIZE).map((r) => bpRow(r, userId))
    );
  }
  return OK;
}

export async function deleteBPReadingDB(id: string): Promise<DbWriteResult> {
  return deleteWithTombstone("bp", id);
}

export async function fetchBPReadings(
  limit?: number
): Promise<Array<WithUpdatedAt<BPReading>>> {
  const userId = await getUserId();
  if (!userId) return [];
  const rows = await fetchAllRows("bp_readings", userId, "timestamp", false, limit);
  return rows.map((r) => ({
    id: String(r.id),
    systolic: Number(r.systolic),
    diastolic: Number(r.diastolic),
    pulse: (r.pulse as number) ?? undefined,
    timestamp: Number(r.timestamp),
    notes: (r.notes as string) ?? undefined,
    arm: (r.arm as BPReading["arm"]) ?? undefined,
    position: (r.position as BPReading["position"]) ?? undefined,
    updatedAt: updatedAtMs(r),
  }));
}

// ─── Symptom entries ──────────────────────────────────────────────────────────

function symptomRow(entry: SymptomEntry, userId: string): Record<string, unknown> {
  return {
    id: entry.id,
    user_id: userId,
    symptoms: entry.symptoms,
    severity: entry.severity,
    timestamp: entry.timestamp,
    notes: entry.notes ?? null,
    updated_at: new Date().toISOString(),
    deleted_at: null,
  };
}

export async function insertSymptomEntry(entry: SymptomEntry): Promise<DbWriteResult> {
  return writeWithQueue("symptom", entry, async (userId) => {
    await upsertRows("symptom_entries", symptomRow(entry, userId));
  });
}

export async function upsertSymptomEntriesBatch(
  entries: SymptomEntry[]
): Promise<DbWriteResult> {
  const userId = await getUserId();
  if (!userId) return { ok: false, queued: false, reason: "no_session" };
  entries = withoutDemo(entries);
  if (!entries.length) return OK;
  for (let i = 0; i < entries.length; i += PAGE_SIZE) {
    await upsertRows(
      "symptom_entries",
      entries.slice(i, i + PAGE_SIZE).map((e) => symptomRow(e, userId))
    );
  }
  return OK;
}

export async function deleteSymptomEntryDB(id: string): Promise<DbWriteResult> {
  return deleteWithTombstone("symptom", id);
}

export async function fetchSymptomEntries(
  limit?: number
): Promise<Array<WithUpdatedAt<SymptomEntry>>> {
  const userId = await getUserId();
  if (!userId) return [];
  const rows = await fetchAllRows("symptom_entries", userId, "timestamp", false, limit);
  return rows.map((r) => ({
    id: String(r.id),
    symptoms: Array.isArray(r.symptoms) ? (r.symptoms as string[]) : [],
    severity: (Number(r.severity) || 1) as SymptomEntry["severity"],
    timestamp: Number(r.timestamp),
    notes: (r.notes as string) ?? undefined,
    updatedAt: updatedAtMs(r),
  }));
}

// ─── Medications ──────────────────────────────────────────────────────────────

function medicationRow(medication: Medication, userId: string): Record<string, unknown> {
  return {
    id: medication.id,
    user_id: userId,
    name: medication.name,
    dosage: medication.dosage,
    frequency: medication.frequency,
    times: medication.times,
    taken: medication.taken,
    type: medication.type ?? null,
    updated_at: new Date().toISOString(),
    deleted_at: null,
  };
}

export async function upsertMedications(
  medications: Medication[]
): Promise<DbWriteResult> {
  medications = withoutDemo(medications);
  if (!medications.length) return OK;
  const userId = await getUserId();
  if (!userId) {
    // Offline/local med edits enqueue like readings do (audit #11).
    for (const medication of medications) await enqueue("medication", medication, LOCAL_OWNER);
    return { ok: false, queued: true, reason: "no_session" };
  }
  try {
    for (let i = 0; i < medications.length; i += PAGE_SIZE) {
      await upsertRows(
        "medications",
        medications.slice(i, i + PAGE_SIZE).map((m) => medicationRow(m, userId))
      );
    }
    return OK;
  } catch (error) {
    for (const medication of medications) await enqueue("medication", medication, userId);
    throw error;
  }
}

export async function fetchMedications(): Promise<Array<WithUpdatedAt<Medication>>> {
  const userId = await getUserId();
  if (!userId) return [];
  const rows = await fetchAllRows("medications", userId, "created_at", true);
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name ?? ""),
    dosage: String(r.dosage ?? ""),
    frequency: String(r.frequency ?? ""),
    times: Array.isArray(r.times) ? (r.times as string[]) : [],
    taken: (r.taken as Medication["taken"]) ?? {},
    type: (r.type as Medication["type"]) ?? undefined,
    updatedAt: updatedAtMs(r),
  }));
}

export async function deleteMedication(id: string): Promise<DbWriteResult> {
  return deleteWithTombstone("medication", id);
}

// ─── Alerts ───────────────────────────────────────────────────────────────────

function alertRow(alert: Alert, userId: string): Record<string, unknown> {
  return {
    id: alert.id,
    user_id: userId,
    level: alert.level,
    message: alert.message,
    timestamp: alert.timestamp,
    read: alert.read,
    glucose_value: alert.glucoseValue ?? null,
    systolic: alert.systolic ?? null,
    diastolic: alert.diastolic ?? null,
    updated_at: new Date().toISOString(),
    deleted_at: null,
  };
}

export async function insertAlert(alert: Alert): Promise<DbWriteResult> {
  return writeWithQueue("alert", alert, async (userId) => {
    await upsertRows("alerts", alertRow(alert, userId));
  });
}

export async function upsertAlertsBatch(alerts: Alert[]): Promise<DbWriteResult> {
  const userId = await getUserId();
  if (!userId) return { ok: false, queued: false, reason: "no_session" };
  alerts = withoutDemo(alerts);
  if (!alerts.length) return OK;
  for (let i = 0; i < alerts.length; i += PAGE_SIZE) {
    await upsertRows(
      "alerts",
      alerts.slice(i, i + PAGE_SIZE).map((a) => alertRow(a, userId))
    );
  }
  return OK;
}

export async function fetchAlerts(
  limit?: number
): Promise<Array<WithUpdatedAt<Alert>>> {
  const userId = await getUserId();
  if (!userId) return [];
  const rows = await fetchAllRows("alerts", userId, "timestamp", false, limit);
  return rows.map((r) => ({
    id: String(r.id),
    level: r.level as Alert["level"],
    message: String(r.message ?? ""),
    timestamp: Number(r.timestamp),
    read: Boolean(r.read),
    glucoseValue: (r.glucose_value as number) ?? undefined,
    systolic: (r.systolic as number) ?? undefined,
    diastolic: (r.diastolic as number) ?? undefined,
    updatedAt: updatedAtMs(r),
  }));
}

export async function markAlertReadDB(id: string): Promise<DbWriteResult> {
  const userId = await getUserId();
  if (!userId) return { ok: false, queued: false, reason: "no_session" };
  const { error } = await supabase
    .from("alerts")
    .update({ read: true })
    .eq("id", id)
    .eq("user_id", userId);
  if (error) throw error;
  return OK;
}

export async function clearAlertsDB(): Promise<DbWriteResult> {
  const userId = await getUserId();
  if (!userId) return { ok: false, queued: false, reason: "no_session" };
  const { error } = await supabase.from("alerts").delete().eq("user_id", userId);
  if (error) throw error;
  return OK;
}

// ─── Merge restore ────────────────────────────────────────────────────────────

/**
 * Union local + remote by id. Conflict rules, in order:
 * 1. Tombstoned ids are excluded (unless re-created after the deletion).
 * 2. Ids with a pending sync op keep the local version (unsynced edit).
 * 3. Otherwise the later updatedAt wins; ties/no timestamps keep remote
 *    for medications (mutable) and local for readings/alerts/symptoms.
 * Alert `read` is OR-ed so a read alert never resurrects as unread.
 */
export function mergeById<T extends { id: string; timestamp?: number }>(
  local: T[],
  remote: Array<WithUpdatedAt<T>>,
  options: {
    tombstones?: Tombstone[];
    pendingIds?: Set<string>;
    preferRemoteOnTie?: boolean;
  } = {}
): T[] {
  const tombstoneById = new Map((options.tombstones ?? []).map((t) => [t.id, t.deletedAt]));
  const byId = new Map<string, T>();

  for (const item of remote) {
    const deletedAt = tombstoneById.get(item.id);
    if (deletedAt !== undefined && (item.updatedAt ?? 0) <= deletedAt) continue;
    byId.set(item.id, item);
  }
  for (const item of local) {
    const deletedAt = tombstoneById.get(item.id);
    const localUpdatedAt = (item as WithUpdatedAt<T>).updatedAt ?? item.timestamp ?? 0;
    if (deletedAt !== undefined && localUpdatedAt <= deletedAt) continue;
    const existing = byId.get(item.id) as WithUpdatedAt<T> | undefined;
    if (!existing) {
      byId.set(item.id, item);
      continue;
    }
    let winner: T;
    if (options.pendingIds?.has(item.id)) {
      winner = item;
    } else if (existing.updatedAt !== undefined && localUpdatedAt > existing.updatedAt) {
      winner = item;
    } else if (existing.updatedAt !== undefined && localUpdatedAt < existing.updatedAt) {
      winner = existing;
    } else {
      winner = options.preferRemoteOnTie ? existing : item;
    }
    const winnerRecord = winner as Record<string, unknown>;
    const existingRecord = existing as Record<string, unknown>;
    const itemRecord = item as Record<string, unknown>;
    if ("read" in winnerRecord) {
      winner = { ...winner, read: Boolean(existingRecord.read) || Boolean(itemRecord.read) };
    }
    byId.set(item.id, winner);
  }
  return [...byId.values()].sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0));
}

async function readLocalArray<T>(key: string): Promise<T[]> {
  const raw = await AsyncStorage.getItem(key).catch(() => null);
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) throw new Error("local list not an array");
    return withoutDemo(parsed as T[]);
  } catch {
    await preserveCorrupt(key, raw);
    return [];
  }
}

/**
 * Fetch cloud data and merge it with what is already on this device.
 * Local data is only merged when it plausibly belongs to this account
 * (same cloudUserId, or none recorded yet) and is not demo seed data —
 * merging a previous user's or demo readings into an account would be a
 * privacy/correctness bug of its own.
 */
export async function fetchAllUserData() {
  const userId = await getUserId();
  const [profileRes, glucose, bp, symptoms, meds, alerts] = await Promise.all([
    fetchProfile(),
    fetchGlucoseReadings(),
    fetchBPReadings(),
    fetchSymptomEntries(),
    fetchMedications(),
    fetchAlerts(),
  ]);

  const [storedCloudUserId, envModeRaw] = await AsyncStorage.multiGet([
    "cloudUserId",
    "envMode",
  ]).then((pairs) => pairs.map(([, value]) => value));
  const localBelongsToUser =
    Boolean(userId) && (!storedCloudUserId || storedCloudUserId === userId);
  const isDemo = envModeRaw ? envModeRaw.includes("demo") : false;
  const mergeLocal = localBelongsToUser && !isDemo;

  // Tombstones from a previous account / demo session must not delete or
  // suppress this account's records, and are left stored, not reconciled
  // (reconciling would clear them under the wrong user).
  const pendingTombstones =
    userId && mergeLocal ? await reconcileTombstones(userId) : [];
  const tombstonesFor = (type: Tombstone["type"]) =>
    pendingTombstones.filter((t) => t.type === type);

  // Only this account's queued ops may influence the merge (a previous
  // account's pending profile/readings must not leak into this restore).
  const queue = userId ? await getSyncQueue(userId).catch(() => []) : [];
  const pendingIdsFor = (type: string) =>
    new Set(
      queue
        .filter((op) => op.type === type && op.data && typeof op.data.id === "string")
        .map((op) => op.data.id as string)
    );

  const [localGlucose, localBp, localSymptoms, localMeds, localAlerts] = mergeLocal
    ? await Promise.all([
        readLocalArray<GlucoseReading>("glucoseReadings"),
        readLocalArray<BPReading>("bpReadings"),
        readLocalArray<SymptomEntry>("symptomEntries"),
        readLocalArray<Medication>("medications"),
        readLocalArray<Alert>("alerts"),
      ])
    : [[], [], [], [], []];

  // A pending profile edit beats the cloud copy until it syncs.
  const pendingProfileOp = queue.find((op) => op.type === "profile");
  const effectiveProfileRes =
    pendingProfileOp && pendingProfileOp.data?.profile
      ? {
          profile: pendingProfileOp.data.profile as Partial<UserProfile>,
          condition: (pendingProfileOp.data.condition as string | null) ?? profileRes?.condition ?? null,
        }
      : profileRes;

  const syncStatus = await getSyncQueueStatus().catch(() => null);

  return {
    profileRes: effectiveProfileRes,
    glucose: mergeById(localGlucose, glucose, {
      tombstones: tombstonesFor("glucose"),
      pendingIds: pendingIdsFor("glucose"),
    }),
    bp: mergeById(localBp, bp, {
      tombstones: tombstonesFor("bp"),
      pendingIds: pendingIdsFor("bp"),
    }),
    symptoms: mergeById(localSymptoms, symptoms, {
      tombstones: tombstonesFor("symptom"),
      pendingIds: pendingIdsFor("symptom"),
    }),
    meds: mergeById(localMeds, meds, {
      tombstones: tombstonesFor("medication"),
      pendingIds: pendingIdsFor("medication"),
      preferRemoteOnTie: true,
    }).sort((a, b) => a.name.localeCompare(b.name)),
    alerts: mergeById(localAlerts, alerts, {
      tombstones: tombstonesFor("alert"),
      pendingIds: pendingIdsFor("alert"),
    }),
    syncStatus,
  };
}
