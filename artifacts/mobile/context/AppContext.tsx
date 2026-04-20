import AsyncStorage from "@react-native-async-storage/async-storage";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

export type AlertLevel = "low" | "medium" | "critical" | "normal";
export type TrendDirection = "rising" | "falling" | "stable" | "rising_fast" | "falling_fast";

export interface GlucoseReading {
  id: string;
  value: number;
  timestamp: number;
  notes?: string;
  mealContext?: "before_meal" | "after_meal" | "fasting" | "bedtime";
}

export interface Medication {
  id: string;
  name: string;
  dosage: string;
  frequency: string;
  times: string[];
  taken: { [date: string]: boolean[] };
}

export interface Alert {
  id: string;
  level: AlertLevel;
  message: string;
  timestamp: number;
  read: boolean;
  glucoseValue?: number;
}

export interface UserProfile {
  name: string;
  age: number;
  weight: number;
  height: number;
  glucoseBaseline: number;
  lowThreshold: number;
  highThreshold: number;
  alertSensitivity: "low" | "medium" | "high";
  caregiverName: string;
  caregiverPhone: string;
  doctorName: string;
  pinEnabled: boolean;
  pin?: string;
  notificationsEnabled: boolean;
  darkMode: boolean;
}

interface AppState {
  isOnboarded: boolean;
  isAuthenticated: boolean;
  phoneNumber: string;
  profile: UserProfile;
  glucoseReadings: GlucoseReading[];
  medications: Medication[];
  alerts: Alert[];
  isOffline: boolean;
  isSyncing: boolean;
  pendingSyncCount: number;
}

interface AppContextType extends AppState {
  setOnboarded: (v: boolean) => void;
  setAuthenticated: (v: boolean) => void;
  setPhoneNumber: (v: string) => void;
  updateProfile: (updates: Partial<UserProfile>) => void;
  addGlucoseReading: (value: number, mealContext?: GlucoseReading["mealContext"], notes?: string) => void;
  getLatestGlucose: () => GlucoseReading | null;
  getTrend: () => TrendDirection;
  getRiskLevel: () => number;
  getAlertLevel: (value: number) => AlertLevel;
  addAlert: (alert: Omit<Alert, "id" | "timestamp" | "read">) => void;
  markAlertRead: (id: string) => void;
  clearAlerts: () => void;
  addMedication: (med: Omit<Medication, "id" | "taken">) => void;
  toggleMedicationTaken: (medId: string, date: string, index: number) => void;
  getMedicationAdherence: () => number;
  logout: () => void;
}

const defaultProfile: UserProfile = {
  name: "",
  age: 45,
  weight: 75,
  height: 170,
  glucoseBaseline: 120,
  lowThreshold: 70,
  highThreshold: 180,
  alertSensitivity: "medium",
  caregiverName: "",
  caregiverPhone: "",
  doctorName: "",
  pinEnabled: false,
  notificationsEnabled: true,
  darkMode: false,
};

