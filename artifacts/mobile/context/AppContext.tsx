import AsyncStorage from "@react-native-async-storage/async-storage";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { ConditionType, getConditionConfig } from "@/constants/conditions";
import { askAI as askAIService, AIResponse, ApiMode } from "@/services/aiService";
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
  deleteMedication,
  upsertProfile,
} from "@/services/db";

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
  // BP thresholds
  bpSystolicTarget: number;
  bpDiastolicTarget: number;
  // Alert settings
  alertSensitivity: "low" | "medium" | "high";
  // Caregiver
  caregiverName: string;
  caregiverPhone: string;
  caregiverContactMethod: CaregiverContactMethod;
  doctorName: string;
  // Condition-specific answers
  conditionAnswers: Record<string, string | string[]>;
  // App settings
  pinEnabled: boolean;
  pin?: string;
  notificationsEnabled: boolean;
}

interface AppState {
  isOnboarded: boolean;
  isAuthenticated: boolean;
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
  // BP
  addBPReading: (
    systolic: number,
    diastolic: number,
    pulse?: number,
    notes?: string
  ) => void;
  getLatestBP: () => BPReading | null;
  getBPTrend: () => TrendDirection;
  getBPRiskLevel: () => number;
  getBPAlertLevel: (systolic: number, diastolic: number) => AlertLevel;
  // Symptoms
  addSymptomEntry: (symptoms: string[], severity: 1 | 2 | 3, notes?: string) => void;
  // Alerts
  addAlert: (alert: Omit<Alert, "id" | "timestamp" | "read">) => void;
  markAlertRead: (id: string) => void;
  clearAlerts: () => void;
  // Medications
  addMedication: (med: Omit<Medication, "id" | "taken">) => void;
  removeMedication: (medId: string) => void;
  toggleMedicationTaken: (medId: string, date: string, index: number) => void;
  getMedicationAdherence: () => number;
  // Utils
  getPrimaryRiskLevel: () => number;
  getConditionConfig: () => ReturnType<typeof getConditionConfig>;
  logout: () => void;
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
  setSyncEnabled: (enabled: boolean) => void;
  syncToCloud: () => Promise<{ ok: boolean; message: string }>;
  restoreFromCloud: (userId?: string) => Promise<{ ok: boolean; message: string }>;
}

const defaultProfile: UserProfile = {
  name: "",
  age: 45,
  weight: 75,
  height: 170,
  glucoseBaseline: 120,
  lowThreshold: 70,
  highThreshold: 180,
  bpSystolicTarget: 130,
  bpDiastolicTarget: 80,
  alertSensitivity: "medium",
  caregiverName: "",
  caregiverPhone: "",
  caregiverContactMethod: "sms",
  doctorName: "",
  conditionAnswers: {},
  pinEnabled: false,
  notificationsEnabled: true,
};

const AppContext = createContext<AppContextType | null>(null);

