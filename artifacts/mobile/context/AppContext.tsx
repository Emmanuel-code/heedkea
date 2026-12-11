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
import { GlucoseUnit, convertToStore, convertToDisplay } from "@/lib/units";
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
  scheduleCheckInReminder
} from "@/lib/notifications";
import { broadcastEmergencyAlert, EmergencyContact } from "@/services/emergencyService";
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

const DEFAULT_AGENTS: SupportAgent[] = [
  { id: "ag_1", name: "Maya R.", role: "health_coach", bio: "Certified diabetes educator, 8 years experience.", avatarColor: "#10B981", online: true, responseTimeMin: 5, conditions: ["type1_diabetes", "type2_diabetes"] },
  { id: "ag_2", name: "Dr. Idris", role: "nurse", bio: "Cardiac nurse practitioner specializing in BP management.", avatarColor: "#EF4444", online: true, responseTimeMin: 12, conditions: ["hypertension", "hypotension"] },
  { id: "ag_3", name: "Sam T.", role: "peer_support", bio: "Living with Type 2 for 6 years. Here to listen.", avatarColor: "#0EA5E9", online: false, responseTimeMin: 60, conditions: ["type2_diabetes"] },
];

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
  ) => void;
  getLatestGlucose: () => GlucoseReading | null;
  getGlucoseTrend: () => TrendDirection;
  getGlucoseRiskLevel: () => number;
  getGlucoseAlertLevel: (value: number) => AlertLevel;
  deleteGlucoseReading: (id: string) => void;
  // BP
  addBPReading: (
    systolic: number,
    diastolic: number,
    pulse?: number,
    notes?: string,
    position?: "sitting" | "standing" | "lying"
  ) => void;
  getLatestBP: () => BPReading | null;
  getBPTrend: () => TrendDirection;
  getBPRiskLevel: () => number;
  getBPAlertLevel: (systolic: number, diastolic: number) => AlertLevel;
  deleteBPReading: (id: string) => void;
  // Symptoms
  addSymptomEntry: (symptoms: string[], severity: 1 | 2 | 3, notes?: string) => void;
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
  getMedicationAdherence: () => number;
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
  setPin: (pin: string) => void;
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
  broadcastEmergency: (message: string, value: string) => Promise<void>;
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
  glucoseUnit: "mg/dL",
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

function generateId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