const AppContext = createContext<AppContextType | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AppState>({
    isOnboarded: false,
    isAuthenticated: false,
    phoneNumber: "",
    profile: defaultProfile,
    glucoseReadings: [],
    medications: [],
    alerts: [],
    isOffline: false,
    isSyncing: false,
    pendingSyncCount: 0,
  });

  const isInitialized = useRef(false);

  useEffect(() => {
    loadFromStorage();
  }, []);

  const loadFromStorage = async () => {
    try {
      const [
        onboarded,
        authenticated,
        phone,
        profileData,
        readingsData,
        medsData,
        alertsData,
      ] = await Promise.all([
        AsyncStorage.getItem("isOnboarded"),
        AsyncStorage.getItem("isAuthenticated"),
        AsyncStorage.getItem("phoneNumber"),
        AsyncStorage.getItem("profile"),
        AsyncStorage.getItem("glucoseReadings"),
        AsyncStorage.getItem("medications"),
        AsyncStorage.getItem("alerts"),
      ]);

      const updates: Partial<AppState> = {};
      if (onboarded) updates.isOnboarded = JSON.parse(onboarded);
      if (authenticated) updates.isAuthenticated = JSON.parse(authenticated);
      if (phone) updates.phoneNumber = phone;
      if (profileData) updates.profile = { ...defaultProfile, ...JSON.parse(profileData) };
      if (readingsData) updates.glucoseReadings = JSON.parse(readingsData);
      if (medsData) updates.medications = JSON.parse(medsData);
      if (alertsData) updates.alerts = JSON.parse(alertsData);

      setState((prev) => ({ ...prev, ...updates }));
      isInitialized.current = true;

      if (!readingsData) {
        generateSampleData();
      }
    } catch (e) {
      isInitialized.current = true;
    }
  };

  const generateSampleData = () => {
    const now = Date.now();
    const readings: GlucoseReading[] = [];
    const baseValues = [110, 125, 145, 132, 118, 155, 142, 128, 115, 138, 162, 148, 122, 135, 119, 145, 158, 133, 121, 140];
    
    baseValues.forEach((val, i) => {
      readings.push({
        id: `sample_${i}`,
        value: val + Math.floor(Math.random() * 10 - 5),
        timestamp: now - (baseValues.length - i) * 3.5 * 60 * 60 * 1000,
        mealContext: i % 4 === 0 ? "fasting" : i % 4 === 1 ? "before_meal" : i % 4 === 2 ? "after_meal" : "bedtime",
      });
    });

    const sampleMeds: Medication[] = [
      {
        id: "med_1",
        name: "Metformin",
        dosage: "500mg",
        frequency: "Twice daily",
        times: ["08:00", "20:00"],
        taken: {},
      },
      {
        id: "med_2",
        name: "Glipizide",
        dosage: "5mg",
        frequency: "Once daily",
        times: ["07:00"],
        taken: {},
      },
    ];

    setState((prev) => ({
      ...prev,
      glucoseReadings: readings,
      medications: sampleMeds,
    }));

    AsyncStorage.setItem("glucoseReadings", JSON.stringify(readings));
    AsyncStorage.setItem("medications", JSON.stringify(sampleMeds));
  };

  const saveToStorage = useCallback(async (key: string, value: unknown) => {
    try {
      await AsyncStorage.setItem(key, JSON.stringify(value));
    } catch (e) {}
  }, []);

  const setOnboarded = useCallback((v: boolean) => {
    setState((prev) => ({ ...prev, isOnboarded: v }));
    saveToStorage("isOnboarded", v);
  }, [saveToStorage]);

  const setAuthenticated = useCallback((v: boolean) => {
    setState((prev) => ({ ...prev, isAuthenticated: v }));
    saveToStorage("isAuthenticated", v);
  }, [saveToStorage]);

  const setPhoneNumber = useCallback((v: string) => {
    setState((prev) => ({ ...prev, phoneNumber: v }));
    AsyncStorage.setItem("phoneNumber", v);
  }, []);

  const updateProfile = useCallback((updates: Partial<UserProfile>) => {
    setState((prev) => {
      const newProfile = { ...prev.profile, ...updates };
      saveToStorage("profile", newProfile);
      return { ...prev, profile: newProfile };
    });
  }, [saveToStorage]);

  const getAlertLevel = useCallback((value: number): AlertLevel => {
    const { lowThreshold, highThreshold, alertSensitivity } = state.profile;
    const sensitivity = alertSensitivity === "high" ? 10 : alertSensitivity === "low" ? 20 : 15;

    if (value < lowThreshold - 10) return "critical";
    if (value < lowThreshold) return "low";
    if (value > highThreshold + sensitivity * 2) return "critical";
    if (value > highThreshold + sensitivity) return "medium";
    if (value > highThreshold) return "low";
    return "normal";
  }, [state.profile]);

  const addGlucoseReading = useCallback(
    (value: number, mealContext?: GlucoseReading["mealContext"], notes?: string) => {
      const reading: GlucoseReading = {
        id: Date.now().toString() + Math.random().toString(36).substr(2, 9),
        value,
        timestamp: Date.now(),
        mealContext,
        notes,
      };

      setState((prev) => {
        const newReadings = [reading, ...prev.glucoseReadings];
        saveToStorage("glucoseReadings", newReadings);
        return { ...prev, glucoseReadings: newReadings };
      });

      const alertLevel = getAlertLevel(value);
      if (alertLevel !== "normal") {
        const messages: Record<Exclude<AlertLevel, "normal">, string> = {
          low: `Glucose at ${value} mg/dL — monitor closely`,
          medium: `Glucose elevated at ${value} mg/dL`,
          critical: value < 70 ? `CRITICAL: Low glucose ${value} mg/dL — take action immediately` : `CRITICAL: High glucose ${value} mg/dL — seek medical attention`,
        };
        
        const newAlert: Alert = {
          id: Date.now().toString(),
          level: alertLevel,
          message: messages[alertLevel],
          timestamp: Date.now(),
          read: false,
          glucoseValue: value,
        };

        setState((prev) => {
          const newAlerts = [newAlert, ...prev.alerts];
          saveToStorage("alerts", newAlerts);
          return { ...prev, alerts: newAlerts };
        });
      }
    },
    [getAlertLevel, saveToStorage]
  );

  const getLatestGlucose = useCallback((): GlucoseReading | null => {
    return state.glucoseReadings[0] ?? null;
  }, [state.glucoseReadings]);

  const getTrend = useCallback((): TrendDirection => {
    if (state.glucoseReadings.length < 2) return "stable";
    const latest = state.glucoseReadings[0].value;
    const prev2 = state.glucoseReadings[1].value;
    const diff = latest - prev2;
    if (diff > 20) return "rising_fast";
    if (diff > 8) return "rising";
    if (diff < -20) return "falling_fast";
    if (diff < -8) return "falling";
    return "stable";
  }, [state.glucoseReadings]);

  const getRiskLevel = useCallback((): number => {
    if (state.glucoseReadings.length === 0) return 0;
    const recent = state.glucoseReadings.slice(0, 5);
    const avg = recent.reduce((sum, r) => sum + r.value, 0) / recent.length;
    const trend = getTrend();
    const { highThreshold } = state.profile;

    let risk = 0;
    if (avg > highThreshold) risk += 40;
    else if (avg > highThreshold * 0.9) risk += 20;

    if (trend === "rising_fast") risk += 35;
    else if (trend === "rising") risk += 20;
    else if (trend === "falling_fast") risk += 25;

    const variance = recent.reduce((sum, r) => sum + Math.abs(r.value - avg), 0) / recent.length;
    if (variance > 30) risk += 25;
    else if (variance > 15) risk += 10;

    return Math.min(risk, 100);
  }, [state.glucoseReadings, getTrend, state.profile]);

  const addAlert = useCallback((alertData: Omit<Alert, "id" | "timestamp" | "read">) => {
    const newAlert: Alert = {
      ...alertData,
      id: Date.now().toString() + Math.random().toString(36).substr(2, 9),
      timestamp: Date.now(),
      read: false,
    };
    setState((prev) => {
      const newAlerts = [newAlert, ...prev.alerts];
      saveToStorage("alerts", newAlerts);
      return { ...prev, alerts: newAlerts };
    });
  }, [saveToStorage]);

  const markAlertRead = useCallback((id: string) => {
    setState((prev) => {
      const newAlerts = prev.alerts.map((a) => (a.id === id ? { ...a, read: true } : a));
      saveToStorage("alerts", newAlerts);
      return { ...prev, alerts: newAlerts };
    });
  }, [saveToStorage]);

  const clearAlerts = useCallback(() => {
    setState((prev) => {
      saveToStorage("alerts", []);
      return { ...prev, alerts: [] };
    });
  }, [saveToStorage]);

  const addMedication = useCallback((med: Omit<Medication, "id" | "taken">) => {
    const newMed: Medication = {
      ...med,
      id: Date.now().toString() + Math.random().toString(36).substr(2, 9),
      taken: {},
    };
    setState((prev) => {
      const newMeds = [...prev.medications, newMed];
      saveToStorage("medications", newMeds);
      return { ...prev, medications: newMeds };
    });
  }, [saveToStorage]);

  const toggleMedicationTaken = useCallback((medId: string, date: string, index: number) => {
    setState((prev) => {
      const newMeds = prev.medications.map((med) => {
        if (med.id !== medId) return med;
        const dateTaken = med.taken[date] ?? new Array(med.times.length).fill(false);
        dateTaken[index] = !dateTaken[index];
        return { ...med, taken: { ...med.taken, [date]: dateTaken } };
      });
      saveToStorage("medications", newMeds);
      return { ...prev, medications: newMeds };
    });
  }, [saveToStorage]);

  const getMedicationAdherence = useCallback((): number => {
    if (state.medications.length === 0) return 100;
    const today = new Date().toISOString().split("T")[0];
    let total = 0;
    let taken = 0;
    state.medications.forEach((med) => {
      total += med.times.length;
      const dateTaken = med.taken[today] ?? [];
      taken += dateTaken.filter(Boolean).length;
    });
    return total === 0 ? 100 : Math.round((taken / total) * 100);
  }, [state.medications]);

  const logout = useCallback(async () => {
    await AsyncStorage.multiRemove(["isAuthenticated", "isOnboarded"]);
    setState((prev) => ({
      ...prev,
      isAuthenticated: false,
      isOnboarded: false,
    }));
  }, []);

  return (
    <AppContext.Provider
      value={{
        ...state,
        setOnboarded,
        setAuthenticated,
        setPhoneNumber,
        updateProfile,
        addGlucoseReading,
        getLatestGlucose,
        getTrend,
        getRiskLevel,
        getAlertLevel,
        addAlert,
        markAlertRead,
        clearAlerts,
        addMedication,
        toggleMedicationTaken,
        getMedicationAdherence,
        logout,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used within AppProvider");
  return ctx;
}
