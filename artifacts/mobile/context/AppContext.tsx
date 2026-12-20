import AsyncStorage from "@react-native-async-storage/async-storage";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { Alert as RNAlert, AppState as RNAppState } from "react-native";
import * as Linking from "expo-linking";
import { ConditionType, getConditionConfig } from "@/constants/conditions";
import { askAI as askAIService, parseVoiceLog, AIResponse, ApiMode } from "@/services/aiService";
import { GlucoseUnit, convertToStore, convertToDisplay, formatGlucose, voiceGlucoseToMgDl, migrateGlucoseUnit, DEFAULT_GLUCOSE_UNIT } from "@/lib/units";
import {
  glucoseAlertLevel, bpAlertLevel, glucoseRiskLevel, bpRiskLevel,
  validGlucoseReadings, validBPReadings, latestReading, sortedDesc,
  isPlausibleGlucoseMgDl, isPlausibleBP, isPlausibleInsulinDose, isPlausibleCarbs,
  sanitizeThresholds, sanitizeBPTargets, medicationAdherence, localDateKey,
  generateId as clinicalGenerateId, hashPin, isWeakPin, parseValidTime,
} from "@/lib/clinical";
import { supabase } from "@/lib/supabase";
import { parseAuthDeepLink, shouldPreserveLocalData } from "@/lib/emailAuth";
import { savePushToken, deletePushToken, fetchMyCaregiverLinks } from "@/lib/caregiverLinks";
import { Platform } from "react-native";
import {
  fetchAllUserData,
  insertGlucoseReading,
  insertBPReading,
  insertSymptomEntry,
  insertAlert,
  markAlertReadDB,
  clearAlertsDB,
  upsertMedications,
  upsertGlucoseReadingsBatch,
  upsertBPReadingsBatch,
  upsertSymptomEntriesBatch,
  upsertAlertsBatch,
  deleteMedication,
  deleteGlucoseReadingDB,
  deleteBPReadingDB,
  deleteSymptomEntryDB,
  upsertProfile,
} from "@/services/db";
import { saveSecure, clearAllSecure } from "@/lib/secureStorage";
import { getStoredPin, savePinVerified, deleteStoredPin } from "@/lib/pinStorage";
import { buildBackup, parseBackup, mergeBackupList, BACKUP_LAST_EXPORT_KEY } from "@/lib/backup";
import { getHydrationHistory } from "@/lib/hydration";
import { addToSyncQueue, getSyncQueue, getSyncQueueStatus, removeFromSyncQueue, incrementRetryCount, clearSyncQueue, clearSyncQueueForOtherOwners, setSyncQueueOwner, retryFailedOperations, SyncOperation } from "@/lib/syncQueue";
import {
  registerForPushNotificationsAsync,
  getPushRegistrationError,
  scheduleMedicationReminder,
  cancelAllNotifications,
  cancelMedicationReminders,
  scheduleCheckInReminder,
  snoozeMedicationReminder,
  askPatientAreYouOkay,
  scheduleWeeklyHelperSummary
} from "@/lib/notifications";
import { broadcastEmergencyAlert, EmergencyContact, SOSResult } from "@/services/emergencyService";
import { HealthBridge } from "@/lib/health";
import { classifyPurchaseFailure, PurchaseOutcome } from "@/lib/purchaseResult";
import {
  countryByIso,
  deriveDefaultCountryIso,
  EMERGENCY_COUNTRY_STORAGE_KEY,
  emergencyNumberForCountry,
  parseStoredEmergencyCountry,
  serializeEmergencyCountry,
} from "@/lib/emergencyNumber";
import { generatePrediction } from "@/services/predictionService";
import { analyzeLabResult } from "@/services/labAnalysisService";
// Note: Purchases are handled via dynamic imports to prevent Web crashes

export type UserRole = "user" | "agent" | "admin" | "helper";
export type CaregiverContactMethod = "sms" | "call" | "both" | "in_app";
export type AuthMode = "local" | "account";

export interface SupportAgent {
  id: string;
  name: string;
  role: "health_coach" | "peer_support" | "nurse" | "admin";
  bio: string;
  avatarColor: string;
  online: boolean;
  responseTimeMin: number;
  conditions: ConditionType[];
}

// No invented clinicians: support agents only exist if really configured.
const DEFAULT_AGENTS: SupportAgent[] = [];

export type AlertLevel = "low" | "medium" | "critical" | "normal";
export type TrendDirection =
  | "rising"
  | "falling"
  | "stable"
  | "rising_fast"
  | "falling_fast";

export interface GlucoseReading {
  /** Demo seed data: never uploaded to an account. */
  isDemo?: boolean;
  id: string;
  /** HealthKit sample id when imported; used to dedupe re-imports. */
  sourceId?: string;
  value: number;
  timestamp: number;
  notes?: string;
  mealContext?: "before_meal" | "after_meal" | "fasting" | "bedtime";
  insulinDose?: number;
  carbsGrams?: number;
}

export interface BPReading {
  /** Demo seed data: never uploaded to an account. */
  isDemo?: boolean;
  id: string;
  sourceId?: string;
  systolic: number;
  diastolic: number;
  pulse?: number;
  timestamp: number;
  notes?: string;
  arm?: "left" | "right";
  position?: "sitting" | "standing" | "lying";
}

/** Insulin/meal events — deliberately NOT glucose readings (no fake 0 mg/dL). */
export interface HealthEvent {
  id: string;
  kind: "insulin" | "meal" | "a1c";
  timestamp: number;
  notes?: string;
  insulinDose?: number;
  insulinType?: string;
  carbsGrams?: number;
  food?: string;
  a1cValue?: number;
}

export interface SymptomEntry {
  id: string;
  symptoms: string[];
  severity: 1 | 2 | 3;
  timestamp: number;
  notes?: string;
}

export interface Medication {
  /** Demo seed data: never uploaded to an account. */
  isDemo?: boolean;
  id: string;
  name: string;
  dosage: string;
  frequency: string;
  times: string[];
  taken: { [date: string]: boolean[] };
  type?: "insulin" | "oral_diabetes" | "bp_med" | "other";
}

export interface Alert {
  id: string;
  level: AlertLevel;
  message: string;
  timestamp: number;
  read: boolean;
  glucoseValue?: number;
  systolic?: number;
  diastolic?: number;
}

export interface Caregiver {
  id: string;
  name: string;
  phone: string;
  email?: string;
}

export interface UserProfile {
  name: string;
  age: number;
  weight: number;
  height: number;
  diagnosisYear?: number;
  // Glucose thresholds
  glucoseBaseline: number;
  lowThreshold: number;
  highThreshold: number;
  glucoseUnit: GlucoseUnit;
  // BP thresholds
  bpSystolicTarget: number;
  bpDiastolicTarget: number;
  // Alert settings
  alertSensitivity: "low" | "medium" | "high";
  // Caregiver
  caregiverName: string;
  caregiverPhone: string;
  caregiverEmail: string;
  caregivers: Caregiver[];
  caregiverContactMethod: CaregiverContactMethod;
  doctorName: string;
  doctorPhone: string;
  // Condition-specific answers
  conditionAnswers: Record<string, string | string[]>;
  // App settings
  pinEnabled: boolean;
  /** In-app large text for Learn/Settings/alerts (system scaling still applies). */
  largeText?: boolean;
  // ISSUE-002: pin is intentionally NOT stored here — it lives only in SecureStore
  notificationsEnabled: boolean;
  subscriptionType: "free" | "monthly" | "annual";
  subscriptionExpiry?: number;
}

export type EnvMode = "demo" | "production";

export interface AppState {
  isOnboarded: boolean;
  isAuthenticated: boolean;
  envMode: EnvMode;
  condition: ConditionType | null;
  phoneNumber: string;
  profile: UserProfile;
  glucoseReadings: GlucoseReading[];
  healthEvents: HealthEvent[];
  bpReadings: BPReading[];
  symptomEntries: SymptomEntry[];
  medications: Medication[];
  alerts: Alert[];
  isOffline: boolean;
  isSyncing: boolean;
  pendingSyncCount: number;
  isLoading: boolean;
  apiMode: ApiMode;
  apiKey: string;
  tourCompleted: boolean;
  userRole: UserRole;
  agents: SupportAgent[];
  // Auth & security
  authMode: AuthMode;
  isLocked: boolean;
  // Cloud sync
  cloudUserId: string | null;
  lastSyncedAt: number | null;
  syncEnabled: boolean;
  isPro: boolean;
  /** Promo-code unlock for the signed-in account (separate from store PRO). */
  promoPro: boolean;
  /** A local (on-phone) promo code has been created on this phone. */
  localPromoSet: boolean;
  /** True only with a signed-in account: automatic caregiver alerts can send. */
  automaticAlertsAvailable: boolean;
  /** Plain warning for local-mode users, for caregiver/settings screens. */
  automaticAlertsWarning: string | null;
  /** Local-only data warning + backup prompt copy for settings screens. */
  localBackupWarning: string | null;
  /** Last backup export time (ms), for staleness banner. */
  lastBackupExportAt: number | null;
  /** A PIN was expected (cloud profile / missing storage) but this device has none: set a NEW PIN here. */
  pinSetupNeeded: boolean;
  /** ISO country for the emergency number (or "OTHER" = 112 fallback). */
  emergencyCountry: string;
  /** A password-recovery deep link was opened: route to /auth reset form. */
  passwordResetPending: boolean;
  /** Honest error from an expired/invalid auth email link, shown on /auth. */
  authLinkError: string | null;
}

interface AppContextType extends AppState {
  /** Emergency number for emergencyCountry, e.g. GH 112, US 911, AU 000. */
  emergencyNumber: string;
  /** Persist the user's country choice (Settings / signup). */
  setEmergencyCountry: (iso: string) => void;
  setOnboarded: (v: boolean) => void;
  setAuthenticated: (v: boolean) => void;
  setCondition: (c: ConditionType) => void;
  setPhoneNumber: (v: string) => void;
  updateProfile: (updates: Partial<UserProfile>) => void;
  // Glucose
  addGlucoseReading: (
    value: number,
    mealContext?: GlucoseReading["mealContext"],
    notes?: string,
    insulinDose?: number,
    carbsGrams?: number,
    options?: { eventKey?: string; showDispatchResult?: boolean }
  ) => boolean;
  addHealthEvent: (event: Omit<HealthEvent, "id" | "timestamp">) => boolean;
  getLatestGlucose: () => GlucoseReading | null;
  getGlucoseTrend: () => TrendDirection;
  getGlucoseRiskLevel: () => number;
  getGlucoseAlertLevel: (value: number, mealContext?: GlucoseReading["mealContext"]) => AlertLevel;
  deleteGlucoseReading: (id: string) => void;
  // BP
  addBPReading: (
    systolic: number,
    diastolic: number,
    pulse?: number,
    notes?: string,
    position?: "sitting" | "standing" | "lying",
    options?: { eventKey?: string; showDispatchResult?: boolean }
  ) => boolean;
  getLatestBP: () => BPReading | null;
  getBPTrend: () => TrendDirection;
  getBPRiskLevel: () => number;
  getBPAlertLevel: (systolic: number, diastolic: number) => AlertLevel;
  deleteBPReading: (id: string) => void;
  // Symptoms
  addSymptomEntry: (symptoms: string[], severity: 1 | 2 | 3, notes?: string) => boolean;
  deleteSymptomEntry: (id: string) => void;
  // Alerts
  addAlert: (alert: Omit<Alert, "id" | "timestamp" | "read">) => void;
  markAlertRead: (id: string) => void;
  clearAlerts: () => void;
  clearAllData: () => Promise<void>;
  // Medications
  addMedication: (med: Omit<Medication, "id" | "taken">) => void;
  removeMedication: (medId: string) => void;
  toggleMedicationTaken: (medId: string, date: string, index: number) => void;
  /** Null when no meds / no doses due yet — never a fabricated 100%. */
  getMedicationAdherence: () => number | null;
  // Utils
  getPrimaryRiskLevel: () => number;
  getConditionConfig: () => ReturnType<typeof getConditionConfig>;
  logout: (opts?: { keepLocalData?: boolean }) => Promise<void>;
  deleteAccount: () => Promise<{ ok: boolean; message: string }>;
  resetSetup: () => void;
  setApiMode: (mode: ApiMode) => void;
  setApiKey: (key: string) => void;
  completeTour: () => void;
  resetTour: () => void;
  setUserRole: (role: UserRole) => void;
  addAgent: (agent: Omit<SupportAgent, "id">) => void;
  removeAgent: (id: string) => void;
  askAI: (message: string) => Promise<AIResponse>;
  notifyCaregiver: (message: string, level?: string, eventKey?: string) => Promise<{ ok: boolean; via: string; message: string }>;
  /** JSON backup of ALL local data via share sheet (local-mode phone-change survival). */
  exportBackup: () => Promise<{ ok: boolean; message: string }>;
  /** Pick a HEEDKEA backup file and merge it in (never wipes device data). */
  importBackup: () => Promise<{ ok: boolean; message: string }>;
  // Auth & security
  setAuthMode: (mode: AuthMode) => void;
  /** Returns false (and stores nothing) for weak PINs. */
  setPin: (pin: string) => Promise<boolean>;
  lock: () => void;
  unlock: () => void;
  // Cloud sync
  setCloudUserId: (id: string) => void;
  /**
   * Finish any account sign-in (email, phone, confirmation link) the same
   * way: preserve first-account local data, restore cloud, mark signed in.
   */
  completeAccountSignIn: (userId: string) => Promise<void>;
  clearPasswordReset: () => void;
  clearAuthLinkError: () => void;
  dismissPinSetup: () => void;
  setSyncEnabled: (v: boolean) => void;
  syncToCloud: () => Promise<{ ok: boolean; message: string }>;
  restoreFromCloud: (userId?: string) => Promise<{ ok: boolean; message: string }>;
  setIsPro: (v: boolean, type?: "monthly" | "annual") => void;
  /** Distinct failure codes: unavailable vs nothing-to-restore vs cancelled. */
  purchasePro: (pack: any) => Promise<PurchaseOutcome>;
  restorePro: () => Promise<PurchaseOutcome>;
  /** Redeem a developer promo code; unlocks PRO for this account. */
  redeemPromoCode: (code: string) => Promise<{ ok: boolean; message: string }> ;
  /** Create/change the local promo code. Change needs the current code. */
  setLocalPromoCode: (code: string, currentCode?: string) => Promise<{ ok: boolean; message: string }>;
  setGlucoseUnit: (unit: GlucoseUnit) => void;
  setEnvMode: (mode: EnvMode) => void;
  exportDataAsCSV: () => Promise<void>;
  processVoiceCommand: (transcript: string) => Promise<{ ok: boolean; message: string }>;
  broadcastEmergency: (message: string, value: string, options?: { force?: boolean; eventKey?: string; locationAddress?: string }) => Promise<SOSResult>;
  // Professional Services
  syncHealthData: () => Promise<{ success: boolean; count: number; message: string }>;
  getForecast: () => Promise<any>;
  analyzeDocument: (base64: string, mime: string) => Promise<any>;
}