function generateId() {
  return Date.now().toString() + Math.random().toString(36).substr(2, 9);
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AppState>({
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
    isOffline: false,
    isSyncing: false,
    pendingSyncCount: 0,
    isLoading: true,
    apiMode: "demo",
    apiKey: "",
    tourCompleted: false,
    userRole: "user",
    agents: DEFAULT_AGENTS,
    authMode: "local",
    isLocked: false,
    cloudUserId: null,
    lastSyncedAt: null,
    syncEnabled: false,
  });

  useEffect(() => {
    loadFromStorage();
  }, []);

  const loadFromStorage = async () => {
    try {
      const keys = [
        "isOnboarded", "isAuthenticated", "condition", "phoneNumber", "profile",
        "glucoseReadings", "bpReadings", "symptomEntries", "medications", "alerts",
        "apiMode", "apiKey", "tourCompleted", "userRole", "agents",
        "authMode", "cloudUserId", "lastSyncedAt", "syncEnabled",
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
      if (data.condition) updates.condition = JSON.parse(data.condition);
      if (data.phoneNumber) updates.phoneNumber = data.phoneNumber;
      if (data.profile) updates.profile = { ...defaultProfile, ...JSON.parse(data.profile) };
      if (data.glucoseReadings) updates.glucoseReadings = JSON.parse(data.glucoseReadings);
      if (data.bpReadings) updates.bpReadings = JSON.parse(data.bpReadings);
      if (data.symptomEntries) updates.symptomEntries = JSON.parse(data.symptomEntries);
      if (data.medications) updates.medications = JSON.parse(data.medications);
      if (data.alerts) updates.alerts = JSON.parse(data.alerts);
      if (data.apiMode) updates.apiMode = JSON.parse(data.apiMode);
      if (data.apiKey) updates.apiKey = data.apiKey;
      if (data.tourCompleted) updates.tourCompleted = JSON.parse(data.tourCompleted);
      if (data.userRole) updates.userRole = JSON.parse(data.userRole);
      if (data.agents) updates.agents = JSON.parse(data.agents);
      if (data.authMode) updates.authMode = JSON.parse(data.authMode);
      if (data.cloudUserId) updates.cloudUserId = data.cloudUserId;
      if (data.lastSyncedAt) updates.lastSyncedAt = JSON.parse(data.lastSyncedAt);
      if (data.syncEnabled) updates.syncEnabled = JSON.parse(data.syncEnabled);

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
        }).catch(() => {});
      }

      setState((prev) => ({ ...prev, ...updates }));

      // Seed sample data only for local-mode new users with no data
      if (!sessionData.session && !data.glucoseReadings && !data.bpReadings) {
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
    } catch {}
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
    setState((p) => ({ ...p, condition: c }));
    save("condition", c);
    // Re-seed data for the new condition
    seedSampleData(c);
  }, [save]);

  const setPhoneNumber = useCallback((v: string) => {
    setState((p) => ({ ...p, phoneNumber: v }));
    AsyncStorage.setItem("phoneNumber", v);
  }, []);

  const updateProfile = useCallback((updates: Partial<UserProfile>) => {
    setState((p) => {
      const newProfile = { ...p.profile, ...updates };
      save("profile", newProfile);
      upsertProfile(newProfile, p.condition).catch(() => {});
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
      insertGlucoseReading(reading).catch(() => {});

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
        insertAlert(newAlert).catch(() => {});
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
    (systolic: number, diastolic: number, pulse?: number, notes?: string) => {
      const reading: BPReading = {
        id: generateId(), systolic, diastolic, pulse, timestamp: Date.now(), notes, position: "sitting",
      };
      setState((p) => {
        const next = [reading, ...p.bpReadings];
        save("bpReadings", next);
        return { ...p, bpReadings: next };
      });
      insertBPReading(reading).catch(() => {});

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
        insertAlert(newAlert).catch(() => {});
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
    insertSymptomEntry(entry).catch(() => {});
  }, [save]);

  // ---- Alerts ----
  const addAlert = useCallback((alertData: Omit<Alert, "id" | "timestamp" | "read">) => {
    const newAlert: Alert = { ...alertData, id: generateId(), timestamp: Date.now(), read: false };
    setState((p) => {
      const next = [newAlert, ...p.alerts];
      save("alerts", next);
      return { ...p, alerts: next };
    });
    insertAlert(newAlert).catch(() => {});
  }, [save]);

  const markAlertRead = useCallback((id: string) => {
    setState((p) => {
      const next = p.alerts.map((a) => (a.id === id ? { ...a, read: true } : a));
      save("alerts", next);
      return { ...p, alerts: next };
    });
    markAlertReadDB(id).catch(() => {});
  }, [save]);

  const clearAlerts = useCallback(() => {
    setState((p) => { save("alerts", []); return { ...p, alerts: [] }; });
    clearAlertsDB().catch(() => {});
  }, [save]);

  // ---- Medications ----
  const addMedication = useCallback((med: Omit<Medication, "id" | "taken">) => {
    const newMed: Medication = { ...med, id: generateId(), taken: {} };
    setState((p) => {
      const next = [...p.medications, newMed];
      save("medications", next);
      upsertMedications([newMed]).catch(() => {});
      return { ...p, medications: next };
    });
  }, [save]);

  const removeMedication = useCallback((medId: string) => {
    setState((p) => {
      const next = p.medications.filter((m) => m.id !== medId);
      save("medications", next);
      deleteMedication(medId).catch(() => {});
      return { ...p, medications: next };
    });
  }, [save]);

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
      if (updated) upsertMedications([updated]).catch(() => {});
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

  const setPin = useCallback((pin: string) => {
    setState((p) => {
      const newProfile = { ...p.profile, pin, pinEnabled: !!pin };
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
      await Promise.all([
        upsertProfile(state.profile, state.condition),
        upsertMedications(state.medications),
      ]);
      const now = Date.now();
      setState((p) => ({ ...p, isSyncing: false, lastSyncedAt: now }));
      save("lastSyncedAt", now);
      return { ok: true, message: "Data synced to Supabase" };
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
  }, []);

  const logout = useCallback(async () => {
    await supabase.auth.signOut().catch(() => {});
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

  const resetSetup = useCallback(async () => {
    await AsyncStorage.removeItem("condition");
    setState((p) => ({ ...p, condition: null }));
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

  const setApiKey = useCallback((key: string) => {
    setState((p) => ({ ...p, apiKey: key }));
    AsyncStorage.setItem("apiKey", key);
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
    };
    return askAIService(message, ctx, state.apiMode, state.apiKey);
  }, [state.condition, state.bpReadings, state.glucoseReadings, state.profile.name, state.apiMode, state.apiKey]);

  // ---- Caregiver notification ----
  const notifyCaregiver = useCallback(async (message: string): Promise<{ ok: boolean; via: string }> => {
    const { caregiverPhone, caregiverContactMethod, caregiverName } = state.profile;
    if (!caregiverPhone) return { ok: false, via: "none" };
    // In demo mode: log + simulate. In live mode: would call Twilio/SendGrid.
    if (state.apiMode === "demo") {
      console.log(`[DEMO] Notify ${caregiverName} (${caregiverPhone}) via ${caregiverContactMethod}: ${message}`);
      return { ok: true, via: `${caregiverContactMethod} (demo)` };
    }
    // Live mode placeholder — wire to your SMS provider here when keys are added.
    return { ok: true, via: caregiverContactMethod };
  }, [state.profile, state.apiMode]);

  return (
    <AppContext.Provider value={{
      ...state,
      setOnboarded, setAuthenticated, setCondition, setPhoneNumber, updateProfile,
      addGlucoseReading, getLatestGlucose, getGlucoseTrend, getGlucoseRiskLevel, getGlucoseAlertLevel,
      addBPReading, getLatestBP, getBPTrend, getBPRiskLevel, getBPAlertLevel,
      addSymptomEntry,
      addAlert, markAlertRead, clearAlerts,
      addMedication, removeMedication, toggleMedicationTaken, getMedicationAdherence,
      getPrimaryRiskLevel, getConditionConfig: getConditionConfigMemo,
      logout, resetSetup,
      setApiMode, setApiKey, completeTour, resetTour, setUserRole,
      addAgent, removeAgent, askAI, notifyCaregiver,
      setAuthMode, setPin, lock, unlock,
      setCloudUserId, setSyncEnabled, syncToCloud, restoreFromCloud,
    }}>
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used within AppProvider");
  return ctx;
}