const defaultState: AppState = {
  isOnboarded: false,
  isAuthenticated: false,
  condition: null,
  phoneNumber: "",
  profile: defaultProfile,
  glucoseReadings: [],
  bpReadings: [],
  symptomEntries: [],
  medications: [],
  alerts: [],
  pendingSyncCount: 0,
  isLoading: true,
  isSyncing: false,
  isOffline: false,
  apiMode: "live",
  apiKey: process.env.EXPO_PUBLIC_GROQ_API_KEY ?? "",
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

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AppState>(defaultState);

  useEffect(() => {
    loadFromStorage();
    registerForPushNotificationsAsync();
  }, []);

  const loadFromStorage = async () => {
    try {
      const keys = [
        "isOnboarded", "isAuthenticated", "condition", "phoneNumber", "profile",
        "glucoseReadings", "bpReadings", "symptomEntries", "medications", "alerts",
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
      if (data.isOnboarded) updates.isOnboarded = JSON.parse(data.isOnboarded);
      if (data.isAuthenticated) updates.isAuthenticated = JSON.parse(data.isAuthenticated);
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
          updates.profile = { ...defaultProfile, ...(parsed || {}) };
        } catch (e) {
          console.warn("Failed to parse local profile:", e);
          updates.profile = defaultProfile;
        }
      } else {
        updates.profile = defaultProfile;
      }
      if (data.glucoseReadings) updates.glucoseReadings = JSON.parse(data.glucoseReadings);
      if (data.bpReadings) updates.bpReadings = JSON.parse(data.bpReadings);
      if (data.symptomEntries) updates.symptomEntries = JSON.parse(data.symptomEntries);
      if (data.medications) updates.medications = JSON.parse(data.medications);
      if (data.alerts) updates.alerts = JSON.parse(data.alerts);
      // API mode always live — keys provisioned from env or user SecureStore
      if (data.apiMode) updates.apiMode = "live";
      const storedApiKey = await getSecure("apiKey");
      updates.apiKey = storedApiKey || process.env.EXPO_PUBLIC_GROQ_API_KEY || "";
      if (data.tourCompleted) updates.tourCompleted = JSON.parse(data.tourCompleted);
      if (data.userRole) updates.userRole = JSON.parse(data.userRole);
      if (data.agents) updates.agents = JSON.parse(data.agents);
      if (data.authMode) updates.authMode = JSON.parse(data.authMode);
      if (data.cloudUserId) updates.cloudUserId = data.cloudUserId;
      if (data.lastSyncedAt) updates.lastSyncedAt = JSON.parse(data.lastSyncedAt);
      if (data.syncEnabled) updates.syncEnabled = JSON.parse(data.syncEnabled);
      if (data.isPro) updates.isPro = JSON.parse(data.isPro);
      if (data.envMode) {
        try {
          updates.envMode = JSON.parse(data.envMode) as EnvMode;
        } catch {
          updates.envMode = (data.envMode === "demo" ? "demo" : "production");
        }
      }

      // ISSUE-002: PIN stays only in SecureStore — just set pinEnabled flag based on presence
      const securePin = await getPIN();
      if (updates.profile) {
        updates.profile.pinEnabled = !!securePin;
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
          setState((prev) => {
            const next: Partial<AppState> = { lastSyncedAt: Date.now() };
            if (profileRes) {
              next.condition = (profileRes.condition as ConditionType) ?? prev.condition;
              next.profile = { ...defaultProfile, ...prev.profile, ...profileRes.profile };
            }
            if (glucose.length) next.glucoseReadings = glucose;
            if (bp.length) next.bpReadings = bp;
            if (symptoms.length) next.symptomEntries = symptoms;
            if (meds.length) next.medications = meds;
            if (alerts.length) next.alerts = alerts;
            // Persist cloud data locally
            const pairs: [string, string][] = [
              ["lastSyncedAt", JSON.stringify(Date.now())],
              ["cloudUserId", userId],
            ];
            if (next.condition) pairs.push(["condition", JSON.stringify(next.condition)]);
            if (next.glucoseReadings) pairs.push(["glucoseReadings", JSON.stringify(next.glucoseReadings)]);
            if (next.bpReadings) pairs.push(["bpReadings", JSON.stringify(next.bpReadings)]);
            if (next.medications) pairs.push(["medications", JSON.stringify(next.medications)]);
            AsyncStorage.multiSet(pairs);
            return { ...prev, ...next };
          });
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
      const currentEnv = data.envMode ? JSON.parse(data.envMode) : "production";
      if (currentEnv === "demo" && !sessionData.session && !data.glucoseReadings && !data.bpReadings) {
        const condition: ConditionType = data.condition ? JSON.parse(data.condition) : "type2_diabetes";
        seedSampleData(condition);
      }
    } catch {
      setState((prev) => ({ ...prev, isLoading: false }));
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
    setState((p) => {
      if (p.envMode === "demo") {
        seedSampleData(c);
      }
      return { ...p, condition: c };
    });
    save("condition", c);
  }, [save]);

  const setPhoneNumber = useCallback((v: string) => {
    setState((p) => ({ ...p, phoneNumber: v }));
    AsyncStorage.setItem("phoneNumber", v);
  }, []);

  const updateProfile = useCallback((updates: Partial<UserProfile>) => {
    setState((p) => {
      const newProfile = { ...p.profile, ...updates };
      save("profile", newProfile);
      upsertProfile(newProfile, p.condition).catch(() => { });
      return { ...p, profile: newProfile };
    });
  }, [save]);

  // ---- Glucose ----
  const getGlucoseAlertLevel = useCallback((value: number): AlertLevel => {
    const { lowThreshold, highThreshold, alertSensitivity } = state.profile;
    const pad = alertSensitivity === "high" ? 10 : alertSensitivity === "low" ? 25 : 15;
    if (value < lowThreshold - 15) return "critical";
    if (value < lowThreshold) return "low";
    if (value > highThreshold + pad * 2) return "critical";
    if (value > highThreshold + pad) return "medium";
    if (value > highThreshold) return "low";
    return "normal";
  }, [state.profile]);

  const addGlucoseReading = useCallback(
    (value: number, mealContext?: GlucoseReading["mealContext"], notes?: string, insulinDose?: number, carbsGrams?: number) => {
      const reading: GlucoseReading = {
        id: generateId(), value, timestamp: Date.now(), mealContext, notes, insulinDose, carbsGrams,
      };
      setState((p) => {
        const next = [reading, ...p.glucoseReadings];
        save("glucoseReadings", next);
        return { ...p, glucoseReadings: next };
      });
      insertGlucoseReading(reading).catch(() => {
        addToSyncQueue({ type: 'glucose', action: 'insert', data: reading });
        setState(p => ({ ...p, pendingSyncCount: p.pendingSyncCount + 1 }));
      });

      const level = getGlucoseAlertLevel(value);
      if (level !== "normal") {
        const msg: Record<Exclude<AlertLevel, "normal">, string> = {
          low: `Glucose at ${value} mg/dL — outside target range`,
          medium: `Glucose elevated at ${value} mg/dL`,
          critical: value < 70
            ? `CRITICAL: Low glucose ${value} mg/dL — act immediately`
            : `CRITICAL: High glucose ${value} mg/dL — seek attention`,
        };
        const newAlert: Alert = {
          id: generateId(), level, message: msg[level], timestamp: Date.now(), read: false, glucoseValue: value,
        };
        setState((p) => {
          const next = [newAlert, ...p.alerts];
          save("alerts", next);
          return { ...p, alerts: next };
        });
        insertAlert(newAlert).catch(() => {
          addToSyncQueue({ type: 'alert', action: 'insert', data: newAlert });
        });
        if (level === "critical") {
          notifyCaregiver(newAlert.message, "critical");
        }

      }
    },
    [getGlucoseAlertLevel, save]
  );

  const getLatestGlucose = useCallback((): GlucoseReading | null =>
    state.glucoseReadings[0] ?? null, [state.glucoseReadings]);

  const getGlucoseTrend = useCallback((): TrendDirection => {
    if (state.glucoseReadings.length < 2) return "stable";
    const d = state.glucoseReadings[0].value - state.glucoseReadings[1].value;
    if (d > 20) return "rising_fast";
    if (d > 8) return "rising";
    if (d < -20) return "falling_fast";
    if (d < -8) return "falling";
    return "stable";
  }, [state.glucoseReadings]);

  const getGlucoseRiskLevel = useCallback((): number => {
    if (!state.glucoseReadings.length) return 0;
    const recent = state.glucoseReadings.slice(0, 5);
    const avg = recent.reduce((s, r) => s + r.value, 0) / recent.length;
    const trend = getGlucoseTrend();
    const { highThreshold } = state.profile;
    let risk = 0;
    if (avg > highThreshold) risk += 40;
    else if (avg > highThreshold * 0.9) risk += 20;
    if (trend === "rising_fast") risk += 35;
    else if (trend === "rising") risk += 20;
    else if (trend === "falling_fast") risk += 25;
    const variance = recent.reduce((s, r) => s + Math.abs(r.value - avg), 0) / recent.length;
    if (variance > 30) risk += 25;
    else if (variance > 15) risk += 10;
    return Math.min(risk, 100);
  }, [state.glucoseReadings, getGlucoseTrend, state.profile]);

  // ---- BP ----
  const getBPAlertLevel = useCallback((systolic: number, diastolic: number): AlertLevel => {
    const { bpSystolicTarget, bpDiastolicTarget } = state.profile;
    const cond = state.condition;
    if (cond === "hypotension") {
      if (systolic < 80 || diastolic < 50) return "critical";
      if (systolic < 90 || diastolic < 60) return "medium";
      return "normal";
    }
    if (systolic >= 180 || diastolic >= 120) return "critical";
    if (systolic >= bpSystolicTarget + 20 || diastolic >= bpDiastolicTarget + 15) return "medium";
    if (systolic >= bpSystolicTarget || diastolic >= bpDiastolicTarget) return "low";
    return "normal";
  }, [state.profile, state.condition]);

  const addBPReading = useCallback(
    (systolic: number, diastolic: number, pulse?: number, notes?: string, position: "sitting" | "standing" | "lying" = "sitting") => {
      const reading: BPReading = {
        id: generateId(), systolic, diastolic, pulse, timestamp: Date.now(), notes, position,
      };
      setState((p) => {
        const next = [reading, ...p.bpReadings];
        save("bpReadings", next);
        return { ...p, bpReadings: next };
      });
      insertBPReading(reading).catch(() => {
        addToSyncQueue({ type: 'bp', action: 'insert', data: reading });
        setState(p => ({ ...p, pendingSyncCount: p.pendingSyncCount + 1 }));
      });

      const level = getBPAlertLevel(systolic, diastolic);
      if (level !== "normal") {
        const cond = state.condition;
        const isLow = cond === "hypotension";
        const newAlert: Alert = {
          id: generateId(),
          level,
          message: level === "critical"
            ? isLow
              ? `CRITICAL: Very low BP ${systolic}/${diastolic} — seek assistance`
              : `CRITICAL: Hypertensive crisis ${systolic}/${diastolic} — call emergency services`
            : isLow
              ? `Low BP reading: ${systolic}/${diastolic} mmHg`
              : `Elevated BP: ${systolic}/${diastolic} mmHg`,
          timestamp: Date.now(),
          read: false,
          systolic,
          diastolic,
        };
        setState((p) => {
          const next = [newAlert, ...p.alerts];
          save("alerts", next);
          return { ...p, alerts: next };
        });
        insertAlert(newAlert).catch(() => {
          addToSyncQueue({ type: 'alert', action: 'insert', data: newAlert });
        });
        if (level === "critical") {
          notifyCaregiver(newAlert.message, "critical");
        }

      }
    },
    [getBPAlertLevel, save, state.condition]
  );

  const getLatestBP = useCallback((): BPReading | null =>
    state.bpReadings[0] ?? null, [state.bpReadings]);

  const getBPTrend = useCallback((): TrendDirection => {
    if (state.bpReadings.length < 2) return "stable";
    const d = state.bpReadings[0].systolic - state.bpReadings[1].systolic;
    if (d > 15) return "rising_fast";
    if (d > 5) return "rising";
    if (d < -15) return "falling_fast";
    if (d < -5) return "falling";
    return "stable";
  }, [state.bpReadings]);

  const getBPRiskLevel = useCallback((): number => {
    if (!state.bpReadings.length) return 0;
    const recent = state.bpReadings.slice(0, 5);
    const avgSys = recent.reduce((s, r) => s + r.systolic, 0) / recent.length;
    const { bpSystolicTarget } = state.profile;
    const trend = getBPTrend();
    let risk = 0;
    if (avgSys > bpSystolicTarget + 20) risk += 50;
    else if (avgSys > bpSystolicTarget) risk += 25;
    if (trend === "rising_fast") risk += 35;
    else if (trend === "rising") risk += 20;
    return Math.min(risk, 100);
  }, [state.bpReadings, getBPTrend, state.profile]);

  // ---- Symptoms ----
  const addSymptomEntry = useCallback((symptoms: string[], severity: 1 | 2 | 3, notes?: string) => {
    const entry: SymptomEntry = { id: generateId(), symptoms, severity, timestamp: Date.now(), notes };
    setState((p) => {
      const next = [entry, ...p.symptomEntries];
      save("symptomEntries", next);
      return { ...p, symptomEntries: next };
    });
    insertSymptomEntry(entry).catch(() => { });
  }, [save]);

  // ---- Alerts ----
  const addAlert = useCallback((alertData: Omit<Alert, "id" | "timestamp" | "read">) => {
    const newAlert: Alert = { ...alertData, id: generateId(), timestamp: Date.now(), read: false };
    setState((p) => {
      const next = [newAlert, ...p.alerts];
      save("alerts", next);
      return { ...p, alerts: next };
    });
    insertAlert(newAlert).catch(() => { });
  }, [save]);

  const markAlertRead = useCallback((id: string) => {
    setState((p) => {
      const next = p.alerts.map((a) => (a.id === id ? { ...a, read: true } : a));
      save("alerts", next);
      return { ...p, alerts: next };
    });
    markAlertReadDB(id).catch(() => { });
  }, [save]);

  const clearAlerts = useCallback(() => {
    setState((p) => { save("alerts", []); return { ...p, alerts: [] }; });
    clearAlertsDB().catch(() => { });
  }, [save]);

  // ---- Medications ----
  const syncMedicationReminders = useCallback(async (meds: Medication[]) => {
    await cancelAllNotifications();
    for (const med of meds) {
      for (const time of med.times) {
        await scheduleMedicationReminder(med.id, med.name, time);
      }
    }
    if (state.condition) {
      await scheduleCheckInReminder(state.condition);
    }
  }, [state.condition]);

  const addMedication = useCallback((med: Omit<Medication, "id" | "taken">) => {
    const newMed: Medication = { ...med, id: generateId(), taken: {} };
    setState((p) => {
      const next = [...p.medications, newMed];
      save("medications", next);
      upsertMedications([newMed]).catch(() => { });
      syncMedicationReminders(next);
      return { ...p, medications: next };
    });
  }, [save, syncMedicationReminders]);

  const removeMedication = useCallback((medId: string) => {
    setState((p) => {
      const next = p.medications.filter((m) => m.id !== medId);
      save("medications", next);
      deleteMedication(medId).catch(() => { });
      syncMedicationReminders(next);
      return { ...p, medications: next };
    });
  }, [save, syncMedicationReminders]);

  const toggleMedicationTaken = useCallback((medId: string, date: string, index: number) => {
    setState((p) => {
      const next = p.medications.map((med) => {
        if (med.id !== medId) return med;
        const arr = med.taken[date] ?? new Array(med.times.length).fill(false);
        arr[index] = !arr[index];
        return { ...med, taken: { ...med.taken, [date]: [...arr] } };
      });
      save("medications", next);
      const updated = next.find((m) => m.id === medId);
      if (updated) upsertMedications([updated]).catch(() => { });
      return { ...p, medications: next };
    });
  }, [save]);

  const getMedicationAdherence = useCallback((): number => {
    if (!state.medications.length) return 100;
    const today = new Date().toISOString().split("T")[0];
    let total = 0, taken = 0;
    state.medications.forEach((med) => {
      total += med.times.length;
      taken += (med.taken[today] ?? []).filter(Boolean).length;
    });
    return total === 0 ? 100 : Math.round((taken / total) * 100);
  }, [state.medications]);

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

  const setPin = useCallback(async (pin: string) => {
    if (pin) {
      await savePIN(pin);
    } else {
      await deletePIN();
    }
    // ISSUE-002: Never store the raw PIN value in React state or AsyncStorage
    setState((p) => {
      const newProfile = { ...p.profile, pinEnabled: !!pin };
      save("profile", newProfile);
      return { ...p, profile: newProfile };
    });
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
        upsertGlucoseReadingsBatch(state.glucoseReadings),
        upsertBPReadingsBatch(state.bpReadings),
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
      setState((p) => ({
        ...p,
        isSyncing: false,
        lastSyncedAt: now,
        ...(profileRes ? {
          condition: (profileRes.condition as ConditionType) ?? p.condition,
          profile: { ...defaultProfile, ...p.profile, ...profileRes.profile },
        } : {}),
        ...(glucose.length ? { glucoseReadings: glucose } : {}),
        ...(bp.length ? { bpReadings: bp } : {}),
        ...(symptoms.length ? { symptomEntries: symptoms } : {}),
        ...(meds.length ? { medications: meds } : {}),
        ...(alerts.length ? { alerts } : {}),
      }));
      const pairs: [string, string][] = [["lastSyncedAt", JSON.stringify(now)]];
      if (profileRes?.condition) pairs.push(["condition", JSON.stringify(profileRes.condition)]);
      if (glucose.length) pairs.push(["glucoseReadings", JSON.stringify(glucose)]);
      if (bp.length) pairs.push(["bpReadings", JSON.stringify(bp)]);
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
    await AsyncStorage.multiRemove([
      "isAuthenticated", "isOnboarded", "condition", "cloudUserId",
      "syncEnabled", "lastSyncedAt", "authMode",
    ]);
    setState((p) => ({
      ...p,
      isAuthenticated: false,
      isOnboarded: false,
      condition: null,
      cloudUserId: null,
      syncEnabled: false,
      lastSyncedAt: null,
      authMode: "local",
    }));
  }, []);

  const deleteAccount = useCallback(async (): Promise<{ ok: boolean; message: string }> => {
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const userId = sessionData.session?.user?.id;

      if (userId) {
        // 1. Delete all user rows across all Supabase health tables
        await Promise.all([
          supabase.from("glucose_readings").delete().eq("user_id", userId),
          supabase.from("bp_readings").delete().eq("user_id", userId),
          supabase.from("symptom_entries").delete().eq("user_id", userId),
          supabase.from("medications").delete().eq("user_id", userId),
          supabase.from("alerts").delete().eq("user_id", userId),
          supabase.from("user_profiles").delete().eq("id", userId),
        ]).catch((e) => console.warn("Supabase account records deletion error:", e));
      }

      // 2. Sign out of Supabase
      await supabase.auth.signOut().catch(() => { });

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

      return { ok: true, message: "Your account and all associated health records have been permanently deleted." };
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
    // Clear all health data from AsyncStorage
    await AsyncStorage.multiRemove([
      "glucoseReadings", "bpReadings", "symptomEntries",
      "medications", "alerts", "latestA1C",
    ]);
    // ISSUE-016: Also drain the sync queue so stale ops don't re-insert deleted data
    await clearSyncQueue();
    // If cloud account, delete from Supabase too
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
      glucoseReadings: [],
      bpReadings: [],
      symptomEntries: [],
      medications: [],
      alerts: [],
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
    setState((p) => {
      const next = [...p.agents, { ...agent, id: generateId() }];
      save("agents", next);
      return { ...p, agents: next };
    });
  }, [save]);

  const removeAgent = useCallback((id: string) => {
    setState((p) => {
      const next = p.agents.filter((a) => a.id !== id);
      save("agents", next);
      return { ...p, agents: next };
    });
  }, [save]);

  // ---- AI ----
  const askAI = useCallback(async (message: string): Promise<AIResponse> => {
    const isBP = state.condition === "hypertension" || state.condition === "hypotension";
    const recent = isBP
      ? state.bpReadings.slice(0, 5).map((r) => ({ value: r.systolic, secondary: r.diastolic, timestamp: r.timestamp, type: "bp" as const }))
      : state.glucoseReadings.slice(0, 5).map((r) => ({ value: r.value, timestamp: r.timestamp, type: "glucose" as const }));
    const ctx = {
      condition: state.condition,
      recentReadings: recent,
      adherence: getMedicationAdherence(),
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
    const { caregiverPhone, caregiverEmail, caregiverContactMethod, caregiverName, name: patientName, caregivers } = state.profile;

    const targets: Array<{ name: string; email?: string; phone?: string }> = [];
    // ISSUE-011: Always include primary caregiver regardless of isPro tier
    if (caregiverEmail || caregiverPhone) {
      targets.push({ name: caregiverName || "Primary Caregiver", email: caregiverEmail || undefined, phone: caregiverPhone || undefined });
    }
    // PRO-only: additional caregivers circle
    if (state.isPro && caregivers && caregivers.length > 0) {
      caregivers.forEach((c) => {
        // Avoid duplicating primary caregiver if already in the list
        if (c.phone !== caregiverPhone && c.email !== caregiverEmail) {
          targets.push(c);
        }
      });
    }

    if (targets.length === 0) return { ok: false, via: "none" };
    const apiUrl = process.env.EXPO_PUBLIC_API_URL;
    if (!apiUrl) return { ok: false, via: "offline" };

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (sessionData.session?.access_token) {
        headers.Authorization = `Bearer ${sessionData.session.access_token}`;
      }

      const promises = targets.map(target => {
        return fetch(`${apiUrl}/api/notify/caregiver`, {
          method: "POST",
          headers,
          body: JSON.stringify({
            caregiverName: target.name,
            caregiverEmail: target.email || undefined,
            caregiverPhone: (target as any).phone || undefined,
            patientName: patientName || "Your Patient",
            message,
            level
          }),
        });
      });

      const responses = await Promise.all(promises);
      const anyOk = responses.some((r) => r.ok);
      return { ok: anyOk, via: anyOk ? "multi-channel" : "delivery_failed" };
    } catch (err) {
      console.error("Notification failed:", err);
      return { ok: false, via: "error" };
    }
  }, [state.profile, state.apiMode, state.isPro]);

  const setGlucoseUnit = useCallback((unit: GlucoseUnit) => {
    setState((p) => {
      const next = { ...p.profile, glucoseUnit: unit };
      save("profile", next);
      return { ...p, profile: next };
    });
  }, [save]);

  const setEnvMode = useCallback((mode: EnvMode) => {
    setState((p) => ({ ...p, envMode: mode }));
    save("envMode", mode);
  }, [save]);

  const broadcastEmergency = useCallback(async (message: string, value: string) => {
    // ISSUE-011: Include primary caregiver + additional circle (PRO only)
    const { caregiverPhone, caregiverEmail, caregiverName, caregivers, name: patientName } = state.profile;
    const contacts: EmergencyContact[] = [];
    if (caregiverPhone) {
      contacts.push({
        name: caregiverName || "Emergency Contact",
        phone: caregiverPhone,
        email: caregiverEmail || undefined
      });
    }
    if (state.isPro && caregivers) {
      caregivers.forEach((c) => {
        if (c.phone && c.phone !== caregiverPhone) {
          contacts.push({
            name: c.name,
            phone: c.phone,
            email: c.email || undefined
          });
        }
      });
    }
    if (!contacts.length) return;
    await broadcastEmergencyAlert(patientName || "HEEDKEA User", contacts, message, value);
  }, [state.isPro, state.profile]);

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
      return true;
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
      return true;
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
      // ISSUE-021: Build CSV and write to disk, then open share sheet
      let csv = "Type,Date,Time,Value,Secondary,MealContext,Notes\n";
      state.glucoseReadings.forEach(r => {
        const d = new Date(r.timestamp);
        csv += `Glucose,${d.toLocaleDateString()},${d.toLocaleTimeString()},${r.value},,${r.mealContext || ""},${r.notes || ""}\n`;
      });
      state.bpReadings.forEach(r => {
        const d = new Date(r.timestamp);
        csv += `Blood Pressure,${d.toLocaleDateString()},${d.toLocaleTimeString()},${r.systolic},${r.diastolic},,${r.notes || ""}\n`;
      });
      state.symptomEntries.forEach(r => {
        const d = new Date(r.timestamp);
        csv += `Symptoms,${d.toLocaleDateString()},${d.toLocaleTimeString()},${r.severity},,"${r.symptoms.join('; ')}",${r.notes || ""}\n`;
      });

      // @ts-ignore
      const { writeAsStringAsync, documentDirectory, EncodingType } = await import("expo-file-system");
      // @ts-ignore
      const { shareAsync } = await import("expo-sharing");
      // @ts-ignore
      const { isAvailableAsync } = await import("expo-sharing");

      const filename = `heedkea_health_export_${new Date().toISOString().split('T')[0]}.csv`;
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
  }, [state.isPro, state.glucoseReadings, state.bpReadings, state.symptomEntries]);

  const processVoiceCommand = useCallback(async (transcript: string): Promise<{ ok: boolean; message: string }> => {
    if (!state.isPro) {
      return { ok: false, message: "Voice logging is a PRO feature." };
    }

    const parsed = await parseVoiceLog(transcript, state.apiKey);
    if (!parsed.success) return { ok: false, message: "Could not understand voice command." };

    let actions = [];
    if (parsed.glucose) {
      addGlucoseReading(parsed.glucose, undefined, parsed.notes || "Voice Log");
      actions.push("Glucose");
    }
    if (parsed.systolic && parsed.diastolic) {
      addBPReading(parsed.systolic, parsed.diastolic, undefined, parsed.notes || "Voice Log");
      actions.push("Blood Pressure");
    }

    return {
      ok: true,
      message: actions.length > 0 ? `Successfully logged: ${actions.join(", ")}` : "Voice log processed, but no data found."
    };
  }, [state.isPro, state.apiKey, addGlucoseReading, addBPReading]);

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
        if (r.type === 'glucose') addGlucoseReading(r.value, undefined, "Synced from Health");
        else if (r.type === 'bp' && r.secondary) addBPReading(r.value, r.secondary, undefined, "Synced from Health");
        count++;
      }
    });

    return { success: true, count };
  }, [state.isPro, state.glucoseReadings, state.bpReadings, addGlucoseReading, addBPReading]);

  const getForecast = useCallback(async () => {
    const readings = [...state.glucoseReadings, ...state.bpReadings].sort((a, b) => b.timestamp - a.timestamp);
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
    setState((p) => {
      const next = p.glucoseReadings.filter((r) => r.id !== id);
      save("glucoseReadings", next);
      return { ...p, glucoseReadings: next };
    });
    deleteGlucoseReadingDB(id).catch(() => { });
  }, [save]);

  const deleteBPReading = useCallback((id: string) => {
    setState((p) => {
      const next = p.bpReadings.filter((r) => r.id !== id);
      save("bpReadings", next);
      return { ...p, bpReadings: next };
    });
    deleteBPReadingDB(id).catch(() => { });
  }, [save]);

  const deleteSymptomEntry = useCallback((id: string) => {
    setState((p) => {
      const next = p.symptomEntries.filter((r) => r.id !== id);
      save("symptomEntries", next);
      return { ...p, symptomEntries: next };
    });
    deleteSymptomEntryDB(id).catch(() => { });
  }, [save]);

  const value: AppContextType = {
    ...state,
    profile: state.profile || defaultProfile, // Explicitly ensure profile is present
    setOnboarded, setAuthenticated, setCondition, setPhoneNumber, updateProfile,
    addGlucoseReading, getLatestGlucose, getGlucoseTrend, getGlucoseRiskLevel, getGlucoseAlertLevel, deleteGlucoseReading,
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