const defaultProfile: UserProfile = {
  name: "",
  age: 45,
  weight: 75,
  height: 170,
  glucoseBaseline: 120,
  lowThreshold: 70,
  highThreshold: 180,
  glucoseUnit: DEFAULT_GLUCOSE_UNIT,
  bpSystolicTarget: 130,
  bpDiastolicTarget: 80,
  alertSensitivity: "medium",
  caregiverContactMethod: "sms",
  caregiverName: "",
  caregiverPhone: "",
  caregiverEmail: "",
  doctorName: "",
  doctorPhone: "",
  conditionAnswers: {},
  pinEnabled: false,
  largeText: false,
  notificationsEnabled: true,
  subscriptionType: "free",
  caregivers: [],
};

const AppContext = createContext<AppContextType | null>(null);

const generateId = clinicalGenerateId;

const defaultState: AppState = {
  isOnboarded: false,
  isAuthenticated: false,
  condition: null,
  phoneNumber: "",
  profile: defaultProfile,
  glucoseReadings: [],
  healthEvents: [],
  bpReadings: [],
  symptomEntries: [],
  medications: [],
  alerts: [],
  pendingSyncCount: 0,
  isLoading: true,
  isSyncing: false,
  isOffline: false,
  apiMode: "live",
  apiKey: "", // AI keys live on the api-server only (audit #6); legacy field kept empty
  tourCompleted: false,
  userRole: "user",
  agents: DEFAULT_AGENTS,
  authMode: "local",
  cloudUserId: null,
  lastBackupExportAt: null,
  lastSyncedAt: null,
  syncEnabled: true,
  isPro: false,
  promoPro: false,
  localPromoSet: false,
  automaticAlertsAvailable: false,
  automaticAlertsWarning:
    "Automatic caregiver alerts need a HEEDKEA account. Without one, HEEDKEA prepares a WhatsApp/SMS message for you to press Send yourself — nobody is alerted until you do.",
  localBackupWarning:
    "You are using HEEDKEA without an account, so your data lives only on this phone. If the phone is lost or replaced, your readings, medications and caregivers are gone unless you export a backup file and keep it somewhere safe.",
  pinSetupNeeded: false,
  emergencyCountry:
    deriveDefaultCountryIso({
      locale: (() => { try { return Intl.DateTimeFormat().resolvedOptions().locale; } catch { return null; } })(),
      timezone: (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return null; } })(),
    }) ?? "OTHER",
  isLocked: false,
  envMode: "production",
  passwordResetPending: false,
  authLinkError: null,
};

/**
 * Preserve a corrupt storage blob under `<key>_corrupt_backup` before any
 * later write can overwrite it — the blob may be the only copy of the
 * user's records and must stay recoverable, never silently destroyed.
 */
function preserveCorruptBlob(key: string, raw: string): void {
  const backupKey = `${key}_corrupt_backup`;
  AsyncStorage.getItem(backupKey)
    .then((existing) => {
      if (existing === raw) return;
      return AsyncStorage.setItem(existing ? `${backupKey}_${Date.now()}` : backupKey, raw);
    })
    .catch(() => {});
}

function safeParse<T>(raw: string | null | undefined, fallback: T, key?: string): T {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed === null || parsed === undefined ? fallback : parsed;
  } catch {
    if (key) preserveCorruptBlob(key, raw);
    return fallback; // one corrupt key must not nuke the whole session
  }
}
const safeArray = <T,>(raw: string | null | undefined, key?: string): T[] => {
  const parsed = safeParse<unknown>(raw, [], key);
  if (!Array.isArray(parsed)) {
    if (key && raw) preserveCorruptBlob(key, raw);
    return [];
  }
  return parsed as T[];
};


/** Cloud null/undefined fields must never overwrite local profile values. */
function stripNullFields<T extends Record<string, unknown>>(obj: T | null | undefined): Partial<T> {
  const out: Record<string, unknown> = {};
  if (!obj) return out as Partial<T>;
  for (const [k, v] of Object.entries(obj)) {
    if (v !== null && v !== undefined) out[k] = v;
  }
  return out as Partial<T>;
}

function mergeCloudProfile(local: UserProfile, cloud: Partial<UserProfile> | null | undefined): UserProfile {
  const m = { ...defaultProfile, ...local, ...stripNullFields(cloud as Record<string, unknown>), pinEnabled: local.pinEnabled } as UserProfile;
  return {
    ...m,
    ...sanitizeThresholds(m.lowThreshold, m.highThreshold),
    ...sanitizeBPTargets(m.bpSystolicTarget, m.bpDiastolicTarget),
    glucoseUnit: m.glucoseUnit === "mg/dL" || m.glucoseUnit === "mmol/L" ? m.glucoseUnit : local.glucoseUnit,
    caregivers: Array.isArray(m.caregivers) ? m.caregivers : local.caregivers,
  };
}

/* Health events (insulin/meal) cloud sync — table added in supabase_schema.sql.
   Tolerates the table not existing yet (schema not re-run): returns null. */
async function fetchHealthEventsCloud(userId: string): Promise<HealthEvent[] | null> {
  const rows: any[] = [];
  let from = 0;
  for (;;) {
    const { data, error } = await supabase
      .from("health_events").select("*").eq("user_id", userId)
      .order("timestamp", { ascending: false }).range(from, from + 499);
    if (error) return null;
    rows.push(...(data ?? []));
    if (!data || data.length < 500) break;
    from += 500;
  }
  return rows.filter((r) => !r.deleted_at).map((r) => ({
    id: String(r.id), kind: r.kind, timestamp: Number(r.timestamp),
    notes: r.notes ?? undefined, insulinDose: r.insulin_dose ?? undefined,
    insulinType: r.insulin_type ?? undefined, carbsGrams: r.carbs_grams ?? undefined,
    food: r.food ?? undefined,
  }));
}

async function upsertHealthEventsCloud(events: HealthEvent[], userId: string): Promise<boolean> {
  if (!events.length) return true;
  for (let i = 0; i < events.length; i += 500) {
    const { error } = await supabase.from("health_events").upsert(
      events.slice(i, i + 500).map((e) => ({
        id: e.id, user_id: userId, kind: e.kind, timestamp: e.timestamp,
        notes: e.notes ?? null, insulin_dose: e.insulinDose ?? null,
        insulin_type: e.insulinType ?? null, carbs_grams: e.carbsGrams ?? null,
        food: e.food ?? null, updated_at: new Date().toISOString(), deleted_at: null,
      })),
      { onConflict: "id" }
    );
    if (error) return false;
  }
  return true;
}

