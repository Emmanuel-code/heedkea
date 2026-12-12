import AsyncStorage from "@react-native-async-storage/async-storage";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { Alert as RNAlert } from "react-native";
import { ConditionType, getConditionConfig } from "@/constants/conditions";
import { askAI as askAIService, parseVoiceLog, AIResponse, ApiMode } from "@/services/aiService";
import { GlucoseUnit, convertToStore, convertToDisplay, formatGlucose, normalizeGlucoseToMgDl, DEFAULT_GLUCOSE_UNIT } from "@/lib/units";
import {
  glucoseAlertLevel, bpAlertLevel, glucoseRiskLevel, bpRiskLevel,
  validGlucoseReadings, validBPReadings, latestReading, sortedDesc,
  isPlausibleGlucoseMgDl, isPlausibleBP, isPlausibleInsulinDose, isPlausibleCarbs,
  sanitizeThresholds, sanitizeBPTargets, medicationAdherence, localDateKey,
  generateId as clinicalGenerateId, hashPin, isWeakPin, parseValidTime,
} from "@/lib/clinical";
import { supabase } from "@/lib/supabase";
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
import { getPIN, savePIN, deletePIN, getSecure, saveSecure, clearAllSecure } from "@/lib/secureStorage";
import { addToSyncQueue, getSyncQueue, removeFromSyncQueue, incrementRetryCount, clearSyncQueue, SyncOperation } from "@/lib/syncQueue";
import {
  registerForPushNotificationsAsync,
  scheduleMedicationReminder,
  cancelAllNotifications,
  cancelMedicationReminders,
  scheduleCheckInReminder
} from "@/lib/notifications";
import { broadcastEmergencyAlert, EmergencyContact, SOSResult } from "@/services/emergencyService";
import { HealthBridge } from "@/lib/health";
import { generatePrediction } from "@/services/predictionService";
import { analyzeLabResult } from "@/services/labAnalysisService";
// Note: Purchases are handled via dynamic imports to prevent Web crashes

export type UserRole = "user" | "agent" | "admin";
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
  id: string;
  value: number;
  timestamp: number;
  notes?: string;
  mealContext?: "before_meal" | "after_meal" | "fasting" | "bedtime";
  insulinDose?: number;
  carbsGrams?: number;
}

export interface BPReading {
  id: string;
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
  kind: "insulin" | "meal";
  timestamp: number;
  notes?: string;
  insulinDose?: number;
  insulinType?: string;
  carbsGrams?: number;
  food?: string;
}

export interface SymptomEntry {
  id: string;
  symptoms: string[];
  severity: 1 | 2 | 3;
  timestamp: number;
  notes?: string;
}

export interface Medication {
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
}

interface AppContextType extends AppState {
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
    carbsGrams?: number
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
    position?: "sitting" | "standing" | "lying"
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
  logout: () => void;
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
  notifyCaregiver: (message: string) => Promise<{ ok: boolean; via: string }>;
  // Auth & security
  setAuthMode: (mode: AuthMode) => void;
  /** Returns false (and stores nothing) for weak PINs. */
  setPin: (pin: string) => Promise<boolean>;
  lock: () => void;
  unlock: () => void;
  // Cloud sync
  setCloudUserId: (id: string) => void;
  setSyncEnabled: (v: boolean) => void;
  syncToCloud: () => Promise<{ ok: boolean; message: string }>;
  restoreFromCloud: (userId?: string) => Promise<{ ok: boolean; message: string }>;
  setIsPro: (v: boolean, type?: "monthly" | "annual") => void;
  purchasePro: (pack: any) => Promise<boolean>;
  restorePro: () => Promise<boolean>;
  setGlucoseUnit: (unit: GlucoseUnit) => void;
  setEnvMode: (mode: EnvMode) => void;
  exportDataAsCSV: () => Promise<void>;
  processVoiceCommand: (transcript: string) => Promise<{ ok: boolean; message: string }>;
  broadcastEmergency: (message: string, value: string, options?: { force?: boolean }) => Promise<SOSResult>;
  // Professional Services
  syncHealthData: () => Promise<{ success: boolean; count: number }>;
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
  lastSyncedAt: null,
  syncEnabled: true,
  isPro: false,
  isLocked: false,
  envMode: "production",
};

function safeParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed === null || parsed === undefined ? fallback : parsed;
  } catch {
    return fallback; // one corrupt key must not nuke the whole session
  }
}
const safeArray = <T,>(raw: string | null | undefined): T[] => {
  const parsed = safeParse<unknown>(raw, []);
  return Array.isArray(parsed) ? (parsed as T[]) : [];
};

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AppState>(defaultState);
  const stateRef = useRef(state);
  stateRef.current = state;
  const caregiverAlertRef = useRef<{ key: string; at: number } | null>(null);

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

  const loadFromStorage = async () => {
    try {
      const keys = [
        "isOnboarded", "isAuthenticated", "condition", "phoneNumber", "profile",
        "glucoseReadings", "healthEvents", "bpReadings", "symptomEntries", "medications", "alerts",
        "apiMode", "apiKey", "tourCompleted", "userRole", "agents",
        "authMode", "cloudUserId", "lastSyncedAt", "syncEnabled", "isPro", "envMode",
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
            glucoseUnit: merged.glucoseUnit === "mg/dL" || merged.glucoseUnit === "mmol/L" ? merged.glucoseUnit : DEFAULT_GLUCOSE_UNIT,
            caregivers: Array.isArray(merged.caregivers) ? merged.caregivers : [],
          };
        } catch (e) {
          console.warn("Failed to parse local profile:", e);
          updates.profile = { ...defaultProfile };
        }
      } else {
        updates.profile = { ...defaultProfile };
      }
      // Purge legacy 0/implausible readings so they can never be "latest",
      // pollute averages/A1C/risk, or re-fire alerts.
      updates.glucoseReadings = sortedDesc(validGlucoseReadings(safeArray<GlucoseReading>(data.glucoseReadings)));
      updates.healthEvents = sortedDesc(safeArray<HealthEvent>(data.healthEvents));
      updates.bpReadings = sortedDesc(validBPReadings(safeArray<BPReading>(data.bpReadings)));
      updates.symptomEntries = sortedDesc(safeArray<SymptomEntry>(data.symptomEntries));
      updates.medications = safeArray<Medication>(data.medications);
      updates.alerts = sortedDesc(safeArray<Alert>(data.alerts));
      if (data.apiMode) updates.apiMode = "live";
      updates.apiKey = ""; // never load a client AI key (audit #6)
      updates.tourCompleted = safeParse(data.tourCompleted, false);
      updates.userRole = safeParse(data.userRole, "user");
      updates.agents = safeArray<SupportAgent>(data.agents);
      updates.authMode = safeParse(data.authMode, "local");
      if (data.cloudUserId) updates.cloudUserId = data.cloudUserId;
      updates.lastSyncedAt = safeParse(data.lastSyncedAt, null);
      updates.syncEnabled = safeParse(data.syncEnabled, true);
      updates.isPro = safeParse(data.isPro, false);
      if (data.envMode) {
        try {
          updates.envMode = JSON.parse(data.envMode) as EnvMode;
        } catch {
          updates.envMode = (data.envMode === "demo" ? "demo" : "production");
        }
      }

      // PIN (hashed) lives only in SecureStore. Lock on cold start whenever a
      // PIN is set — or was set but is missing (fail closed, sign-out resets).
      const securePin = await getPIN();
      if (updates.profile) {
        updates.profile.pinEnabled = !!securePin || updates.profile.pinEnabled === true;
        updates.isLocked = updates.profile.pinEnabled;
      }

      // API key is env-provisioned — no need to load from SecureStore
      // (kept for backwards compat but overridden by env key above)

      // If there's an active Supabase session, restore from cloud and mark authenticated
      if (sessionData.session?.user) {
        const userId = sessionData.session.user.id;
        updates.cloudUserId = userId;
        updates.isAuthenticated = true;
        updates.authMode = "account";
        updates.syncEnabled = true;

        // Fetch all cloud data in background — apply on top of local cache
        fetchAllUserData().then(({ profileRes, glucose, bp, symptoms, meds, alerts }) => {
          const prev = stateRef.current;
          const next: Partial<AppState> = { lastSyncedAt: Date.now() };
          if (profileRes) {
            next.condition = (profileRes.condition as ConditionType) ?? prev.condition;
            const mergedCloud = { ...defaultProfile, ...prev.profile, ...profileRes.profile, pinEnabled: prev.profile.pinEnabled };
            next.profile = { ...mergedCloud, ...sanitizeThresholds(mergedCloud.lowThreshold, mergedCloud.highThreshold), ...sanitizeBPTargets(mergedCloud.bpSystolicTarget, mergedCloud.bpDiastolicTarget) };
          }
          const cleanGlucose = sortedDesc(validGlucoseReadings(glucose ?? []));
          const cleanBP = sortedDesc(validBPReadings(bp ?? []));
          if (cleanGlucose.length) next.glucoseReadings = cleanGlucose;
          if (cleanBP.length) next.bpReadings = cleanBP;
          if (symptoms?.length) next.symptomEntries = sortedDesc(symptoms);
          if (meds?.length) next.medications = meds;
          if (alerts?.length) next.alerts = sortedDesc(alerts);
          const pairs: [string, string][] = [
            ["lastSyncedAt", JSON.stringify(Date.now())],
            ["cloudUserId", userId],
          ];
          if (next.condition) pairs.push(["condition", JSON.stringify(next.condition)]);
          if (next.glucoseReadings) pairs.push(["glucoseReadings", JSON.stringify(next.glucoseReadings)]);
          if (next.bpReadings) pairs.push(["bpReadings", JSON.stringify(next.bpReadings)]);
          if (next.medications) pairs.push(["medications", JSON.stringify(next.medications)]);
          AsyncStorage.multiSet(pairs).catch(() => { });
          setState((p) => ({ ...p, ...next, isLocked: p.isLocked }));
          if (next.medications) syncMedicationReminders(next.medications).catch(() => { });
        }).catch(() => { });
      }

      setState((prev) => ({ ...prev, ...updates }));

      // Init purchases safely
      try {
        const { initPurchases } = require("@/lib/purchases");
        initPurchases(updates.cloudUserId || undefined);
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
      }
    } catch {
      // Fail closed on load errors if a PIN exists.
      const securePin = await getPIN().catch(() => null);
      setState((prev) => ({
        ...prev,
        isLoading: false,
        isLocked: !!securePin || prev.profile.pinEnabled,
        profile: { ...prev.profile, pinEnabled: !!securePin || prev.profile.pinEnabled },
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

    setState((prev) => ({ ...prev, medications: sampleMeds }));
    AsyncStorage.setItem("medications", JSON.stringify(sampleMeds));
  };

  const save = useCallback(async (key: string, value: unknown) => {
    try {
      await AsyncStorage.setItem(key, JSON.stringify(value));
    } catch { }
  }, []);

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
    return true;
  }, [save]);

  const addGlucoseReading = useCallback(
    (value: number, mealContext?: GlucoseReading["mealContext"], notes?: string, insulinDose?: number, carbsGrams?: number): boolean => {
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
        addToSyncQueue({ type: 'glucose', action: 'insert', data: reading });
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
          addToSyncQueue({ type: 'alert', action: 'insert', data: newAlert });
        });
        if (level === "critical") notifyCaregiver(newAlert.message, "critical");
      }
      return true;
    },
    [save]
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
    (systolic: number, diastolic: number, pulse?: number, notes?: string, position: "sitting" | "standing" | "lying" = "sitting"): boolean => {
      if (!isPlausibleBP(systolic, diastolic, pulse)) return false;
      const reading: BPReading = {
        id: generateId(), systolic: Math.round(systolic), diastolic: Math.round(diastolic),
        pulse: pulse ? Math.round(pulse) : undefined, timestamp: Date.now(), notes, position,
      };
      const next = [reading, ...validBPReadings(stateRef.current.bpReadings)];
      setState((p) => ({ ...p, bpReadings: next }));
      save("bpReadings", next);
      insertBPReading(reading).catch(() => {
        addToSyncQueue({ type: 'bp', action: 'insert', data: reading });
        setState(p => ({ ...p, pendingSyncCount: p.pendingSyncCount + 1 }));
      });

      // Both extremes alert regardless of condition (210/130 and 70/40 alike).
      const level = bpAlertLevel(reading.systolic, reading.diastolic, stateRef.current.profile);
      if (level !== "normal") {
        const isLow = reading.systolic < 90 || reading.diastolic < 60;
        const newAlert: Alert = {
          id: generateId(),
          level,
          message: level === "critical"
            ? isLow
              ? `CRITICAL: Very low BP ${reading.systolic}/${reading.diastolic} — seek assistance or call 112`
              : `CRITICAL: Hypertensive crisis ${reading.systolic}/${reading.diastolic} — call 112`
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
          addToSyncQueue({ type: 'alert', action: 'insert', data: newAlert });
        });
        if (level === "critical") notifyCaregiver(newAlert.message, "critical");
      }
      return true;
    },
    [save]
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
        message: `${severity === 3 ? "Severe" : "Concerning"} symptoms logged: ${clean.join(", ")}. If this feels like an emergency, call 112.`,
        timestamp: Date.now(), read: false,
      };
      const nextAlerts = [alert, ...stateRef.current.alerts];
      setState((p) => ({ ...p, alerts: nextAlerts }));
      save("alerts", nextAlerts);
      insertAlert(alert).catch(() => { });
      if (alert.level === "critical") notifyCaregiver(alert.message, "critical");
    }
    return true;
  }, [save]);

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
        if (parseValidTime(time)) await scheduleMedicationReminder(med.id, med.name, time);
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
      await savePIN(hashPin(pin)); // only the salted hash is stored
    } else {
      await deletePIN();
    }
    const newProfile = { ...stateRef.current.profile, pinEnabled: !!pin };
    setState((p) => ({ ...p, profile: newProfile, isLocked: pin ? p.isLocked : false }));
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
    setState((p) => ({ ...p, isSyncing: true }));
    try {
      // High-performance batch synchronization across all entity tables
      await Promise.all([
        upsertProfile(state.profile, state.condition),
        upsertMedications(state.medications),
        upsertGlucoseReadingsBatch(validGlucoseReadings(state.glucoseReadings)),
        upsertBPReadingsBatch(validBPReadings(state.bpReadings)),
        upsertSymptomEntriesBatch(state.symptomEntries),
        upsertAlertsBatch(state.alerts),
      ]);
      // Also drain any pending offline operations
      await processSyncQueue();
      const now = Date.now();
      setState((p) => ({ ...p, isSyncing: false, lastSyncedAt: now }));
      save("lastSyncedAt", now);
      return { ok: true, message: "All data synced to Supabase" };
    } catch {
      setState((p) => ({ ...p, isSyncing: false }));
      return { ok: false, message: "Sync failed — check connection" };
    }
  }, [state, save]);

  const restoreFromCloud = useCallback(async (_userId?: string): Promise<{ ok: boolean; message: string }> => {
    setState((p) => ({ ...p, isSyncing: true }));
    try {
      const { profileRes, glucose, bp, symptoms, meds, alerts } = await fetchAllUserData();
      if (!profileRes && !glucose.length && !bp.length) {
        setState((p) => ({ ...p, isSyncing: false }));
        return { ok: false, message: "No cloud data found" };
      }
      const now = Date.now();
      const cleanGlucose = sortedDesc(validGlucoseReadings(glucose ?? []));
      const cleanBP = sortedDesc(validBPReadings(bp ?? []));
      setState((p) => ({
        ...p,
        isSyncing: false,
        lastSyncedAt: now,
        ...(profileRes ? {
          condition: (profileRes.condition as ConditionType) ?? p.condition,
          profile: (() => { const m = { ...defaultProfile, ...p.profile, ...profileRes.profile, pinEnabled: p.profile.pinEnabled }; return { ...m, ...sanitizeThresholds(m.lowThreshold, m.highThreshold), ...sanitizeBPTargets(m.bpSystolicTarget, m.bpDiastolicTarget) }; })(),
        } : {}),
        ...(cleanGlucose.length ? { glucoseReadings: cleanGlucose } : {}),
        ...(cleanBP.length ? { bpReadings: cleanBP } : {}),
        ...(symptoms.length ? { symptomEntries: sortedDesc(symptoms) } : {}),
        ...(meds.length ? { medications: meds } : {}),
        ...(alerts.length ? { alerts: sortedDesc(alerts) } : {}),
      }));
      if (meds.length) syncMedicationReminders(meds).catch(() => { });
      const pairs: [string, string][] = [["lastSyncedAt", JSON.stringify(now)]];
      if (profileRes?.condition) pairs.push(["condition", JSON.stringify(profileRes.condition)]);
      if (cleanGlucose.length) pairs.push(["glucoseReadings", JSON.stringify(cleanGlucose)]);
      if (cleanBP.length) pairs.push(["bpReadings", JSON.stringify(cleanBP)]);
      if (meds.length) pairs.push(["medications", JSON.stringify(meds)]);
      await AsyncStorage.multiSet(pairs);
      return { ok: true, message: "Data restored from Supabase" };
    } catch {
      setState((p) => ({ ...p, isSyncing: false }));
      return { ok: false, message: "Restore failed — check connection" };
    }
  }, [state.profile, state.condition, save]);


  const processSyncQueue = useCallback(async () => {
    const queue = await getSyncQueue();
    if (queue.length === 0) return;

    setState(p => ({ ...p, isSyncing: true, pendingSyncCount: queue.length }));

    for (const op of queue) {
      try {
        switch (op.type) {
          case 'glucose': await insertGlucoseReading(op.data); break;
          case 'bp': await insertBPReading(op.data); break;
          case 'symptom': await insertSymptomEntry(op.data); break;
          case 'alert': await insertAlert(op.data); break;
          case 'medication': await upsertMedications(op.action === 'delete' ? [] : [op.data]); break;
          case 'profile': await upsertProfile(op.data.profile, op.data.condition); break;
        }
        await removeFromSyncQueue(op.id);
      } catch {
        // Increment retry count — after 3 failures this op is marked 'failed' and skipped
        await incrementRetryCount(op.id);
        // Continue processing the rest of the queue instead of stopping
      }
    }

    const remaining = await getSyncQueue();
    setState(p => ({ ...p, isSyncing: false, pendingSyncCount: remaining.length }));
  }, []);

  useEffect(() => {
    if (state.isAuthenticated && !state.isOffline) {
      processSyncQueue();
    }
  }, [state.isAuthenticated, state.isOffline, processSyncQueue]);

  const logout = useCallback(async () => {
    await supabase.auth.signOut().catch(() => { });
    await cancelAllNotifications().catch(() => { });
    await clearSyncQueue().catch(() => { });
    await deletePIN().catch(() => { });
    await AsyncStorage.multiRemove([
      "isAuthenticated", "isOnboarded", "condition", "cloudUserId", "phoneNumber",
      "syncEnabled", "lastSyncedAt", "authMode", "profile", "glucoseReadings",
      "healthEvents", "bpReadings", "symptomEntries", "medications", "alerts",
      "latestA1C", "isPro", "tourCompleted", "userRole", "agents", "emergencyIncidents",
      "pinAttempts", "pinLockoutUntil",
    ]).catch(() => { });
    // Nothing of the previous user remains for the next person on this phone.
    setState({ ...defaultState, isLoading: false, profile: { ...defaultProfile } });
  }, []);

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
    await deletePIN().catch(() => { });
    await AsyncStorage.multiRemove([
      "glucoseReadings", "healthEvents", "bpReadings", "symptomEntries",
      "medications", "alerts", "latestA1C", "profile", "isPro",
      "emergencyIncidents", "pinAttempts", "pinLockoutUntil",
    ]);
    await clearSyncQueue();
    const { data: sessionData } = await supabase.auth.getSession();
    if (sessionData.session) {
      await Promise.all([
        supabase.from("glucose_readings").delete().eq("user_id", sessionData.session.user.id),
        supabase.from("bp_readings").delete().eq("user_id", sessionData.session.user.id),
        supabase.from("symptom_entries").delete().eq("user_id", sessionData.session.user.id),
        supabase.from("medications").delete().eq("user_id", sessionData.session.user.id),
        supabase.from("alerts").delete().eq("user_id", sessionData.session.user.id),
      ]).catch(() => { });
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
    // ISSUE-017: Store API key in SecureStore (encrypted) — loaded from SecureStore on startup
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
  const notifyCaregiver = useCallback(async (message: string, level: string = "normal"): Promise<{ ok: boolean; via: string }> => {
    const { caregiverPhone, caregiverEmail, caregiverName, name: patientName, caregivers } = stateRef.current.profile;

    // Critical alerts are never PRO-gated: primary + whole circle, deduped.
    const targets: Array<{ name: string; email?: string; phone?: string }> = [];
    const seen = new Set<string>();
    const pushTarget = (t: { name: string; email?: string; phone?: string }) => {
      const key = `${t.phone ?? ""}|${t.email ?? ""}`;
      if ((!t.phone && !t.email) || seen.has(key)) return;
      seen.add(key);
      targets.push(t);
    };
    if (caregiverEmail || caregiverPhone) {
      pushTarget({ name: caregiverName || "Primary Caregiver", email: caregiverEmail || undefined, phone: caregiverPhone || undefined });
    }
    (caregivers ?? []).forEach((cg) => pushTarget({ name: cg.name, email: cg.email || undefined, phone: cg.phone || undefined }));

    if (targets.length === 0) return { ok: false, via: "none" };
    if (level === "critical") {
      const last = caregiverAlertRef.current;
      if (last && last.key === message && Date.now() - last.at < 10 * 60 * 1000) {
        return { ok: false, via: "cooldown" };
      }
      caregiverAlertRef.current = { key: message, at: Date.now() };
    }
    const apiUrl = process.env.EXPO_PUBLIC_API_URL;
    if (!apiUrl) return { ok: false, via: "offline" };

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (sessionData.session?.access_token) {
        headers.Authorization = `Bearer ${sessionData.session.access_token}`;
      }
      const responses = await Promise.all(targets.map((target) =>
        fetch(`${apiUrl}/api/notify/caregiver`, {
          method: "POST",
          headers,
          body: JSON.stringify({
            caregiverName: target.name,
            caregiverEmail: target.email || undefined,
            caregiverPhone: target.phone || undefined,
            patientName: patientName || "Your Patient",
            message,
            level,
          }),
        }).catch(() => null)
      ));
      const anyOk = responses.some((r) => r?.ok);
      return { ok: anyOk, via: anyOk ? "server" : "delivery_failed" };
    } catch {
      return { ok: false, via: "error" };
    }
  }, []);

  const setGlucoseUnit = useCallback((unit: GlucoseUnit) => {
    const next = { ...stateRef.current.profile, glucoseUnit: unit };
    setState((p) => ({ ...p, profile: next }));
    save("profile", next);
  }, [save]);

  const setEnvMode = useCallback((mode: EnvMode) => {
    setState((p) => ({ ...p, envMode: mode }));
    save("envMode", mode);
  }, [save]);

  const broadcastEmergency = useCallback(async (message: string, value: string, options?: { force?: boolean }): Promise<SOSResult> => {
    const { caregiverPhone, caregiverEmail, caregiverName, caregivers, name: patientName } = stateRef.current.profile;
    const contacts: EmergencyContact[] = [];
    const seen = new Set<string>();
    const pushContact = (contact: EmergencyContact) => {
      const key = `${contact.phone ?? ""}|${contact.email ?? ""}`;
      if ((!contact.phone && !contact.email) || seen.has(key)) return;
      seen.add(key);
      contacts.push(contact);
    };
    // Primary caregiver is always included; the wider circle is not PRO-gated
    // for critical alerts.
    if (caregiverPhone || caregiverEmail) {
      pushContact({ name: caregiverName || "Emergency Contact", phone: caregiverPhone || "", email: caregiverEmail || undefined });
    }
    (caregivers ?? []).forEach((cg) => pushContact({ name: cg.name, phone: cg.phone || "", email: cg.email || undefined }));
    return broadcastEmergencyAlert(patientName || "HEEDKEA User", contacts, message, value, undefined, options);
  }, []);

  const setIsPro = useCallback(async (v: boolean, type: "monthly" | "annual" = "monthly") => {
    // In production, we don't manually set setIsPro(true) from the UI.
    // We call purchasePackage or restorePurchases instead.
    // This local override remains for demo/internal testing if needed.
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
    save("profile", { ...state.profile, subscriptionType: v ? type : "free", subscriptionExpiry: v ? expiry : undefined });
  }, [save, state.profile]);

  const purchasePro = useCallback(async (pack: any) => {
    try {
      const { purchasePackage } = require("@/lib/purchases");
      const status = await purchasePackage(pack);
      setState(p => ({
        ...p,
        isPro: status.isPro,
        profile: {
          ...p.profile,
          subscriptionType: status.type,
          subscriptionExpiry: status.expiryDate ?? undefined
        }
      }));
      return !!status.isPro;
    } catch (e) {
      return false;
    }
  }, []);

  const restorePro = useCallback(async () => {
    try {
      const { restorePurchases } = require("@/lib/purchases");
      const status = await restorePurchases();
      setState(p => ({
        ...p,
        isPro: status.isPro,
        profile: {
          ...p.profile,
          subscriptionType: status.type,
          subscriptionExpiry: status.expiryDate ?? undefined
        }
      }));
      return !!status.isPro;
    } catch (e) {
      return false;
    }
  }, []);

  const exportDataAsCSV = useCallback(async () => {
    if (!state.isPro) {
      RNAlert.alert("PRO Feature", "Data export is only available for HEEDKEA PRO members.");
      return;
    }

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
  }, [state.isPro, state.glucoseReadings, state.bpReadings, state.symptomEntries, state.healthEvents, state.profile.glucoseUnit]);

  const processVoiceCommand = useCallback(async (transcript: string): Promise<{ ok: boolean; message: string }> => {
    if (!stateRef.current.isPro) {
      return { ok: false, message: "Voice logging is a PRO feature." };
    }
    const parsed = await parseVoiceLog(transcript, stateRef.current.apiKey);
    if (!parsed.success) return { ok: false, message: "Could not understand voice command. Nothing was logged." };

    const actions: string[] = [];
    const rejected: string[] = [];
    if (parsed.glucose) {
      // Voice values in mmol/L (spoken unit, small magnitude, or user's unit
      // with a decimal value) must be converted, never stored raw as mg/dL.
      const spokenMmol = /mmol/i.test(transcript);
      const unit = stateRef.current.profile.glucoseUnit || DEFAULT_GLUCOSE_UNIT;
      const { valueMgDl } = spokenMmol || unit === "mmol/L"
        ? normalizeGlucoseToMgDl(parsed.glucose, spokenMmol ? "mmol/L" : parsed.glucose < 35 ? "mmol/L" : "mg/dL")
        : normalizeGlucoseToMgDl(parsed.glucose, null);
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
    if (!state.isPro) return { success: false, count: 0 };
    const authorized = await HealthBridge.authorize();
    if (!authorized) return { success: false, count: 0 };

    const recent = await HealthBridge.fetchRecentData(7);
    let count = 0;

    // De-duplicate and add
    recent.forEach(r => {
      const exists = r.type === 'glucose'
        ? state.glucoseReadings.some(g => Math.abs(g.timestamp - r.timestamp) < 60000)
        : state.bpReadings.some(b => Math.abs(b.timestamp - r.timestamp) < 60000);

      if (!exists) {
        const added = r.type === 'glucose'
          ? addGlucoseReading(r.value, undefined, "Synced from Health")
          : r.type === 'bp' && r.secondary
            ? addBPReading(r.value, r.secondary, undefined, "Synced from Health")
            : false;
        if (added) count++;
      }
    });

    return { success: true, count };
  }, [state.isPro, state.glucoseReadings, state.bpReadings, addGlucoseReading, addBPReading]);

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
    setIsPro, purchasePro, restorePro, setGlucoseUnit, setEnvMode,
    exportDataAsCSV, processVoiceCommand, broadcastEmergency,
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