/** Ids soft-deleted in the cloud — a stale device must not resurrect them by batch upsert. */
async function fetchCloudDeletedIds(table: string, userId: string): Promise<Set<string>> {
  const { data, error } = await supabase
    .from(table).select("id").eq("user_id", userId).not("deleted_at", "is", null);
  if (error || !data) return new Set();
  return new Set(data.map((r: any) => String(r.id)));
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AppState>(defaultState);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    loadFromStorage();
    // Notification permission is requested just-in-time (Settings toggle /
    // first reminder), not on first launch (audit: permissions overreach).
    // Offline status: NetInfo when available, browser events on web.
    let cleanup: (() => void) | undefined;
    try {
      // Optional dependency — guarded so absence never crashes startup.
      const NetInfo = require("@react-native-community/netinfo").default;
      const unsub = NetInfo.addEventListener((s: any) => {
        setState((p) => ({ ...p, isOffline: s.isConnected === false || s.isInternetReachable === false }));
      });
      cleanup = () => unsub?.();
    } catch {
      const nav: any = (globalThis as any).navigator;
      if (nav && typeof nav.onLine === "boolean" && typeof window !== "undefined") {
        const update = () => setState((p) => ({ ...p, isOffline: !nav.onLine }));
        update();
        window.addEventListener("online", update);
        window.addEventListener("offline", update);
        cleanup = () => {
          window.removeEventListener("online", update);
          window.removeEventListener("offline", update);
        };
      }
      // Native without NetInfo: isOffline stays false (unknown), never invented.
    }
    return cleanup;
  }, []);

  // Revalidate entitlement on foreground (expiry/refund while backgrounded).
  useEffect(() => {
    const sub = RNAppState.addEventListener("change", (next) => {
      if (next !== "active") return;
      try {
        const purchases = require("@/lib/purchases");
        purchases.revalidatePro().then(async (isPro: boolean | null) => {
          if (typeof isPro === "boolean") {
            setState((p) => ({ ...p, isPro: isPro || p.promoPro }));
            await purchases.persistProState(isPro).catch(() => { });
          }
        }).catch(() => { });
      } catch { /* purchases unavailable: keep cached state */ }
    });
    return () => sub.remove();
  }, []);

  const loadFromStorage = async () => {
    try {
      const keys = [
        "isOnboarded", "isAuthenticated", "condition", "phoneNumber", "profile",
        "glucoseReadings", "healthEvents", "bpReadings", "symptomEntries", "medications", "alerts",
        "apiMode", "apiKey", "tourCompleted", "userRole", "agents",
        "authMode", "cloudUserId", "lastSyncedAt", "syncEnabled", "isPro", "promoProAccountId", "localPromoCodeHash", "localPromoPro", "envMode", EMERGENCY_COUNTRY_STORAGE_KEY, BACKUP_LAST_EXPORT_KEY,
      ];
      // Load local cache + check Supabase session in parallel
      const [results, { data: sessionData }] = await Promise.all([
        AsyncStorage.multiGet(keys),
        supabase.auth.getSession(),
      ]);
      const data: Record<string, string | null> = {};
      results.forEach(([k, v]) => { data[k] = v; });

      const updates: Partial<AppState> = { isLoading: false };
      updates.isOnboarded = safeParse(data.isOnboarded, false);
      updates.isAuthenticated = safeParse(data.isAuthenticated, false);
      if (data.condition) {
        try {
          updates.condition = JSON.parse(data.condition) as ConditionType;
        } catch {
          updates.condition = data.condition as ConditionType;
        }
      }
      if (data.phoneNumber) updates.phoneNumber = data.phoneNumber;

      if (data.profile) {
        try {
          const parsed = JSON.parse(data.profile);
          const merged = { ...defaultProfile, ...(parsed || {}) };
          updates.profile = {
            ...merged,
            ...sanitizeThresholds(merged.lowThreshold, merged.highThreshold),
            ...sanitizeBPTargets(merged.bpSystolicTarget, merged.bpDiastolicTarget),
            // Legacy profile without a unit was mg/dL — never re-label history.
            glucoseUnit: migrateGlucoseUnit(parsed?.glucoseUnit, true),
            caregivers: Array.isArray(merged.caregivers) ? merged.caregivers : [],
          };
          if (parsed && !("glucoseUnit" in parsed)) {
            AsyncStorage.setItem("profile", JSON.stringify(updates.profile)).catch(() => { });
          }
        } catch (e) {
          preserveCorruptBlob("profile", data.profile);
          console.warn("Failed to parse local profile:", e);
          updates.profile = { ...defaultProfile };
        }
      } else {
        updates.profile = { ...defaultProfile };
      }
      // Purge legacy 0/implausible readings so they can never be "latest",
      // pollute averages/A1C/risk, or re-fire alerts.
      const rawGlucose = safeArray<GlucoseReading>(data.glucoseReadings, "glucoseReadings");
      updates.glucoseReadings = sortedDesc(validGlucoseReadings(rawGlucose));
      updates.healthEvents = sortedDesc(safeArray<HealthEvent>(data.healthEvents, "healthEvents"));
      const rawBP = safeArray<BPReading>(data.bpReadings, "bpReadings");
      updates.bpReadings = sortedDesc(validBPReadings(rawBP));
      // Purge, don't just filter: write the cleaned arrays back so legacy
      // 0-glucose rows are gone for good (and cannot re-sync).
      if (updates.glucoseReadings.length !== rawGlucose.length) {
        AsyncStorage.setItem("glucoseReadings", JSON.stringify(updates.glucoseReadings)).catch(() => { });
      }
      if (updates.bpReadings.length !== rawBP.length) {
        AsyncStorage.setItem("bpReadings", JSON.stringify(updates.bpReadings)).catch(() => { });
      }
      updates.symptomEntries = sortedDesc(safeArray<SymptomEntry>(data.symptomEntries, "symptomEntries"));
      updates.medications = safeArray<Medication>(data.medications, "medications");
      updates.alerts = sortedDesc(safeArray<Alert>(data.alerts, "alerts"));
      if (data.apiMode) updates.apiMode = "live";
      updates.apiKey = ""; // never load a client AI key (audit #6)
      updates.tourCompleted = safeParse(data.tourCompleted, false);
      updates.userRole = safeParse(data.userRole, "user");
      updates.agents = safeArray<SupportAgent>(data.agents);
      updates.authMode = safeParse(data.authMode, "local");
      if (data.cloudUserId) updates.cloudUserId = data.cloudUserId;
      updates.lastSyncedAt = safeParse(data.lastSyncedAt, null);
      updates.lastBackupExportAt = safeParse(data[BACKUP_LAST_EXPORT_KEY], null);
      updates.syncEnabled = safeParse(data.syncEnabled, true);
      updates.isPro = safeParse(data.isPro, false);
      // Promo unlock is tied to the account that redeemed it.
      const sessionUserId = sessionData.session?.user?.id ?? null;
      updates.localPromoSet = Boolean(data.localPromoCodeHash);
      updates.promoPro = Boolean(data.localPromoPro === "1") ||
        Boolean(data.promoProAccountId && sessionUserId && data.promoProAccountId === sessionUserId);
      if (updates.promoPro) updates.isPro = true;
      // Emergency country: the user's saved choice wins; otherwise
      // derive from device locale/region, then timezone. Never from
      // a phone number or login method.
      updates.emergencyCountry =
        parseStoredEmergencyCountry(data[EMERGENCY_COUNTRY_STORAGE_KEY]) ??
        deriveDefaultCountryIso({
          locale: (() => { try { return Intl.DateTimeFormat().resolvedOptions().locale; } catch { return null; } })(),
          timezone: (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return null; } })(),
        }) ??
        "OTHER";
      if (data.envMode) {
        try {
          updates.envMode = JSON.parse(data.envMode) as EnvMode;
        } catch {
          updates.envMode = (data.envMode === "demo" ? "demo" : "production");
        }
      }

      // PIN is per-device and never synced. Respect the toggle: pinEnabled
      // false stays false on cold start even if a stored PIN exists.
      // pinEnabled true but NO PIN on this device (new phone after cloud
      // restore, or storage loss) must not lock the user out forever:
      // unlock, turn the toggle off locally, and ask for a NEW PIN.
      const storedPin = await getStoredPin().catch(() => null);
      if (updates.profile) {
        const wantsPin = updates.profile.pinEnabled === true;
        if (wantsPin && storedPin) {
          updates.isLocked = true;
        } else if (wantsPin && !storedPin) {
          updates.profile = { ...updates.profile, pinEnabled: false };
          updates.pinSetupNeeded = true;
          updates.isLocked = false;
          AsyncStorage.setItem("profile", JSON.stringify(updates.profile)).catch(() => { });
        } else {
          updates.isLocked = false;
        }
      }
      if ((await AsyncStorage.getItem("passwordResetPendingV1").catch(() => null)) === "1") {
        updates.passwordResetPending = true;
      }
      const queueStatus = await getSyncQueueStatus().catch(() => null);
      if (queueStatus) updates.pendingSyncCount = queueStatus.pending + queueStatus.failed;

      // API key is env-provisioned — no need to load from SecureStore
      // (kept for backwards compat but overridden by env key above)

      // If there's an active Supabase session, restore from cloud and mark authenticated
      if (sessionData.session?.user) {
        const userId = sessionData.session.user.id;
        // Cross-account / demo hygiene: a previous account's local records
        // (or demo seed data) must not show under, merge into, or upload
        // to this account — even if the cloud fetch below fails.
        if (data.cloudUserId && data.cloudUserId !== userId) {
          updates.glucoseReadings = [];
          updates.bpReadings = [];
          updates.symptomEntries = [];
          updates.medications = [];
          updates.alerts = [];
          updates.healthEvents = [];
          updates.condition = null;
          updates.profile = { ...defaultProfile, pinEnabled: updates.profile?.pinEnabled ?? false };
        } else {
          updates.glucoseReadings = (updates.glucoseReadings ?? []).filter((r) => !r.isDemo);
          updates.bpReadings = (updates.bpReadings ?? []).filter((r) => !r.isDemo);
          updates.medications = (updates.medications ?? []).filter((m) => !m.isDemo);
        }
        updates.cloudUserId = userId;
        updates.isAuthenticated = true;
        updates.authMode = "account";
        updates.syncEnabled = true;
        updates.automaticAlertsAvailable = true;
        updates.automaticAlertsWarning = null;
        updates.localBackupWarning = null;
        registerForPushNotificationsAsync()
          .then(async (token) => {
            if (token) {
              await AsyncStorage.setItem("expoPushToken", token).catch(() => { });
              await savePushToken(userId, token, Platform.OS).catch(() => false);
            } else if (getPushRegistrationError()) {
              // e.g. missing EAS projectId: visible, never silent.
              setState((prev) => ({ ...prev, automaticAlertsWarning: getPushRegistrationError() }));
            }
          })
          .catch(() => { });
        await setSyncQueueOwner(userId);
      // RevenueCat: tie purchases to the cloud account so PRO follows the
      // user to a new phone (restore also works via store account).
      try { await require("@/lib/purchases").identifyPurchaser(userId); } catch { /* cached PRO kept */ }
        // Another account's / local-mode queued ops never upload here.
        await clearSyncQueueForOtherOwners(userId).catch(() => 0);

        // Fetch all cloud data in background — apply on top of local cache.
        // Empty results are applied too: delete-all must not resurrect.
        Promise.all([fetchAllUserData(), fetchHealthEventsCloud(userId)])
          .then(async ([{ profileRes, glucose, bp, symptoms, meds, alerts }, cloudEvents]) => {
            // Legacy cloud 0-glucose rows: delete them so they cannot return.
            if ((glucose ?? []).some((g: any) => !validGlucoseReadings([g]).length)) {
              supabase.from("glucose_readings").delete().eq("user_id", userId).lt("value", 10).then(() => {}, () => {});
            }
            const prev = stateRef.current;
            const next: Partial<AppState> = { lastSyncedAt: Date.now() };
            if (profileRes) {
              next.condition = (profileRes.condition as ConditionType) ?? prev.condition;
              next.profile = mergeCloudProfile(prev.profile, profileRes.profile);
              if ((profileRes.profile as any)?.pinEnabled && !prev.profile.pinEnabled) {
                // PIN does not carry over devices: prompt for a new one here.
                next.pinSetupNeeded = true;
              }
            }
            next.glucoseReadings = sortedDesc(validGlucoseReadings(glucose ?? []));
            next.bpReadings = sortedDesc(validBPReadings(bp ?? []));
            next.symptomEntries = sortedDesc(symptoms ?? []);
            next.medications = meds ?? [];
            next.alerts = sortedDesc(alerts ?? []);
            if (cloudEvents) {
              const localBelongs =
                (!data.cloudUserId || data.cloudUserId === userId) &&
                updates.envMode !== "demo";
              const merged = localBelongs
                ? mergeBackupList(cloudEvents, prev.healthEvents).merged
                : cloudEvents;
              next.healthEvents = sortedDesc(merged);
              // Push any local-only events up so the next phone gets them.
              const cloudIds = new Set(cloudEvents.map((e) => e.id));
              const localOnly = (next.healthEvents ?? []).filter((e) => !cloudIds.has(e.id));
              if (localOnly.length) upsertHealthEventsCloud(localOnly, userId).catch(() => false);
            }
            const pairs: [string, string][] = [
              ["lastSyncedAt", JSON.stringify(Date.now())],
              ["cloudUserId", userId],
              ["glucoseReadings", JSON.stringify(next.glucoseReadings)],
              ["bpReadings", JSON.stringify(next.bpReadings)],
              ["symptomEntries", JSON.stringify(next.symptomEntries)],
              ["medications", JSON.stringify(next.medications)],
              ["alerts", JSON.stringify(next.alerts)],
            ];
            if (next.condition) pairs.push(["condition", JSON.stringify(next.condition)]);
            if (next.profile) pairs.push(["profile", JSON.stringify(next.profile)]);
            if (next.healthEvents) pairs.push(["healthEvents", JSON.stringify(next.healthEvents)]);
            AsyncStorage.multiSet(pairs).catch(() => { });
            setState((p) => ({ ...p, ...next, isLocked: p.isLocked }));
            if (next.medications?.length) syncMedicationReminders(next.medications).catch(() => { });
          }).catch(() => { });
      } else {
        await setSyncQueueOwner(null);
      }

      setState((prev) => ({ ...prev, ...updates }));

      // Entitlement: persisted cache first (a purchase must survive kill/
      // restart), then revalidate against the store; null = unknown/offline
      // keeps the cache. Expiry/refund flips isPro off and persists that.
      try {
        const purchases = require("@/lib/purchases");
        await purchases.initPurchases(updates.cloudUserId || undefined).catch(() => false);
        const persisted = await purchases.loadPersistedPro().catch(() => null);
        if (typeof persisted === "boolean") {
          setState((p) => ({ ...p, isPro: persisted || p.promoPro }));
        }
        const revalidated = await purchases.revalidatePro().catch(() => null);
        if (typeof revalidated === "boolean") {
          setState((p) => ({ ...p, isPro: revalidated || p.promoPro }));
          await purchases.persistProState(revalidated).catch(() => { });
        }
        purchases.subscribeProChanges((isPro: boolean) => {
          setState((p) => ({ ...p, isPro: isPro || p.promoPro }));
          purchases.persistProState(isPro).catch(() => { });
        });
        // Promo status from server (new phone/reinstall): only ever
        // grants here; a failed check keeps the cached state.
        try {
          const { getApiUrl } = require("@/lib/aiClient");
          const apiUrl = getApiUrl();
          const { data: sess } = await supabase.auth.getSession();
          if (apiUrl && sess.session?.access_token) {
            const res = await fetch(`${apiUrl}/api/promo/status`, {
              headers: { Authorization: `Bearer ${sess.session.access_token}` },
            });
            const body: any = await res.json().catch(() => null);
            if (res.ok && body?.promoPro === true) {
              await AsyncStorage.setItem("promoProAccountId", sess.session.user.id).catch(() => {});
              setState((p) => ({ ...p, promoPro: true, isPro: true }));
            }
          }
        } catch { /* offline/unconfigured: cached promo state stands */ }
      } catch (e) {
        console.warn("Purchases init failed", e);
      }

      // Seed sample data only for demo mode new users with no data
      const currentEnv = safeParse<string>(data.envMode, "production");
      if (currentEnv === "demo" && !sessionData.session && !data.glucoseReadings && !data.bpReadings) {
        const condition: ConditionType = safeParse<ConditionType>(data.condition, "type2_diabetes");
        seedSampleData(condition);
      }
      // Reminders must survive restore/reinstall of state, not only add/remove.
      if (updates.medications?.length && updates.profile?.notificationsEnabled !== false) {
        syncMedicationReminders(updates.medications).catch(() => { });
      scheduleWeeklyHelperSummary().catch(() => { });
      }
    } catch {
      // Lock only when the user enabled the PIN and one exists on this device.
      const storedPin = await getStoredPin().catch(() => null);
      setState((prev) => ({
        ...prev,
        isLoading: false,
        isLocked: prev.profile.pinEnabled === true && !!storedPin,
      }));
    }
  };

  const seedSampleData = (condition: ConditionType) => {
    const now = Date.now();

    if (condition === "hypertension" || condition === "hypotension") {
      const bpBase = condition === "hypertension"
        ? [145, 138, 152, 141, 135, 148, 142, 136, 150, 144, 137, 155, 140, 133, 147]
        : [88, 92, 85, 94, 90, 87, 95, 82, 88, 91, 85, 93, 86, 89, 84];
      const diaBase = condition === "hypertension"
        ? [92, 88, 95, 90, 85, 93, 89, 84, 94, 91, 86, 96, 88, 82, 92]
        : [58, 62, 55, 64, 60, 57, 65, 52, 58, 61, 55, 63, 56, 59, 54];

      const readings: BPReading[] = bpBase.map((sys, i) => ({
        isDemo: true,
        id: generateId(),
        systolic: sys + Math.floor(Math.random() * 6 - 3),
        diastolic: diaBase[i] + Math.floor(Math.random() * 4 - 2),
        pulse: 68 + Math.floor(Math.random() * 16),
        timestamp: now - (bpBase.length - i) * 6 * 3600000,
        position: "sitting",
      }));

      setState((prev) => ({ ...prev, bpReadings: readings }));
      AsyncStorage.setItem("bpReadings", JSON.stringify(readings));
    } else {
      const baseVals = [110, 125, 145, 132, 118, 155, 142, 128, 115, 138, 162, 148, 122, 135, 119];
      const readings: GlucoseReading[] = baseVals.map((val, i) => ({
        isDemo: true,
        id: generateId(),
        value: val + Math.floor(Math.random() * 10 - 5),
        timestamp: now - (baseVals.length - i) * 3.5 * 3600000,
        mealContext: (["fasting", "before_meal", "after_meal", "bedtime"] as const)[i % 4],
      }));

      setState((prev) => ({ ...prev, glucoseReadings: readings }));
      AsyncStorage.setItem("glucoseReadings", JSON.stringify(readings));
    }

    const sampleMeds: Medication[] = condition === "hypertension"
      ? [{ id: generateId(), name: "Lisinopril", dosage: "10mg", frequency: "Once daily", times: ["08:00"], taken: {}, type: "bp_med" }]
      : condition === "hypotension"
        ? [{ id: generateId(), name: "Fludrocortisone", dosage: "0.1mg", frequency: "Once daily", times: ["08:00"], taken: {}, type: "other" }]
        : condition === "type1_diabetes"
          ? [
            { id: generateId(), name: "Humalog (Bolus)", dosage: "Per meal", frequency: "3x daily", times: ["07:30", "12:30", "18:30"], taken: {}, type: "insulin" },
            { id: generateId(), name: "Lantus (Basal)", dosage: "20 units", frequency: "Once daily", times: ["22:00"], taken: {}, type: "insulin" },
          ]
          : [
            { id: generateId(), name: "Metformin", dosage: "500mg", frequency: "Twice daily", times: ["08:00", "20:00"], taken: {}, type: "oral_diabetes" },
          ];

    const demoMeds = sampleMeds.map((m) => ({ ...m, isDemo: true }));
    setState((prev) => ({ ...prev, medications: demoMeds }));
    AsyncStorage.setItem("medications", JSON.stringify(demoMeds));
  };

  const save = useCallback(async (key: string, value: unknown) => {
    try {
      await AsyncStorage.setItem(key, JSON.stringify(value));
    } catch { }
  }, []);

  /**
   * THE caregiver-alert entry point for readings/symptoms/notify. Delegates
   * to emergencyService.broadcastEmergencyAlert (server dispatch with an
   * account; honest compose fallback in local mode), deduped per event.
   */
  /** Saved contacts + accepted in-app caregiver links (invite->accept must alert). */
  const buildAlertContacts = useCallback(async (): Promise<EmergencyContact[]> => {
    const { caregiverPhone, caregiverEmail, caregiverName, caregivers } = stateRef.current.profile;
    const contacts: EmergencyContact[] = [];
    const seen = new Set<string>();
    const pushContact = (contact: EmergencyContact) => {
      const key = `${contact.phone ?? ""}|${(contact.email ?? "").toLowerCase()}`;
      if ((!contact.phone && !contact.email) || seen.has(key)) return;
      seen.add(key);
      contacts.push(contact);
    };
    if (caregiverPhone || caregiverEmail) {
      pushContact({ name: caregiverName || "Emergency Contact", phone: caregiverPhone || "", email: caregiverEmail || undefined });
    }
    (caregivers ?? []).forEach((cg) => pushContact({ name: cg.name, phone: cg.phone || "", email: cg.email || undefined }));
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const uid = sessionData.session?.user?.id;
      if (uid) {
        const links = await fetchMyCaregiverLinks(uid);
        links.filter((l) => l.status === "accepted").forEach((l) =>
          pushContact({ name: l.caregiver_name || "Caregiver", phone: "", email: l.caregiver_email }));
      }
    } catch { /* server also merges accepted links */ }
    return contacts;
  }, []);

  const dispatchCaregiverAlert = useCallback(async (
    message: string,
    readingValue: string,
    eventKey: string,
    showResult: boolean
  ): Promise<SOSResult> => {
    const { name: patientName } = stateRef.current.profile;
    const contacts = await buildAlertContacts();
    const result = await broadcastEmergencyAlert(
      patientName || "HEEDKEA User", contacts, message, readingValue, undefined,
      { eventKey, emergencyNumber: emergencyNumberForCountry(stateRef.current.emergencyCountry) }
    );
    if (showResult) RNAlert.alert("Caregiver alert", result.message);
    return result;
  }, [buildAlertContacts]);

  const setOnboarded = useCallback((v: boolean) => {
    setState((p) => ({ ...p, isOnboarded: v }));
    save("isOnboarded", v);
  }, [save]);

  const setAuthenticated = useCallback((v: boolean) => {
    setState((p) => ({ ...p, isAuthenticated: v }));
    save("isAuthenticated", v);
  }, [save]);

  const setCondition = useCallback((c: ConditionType) => {
    if (stateRef.current.envMode === "demo") seedSampleData(c);
    setState((p) => ({ ...p, condition: c }));
    save("condition", c);
  }, [save]);

  const setPhoneNumber = useCallback((v: string) => {
    setState((p) => ({ ...p, phoneNumber: v }));
    AsyncStorage.setItem("phoneNumber", v);
  }, []);

  const setEmergencyCountry = useCallback((iso: string) => {
    const clean = countryByIso(iso).iso;
    setState((p) => ({ ...p, emergencyCountry: clean }));
    AsyncStorage.setItem(EMERGENCY_COUNTRY_STORAGE_KEY, serializeEmergencyCountry(clean)).catch(() => { });
  }, []);

  const updateProfile = useCallback((updates: Partial<UserProfile>) => {
    const p = stateRef.current;
    const merged = { ...p.profile, ...updates };
    // Threshold editor bounds are enforced here no matter which screen edits:
    // low=1 / high=10000 can no longer silently disable alerting.
    const newProfile: UserProfile = {
      ...merged,
      ...sanitizeThresholds(merged.lowThreshold, merged.highThreshold),
      ...sanitizeBPTargets(merged.bpSystolicTarget, merged.bpDiastolicTarget),
    };
    setState((prev) => ({ ...prev, profile: newProfile }));
    save("profile", newProfile);
    upsertProfile(newProfile, p.condition).catch(() => { });
  }, [save]);

  // ---- Glucose ----
  const getGlucoseAlertLevel = useCallback((value: number, mealContext?: GlucoseReading["mealContext"]): AlertLevel => {
    return glucoseAlertLevel(value, stateRef.current.profile, mealContext);
  }, []);

  const addHealthEvent = useCallback((event: Omit<HealthEvent, "id" | "timestamp">): boolean => {
    if (event.kind === "insulin" && (event.insulinDose === undefined || !isPlausibleInsulinDose(event.insulinDose))) return false;
    if (event.carbsGrams !== undefined && !isPlausibleCarbs(event.carbsGrams)) return false;
    const entry: HealthEvent = { ...event, id: generateId(), timestamp: Date.now() };
    const next = [entry, ...stateRef.current.healthEvents];
    setState((p) => ({ ...p, healthEvents: next }));
    save("healthEvents", next);
    // Cloud-sync health events too (phone change must not lose insulin/meal logs).
    const userId = stateRef.current.cloudUserId;
    if (userId) {
      upsertHealthEventsCloud([entry], userId).then((ok) => {
        if (!ok) addToSyncQueue({ type: "health_event", action: "upsert", data: entry, ownerId: userId });
      }).catch(() => addToSyncQueue({ type: "health_event", action: "upsert", data: entry, ownerId: userId }));
    }
    return true;
  }, [save]);

  const addGlucoseReading = useCallback(
    (value: number, mealContext?: GlucoseReading["mealContext"], notes?: string, insulinDose?: number, carbsGrams?: number, options?: { eventKey?: string; showDispatchResult?: boolean }): boolean => {
      // 0 / implausible values are never readings and never alert.
      if (!isPlausibleGlucoseMgDl(value)) return false;
      if (insulinDose !== undefined && !isPlausibleInsulinDose(insulinDose)) insulinDose = undefined;
      if (carbsGrams !== undefined && !isPlausibleCarbs(carbsGrams)) carbsGrams = undefined;
      const reading: GlucoseReading = {
        id: generateId(), value: Math.round(value), timestamp: Date.now(), mealContext, notes, insulinDose, carbsGrams,
      };
      const next = [reading, ...validGlucoseReadings(stateRef.current.glucoseReadings)];
      setState((p) => ({ ...p, glucoseReadings: next }));
      save("glucoseReadings", next);
      insertGlucoseReading(reading).catch(() => {
        addToSyncQueue({ type: 'glucose', action: 'insert', data: reading, ownerId: stateRef.current.cloudUserId ?? "local" });
        setState(p => ({ ...p, pendingSyncCount: p.pendingSyncCount + 1 }));
      });

      const level = glucoseAlertLevel(reading.value, stateRef.current.profile, mealContext);
      if (level !== "normal") {
        const unit = stateRef.current.profile.glucoseUnit || DEFAULT_GLUCOSE_UNIT;
        const shown = formatGlucose(reading.value, unit);
        const msg: Record<Exclude<AlertLevel, "normal">, string> = {
          low: `Glucose at ${shown} — outside target range`,
          medium: `Glucose elevated at ${shown}`,
          critical: reading.value < 70
            ? `CRITICAL: Low glucose ${shown} — act immediately`
            : `CRITICAL: High glucose ${shown} — seek attention`,
        };
        const newAlert: Alert = {
          id: generateId(), level, message: msg[level], timestamp: Date.now(), read: false, glucoseValue: reading.value,
        };
        const nextAlerts = [newAlert, ...stateRef.current.alerts];
        setState((p) => ({ ...p, alerts: nextAlerts }));
        save("alerts", nextAlerts);
        insertAlert(newAlert).catch(() => {
          addToSyncQueue({ type: 'alert', action: 'insert', data: newAlert, ownerId: stateRef.current.cloudUserId ?? "local" });
        });
        if (level === "critical") {
          askPatientAreYouOkay(newAlert.message).catch(() => { });
          // Single dispatch path; log screens pass the same eventKey for
          // their modal SOS, so the event alerts caregivers exactly once.
          dispatchCaregiverAlert(
            newAlert.message, shown, options?.eventKey ?? `glucose:${reading.id}`,
            options?.showDispatchResult ?? true
          ).catch(() => { });
        }
      }
      return true;
    },
    [save, dispatchCaregiverAlert]
  );

  const getLatestGlucose = useCallback((): GlucoseReading | null =>
    latestReading(validGlucoseReadings(stateRef.current.glucoseReadings)), [state.glucoseReadings]);

  const getGlucoseTrend = useCallback((): TrendDirection => {
    const valid = sortedDesc(validGlucoseReadings(stateRef.current.glucoseReadings));
    if (valid.length < 2) return "stable";
    const d = valid[0].value - valid[1].value;
    if (d > 20) return "rising_fast";
    if (d > 8) return "rising";
    if (d < -20) return "falling_fast";
    if (d < -8) return "falling";
    return "stable";
  }, [state.glucoseReadings]);

  const getGlucoseRiskLevel = useCallback((): number =>
    glucoseRiskLevel(stateRef.current.glucoseReadings, stateRef.current.profile),
  [state.glucoseReadings, state.profile]);

  // ---- BP ----
  const getBPAlertLevel = useCallback((systolic: number, diastolic: number): AlertLevel =>
    bpAlertLevel(systolic, diastolic, stateRef.current.profile), []);

  const addBPReading = useCallback(
    (systolic: number, diastolic: number, pulse?: number, notes?: string, position: "sitting" | "standing" | "lying" = "sitting", options?: { eventKey?: string; showDispatchResult?: boolean }): boolean => {
      if (!isPlausibleBP(systolic, diastolic, pulse)) return false;
      const reading: BPReading = {
        id: generateId(), systolic: Math.round(systolic), diastolic: Math.round(diastolic),
        pulse: pulse ? Math.round(pulse) : undefined, timestamp: Date.now(), notes, position,
      };
      const next = [reading, ...validBPReadings(stateRef.current.bpReadings)];
      setState((p) => ({ ...p, bpReadings: next }));
      save("bpReadings", next);
      insertBPReading(reading).catch(() => {
        addToSyncQueue({ type: 'bp', action: 'insert', data: reading, ownerId: stateRef.current.cloudUserId ?? "local" });
        setState(p => ({ ...p, pendingSyncCount: p.pendingSyncCount + 1 }));
      });

      // Both extremes alert regardless of condition (210/130 and 70/40 alike).
      const level = bpAlertLevel(reading.systolic, reading.diastolic, stateRef.current.profile);
      if (level !== "normal") {
        const isCrisisHigh = reading.systolic >= 180 || reading.diastolic >= 120;
        const isLow = !isCrisisHigh && (reading.systolic < 90 || reading.diastolic < 60);
        const newAlert: Alert = {
          id: generateId(),
          level,
          message: level === "critical"
            ? isLow
              ? `CRITICAL: Very low BP ${reading.systolic}/${reading.diastolic} — seek assistance or call ${emergencyNumberForCountry(stateRef.current.emergencyCountry)}`
              : `CRITICAL: Hypertensive crisis ${reading.systolic}/${reading.diastolic} — call ${emergencyNumberForCountry(stateRef.current.emergencyCountry)}`
            : isLow
              ? `Low BP reading: ${reading.systolic}/${reading.diastolic} mmHg`
              : `Elevated BP: ${reading.systolic}/${reading.diastolic} mmHg`,
          timestamp: Date.now(),
          read: false,
          systolic: reading.systolic,
          diastolic: reading.diastolic,
        };
        const nextAlerts = [newAlert, ...stateRef.current.alerts];
        setState((p) => ({ ...p, alerts: nextAlerts }));
        save("alerts", nextAlerts);
        insertAlert(newAlert).catch(() => {
          addToSyncQueue({ type: 'alert', action: 'insert', data: newAlert, ownerId: stateRef.current.cloudUserId ?? "local" });
        });
        if (level === "critical") {
          askPatientAreYouOkay(newAlert.message).catch(() => { });
          dispatchCaregiverAlert(
            newAlert.message, `${reading.systolic}/${reading.diastolic} mmHg`,
            options?.eventKey ?? `bp:${reading.id}`, options?.showDispatchResult ?? true
          ).catch(() => { });
        }
      }
      return true;
    },
    [save, dispatchCaregiverAlert]
  );

  const getLatestBP = useCallback((): BPReading | null =>
    latestReading(validBPReadings(stateRef.current.bpReadings)), [state.bpReadings]);

  const getBPTrend = useCallback((): TrendDirection => {
    const valid = sortedDesc(validBPReadings(stateRef.current.bpReadings));
    if (valid.length < 2) return "stable";
    const d = valid[0].systolic - valid[1].systolic;
    if (d > 15) return "rising_fast";
    if (d > 5) return "rising";
    if (d < -15) return "falling_fast";
    if (d < -5) return "falling";
    return "stable";
  }, [state.bpReadings]);

  const getBPRiskLevel = useCallback((): number =>
    bpRiskLevel(stateRef.current.bpReadings, stateRef.current.profile),
  [state.bpReadings, state.profile]);

  // ---- Symptoms ----
  const RED_FLAG_SYMPTOMS = ["chest pain", "shortness of breath", "fainting", "confusion", "blurred vision", "palpitations"];
  const addSymptomEntry = useCallback((symptoms: string[], severity: 1 | 2 | 3, notes?: string): boolean => {
    const clean = (symptoms ?? []).map((s) => String(s).trim()).filter(Boolean);
    if (!clean.length || ![1, 2, 3].includes(severity)) return false;
    const entry: SymptomEntry = { id: generateId(), symptoms: clean, severity, timestamp: Date.now(), notes };
    const next = [entry, ...stateRef.current.symptomEntries];
    setState((p) => ({ ...p, symptomEntries: next }));
    save("symptomEntries", next);
    insertSymptomEntry(entry).catch(() => { });
    // Severe / red-flag symptoms escalate: in-app alert + caregiver (never PRO-gated).
    const redFlag = clean.some((s) => RED_FLAG_SYMPTOMS.includes(s.toLowerCase()));
    if (severity === 3 || redFlag) {
      const alert: Alert = {
        id: generateId(), level: severity === 3 && redFlag ? "critical" : "medium",
        message: `${severity === 3 ? "Severe" : "Concerning"} symptoms logged: ${clean.join(", ")}. If this feels like an emergency, call ${emergencyNumberForCountry(stateRef.current.emergencyCountry)}.`,
        timestamp: Date.now(), read: false,
      };
      const nextAlerts = [alert, ...stateRef.current.alerts];
      setState((p) => ({ ...p, alerts: nextAlerts }));
      save("alerts", nextAlerts);
      insertAlert(alert).catch(() => { });
      // Red-flag symptoms notify caregivers at ANY severity (chest pain
      // marked "mild" still alerts); severe symptoms too. One dispatch,
      // local-mode compose fallback included, result shown to the user.
      dispatchCaregiverAlert(alert.message, clean.join(", "), `symptom:${entry.id}`, true).catch(() => { });
    }
    return true;
  }, [save, dispatchCaregiverAlert]);

  // ---- Alerts ----
  const addAlert = useCallback((alertData: Omit<Alert, "id" | "timestamp" | "read">) => {
    const newAlert: Alert = { ...alertData, id: generateId(), timestamp: Date.now(), read: false };
    const next = [newAlert, ...stateRef.current.alerts];
    setState((p) => ({ ...p, alerts: next }));
    save("alerts", next);
    insertAlert(newAlert).catch(() => { });
  }, [save]);

  const markAlertRead = useCallback((id: string) => {
    const next = stateRef.current.alerts.map((a) => (a.id === id ? { ...a, read: true } : a));
    setState((p) => ({ ...p, alerts: next }));
    save("alerts", next);
    markAlertReadDB(id).catch(() => { });
  }, [save]);

  const clearAlerts = useCallback(() => {
    setState((p) => ({ ...p, alerts: [] }));
    save("alerts", []);
    clearAlertsDB().catch(() => { });
  }, [save]);

  // ---- Medications ----
  const syncMedicationReminders = useCallback(async (meds: Medication[]) => {
    // Cancel only medication reminders (no cancel-all race with check-ins),
    // skip invalid times, respect the notifications toggle.
    await cancelMedicationReminders();
    if (stateRef.current.profile.notificationsEnabled === false) return;
    for (const med of meds) {
      for (const time of med.times) {
        if (parseValidTime(time)) {
          const r = await scheduleMedicationReminder(med.id, med.name, time);
          if (!r.ok && r.reason === 'no_permission') {
            const { Alert } = require("react-native");
            Alert.alert("Medicine reminders are OFF", r.message);
            return;
          }
        }
      }
    }
    const condition = stateRef.current.condition;
    if (condition) await scheduleCheckInReminder(condition);
  }, []);

  const addMedication = useCallback((med: Omit<Medication, "id" | "taken">) => {
    const newMed: Medication = {
      ...med, id: generateId(), taken: {},
      times: (med.times ?? []).filter((t) => parseValidTime(t)),
    };
    const next = [...stateRef.current.medications, newMed];
    setState((p) => ({ ...p, medications: next }));
    save("medications", next);
    upsertMedications([newMed]).catch(() => { });
    syncMedicationReminders(next).catch(() => { });
  }, [save, syncMedicationReminders]);

  const removeMedication = useCallback((medId: string) => {
    const next = stateRef.current.medications.filter((m) => m.id !== medId);
    setState((p) => ({ ...p, medications: next }));
    save("medications", next);
    deleteMedication(medId).catch(() => { });
    syncMedicationReminders(next).catch(() => { });
  }, [save, syncMedicationReminders]);

  const toggleMedicationTaken = useCallback((medId: string, date: string, index: number) => {
    const next = stateRef.current.medications.map((med) => {
      if (med.id !== medId) return med;
      const arr = [...(med.taken[date] ?? new Array(med.times.length).fill(false))];
      arr[index] = !arr[index];
      return { ...med, taken: { ...med.taken, [date]: arr } };
    });
    setState((p) => ({ ...p, medications: next }));
    save("medications", next);
    const updated = next.find((m) => m.id === medId);
    if (updated) upsertMedications([updated]).catch(() => { });
  }, [save]);

  const getMedicationAdherence = useCallback((): number | null =>
    medicationAdherence(stateRef.current.medications), [state.medications]);

  // ---- Utils ----
  const getPrimaryRiskLevel = useCallback((): number => {
    const cond = state.condition;
    if (!cond) return 0;
    if (cond === "hypertension" || cond === "hypotension") return getBPRiskLevel();
    return getGlucoseRiskLevel();
  }, [state.condition, getBPRiskLevel, getGlucoseRiskLevel]);

  const getConditionConfigMemo = useCallback(() => {
    return getConditionConfig(state.condition ?? "type2_diabetes");
  }, [state.condition]);

  // ---- Auth & security ----
  const setAuthMode = useCallback((mode: AuthMode) => {
    setState((p) => ({ ...p, authMode: mode }));
    save("authMode", mode);
  }, [save]);

  const setPin = useCallback(async (pin: string): Promise<boolean> => {
    if (pin) {
      if (isWeakPin(pin)) {
        RNAlert.alert("PIN too weak", "Choose a 6-digit PIN that is not a sequence or repeated pattern (avoid sequences and repeated patterns).");
        return false;
      }
      // Verified save: SecureStore failures are surfaced, never silent
      // (a PIN that did not persist must not turn the lock on).
      const result = await savePinVerified(hashPin(pin));
      if (!result.ok) {
        RNAlert.alert("PIN not set", result.message ?? "Your PIN could not be saved on this device.");
        return false;
      }
      if (result.usedFallback && result.message) RNAlert.alert("PIN set", result.message);
    } else {
      await deleteStoredPin();
    }
    const newProfile = { ...stateRef.current.profile, pinEnabled: !!pin };
    setState((p) => ({ ...p, profile: newProfile, pinSetupNeeded: false, isLocked: pin ? p.isLocked : false }));
    save("profile", newProfile);
    return true;
  }, [save]);

  const lock = useCallback(() => {
    setState((p) => ({ ...p, isLocked: true }));
  }, []);

  const unlock = useCallback(() => {
    setState((p) => ({ ...p, isLocked: false }));
  }, []);

  // ---- Cloud sync ----
  const setCloudUserId = useCallback((id: string) => {
    setState((p) => ({ ...p, cloudUserId: id }));
    AsyncStorage.setItem("cloudUserId", id);
  }, []);

  const setSyncEnabled = useCallback((enabled: boolean) => {
    setState((p) => ({ ...p, syncEnabled: enabled }));
    save("syncEnabled", enabled);
  }, [save]);

  const syncToCloud = useCallback(async (): Promise<{ ok: boolean; message: string }> => {
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session) return { ok: false, message: "No cloud account linked" };
    const userId = sessionData.session.user.id;
    // Demo seed data and a previous account's local data never upload to
    // the signed-in account (first sign-in after demo / account switch).
    if (stateRef.current.envMode === "demo") {
      return { ok: false, message: "Demo mode data is sample data and is never uploaded to your account. Switch out of demo mode and log real readings to sync." };
    }
    const storedOwner = await AsyncStorage.getItem("cloudUserId").catch(() => null);
    if (storedOwner && storedOwner !== userId) {
      return { ok: false, message: "This phone holds data from a different account, so it was not uploaded to this account. Sign in with the original account to sync it, or sign out to clear this phone." };
    }
    setState((p) => ({ ...p, isSyncing: true }));
    try {
      const cur = stateRef.current;
      // Soft-deleted cloud rows + local tombstones win over this device's
      // possibly-stale copies: batch upsert must not resurrect deletions.
      const [delGlucose, delBP, delSymptoms, delMeds, delAlerts, delEvents] = await Promise.all([
        fetchCloudDeletedIds("glucose_readings", userId),
        fetchCloudDeletedIds("bp_readings", userId),
        fetchCloudDeletedIds("symptom_entries", userId),
        fetchCloudDeletedIds("medications", userId),
        fetchCloudDeletedIds("alerts", userId),
        fetchCloudDeletedIds("health_events", userId),
      ]);
      const tombRaw = await AsyncStorage.getItem("heedkea_tombstones").catch(() => null);
      const tombstones: Array<{ type: string; id: string }> = (() => {
        try { const t = tombRaw ? JSON.parse(tombRaw) : []; return Array.isArray(t) ? t : []; } catch { return []; }
      })();
      const tomb = (type: string) => new Set(tombstones.filter((t) => t.type === type).map((t) => t.id));
      const keep = <T extends { id: string }>(list: T[], deleted: Set<string>, type: string) => {
        const t = tomb(type);
        return list.filter((x) => !deleted.has(x.id) && !t.has(x.id));
      };
      const glucose = keep(validGlucoseReadings(cur.glucoseReadings.filter((r) => !r.isDemo)), delGlucose, "glucose");
      const bp = keep(validBPReadings(cur.bpReadings.filter((r) => !r.isDemo)), delBP, "bp");
      const symptoms = keep(cur.symptomEntries, delSymptoms, "symptom");
      const meds = keep(cur.medications.filter((m) => !m.isDemo), delMeds, "medication");
      const alerts = keep(cur.alerts, delAlerts, "alert");
      const events = keep(cur.healthEvents, delEvents, "health_event");
      await Promise.all([
        upsertProfile(cur.profile, cur.condition),
        upsertMedications(meds),
        upsertGlucoseReadingsBatch(glucose),
        upsertBPReadingsBatch(bp),
        upsertSymptomEntriesBatch(symptoms),
        upsertAlertsBatch(alerts),
      ]);
      const eventsOk = await upsertHealthEventsCloud(events, userId);
      await processSyncQueue();
      // Prune locally anything the cloud says is deleted.
      setState((p) => ({
        ...p, isSyncing: false, lastSyncedAt: Date.now(),
        glucoseReadings: glucose, bpReadings: bp, symptomEntries: symptoms,
        medications: meds, alerts, healthEvents: events,
      }));
      save("glucoseReadings", glucose); save("bpReadings", bp);
      save("symptomEntries", symptoms); save("medications", meds);
      save("alerts", alerts); save("healthEvents", events);
      save("lastSyncedAt", Date.now());
      return eventsOk
        ? { ok: true, message: "All data synced to Supabase" }
        : { ok: false, message: "Readings synced, but insulin/meal logs could not sync — the health_events table may not exist yet. Re-run supabase_schema.sql." };
    } catch {
      setState((p) => ({ ...p, isSyncing: false }));
      return { ok: false, message: "Sync failed — check connection" };
    }
  }, [save]);

  const restoreFromCloud = useCallback(async (_userId?: string): Promise<{ ok: boolean; message: string }> => {
    setState((p) => ({ ...p, isSyncing: true }));
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const userId = sessionData.session?.user?.id;
      if (!userId) {
        setState((p) => ({ ...p, isSyncing: false }));
        return { ok: false, message: "Sign in first — there is no cloud account on this device." };
      }
      await setSyncQueueOwner(userId);
      await clearSyncQueueForOtherOwners(userId).catch(() => 0);
      const [{ profileRes, glucose, bp, symptoms, meds, alerts }, cloudEvents] =
        await Promise.all([fetchAllUserData(), fetchHealthEventsCloud(userId)]);
      if ((glucose ?? []).some((g: any) => !validGlucoseReadings([g]).length)) {
        supabase.from("glucose_readings").delete().eq("user_id", userId).lt("value", 10).then(() => {}, () => {});
      }
      const now = Date.now();
      const cleanGlucose = sortedDesc(validGlucoseReadings(glucose ?? []));
      const cleanBP = sortedDesc(validBPReadings(bp ?? []));
      const storedOwner = await AsyncStorage.getItem("cloudUserId").catch(() => null);
      const crossAccount = !!storedOwner && storedOwner !== userId;
      const localBelongs = !crossAccount && stateRef.current.envMode !== "demo";
      let healthEvents: HealthEvent[] | undefined;
      if (cloudEvents) {
        healthEvents = sortedDesc(localBelongs
          ? mergeBackupList(cloudEvents, stateRef.current.healthEvents).merged
          : cloudEvents);
        const cloudIds = new Set(cloudEvents.map((e) => e.id));
        const localOnly = healthEvents.filter((e) => !cloudIds.has(e.id));
        if (localOnly.length) upsertHealthEventsCloud(localOnly, userId).catch(() => false);
      }
      // Apply EVERYTHING, including empty lists: delete-all / a fresh
      // account must not resurrect the previous local copies. PIN state is
      // per-device: local pinEnabled wins, cloud pinEnabled only prompts
      // the user to set a NEW PIN on this phone.
      setState((p) => ({
        ...p,
        isSyncing: false,
        lastSyncedAt: now,
        cloudUserId: userId,
        authMode: "account" as AuthMode,
        automaticAlertsAvailable: true,
        automaticAlertsWarning: null,
        localBackupWarning: null,
        pinSetupNeeded: p.pinSetupNeeded || (!!((profileRes?.profile as any)?.pinEnabled) && !p.profile.pinEnabled),
        // Cross-account: previous person's profile/condition never carry
        // over as fallback values for this account.
        condition: profileRes
          ? ((profileRes.condition as ConditionType) ?? (crossAccount ? null : p.condition))
          : crossAccount ? null : p.condition,
        profile: profileRes
          ? mergeCloudProfile(crossAccount ? { ...defaultProfile, pinEnabled: p.profile.pinEnabled } : p.profile, profileRes.profile)
          : crossAccount ? { ...defaultProfile, pinEnabled: p.profile.pinEnabled } : p.profile,
        glucoseReadings: cleanGlucose,
        bpReadings: cleanBP,
        symptomEntries: sortedDesc(symptoms ?? []),
        medications: meds ?? [],
        alerts: sortedDesc(alerts ?? []),
        ...(healthEvents ? { healthEvents } : {}),
      }));
      if (meds?.length) syncMedicationReminders(meds).catch(() => { });
      const pairs: [string, string][] = [
        ["lastSyncedAt", JSON.stringify(now)],
        ["cloudUserId", userId],
        ["glucoseReadings", JSON.stringify(cleanGlucose)],
        ["bpReadings", JSON.stringify(cleanBP)],
        ["symptomEntries", JSON.stringify(sortedDesc(symptoms ?? []))],
        ["medications", JSON.stringify(meds ?? [])],
        ["alerts", JSON.stringify(sortedDesc(alerts ?? []))],
      ];
      if (profileRes?.condition) pairs.push(["condition", JSON.stringify(profileRes.condition)]);
      if (healthEvents) pairs.push(["healthEvents", JSON.stringify(healthEvents)]);
      await AsyncStorage.multiSet(pairs);
      return {
        ok: true,
        message: cloudEvents
          ? "Data restored from Supabase (readings, medications, caregivers, profile and insulin/meal logs). Your PIN does not carry over — set a new PIN for this phone in Settings."
          : "Data restored from Supabase. Insulin/meal logs could not be restored — the health_events table may not exist yet (re-run supabase_schema.sql).",
      };
    } catch {
      setState((p) => ({ ...p, isSyncing: false }));
      return { ok: false, message: "Restore failed — check connection" };
    }
  }, [save]);

  const completeAccountSignIn = useCallback(async (userId: string): Promise<void> => {
    const storedOwner = await AsyncStorage.getItem("cloudUserId").catch(() => null);
    const cur = stateRef.current;
    const localRecordCount =
      cur.glucoseReadings.length + cur.bpReadings.length + cur.medications.length +
      cur.symptomEntries.length + cur.healthEvents.length +
      (cur.profile?.caregivers?.length ?? 0);
    setState((p) => ({
      ...p,
      cloudUserId: userId,
      authMode: "account" as AuthMode,
      syncEnabled: true,
      automaticAlertsAvailable: true,
      automaticAlertsWarning: null,
      localBackupWarning: null,
    }));
    save("authMode", "account");
    save("syncEnabled", true);
    // In-app caregiver alerts: register this device's Expo push token.
    // Honest no-op when permission/EAS projectId is missing — email
    // remains the channel and delivery history says no_app/not_configured.
    registerForPushNotificationsAsync()
      .then(async (token) => {
        if (token) {
          await AsyncStorage.setItem("expoPushToken", token).catch(() => { });
          await savePushToken(userId, token, Platform.OS).catch(() => false);
        } else if (getPushRegistrationError()) {
          setState((prev) => ({ ...prev, automaticAlertsWarning: getPushRegistrationError() }));
        }
      })
      .catch(() => { });
    // Do NOT persist cloudUserId yet: restore/sync ownership checks read
    // the stored owner to tell first-sign-in local data from a previous
    // account's data. Writing the new id first made every local record
    // look like it belonged to the new account. restoreFromCloud persists
    // it once those checks have run.
    try { await require("@/lib/purchases").identifyPurchaser(userId); } catch { /* cached PRO kept */ }
    // First account on a phone that already holds private-mode records:
    // push them up BEFORE restore replaces local lists with cloud copies.
    // A previous account's data (storedOwner set) is never pushed.
    // Demo seed data is never preserved into an account.
    if (
      cur.envMode !== "demo" &&
      shouldPreserveLocalData({ storedCloudUserId: storedOwner, localRecordCount })
    ) {
      await syncToCloud().catch(() => null);
    }
    await restoreFromCloud(userId).catch(() => null);
    setAuthenticated(true);
  }, [save, setAuthenticated, syncToCloud, restoreFromCloud]);

  const clearPasswordReset = useCallback(() => {
    AsyncStorage.removeItem("passwordResetPendingV1").catch(() => { });
    setState((p) => ({ ...p, passwordResetPending: false }));
  }, []);
  const dismissPinSetup = useCallback(() => {
    setState((p) => ({ ...p, pinSetupNeeded: false }));
  }, []);
  const clearAuthLinkError = useCallback(() => {
    setState((p) => ({ ...p, authLinkError: null }));
  }, []);

  // Supabase auth email links (confirm account / reset password) deep-link
  // back as heedkea://auth-callback#access_token=…&type=recovery|signup
  // (or ?code=… under PKCE). Recovery must land on the reset form even
  // when already signed in; confirmation completes sign-in like phone OTP.
  const handledAuthUrls = useRef<Set<string>>(new Set());
  useEffect(() => {
    let cancelled = false;
    const handleUrl = async (url: string | null) => {
      if (!url || handledAuthUrls.current.has(url)) return;
      const link = parseAuthDeepLink(url);
      if (!link) return;
      handledAuthUrls.current.add(url);
      if (link.errorDescription && !link.accessToken && !link.code) {
        if (!cancelled) {
          setState((p) => ({
            ...p,
            authLinkError:
              "That email link has expired or was already used. Sign in, or request a new link from “Forgot password?” / resend confirmation.",
          }));
        }
        return;
      }
      try {
        let userId: string | null = null;
        if (link.accessToken && link.refreshToken) {
          const { data, error } = await supabase.auth.setSession({
            access_token: link.accessToken,
            refresh_token: link.refreshToken,
          });
          if (error) throw error;
          userId = data.user?.id ?? data.session?.user?.id ?? null;
        } else if (link.code) {
          const { data, error } = await supabase.auth.exchangeCodeForSession(link.code);
          if (error) throw error;
          userId = data.user?.id ?? data.session?.user?.id ?? null;
        }
        if (!userId || cancelled) return;
        if (link.type === "recovery") {
          // Session is live so updateUser() can set the new password.
          // Do NOT mark authenticated yet: _layout routes to /auth reset.
          // Persisted: killing the app mid-reset must not turn the
          // recovery session into a normal sign-in on cold start.
          AsyncStorage.setItem("passwordResetPendingV1", "1").catch(() => { });
          setState((p) => ({ ...p, passwordResetPending: true, authLinkError: null }));
        } else {
          await completeAccountSignIn(userId);
        }
      } catch {
        if (!cancelled) {
          setState((p) => ({
            ...p,
            authLinkError:
              "That email link has expired or was already used. Sign in, or request a new link from “Forgot password?” / resend confirmation.",
          }));
        }
      }
    };
    Linking.getInitialURL().then(handleUrl).catch(() => { });
    const sub = Linking.addEventListener("url", (e) => { handleUrl(e.url); });
    return () => { cancelled = true; sub.remove(); };
  }, [completeAccountSignIn]);

  const syncQueueRunningRef = useRef(false);
  const syncRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const processSyncQueue = useCallback(async () => {
    if (syncQueueRunningRef.current) return; // one processor at a time
    syncQueueRunningRef.current = true;
    try {
    const { data: sessionData } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
    const userId = sessionData.session?.user?.id;
    if (!userId) return; // local-mode ops never upload to an account
    // Failed ops are re-armed (backoff elapsed only) on every processor
    // run — init, back-online, sign-in, manual sync — never permanently dead.
    await retryFailedOperations(userId).catch(() => 0);
    const queue = await getSyncQueue(userId);
    const status = await getSyncQueueStatus().catch(() => null);
    setState(p => ({ ...p, pendingSyncCount: status ? status.pending + status.failed : queue.length }));
    if (queue.length === 0) {
      // Everything left is backing off: wake up when the first retry is due.
      if (status?.nextRetryAt) {
        if (syncRetryTimerRef.current) clearTimeout(syncRetryTimerRef.current);
        syncRetryTimerRef.current = setTimeout(
          () => { void processSyncQueueRef.current?.(); },
          Math.max(1000, status.nextRetryAt - Date.now()),
        );
      }
      return;
    }
    setState(p => ({ ...p, isSyncing: true }));
    for (const op of queue) {
      try {
        switch (op.type) {
          case 'glucose':
            if (op.action === 'delete') await deleteGlucoseReadingDB(op.data.id);
            else await insertGlucoseReading(op.data);
            break;
          case 'bp':
            if (op.action === 'delete') await deleteBPReadingDB(op.data.id);
            else await insertBPReading(op.data);
            break;
          case 'symptom':
            if (op.action === 'delete') await deleteSymptomEntryDB(op.data.id);
            else await insertSymptomEntry(op.data);
            break;
          case 'alert': await insertAlert(op.data); break;
          case 'medication':
            if (op.action === 'delete') await deleteMedication(op.data.id);
            else await upsertMedications([op.data]);
            break;
          case 'health_event': {
            const ok = await upsertHealthEventsCloud([op.data], userId);
            if (!ok) throw new Error("health_events sync failed");
            break;
          }
          case 'profile': await upsertProfile(op.data.profile, op.data.condition); break;
        }
        await removeFromSyncQueue(op.id);
      } catch (err) {
        await incrementRetryCount(op.id, err);
      }
    }
    const after = await getSyncQueueStatus().catch(() => null);
    setState(p => ({
      ...p, isSyncing: false,
      pendingSyncCount: after ? after.pending + after.failed : 0,
    }));
    if (after?.nextRetryAt) {
      if (syncRetryTimerRef.current) clearTimeout(syncRetryTimerRef.current);
      syncRetryTimerRef.current = setTimeout(
        () => { void processSyncQueueRef.current?.(); },
        Math.max(1000, after.nextRetryAt - Date.now()),
      );
    }
    } finally {
      syncQueueRunningRef.current = false;
    }
  }, []);
  const processSyncQueueRef = useRef(processSyncQueue);
  processSyncQueueRef.current = processSyncQueue;

  useEffect(() => {
    if (state.isAuthenticated && !state.isOffline) {
      processSyncQueue();
    }
  }, [state.isAuthenticated, state.isOffline, processSyncQueue]);

  const logout = useCallback(async (opts?: { keepLocalData?: boolean }) => {
    if (opts?.keepLocalData) {
      // Account setup from local mode: keep every local record; the first
      // account sign-in pushes them up before any cloud restore. Identity
      // still clears fully — no cloudUserId/purchaser leak into local mode.
      try { await require("@/lib/purchases").identifyPurchaser(null); } catch { /* anonymous already */ }
      await supabase.auth.signOut().catch(() => { });
      await setSyncQueueOwner(null).catch(() => { });
      await AsyncStorage.multiRemove(["isAuthenticated", "cloudUserId", "syncEnabled", "authMode", "lastSyncedAt", "expoPushToken"]).catch(() => { });
      setState((p) => ({
        ...p, isAuthenticated: false, authMode: "local", syncEnabled: false,
        cloudUserId: null, automaticAlertsAvailable: false, promoPro: p.localPromoSet ? p.promoPro : false, isPro: p.localPromoSet ? p.isPro : (p.promoPro ? false : p.isPro),
        automaticAlertsWarning: defaultState.automaticAlertsWarning,
        localBackupWarning: defaultState.localBackupWarning,
      }));
      return;
    }
    // Flush unsynced changes first; if they still cannot sync, warn and
    // let the user cancel — signing out erases this phone's copy.
    await processSyncQueue().catch(() => { });
    const queueStatus = await getSyncQueueStatus().catch(() => null);
    const unsynced = queueStatus ? queueStatus.pending + queueStatus.failed : 0;
    if (unsynced > 0) {
      const proceed = await new Promise<boolean>((resolve) => {
        RNAlert.alert(
          "Unsynced changes",
          `${unsynced} change${unsynced === 1 ? "" : "s"} on this phone ${unsynced === 1 ? "has" : "have"} not synced to your account yet. Signing out erases HEEDKEA data from this phone, so ${unsynced === 1 ? "it" : "they"} will be lost. Stay signed in and check your connection to sync first, or sign out anyway.`,
          [
            { text: "Stay signed in", style: "cancel", onPress: () => resolve(false) },
            { text: "Sign out anyway", style: "destructive", onPress: () => resolve(true) },
          ],
          { cancelable: false },
        );
      });
      if (!proceed) return;
    }
    try { await require("@/lib/purchases").identifyPurchaser(null); } catch { /* anonymous already */ }
    // Stop in-app caregiver alerts reaching this phone after sign-out.
    const pushToken = await AsyncStorage.getItem("expoPushToken").catch(() => null);
    if (pushToken) await deletePushToken(pushToken).catch(() => { });
    await supabase.auth.signOut().catch(() => { });
    await cancelAllNotifications().catch(() => { });
    await clearSyncQueue().catch(() => { });
    await setSyncQueueOwner(null).catch(() => { });
    await deleteStoredPin().catch(() => { });
    const allKeys = await AsyncStorage.getAllKeys().catch(() => [] as string[]);
    await AsyncStorage.multiRemove([
      "isAuthenticated", "isOnboarded", "condition", "cloudUserId", "phoneNumber",
      "syncEnabled", "lastSyncedAt", "authMode", "profile", "glucoseReadings",
      "healthEvents", "bpReadings", "symptomEntries", "medications", "alerts",
      "latestA1C", "isPro", "promoProAccountId", "localPromoCodeHash", "localPromoPro", "localPromoAttempts", "tourCompleted", "userRole", "agents", "emergencyIncidents",
      "pinAttempts", "pinLockoutUntil", "heedkea_tombstones", "emergencyDispatchDedupeV1", EMERGENCY_COUNTRY_STORAGE_KEY,
      "healthkitImportedSampleIds", "biometricsEnabled", "hydrationEntries",
      "labResultsHistory", "burnoutEntries", "expoPushToken", "passwordResetPendingV1",
      "envMode", "apiMode", "apiKey", BACKUP_LAST_EXPORT_KEY,
      ...allKeys.filter((k) => /^hydration_\d{4}-\d{2}-\d{2}$/.test(k) || k.includes("_corrupt_backup")),
    ]).catch(() => { });
    await clearAllSecure().catch(() => { });
    // Nothing of the previous user remains for the next person on this phone.
    setState({ ...defaultState, isLoading: false, profile: { ...defaultProfile } });
  }, [processSyncQueue]);

  const deleteAccount = useCallback(async (): Promise<{ ok: boolean; message: string }> => {
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const userId = sessionData.session?.user?.id;

      let serverMessage: string | null = null;
      if (userId) {
        // 1. Server deletes health rows + (when configured) the auth user.
        //    Errors are surfaced, never swallowed into fake success.
        const apiUrl = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, "");
        const token = sessionData.session?.access_token;
        if (apiUrl && token) {
          const resp = await fetch(`${apiUrl}/api/auth/account`, {
            method: "DELETE",
            headers: { Authorization: `Bearer ${token}` },
          }).catch(() => null);
          const payload = resp ? await resp.json().catch(() => null) : null;
          if (!resp?.ok) {
            return { ok: false, message: payload?.message || "Account deletion failed on the server. Your data was not deleted — please try again." };
          }
          serverMessage = payload?.message ?? null;
        } else {
          const results = await Promise.all([
            supabase.from("glucose_readings").delete().eq("user_id", userId),
            supabase.from("bp_readings").delete().eq("user_id", userId),
            supabase.from("symptom_entries").delete().eq("user_id", userId),
            supabase.from("medications").delete().eq("user_id", userId),
            supabase.from("alerts").delete().eq("user_id", userId),
            supabase.from("health_events").delete().eq("user_id", userId),
            supabase.from("user_profiles").delete().eq("id", userId),
          ]);
          if (results.some((r) => r.error)) {
            return { ok: false, message: "Some records could not be deleted. Your account was not fully deleted — please try again or contact support." };
          }
          serverMessage = "Health records deleted. The sign-in identity could not be removed automatically — contact support to finish deletion.";
        }
      }

      // 2. Sign out of Supabase + cancel every scheduled reminder
      await supabase.auth.signOut().catch(() => { });
      await cancelAllNotifications().catch(() => { });

      // 3. Clear all local AsyncStorage and keychain credentials
      await clearSyncQueue();
      await AsyncStorage.clear();
      await clearAllSecure();

      // 4. Reset in-memory state to clean defaults
      setState({
        ...defaultState,
        isLoading: false,
        profile: defaultProfile,
      });

      return { ok: true, message: serverMessage || "Your data on this device has been permanently deleted." };
    } catch (err: any) {
      console.error("Account deletion error:", err);
      return { ok: false, message: err?.message || "Failed to complete account deletion" };
    }
  }, []);

  const resetSetup = useCallback(async () => {
    await AsyncStorage.removeItem("condition");
    setState((p) => ({ ...p, condition: null }));
  }, []);

  const clearAllData = useCallback(async () => {
    await cancelAllNotifications().catch(() => { });
    await deleteStoredPin().catch(() => { });
    await AsyncStorage.multiRemove([
      "glucoseReadings", "healthEvents", "bpReadings", "symptomEntries",
      "medications", "alerts", "latestA1C", "profile", "isPro",
      "emergencyIncidents", "pinAttempts", "pinLockoutUntil",
      "labResultsHistory", "burnoutEntries",
    ]);
    await clearSyncQueue();
    const { data: sessionData } = await supabase.auth.getSession();
    if (sessionData.session) {
      const results = await Promise.all([
        supabase.from("glucose_readings").delete().eq("user_id", sessionData.session.user.id),
        supabase.from("bp_readings").delete().eq("user_id", sessionData.session.user.id),
        supabase.from("symptom_entries").delete().eq("user_id", sessionData.session.user.id),
        supabase.from("medications").delete().eq("user_id", sessionData.session.user.id),
        supabase.from("alerts").delete().eq("user_id", sessionData.session.user.id),
        supabase.from("health_events").delete().eq("user_id", sessionData.session.user.id),
      ]).catch(() => null);
      if (!results || results.some((r: any) => r?.error)) {
        RNAlert.alert(
          "Cloud data may remain",
          "Data on this phone was cleared, but some cloud records could not be deleted and may reappear on the next restore. Check your connection and try again."
        );
      }
    }
    setState((p) => ({
      ...p,
      profile: { ...defaultProfile },
      glucoseReadings: [],
      healthEvents: [],
      bpReadings: [],
      symptomEntries: [],
      medications: [],
      alerts: [],
      isPro: false,
      promoPro: false,
      isLocked: false,
      pendingSyncCount: 0,
    }));
  }, []);

  // ---- Tour ----
  const completeTour = useCallback(() => {
    setState((p) => ({ ...p, tourCompleted: true }));
    save("tourCompleted", true);
  }, [save]);

  const resetTour = useCallback(() => {
    setState((p) => ({ ...p, tourCompleted: false }));
    save("tourCompleted", false);
  }, [save]);

  // ---- API mode ----
  const setApiMode = useCallback((mode: ApiMode) => {
    setState((p) => ({ ...p, apiMode: mode }));
    save("apiMode", mode);
  }, [save]);

  const setApiKey = useCallback(async (key: string) => {
    setState((p) => ({ ...p, apiKey: key }));
    // Store API key in SecureStore on native (web falls back to plain
    // AsyncStorage and logs that it is not secure storage).
    await saveSecure("apiKey", key);
  }, []);

  // ---- Roles & agents (admin can manage) ----
  const setUserRole = useCallback((role: UserRole) => {
    setState((p) => ({ ...p, userRole: role }));
    save("userRole", role);
  }, [save]);

  const addAgent = useCallback((agent: Omit<SupportAgent, "id">) => {
    const next = [...stateRef.current.agents, { ...agent, id: generateId() }];
    setState((p) => ({ ...p, agents: next }));
    save("agents", next);
  }, [save]);

  const removeAgent = useCallback((id: string) => {
    const next = stateRef.current.agents.filter((a) => a.id !== id);
    setState((p) => ({ ...p, agents: next }));
    save("agents", next);
  }, [save]);

  // ---- AI ----
  const askAI = useCallback(async (message: string): Promise<AIResponse> => {
    const isBP = state.condition === "hypertension" || state.condition === "hypotension";
    const recent = isBP
      ? sortedDesc(validBPReadings(state.bpReadings)).slice(0, 5).map((r) => ({ value: r.systolic, secondary: r.diastolic, timestamp: r.timestamp, type: "bp" as const }))
      : sortedDesc(validGlucoseReadings(state.glucoseReadings)).slice(0, 5).map((r) => ({ value: r.value, timestamp: r.timestamp, type: "glucose" as const }));
    const ctx = {
      condition: state.condition,
      recentReadings: recent,
      adherence: getMedicationAdherence() ?? 0,
      riskLevel: getPrimaryRiskLevel(),
      userName: state.profile.name,
      age: state.profile.age,
      weight: state.profile.weight,
      height: state.profile.height,
      lowThreshold: state.profile.lowThreshold,
      highThreshold: state.profile.highThreshold,
      medications: state.medications.map(m => ({ name: m.name, dosage: m.dosage, frequency: m.frequency })),
    };
    return askAIService(message, ctx, state.apiMode, state.apiKey);
  }, [state.condition, state.bpReadings, state.glucoseReadings, state.profile, state.medications, state.apiMode, state.apiKey]);

  // ---- Caregiver notification ----
  // One dispatch path for everything: this is a thin wrapper over the same
  // emergency dispatch critical readings use (server with an account,
  // honest compose fallback in local mode, deduped per event).
  const notifyCaregiver = useCallback(async (
    message: string, level: string = "normal", eventKey?: string
  ): Promise<{ ok: boolean; via: string; message: string }> => {
    const key = eventKey ?? `notify:${level}:${message}:${Math.floor(Date.now() / (10 * 60 * 1000))}`;
    const result = await dispatchCaregiverAlert(message, `Caregiver notification (${level})`, key, false);
    return {
      ok: result.status === "server_dispatched",
      via: result.partialDelivery ? "server_dispatched_partial" : result.status,
      message: result.message,
    };
  }, [dispatchCaregiverAlert]);

  const setGlucoseUnit = useCallback((unit: GlucoseUnit) => {
    const next = { ...stateRef.current.profile, glucoseUnit: unit };
    setState((p) => ({ ...p, profile: next }));
    save("profile", next);
  }, [save]);

  const setEnvMode = useCallback((mode: EnvMode) => {
    setState((p) => ({ ...p, envMode: mode }));
    save("envMode", mode);
  }, [save]);

  const broadcastEmergency = useCallback(async (message: string, value: string, options?: { force?: boolean; eventKey?: string; locationAddress?: string }): Promise<SOSResult> => {
    const { name: patientName } = stateRef.current.profile;
    // Primary + circle + accepted links; never PRO-gated for critical alerts.
    const contacts = await buildAlertContacts();
    return broadcastEmergencyAlert(patientName || "HEEDKEA User", contacts, message, value, options?.locationAddress, { ...options, emergencyNumber: emergencyNumberForCountry(stateRef.current.emergencyCountry) });
  }, [buildAlertContacts]);

  const setIsPro = useCallback(async (v: boolean, type: "monthly" | "annual" = "monthly") => {
    // Demo override only — never a production paywall bypass.
    if (!__DEV__) return;
    const expiry = Date.now() + (type === "annual" ? 365 : 30) * 24 * 60 * 60 * 1000;
    setState((p) => ({
      ...p,
      isPro: v,
      profile: {
        ...p.profile,
        subscriptionType: v ? type : "free",
        subscriptionExpiry: v ? expiry : undefined
      }
    }));
    save("profile", { ...stateRef.current.profile, subscriptionType: v ? type : "free", subscriptionExpiry: v ? expiry : undefined });
  }, [save]);

  const purchasePro = useCallback(async (pack: any): Promise<PurchaseOutcome> => {
    try {
      const { purchasePackage, persistProState } = require("@/lib/purchases");
      const status = await purchasePackage(pack);
      await persistProState(!!status.isPro).catch(() => { });
      setState(p => ({
        ...p,
        isPro: status.isPro || p.promoPro,
        profile: {
          ...p.profile,
          subscriptionType: status.type,
          subscriptionExpiry: status.expiryDate ?? undefined
        }
      }));
      return status.isPro
        ? { ok: true }
        : {
            ok: false,
            code: "not_activated",
            message:
              "The purchase finished but HEEDKEA PRO was not activated on this account. If you were charged, tap Restore Purchases, or contact support before paying again.",
          };
    } catch (e) {
      // Surface WHY (unavailable build vs cancelled vs store error)
      // instead of collapsing everything into a bare false.
      return classifyPurchaseFailure(e, "purchase");
    }
  }, []);

  const restorePro = useCallback(async (): Promise<PurchaseOutcome> => {
    try {
      const { restorePurchases, persistProState } = require("@/lib/purchases");
      const status = await restorePurchases();
      await persistProState(!!status.isPro).catch(() => { });
      setState(p => ({
        ...p,
        isPro: status.isPro || p.promoPro,
        profile: {
          ...p.profile,
          subscriptionType: status.type,
          subscriptionExpiry: status.expiryDate ?? undefined
        }
      }));
      return status.isPro
        ? { ok: true }
        : {
            ok: false,
            code: "nothing_to_restore",
            message:
              "No active HEEDKEA PRO subscription was found for this store account. Make sure you are signed in with the same Google Play (or Apple ID) account you subscribed with — on a new phone, sign in with that same account first, then tap Restore Purchases.",
          };
    } catch (e) {
      // "Subscriptions unavailable in this build" must not be reported
      // as "nothing to restore" (see lib/purchaseResult.ts).
      return classifyPurchaseFailure(e, "restore");
    }
  }, []);

  const redeemPromoCode = useCallback(async (code: string): Promise<{ ok: boolean; message: string }> => {
    const { normalizePromoCode, promoErrorMessage, PROMO_PRO_STORAGE_KEY } = require("@/lib/promoCode");
    const normalized = normalizePromoCode(code);
    if (!normalized) return { ok: false, message: "That code is not right. Check it and try again." };
    // Local code first: works offline, no account needed.
    const lp = require("@/lib/localPromo");
    const localHash = await AsyncStorage.getItem(lp.LOCAL_PROMO_HASH_KEY).catch(() => null);
    if (localHash) {
      const rawAttempts = await AsyncStorage.getItem(lp.LOCAL_PROMO_ATTEMPTS_KEY).catch(() => null);
      let attempts = null;
      try { attempts = rawAttempts ? JSON.parse(rawAttempts) : null; } catch { attempts = null; }
      if (lp.isLocked(attempts, Date.now())) {
        return { ok: false, message: "Too many wrong tries. Wait 15 minutes, then try again." };
      }
      const okLocal = lp.verifyLocalPromoCode(normalized, localHash);
      await AsyncStorage.setItem(lp.LOCAL_PROMO_ATTEMPTS_KEY, JSON.stringify(lp.nextAttempts(attempts, okLocal, Date.now()))).catch(() => {});
      if (okLocal) {
        await AsyncStorage.setItem(lp.LOCAL_PROMO_PRO_KEY, "1").catch(() => {});
        setState((p) => ({ ...p, promoPro: true, isPro: true }));
        return { ok: true, message: "PRO is now open on this phone." };
      }
      // Wrong local code: fall through to server check if signed in.
    }
    const { data: sess } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
    if (!sess.session?.access_token) {
      return { ok: false, message: localHash ? "That code is not right. Check it and try again." : "No code is set on this phone yet. Create your code first, below." };
    }
    const { getApiUrl } = require("@/lib/aiClient");
    const apiUrl = getApiUrl();
    if (!apiUrl) return { ok: false, message: "Promo codes are not available in this build yet." };
    try {
      const res = await fetch(`${apiUrl}/api/promo/redeem`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sess.session.access_token}` },
        body: JSON.stringify({ code: normalized }),
      });
      const body: any = await res.json().catch(() => null);
      if (!res.ok || body?.ok !== true) {
        return { ok: false, message: promoErrorMessage(res.status, body?.message) };
      }
      await AsyncStorage.setItem(PROMO_PRO_STORAGE_KEY, sess.session.user.id).catch(() => {});
      setState((p) => ({ ...p, promoPro: true, isPro: true }));
      return { ok: true, message: body.alreadyRedeemed ? "Promo PRO was already active on this account." : "HEEDKEA PRO unlocked with your promo code." };
    } catch {
      return { ok: false, message: "Promo code could not be checked right now. Check your connection and try again." };
    }
  }, []);


  const setLocalPromoCode = useCallback(async (code: string, currentCode?: string): Promise<{ ok: boolean; message: string }> => {
    const lp = require("@/lib/localPromo");
    const existing = await AsyncStorage.getItem(lp.LOCAL_PROMO_HASH_KEY).catch(() => null);
    if (existing && !lp.verifyLocalPromoCode(currentCode ?? "", existing)) {
      return { ok: false, message: "Type your old code first to change it." };
    }
    const hash = lp.hashLocalPromoCode(code);
    if (!hash) return { ok: false, message: "Make the code at least 8 letters or numbers." };
    await AsyncStorage.setItem(lp.LOCAL_PROMO_HASH_KEY, hash);
    await AsyncStorage.setItem(lp.LOCAL_PROMO_PRO_KEY, "1").catch(() => {});
    setState((p) => ({ ...p, localPromoSet: true, promoPro: true, isPro: true }));
    return { ok: true, message: "Your code is saved on this phone. PRO is open." };
  }, []);

  const exportDataAsCSV = useCallback(async () => {
    // CSV export of the user's own data is free — never PRO-gated.

    try {
      const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
      const unit = state.profile.glucoseUnit || DEFAULT_GLUCOSE_UNIT;
      let csv = "Type,Date,Time,Value,Unit,Secondary,MealContext,Notes\n";
      validGlucoseReadings(state.glucoseReadings).forEach(r => {
        const d = new Date(r.timestamp);
        csv += ["Glucose", localDateKey(d), d.toLocaleTimeString(), convertToDisplay(r.value, unit), unit, "", r.mealContext || "", r.notes || ""].map(esc).join(",") + "\n";
      });
      validBPReadings(state.bpReadings).forEach(r => {
        const d = new Date(r.timestamp);
        csv += ["Blood Pressure", localDateKey(d), d.toLocaleTimeString(), r.systolic, "mmHg", r.diastolic, "", r.notes || ""].map(esc).join(",") + "\n";
      });
      state.healthEvents.forEach(r => {
        const d = new Date(r.timestamp);
        csv += [r.kind === "insulin" ? "Insulin" : "Meal", localDateKey(d), d.toLocaleTimeString(),
          r.kind === "insulin" ? r.insulinDose ?? "" : r.carbsGrams ?? "",
          r.kind === "insulin" ? "units" : "g carbs", "", "", r.notes || r.food || ""].map(esc).join(",") + "\n";
      });
      state.symptomEntries.forEach(r => {
        const d = new Date(r.timestamp);
        csv += ["Symptoms", localDateKey(d), d.toLocaleTimeString(), r.severity, "severity", "", r.symptoms.join("; "), r.notes || ""].map(esc).join(",") + "\n";
      });

      // @ts-ignore
      const { writeAsStringAsync, documentDirectory, EncodingType } = await import("expo-file-system");
      // @ts-ignore
      const { shareAsync } = await import("expo-sharing");
      // @ts-ignore
      const { isAvailableAsync } = await import("expo-sharing");

      const filename = `heedkea_health_export_${localDateKey()}.csv`;
      const fileUri = `${documentDirectory}${filename}`;
      await writeAsStringAsync(fileUri, csv, { encoding: EncodingType.UTF8 });

      const canShare = await isAvailableAsync();
      if (canShare) {
        await shareAsync(fileUri, { mimeType: "text/csv", dialogTitle: "Export Health Data" });
      } else {
        RNAlert.alert("Export Complete", `Health data saved to:\n${fileUri}`);
      }
    } catch (err) {
      console.error("Export failed:", err);
      RNAlert.alert("Export Failed", "Could not export data. Please try again.");
    }
  }, [state.glucoseReadings, state.bpReadings, state.symptomEntries, state.healthEvents, state.profile.glucoseUnit]);


  /* ---- Local-mode JSON backup (phone-change survival without an account) ---- */
  const exportBackup = useCallback(async (): Promise<{ ok: boolean; message: string }> => {
    try {
      const cur = stateRef.current;
      const hydrationDays = await getHydrationHistory(null).catch(() => []);
      const hydration: Record<string, number> = {};
      hydrationDays.forEach((d) => { hydration[`hydration_${d.dateKey}`] = d.glasses; });
      const backup = buildBackup({
        condition: cur.condition,
        profile: { ...cur.profile } as unknown as Record<string, unknown>,
        glucoseReadings: validGlucoseReadings(cur.glucoseReadings) as unknown as Array<Record<string, unknown>>,
        bpReadings: validBPReadings(cur.bpReadings) as unknown as Array<Record<string, unknown>>,
        symptomEntries: cur.symptomEntries as unknown as Array<Record<string, unknown>>,
        healthEvents: cur.healthEvents as unknown as Array<Record<string, unknown>>,
        medications: cur.medications as unknown as Array<Record<string, unknown>>,
        alerts: cur.alerts as unknown as Array<Record<string, unknown>>,
        hydration,
        labResults: safeArray(await AsyncStorage.getItem("labResultsHistory").catch(() => null), "labResultsHistory"),
        journalEntries: safeArray(await AsyncStorage.getItem("burnoutEntries").catch(() => null), "burnoutEntries"),
        emergencyCountry: cur.emergencyCountry ?? null,
      });
      const FileSystem = await import("expo-file-system");
      const Sharing = await import("expo-sharing");
      const filename = `heedkea_backup_${localDateKey()}.json`;
      const uri = `${FileSystem.cacheDirectory}${filename}`;
      await FileSystem.writeAsStringAsync(uri, JSON.stringify(backup), { encoding: FileSystem.EncodingType.UTF8 });
      const stamp = Date.now();
      await AsyncStorage.setItem(BACKUP_LAST_EXPORT_KEY, JSON.stringify(stamp)).catch(() => {});
      setState((p) => ({ ...p, lastBackupExportAt: stamp }));
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: "application/json", dialogTitle: "Save your HEEDKEA backup" });
        return { ok: true, message: "Backup file ready — save it somewhere safe (email it to yourself or keep it in cloud storage). Anyone with this file can read your health data." };
      }
      return { ok: true, message: `Backup saved to:\n${uri}` };
    } catch {
      return { ok: false, message: "Backup export failed. Please try again." };
    }
  }, []);

  const importBackup = useCallback(async (): Promise<{ ok: boolean; message: string }> => {
    try {
      const DocumentPicker = await import("expo-document-picker");
      const FileSystem = await import("expo-file-system");
      const picked = await DocumentPicker.getDocumentAsync({ type: ["application/json", "text/plain", "*/*"], copyToCacheDirectory: true });
      if (picked.canceled || !picked.assets?.length) return { ok: false, message: "Import cancelled — nothing changed." };
      const json = await FileSystem.readAsStringAsync(picked.assets[0].uri);
      const backup = parseBackup(json);
      const cur = stateRef.current;
      // Warn before touching anything: records merge by id (existing phone
      // data wins), but profile/condition fields from the file replace the
      // current ones. Nothing imports without explicit confirmation.
      const incomingCount =
        backup.glucoseReadings.length + backup.bpReadings.length +
        backup.symptomEntries.length + backup.medications.length +
        backup.healthEvents.length;
      const confirmed = await new Promise<boolean>((resolve) => {
        RNAlert.alert(
          "Import this backup?",
          `This file holds ${incomingCount} record${incomingCount === 1 ? "" : "s"}${backup.exportedAt ? ` exported ${new Date(backup.exportedAt).toLocaleDateString()}` : ""}. Records merge with what is on this phone — existing records are kept and never overwritten. Your profile and condition will be replaced by the ones in the file. Only import a backup you made yourself.`,
          [
            { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
            { text: "Import", onPress: () => resolve(true) },
          ],
          { cancelable: false },
        );
      });
      if (!confirmed) return { ok: false, message: "Import cancelled — nothing changed." };
      const glucose = mergeBackupList(cur.glucoseReadings, validGlucoseReadings(backup.glucoseReadings as unknown as GlucoseReading[]));
      const bp = mergeBackupList(cur.bpReadings, validBPReadings(backup.bpReadings as unknown as BPReading[]));
      const symptoms = mergeBackupList(cur.symptomEntries, backup.symptomEntries as unknown as SymptomEntry[]);
      const events = mergeBackupList(cur.healthEvents, backup.healthEvents as unknown as HealthEvent[]);
      const meds = mergeBackupList(cur.medications, backup.medications as unknown as Medication[]);
      const alerts = mergeBackupList(cur.alerts, backup.alerts as unknown as Alert[]);
      const profile = backup.profile
        ? mergeCloudProfile(cur.profile, backup.profile as Partial<UserProfile>)
        : cur.profile;
      const next = {
        glucoseReadings: sortedDesc(glucose.merged),
        bpReadings: sortedDesc(bp.merged),
        symptomEntries: sortedDesc(symptoms.merged),
        healthEvents: sortedDesc(events.merged),
        medications: meds.merged,
        alerts: sortedDesc(alerts.merged),
        profile,
        condition: (backup.condition as ConditionType | null) ?? cur.condition,
      };
      // Lab/journal/hydration merge too — never wholesale-overwrite.
      const existingLab = safeArray<Record<string, unknown>>(
        await AsyncStorage.getItem("labResultsHistory").catch(() => null), "labResultsHistory");
      const existingJournal = safeArray<Record<string, unknown>>(
        await AsyncStorage.getItem("burnoutEntries").catch(() => null), "burnoutEntries");
      const mergedLab = mergeBackupList(
        existingLab as Array<{ id: string }>,
        backup.labResults.filter((x) => typeof x.id === "string") as Array<{ id: string }>,
      ).merged;
      const mergedJournal = mergeBackupList(
        existingJournal as Array<{ id: string }>,
        backup.journalEntries.filter((x) => typeof x.id === "string") as Array<{ id: string }>,
      ).merged;
      const hydrationPairs: [string, string][] = [];
      for (const [k, v] of Object.entries(backup.hydration)) {
        const existing = await AsyncStorage.getItem(k).catch(() => null);
        if (existing === null) hydrationPairs.push([k, String(v)]); // phone's day wins
      }
      setState((p) => ({ ...p, ...next }));
      await AsyncStorage.multiSet([
        ["glucoseReadings", JSON.stringify(next.glucoseReadings)],
        ["bpReadings", JSON.stringify(next.bpReadings)],
        ["symptomEntries", JSON.stringify(next.symptomEntries)],
        ["healthEvents", JSON.stringify(next.healthEvents)],
        ["medications", JSON.stringify(next.medications)],
        ["alerts", JSON.stringify(next.alerts)],
        ["profile", JSON.stringify(next.profile)],
        ...(next.condition ? [["condition", JSON.stringify(next.condition)] as [string, string]] : []),
        ...hydrationPairs,
        ...(mergedLab.length ? [["labResultsHistory", JSON.stringify(mergedLab)] as [string, string]] : []),
        ...(mergedJournal.length ? [["burnoutEntries", JSON.stringify(mergedJournal)] as [string, string]] : []),
        ...(backup.emergencyCountry ? [[EMERGENCY_COUNTRY_STORAGE_KEY, backup.emergencyCountry] as [string, string]] : []),
      ]);
      if (backup.emergencyCountry) setState((p) => ({ ...p, emergencyCountry: backup.emergencyCountry as string }));
      const added = glucose.added + bp.added + symptoms.added + events.added + meds.added;
      return { ok: true, message: `Backup imported: ${added} record${added === 1 ? "" : "s"} added (existing data on this phone was kept). Set a new PIN for this phone in Settings if you use the PIN lock.` };
    } catch (err: any) {
      return { ok: false, message: err?.message || "Import failed — nothing was changed." };
    }
  }, []);

  const processVoiceCommand = useCallback(async (transcript: string): Promise<{ ok: boolean; message: string }> => {
    if (!stateRef.current.isPro) {
      return { ok: false, message: "Voice logging is a PRO feature." };
    }
    const parsed = await parseVoiceLog(transcript, stateRef.current.apiKey);
    if (!parsed.success) return { ok: false, message: "Could not understand voice command. Nothing was logged." };

    const actions: string[] = [];
    const rejected: string[] = [];
    if (parsed.glucose) {
      // parseVoiceLog already returns canonical mg/dL ("6.5 mmol/L" -> 117).
      // Converting again here produced 2108 and rejected the reading.
      const unit = stateRef.current.profile.glucoseUnit || DEFAULT_GLUCOSE_UNIT;
      const valueMgDl = voiceGlucoseToMgDl(parsed.glucose);
      if (isPlausibleGlucoseMgDl(valueMgDl) && addGlucoseReading(valueMgDl, undefined, parsed.notes || "Voice Log")) {
        actions.push(`Glucose ${formatGlucose(valueMgDl, unit)}`);
      } else {
        rejected.push("glucose value did not look plausible");
      }
    }
    if (parsed.systolic && parsed.diastolic) {
      if (isPlausibleBP(parsed.systolic, parsed.diastolic) &&
          addBPReading(parsed.systolic, parsed.diastolic, undefined, parsed.notes || "Voice Log")) {
        actions.push(`Blood Pressure ${parsed.systolic}/${parsed.diastolic}`);
      } else {
        rejected.push("blood pressure did not look plausible");
      }
    }
    if (!actions.length) {
      return { ok: false, message: rejected.length ? `Nothing logged: ${rejected.join("; ")}. Please log manually.` : "Voice log processed, but no reading was found. Nothing was logged." };
    }
    return { ok: true, message: `Logged: ${actions.join(", ")}${rejected.length ? ` (skipped: ${rejected.join("; ")})` : ""}` };
  }, [addGlucoseReading, addBPReading]);

  const syncHealthData = useCallback(async () => {
    if (!stateRef.current.isPro) {
      return { success: false, count: 0, message: "Apple HealthKit import is a HEEDKEA PRO feature." };
    }
    if (!(await HealthBridge.isAvailable())) {
      return {
        success: false,
        count: 0,
        message: "Apple HealthKit is not available on this device. Health sync works on iPhone only; there is no Android health sync yet.",
      };
    }
    const authorized = await HealthBridge.authorize();
    if (!authorized) {
      return {
        success: false,
        count: 0,
        message: "HEEDKEA does not have permission to read Apple Health. Allow glucose and blood pressure access for HEEDKEA in the Health app, then try again.",
      };
    }
    const recent = await HealthBridge.fetchRecentData(7);
    const cur = stateRef.current;
    const existingGlucoseIds = new Set(cur.glucoseReadings.map((r) => r.sourceId).filter(Boolean));
    const existingBPIds = new Set(cur.bpReadings.map((r) => r.sourceId).filter(Boolean));
    const newGlucose: GlucoseReading[] = [];
    const newBP: BPReading[] = [];
    const importedIds: string[] = [];
    // Batch ALL samples with their real timestamps. Imported readings
    // never fire caregiver alerts (an old critical must not alert now).
    for (const sample of recent) {
      if (sample.type === "glucose") {
        if (existingGlucoseIds.has(sample.sourceId)) { importedIds.push(sample.sourceId); continue; }
        if (!isPlausibleGlucoseMgDl(sample.value)) continue; // not imported, not marked
        if (cur.glucoseReadings.some((g) => Math.abs(g.timestamp - sample.timestamp) < 60000 && g.value === Math.round(sample.value))) {
          importedIds.push(sample.sourceId); continue;
        }
        newGlucose.push({
          id: generateId(), sourceId: sample.sourceId, value: Math.round(sample.value),
          timestamp: sample.timestamp, notes: "Synced from Health",
        });
        importedIds.push(sample.sourceId);
      } else if (sample.type === "bp" && sample.secondary) {
        if (existingBPIds.has(sample.sourceId)) { importedIds.push(sample.sourceId); continue; }
        if (!isPlausibleBP(sample.value, sample.secondary)) continue;
        if (cur.bpReadings.some((b) => Math.abs(b.timestamp - sample.timestamp) < 60000 && b.systolic === Math.round(sample.value))) {
          importedIds.push(sample.sourceId); continue;
        }
        newBP.push({
          id: generateId(), sourceId: sample.sourceId,
          systolic: Math.round(sample.value), diastolic: Math.round(sample.secondary),
          timestamp: sample.timestamp, notes: "Synced from Health",
        });
        importedIds.push(sample.sourceId);
      }
    }
    if (newGlucose.length || newBP.length) {
      const nextGlucose = sortedDesc([...newGlucose, ...validGlucoseReadings(cur.glucoseReadings)]);
      const nextBP = sortedDesc([...newBP, ...validBPReadings(cur.bpReadings)]);
      setState((p) => ({ ...p, glucoseReadings: nextGlucose, bpReadings: nextBP }));
      save("glucoseReadings", nextGlucose);
      save("bpReadings", nextBP);
      if (newGlucose.length) upsertGlucoseReadingsBatch(newGlucose).catch(() => { });
      if (newBP.length) upsertBPReadingsBatch(newBP).catch(() => { });
    }
    // Mark ONLY actually-imported (or already-present) sample ids.
    await HealthBridge.markImported(importedIds).catch(() => { });
    const count = newGlucose.length + newBP.length;
    return {
      success: true,
      count,
      message: count
        ? `Imported ${count} reading${count === 1 ? "" : "s"} from Apple Health.`
        : "Apple Health checked — no new glucose or blood pressure readings to import.",
    };
  }, [save]);

  const getForecast = useCallback(async () => {
    const readings = [...validGlucoseReadings(state.glucoseReadings), ...validBPReadings(state.bpReadings)].sort((a, b) => b.timestamp - a.timestamp);
    return await generatePrediction(state.condition || "other", readings, state.apiKey);
  }, [state.condition, state.glucoseReadings, state.bpReadings, state.apiKey]);

  const analyzeDocument = useCallback(async (base64: string, mime: string) => {
    return await analyzeLabResult(base64, mime, state.apiKey);
  }, [state.apiKey]);

  useEffect(() => {
    if (state.isPro && state.isOnboarded) {
      syncHealthData();
    }
  }, [state.isPro, state.isOnboarded]);

  const deleteGlucoseReading = useCallback((id: string) => {
    const next = stateRef.current.glucoseReadings.filter((r) => r.id !== id);
    setState((p) => ({ ...p, glucoseReadings: next }));
    save("glucoseReadings", next);
    deleteGlucoseReadingDB(id).catch(() => { });
  }, [save]);

  const deleteBPReading = useCallback((id: string) => {
    const next = stateRef.current.bpReadings.filter((r) => r.id !== id);
    setState((p) => ({ ...p, bpReadings: next }));
    save("bpReadings", next);
    deleteBPReadingDB(id).catch(() => { });
  }, [save]);

  const deleteSymptomEntry = useCallback((id: string) => {
    const next = stateRef.current.symptomEntries.filter((r) => r.id !== id);
    setState((p) => ({ ...p, symptomEntries: next }));
    save("symptomEntries", next);
    deleteSymptomEntryDB(id).catch(() => { });
  }, [save]);

  const value: AppContextType = {
    ...state,
    emergencyNumber: emergencyNumberForCountry(state.emergencyCountry),
    setEmergencyCountry,
    profile: state.profile || defaultProfile, // Explicitly ensure profile is present
    setOnboarded, setAuthenticated, setCondition, setPhoneNumber, updateProfile,
    addGlucoseReading, addHealthEvent, getLatestGlucose, getGlucoseTrend, getGlucoseRiskLevel, getGlucoseAlertLevel, deleteGlucoseReading,
    addBPReading, getLatestBP, getBPTrend, getBPRiskLevel, getBPAlertLevel, deleteBPReading,
    addSymptomEntry, deleteSymptomEntry,
    addAlert, markAlertRead, clearAlerts, clearAllData,
    addMedication, removeMedication, toggleMedicationTaken, getMedicationAdherence,
    getPrimaryRiskLevel, getConditionConfig: getConditionConfigMemo,
    logout, deleteAccount, resetSetup,
    setApiMode, setApiKey, completeTour, resetTour, setUserRole,
    addAgent, removeAgent, askAI, notifyCaregiver,
    setAuthMode, setPin, lock, unlock,
    setCloudUserId, setSyncEnabled, syncToCloud, restoreFromCloud,
    completeAccountSignIn, clearPasswordReset, clearAuthLinkError, dismissPinSetup,
    setIsPro, purchasePro, restorePro, redeemPromoCode, setLocalPromoCode, setGlucoseUnit, setEnvMode,
    exportDataAsCSV, exportBackup, importBackup, processVoiceCommand, broadcastEmergency,
    syncHealthData, getForecast, analyzeDocument,
  };

  return (
    <AppContext.Provider value={value}>
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used within AppProvider");
  return ctx;
}
