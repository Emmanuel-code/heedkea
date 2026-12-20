import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import * as LocalAuthentication from "expo-local-authentication";
import { router } from "expo-router";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GradientCard } from "@/components/GradientCard";
import { useApp } from "@/context/AppContext";
import { useColors } from "@/hooks/useColors";
import { tabScrollPaddingBottom } from "@/constants/layout";
import { getStoredPin } from "@/lib/pinStorage";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Notifications from "expo-notifications";
import * as FileSystem from "expo-file-system";
import * as Sharing from "expo-sharing";
import { convertToDisplay, convertToStore, formatGlucose } from "@/lib/units";
import { countryByIso, EMERGENCY_COUNTRIES, OTHER_COUNTRY } from "@/lib/emergencyNumber";
import { backupStaleness } from "@/lib/backup";
import { CRASH_LOG_KEY, parseCrashLog, formatCrashLog } from "@/lib/crashLog";

const BIOMETRICS_KEY = "biometricsEnabled";

interface SettingRowProps {
  label: string;
  value?: string;
  onPress?: () => void;
  rightElement?: React.ReactNode;
  icon?: string;
  iconColor?: string;
  danger?: boolean;
}

function SettingRow({ label, value, onPress, rightElement, icon, iconColor, danger }: SettingRowProps) {
  const colors = useColors();
  const { profile: rowProfile } = useApp();
  const lt = !!rowProfile.largeText;
  // Long values (emails, doctor/caregiver details, sync times, country
  // notes) stack full-width under the label and wrap; short values stay
  // on the right and truncate to one line. A switch always keeps a fixed
  // slot on the right, whatever the label/value length.
  const longValue = !!value && (value.length > 24 || value.includes("@"));
  const stackValue = longValue || (!!value && !!rightElement);
  return (
    <TouchableOpacity
      style={[styles.row, { borderBottomColor: colors.border }]}
      onPress={onPress}
      disabled={!onPress && !rightElement}
      activeOpacity={onPress ? 0.7 : 1}
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityLabel={onPress ? (value ? `${label}, ${value}` : label) : undefined}
    >
      <View style={styles.rowLeft}>
        {icon && (
          <View style={[styles.rowIcon, { backgroundColor: (iconColor ?? colors.primary) + "20" }]}>
            <Ionicons name={icon as any} size={18} color={iconColor ?? colors.primary} />
          </View>
        )}
        <View style={styles.rowText}>
          <Text style={[styles.rowLabel, lt && { fontSize: 17, lineHeight: 23 }, { color: danger ? colors.destructive : colors.foreground }]}>
            {label}
          </Text>
          {value && stackValue ? (
            <Text style={[styles.rowValueStacked, lt && { fontSize: 15, lineHeight: 21 }, { color: colors.mutedForeground }]}>
              {value}
            </Text>
          ) : null}
        </View>
      </View>
      {value && !stackValue ? (
        <Text
          style={[styles.rowValue, { color: colors.mutedForeground }]}
          numberOfLines={1}
          ellipsizeMode="tail"
        >
          {value}
        </Text>
      ) : null}
      {rightElement ? <View style={styles.rowSwitch}>{rightElement}</View> : null}
      {onPress && !rightElement && (
        <View style={styles.rowChevron}>
          <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
        </View>
      )}
    </TouchableOpacity>
  );
}
export default function SettingsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const app = useApp();
  const {
    profile, updateProfile, logout, phoneNumber, condition, resetSetup, getConditionConfig,
    resetTour, userRole, setUserRole, agents,
    authMode, cloudUserId, lastSyncedAt, syncEnabled, isSyncing,
    setPin, setSyncEnabled, syncToCloud, lock,
    isPro, promoPro, localPromoSet, restorePro, redeemPromoCode, setLocalPromoCode, setGlucoseUnit, glucoseReadings, bpReadings, symptomEntries, clearAllData, deleteAccount,
    syncHealthData, emergencyCountry, emergencyNumber, setEmergencyCountry, lastBackupExportAt,
    apiKey, setApiKey,
  } = app;
  // Backup export/import is provided by AppContext (exportBackup /
  // importBackup). Accessed defensively so this screen stays honest
  // ("unavailable in this build") if a build lacks them, instead of
  // pretending a backup happened.
  const backupApi = app as unknown as {
    exportBackup?: () => Promise<{ ok: boolean; message: string } | void>;
    importBackup?: () => Promise<{ ok: boolean; message: string } | void>;
  };
  const condConfig = getConditionConfig();
  const [editingName, setEditingName] = useState(false);
  const [tempName, setTempName] = useState(profile.name);
  const [showPinSetup, setShowPinSetup] = useState(false);
  const [hasStoredPin, setHasStoredPin] = useState(profile.pinEnabled);
  const [showApiKey, setShowApiKey] = useState(false);
  const [tempApiKey, setTempApiKey] = useState(apiKey || "");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [pinStep, setPinStep] = useState<"enter" | "confirm">("enter");
  const [biometricAvail, setBiometricAvail] = useState(false);
  // ISSUE-022: State for threshold editor modal
  const [showThresholdEditor, setShowThresholdEditor] = useState(false);
  const [tempLow, setTempLow] = useState(String(profile.lowThreshold));
  const [tempHigh, setTempHigh] = useState(String(profile.highThreshold));
  const [tempBaseline, setTempBaseline] = useState(String(profile.glucoseBaseline));
  const [editingDoctor, setEditingDoctor] = useState(false);
  const [tempDoctorName, setTempDoctorName] = useState(profile.doctorName || "");
  const [tempDoctorPhone, setTempDoctorPhone] = useState(profile.doctorPhone || "");
  const [editingCaregiver, setEditingCaregiver] = useState(false);
  const [tempCaregiverName, setTempCaregiverName] = useState(profile.caregiverName || "");
  const [tempCaregiverPhone, setTempCaregiverPhone] = useState(profile.caregiverPhone || "");
  const [tempCaregiverEmail, setTempCaregiverEmail] = useState(profile.caregiverEmail || "");
  const [editingMetrics, setEditingMetrics] = useState(false);
  const [tempAge, setTempAge] = useState(String(profile.age));
  const [tempWeight, setTempWeight] = useState(String(profile.weight));
  const [biometricsEnabled, setBiometricsEnabled] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [showPromo, setShowPromo] = useState(false);
  const [promoInput, setPromoInput] = useState("");
  const [promoBusy, setPromoBusy] = useState(false);
  const [promoConfirm, setPromoConfirm] = useState("");
  const [promoOld, setPromoOld] = useState("");
  const [promoMode, setPromoMode] = useState<"enter" | "create">("enter");
  const [healthSyncing, setHealthSyncing] = useState(false);
  const [healthSyncStatus, setHealthSyncStatus] = useState<string | null>(null);
  const [showCountryPicker, setShowCountryPicker] = useState(false);
  const [countrySearch, setCountrySearch] = useState("");

  useEffect(() => {
    AsyncStorage.getItem(BIOMETRICS_KEY)
      .then((v) => setBiometricsEnabled(v === "true"))
      .catch(() => {});
  }, []);

  // Free CSV export of the user's own data (same format as History).
  const exportCSV = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const cell = (v: unknown) => {
        const str = v == null ? "" : String(v);
        return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
      };
      const unit = profile.glucoseUnit;
      const lines = [["type","date_iso","value","unit","secondary_value","secondary_unit","context","notes"].map(cell).join(",")];
      for (const r of [...glucoseReadings].sort((a,b)=>a.timestamp-b.timestamp)) {
        lines.push(["glucose", new Date(r.timestamp).toISOString(), convertToDisplay(r.value, unit), unit, r.value, "mg/dL", r.mealContext ?? "", r.notes ?? ""].map(cell).join(","));
      }
      for (const r of [...bpReadings].sort((a,b)=>a.timestamp-b.timestamp)) {
        lines.push(["blood_pressure", new Date(r.timestamp).toISOString(), r.systolic, "mmHg systolic", r.diastolic, "mmHg diastolic", r.pulse ? `pulse ${r.pulse} bpm` : "", r.notes ?? ""].map(cell).join(","));
      }
      for (const e of [...symptomEntries].sort((a,b)=>a.timestamp-b.timestamp)) {
        lines.push(["symptoms", new Date(e.timestamp).toISOString(), e.severity, "severity 1-3", "", "", e.symptoms.join("; "), e.notes ?? ""].map(cell).join(","));
      }
      if (lines.length === 1) {
        Alert.alert("Nothing to export", "Log a reading first, then export your data.");
        return;
      }
      const uri = `${FileSystem.cacheDirectory}heedkea_export_${new Date().toISOString().split("T")[0]}.csv`;
      await FileSystem.writeAsStringAsync(uri, lines.join("\n"), { encoding: FileSystem.EncodingType.UTF8 });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: "text/csv", dialogTitle: "Export your HEEDKEA data" });
      } else {
        Alert.alert("Export saved", `Your CSV was saved to:\n${uri}`);
      }
    } catch {
      Alert.alert("Export failed", "HEEDKEA could not create the CSV file. Please try again.");
    } finally {
      setExporting(false);
    }
  };

  const runBackupAction = async (kind: "export" | "import") => {
    if (backupBusy) return;
    const fn = kind === "export" ? backupApi.exportBackup : backupApi.importBackup;
    if (!fn) {
      Alert.alert(
        "Backup unavailable in this build",
        "Backup export/import is not available in this build yet, so nothing was exported or imported. Your free CSV export below still works, and a cloud account syncs your records to a new phone."
      );
      return;
    }
    if (kind === "import") {
      const confirmed = await new Promise<boolean>((resolve) => {
        Alert.alert(
          "Import backup?",
          "Importing a backup can replace or merge with the data on this phone. Only import a HEEDKEA backup file you trust.",
          [
            { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
            { text: "Import", onPress: () => resolve(true) },
          ]
        );
      });
      if (!confirmed) return;
    }
    setBackupBusy(true);
    try {
      const res = await fn();
      if (res && typeof res === "object" && "ok" in res) {
        Alert.alert(res.ok ? (kind === "export" ? "Backup exported" : "Backup imported") : "Backup failed", res.message);
      }
      // A void result means the context flow showed its own share /
      // picker UI; do not claim success here.
    } catch {
      Alert.alert("Backup failed", `HEEDKEA could not ${kind} the backup. Nothing was changed. Please try again.`);
    } finally {
      setBackupBusy(false);
    }
  };

  const exportCrashLog = async () => {
    try {
      const entries = parseCrashLog(await AsyncStorage.getItem(CRASH_LOG_KEY).catch(() => null));
      if (!entries.length) { Alert.alert("Crash log", "No crashes recorded on this device."); return; }
      const uri = `${FileSystem.cacheDirectory}heedkea_crash_log.txt`;
      await FileSystem.writeAsStringAsync(uri, formatCrashLog(entries), { encoding: FileSystem.EncodingType.UTF8 });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: "text/plain", dialogTitle: "Share HEEDKEA crash log" });
      } else {
        Alert.alert("Crash log saved", `Saved to:\n${uri}`);
      }
    } catch {
      Alert.alert("Crash log", "The crash log could not be exported. Please try again.");
    }
  };

  const handleRestorePurchases = async () => {
    if (restoring) return;
    setRestoring(true);
    try {
      const result = await restorePro();
      if (result.ok) {
        Alert.alert("Restored", "Your HEEDKEA PRO subscription is active on this phone.");
      } else if (result.code === "unavailable") {
        Alert.alert("Restore unavailable", result.message);
      } else if (result.code === "nothing_to_restore") {
        Alert.alert("Nothing to restore", result.message);
      } else {
        Alert.alert("Restore failed", result.message);
      }
    } catch {
      Alert.alert("Restore failed", "Purchases could not be restored. Check your connection, make sure you are signed in with the same Google Play account you subscribed with, and try again.");
    } finally {
      setRestoring(false);
    }
  };

  const handleRedeemPromo = async () => {
    if (promoBusy) return;
    setPromoBusy(true);
    try {
      if (promoMode === "create") {
        if (promoInput.trim().toUpperCase() !== promoConfirm.trim().toUpperCase()) {
          Alert.alert("Promo code", "The two codes are not the same. Type them again.");
          return;
        }
        const created = await setLocalPromoCode(promoInput, localPromoSet ? promoOld : undefined);
        if (created.ok) {
          setPromoInput(""); setPromoConfirm(""); setShowPromo(false);
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          Alert.alert("Code saved", created.message);
        } else Alert.alert("Promo code", created.message);
        return;
      }
      const result = await redeemPromoCode(promoInput);
      if (result.ok) {
        setPromoInput("");
        setShowPromo(false);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        Alert.alert("HEEDKEA PRO unlocked", result.message);
      } else {
        Alert.alert("Promo code", result.message);
      }
    } finally {
      setPromoBusy(false);
    }
  };

  const handleHealthSync = async () => {
    if (Platform.OS !== "ios") {
      Alert.alert(
        "Apple HealthKit not available",
        "Apple HealthKit import works on iPhone only. There is no Android health sync yet — log readings manually or scan your meter screen, which stays free."
      );
      return;
    }
    if (!isPro) {
      Alert.alert(
        "HEEDKEA PRO feature",
        "Importing glucose and blood pressure from Apple HealthKit is included with HEEDKEA PRO.",
        [
          { text: "Later", style: "cancel" },
          { text: "View Plans", onPress: () => router.push("/paywall" as any) },
        ]
      );
      return;
    }
    if (healthSyncing) return;
    setHealthSyncing(true);
    try {
      const result = await syncHealthData();
      setHealthSyncStatus(`${result.message} (checked ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })})`);
      Alert.alert(result.success ? "Apple Health sync" : "Apple Health sync did not run", result.message);
    } catch {
      setHealthSyncStatus("Apple Health sync failed. Nothing was imported.");
      Alert.alert("Apple Health sync failed", "Nothing was imported. Check Health app permissions for HEEDKEA and try again.");
    } finally {
      setHealthSyncing(false);
    }
  };

  useEffect(() => {
    getStoredPin().then((p) => setHasStoredPin(!!p));
  }, [profile.pinEnabled]);

  useEffect(() => {
    LocalAuthentication.hasHardwareAsync().then((h) =>
      LocalAuthentication.isEnrolledAsync().then((e) => setBiometricAvail(h && e))
    );
  }, []);

  const handlePinDigit = (digit: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (pinStep === "enter") {
      const next = (newPin + digit).slice(0, 6);
      setNewPin(next);
      if (next.length === 6) setTimeout(() => setPinStep("confirm"), 200);
    } else {
      const next = (confirmPin + digit).slice(0, 6);
      setConfirmPin(next);
      if (next.length === 6) {
        setTimeout(async () => {
          if (next === newPin) {
            const ok = await setPin(next);
            setNewPin(""); setConfirmPin(""); setPinStep("enter");
            if (!ok) return; // context already explained (weak PIN)
            setHasStoredPin(true);
            setShowPinSetup(false);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            Alert.alert("PIN Set", "Your new PIN is active.");
          } else {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
            Alert.alert("Mismatch", "PINs don't match. Try again.");
            setNewPin(""); setConfirmPin(""); setPinStep("enter");
          }
        }, 150);
      }
    }
  };

  const handlePinBack = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (pinStep === "confirm") setConfirmPin((p) => p.slice(0, -1));
    else setNewPin((p) => p.slice(0, -1));
  };

  const formatSyncTime = (ts: number | null) => {
    if (!ts) return "Never";
    const d = new Date(ts);
    const now = new Date();
    const diffM = Math.floor((now.getTime() - ts) / 60000);
    if (diffM < 1) return "Just now";
    if (diffM < 60) return `${diffM}m ago`;
    if (d.toDateString() === now.toDateString()) return `Today ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
    return d.toLocaleDateString();
  };

  const topPad = Platform.OS === "web" ? 67 : 0;

  const sections = [
    {
      title: "Your Condition",
      items: [
        {
          label: condConfig.label,
          value: condConfig.tagline,
          icon: condConfig.icon,
          iconColor: condConfig.accentColor,
        },
        {
          label: "Change Condition",
          value: "Retake condition setup",
          icon: "swap-horizontal",
          iconColor: "#6366F1",
          onPress: () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            Alert.alert(
              "Change Condition",
              "This will reset your condition selection and sample data. Continue?",
              [
                { text: "Cancel", style: "cancel" },
                {
                  text: "Change",
                  onPress: () => resetSetup(),
                },
              ]
            );
          },
        },
      ],
    },
    {
      title: "Profile",
      items: [
        {
          label: "Name",
          value: profile.name || "Not set",
          icon: "person",
          iconColor: colors.primary,
          onPress: () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            setTempName(profile.name || "");
            setEditingName(true);
          },
        },
        {
          label: "Phone",
          value: phoneNumber ? phoneNumber : "Not set",
          icon: "call",
          iconColor: colors.accent,
        },
        {
          label: "Age",
          value: `${profile.age} years`,
          icon: "calendar",
          iconColor: colors.primary,
          onPress: () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            setTempAge(String(profile.age));
            setTempWeight(String(profile.weight));
            setEditingMetrics(true);
          },
        },
        {
          label: "Weight",
          value: `${profile.weight} kg`,
          icon: "body",
          iconColor: colors.accent,
          onPress: () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            setTempAge(String(profile.age));
            setTempWeight(String(profile.weight));
            setEditingMetrics(true);
          },
        },
      ],
    },
    {
      title: "Medical",
      items: [
        {
          label: "Glucose Baseline",
          value: formatGlucose(profile.glucoseBaseline, profile.glucoseUnit),
          icon: "pulse",
          iconColor: colors.primary,
          // ISSUE-022: Open threshold editor
          onPress: () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            setTempLow(String(convertToDisplay(profile.lowThreshold, profile.glucoseUnit)));
            setTempHigh(String(convertToDisplay(profile.highThreshold, profile.glucoseUnit)));
            setTempBaseline(String(convertToDisplay(profile.glucoseBaseline, profile.glucoseUnit)));
            setShowThresholdEditor(true);
          },
        },
        {
          label: "Low Threshold",
          value: formatGlucose(profile.lowThreshold, profile.glucoseUnit),
          icon: "trending-down",
          iconColor: colors.critical,
          onPress: () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            setTempLow(String(convertToDisplay(profile.lowThreshold, profile.glucoseUnit)));
            setTempHigh(String(convertToDisplay(profile.highThreshold, profile.glucoseUnit)));
            setTempBaseline(String(convertToDisplay(profile.glucoseBaseline, profile.glucoseUnit)));
            setShowThresholdEditor(true);
          },
        },
        {
          label: "High Threshold",
          value: formatGlucose(profile.highThreshold, profile.glucoseUnit),
          icon: "trending-up",
          iconColor: colors.warning,
          onPress: () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            setTempLow(String(convertToDisplay(profile.lowThreshold, profile.glucoseUnit)));
            setTempHigh(String(convertToDisplay(profile.highThreshold, profile.glucoseUnit)));
            setTempBaseline(String(convertToDisplay(profile.glucoseBaseline, profile.glucoseUnit)));
            setShowThresholdEditor(true);
          },
        },
        {
          label: "Glucose Unit",
          value: profile.glucoseUnit,
          icon: "options",
          iconColor: colors.primary,
          onPress: () => {
            const next = profile.glucoseUnit === "mg/dL" ? "mmol/L" : "mg/dL";
            setGlucoseUnit(next);
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          },
        },
      ],
    },
    {
      title: "Health Records",
      items: [
        {
          label: "Lab Results",
          value: "Upload PDF or Photos",
          icon: "document-attach",
          iconColor: colors.primary,
          onPress: () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            router.push("/lab-results");
          },
        },
        // ISSUE-023: Vaccination Log row removed until feature is implemented
      ],
    },
    {
      title: "Caregiver & Circle",
      items: [
        {
          label: "Caregiver Name",
          value: profile.caregiverName || "Not set",
          icon: "people",
          iconColor: colors.success,
          onPress: () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            setTempCaregiverName(profile.caregiverName || "");
            setTempCaregiverPhone(profile.caregiverPhone || "");
            setTempCaregiverEmail(profile.caregiverEmail || "");
            setEditingCaregiver(true);
          },
        },
        {
          label: "Caregiver Phone",
          value: profile.caregiverPhone || "Not set",
          icon: "call",
          iconColor: colors.success,
          onPress: () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            setTempCaregiverName(profile.caregiverName || "");
            setTempCaregiverPhone(profile.caregiverPhone || "");
            setTempCaregiverEmail(profile.caregiverEmail || "");
            setEditingCaregiver(true);
          },
        },
        {
          label: "Caregiver Email (alerts)",
          value: profile.caregiverEmail || "Not set — add for automatic alerts",
          icon: "mail",
          iconColor: colors.success,
          onPress: () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            setTempCaregiverName(profile.caregiverName || "");
            setTempCaregiverPhone(profile.caregiverPhone || "");
            setTempCaregiverEmail(profile.caregiverEmail || "");
            setEditingCaregiver(true);
          },
        },
      ],
    },
    {
      title: "Your Doctor",
      items: [
        {
          label: "Doctor Details",
          value: profile.doctorName ? `${profile.doctorName} (${profile.doctorPhone || "No Phone"})` : "Configure Doctor Details",
          icon: "medical",
          iconColor: colors.accent,
          onPress: () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            setTempDoctorName(profile.doctorName || "");
            setTempDoctorPhone(profile.doctorPhone || "");
            setEditingDoctor(true);
          }
        },
      ]
    },
    {
      title: "Learn & Support",
      items: [
        {
          label: "Treatment Guide",
          value: `Meds, diet, exercise for ${condConfig.label}`,
          icon: "library",
          iconColor: condConfig.accentColor,
          onPress: () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            router.push("/learn");
          },
        },
        {
          label: "AI Companion Chat · PRO",
          value: isPro ? "Included with your PRO plan" : "Included with HEEDKEA PRO",
          icon: "chatbubbles",
          iconColor: "#047857",
          onPress: () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            router.push("/live-chat");
          },
        },
        {
          label: "Email Support",
          value: "heedkea@gmail.com",
          icon: "mail",
          iconColor: "#0369A1",
          onPress: async () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            const url = `mailto:heedkea@gmail.com?subject=${encodeURIComponent("HEEDKEA support")}`;
            try {
              if (!(await Linking.canOpenURL(url))) throw new Error("no-mail");
              await Linking.openURL(url);
            } catch {
              Alert.alert("Could not open email", "No email app could be opened, so nothing was sent. You can email heedkea@gmail.com yourself.");
            }
          },
        },
        {
          label: "Replay App Tour",
          value: "Take the welcome walkthrough again",
          icon: "play-circle",
          iconColor: "#8B5CF6",
          onPress: () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            resetTour();
            Alert.alert("Tour reset", "Open the Home tab to take it again.");
          },
        },
      ],
    },
    {
      title: "Security & Privacy",
      items: [
        {
          label: "PIN Lock",
          icon: "lock-closed",
          iconColor: "#B45309",
          rightElement: (
            <Switch
              value={profile.pinEnabled}
              accessibilityLabel="PIN Lock"
              onValueChange={(v) => {
                if (v && !hasStoredPin) {
                  setShowPinSetup(true);
                } else {
                  // Turning the lock off keeps the stored PIN so it can be
                  // re-enabled; "Remove PIN" below erases it.
                  updateProfile({ pinEnabled: v });
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                }
              }}
              trackColor={{ false: colors.muted, true: colors.primary + "80" }}
              thumbColor={profile.pinEnabled ? colors.primary : colors.mutedForeground}
            />
          ),
        },
        ...(hasStoredPin ? [{
          label: "Remove PIN",
          value: "Erase the stored PIN",
          icon: "trash-outline",
          iconColor: colors.destructive,
          danger: true,
          onPress: () => {
            Alert.alert("Remove PIN?", "Your stored PIN will be erased and the app lock turned off.", [
              { text: "Cancel", style: "cancel" },
              { text: "Remove", style: "destructive", onPress: () => {
                setPin("");
                setHasStoredPin(false);
                updateProfile({ pinEnabled: false });
                setBiometricsEnabled(false);
                AsyncStorage.setItem(BIOMETRICS_KEY, "false").catch(() => {});
              } },
            ]);
          },
        }] : []),
        ...(profile.pinEnabled ? [{
          label: "Change PIN",
          icon: "keypad",
          iconColor: "#B45309",
          onPress: () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            setNewPin(""); setConfirmPin(""); setPinStep("enter");
            setShowPinSetup(true);
          },
        }] : []),
        {
          label: "Face ID / Biometrics",
          icon: "finger-print",
          iconColor: "#6366F1",
          value: biometricAvail ? (biometricsEnabled ? "On" : "Off") : "Not enrolled on device",
          rightElement: biometricAvail ? (
            <Switch
              value={biometricsEnabled}
              accessibilityLabel="Face ID / Biometrics"
              onValueChange={(v) => {
                // Biometrics is its own preference: toggling it never deletes
                // the PIN or changes the PIN lock.
                if (v && !hasStoredPin) {
                  Alert.alert(
                    "Set PIN First",
                    "You need a PIN as a fallback before enabling biometric unlock.",
                    [
                      { text: "Cancel", style: "cancel" },
                      { text: "Set PIN", onPress: () => { setNewPin(""); setConfirmPin(""); setPinStep("enter"); setShowPinSetup(true); } },
                    ]
                  );
                  return;
                }
                setBiometricsEnabled(v);
                AsyncStorage.setItem(BIOMETRICS_KEY, v ? "true" : "false").catch(() => {});
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              }}
              trackColor={{ false: colors.muted, true: colors.primary + "80" }}
              thumbColor={biometricsEnabled ? colors.primary : colors.mutedForeground}
            />
          ) : undefined,
        },
        {
          label: "Lock Now",
          icon: "shield-checkmark",
          iconColor: "#047857",
          onPress: () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            lock();
          },
        },
      ],
    },
    {
      title: "Emergency",
      items: [
        {
          label: "Country & Emergency Number",
          value: emergencyCountry === "OTHER"
            ? `Other · ${emergencyNumber} (fallback — may not be local)`
            : `${countryByIso(emergencyCountry).name} · ${emergencyNumber}${countryByIso(emergencyCountry).note ? ` (${countryByIso(emergencyCountry).note})` : ""}`,
          icon: "call",
          iconColor: colors.destructive,
          onPress: () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            setShowCountryPicker(true);
          },
        },
      ],
    },
    {
      title: "Circle of Care",
      items: [
        {
          label: "Manage Caregivers",
          value: `${profile.caregivers.length} Contact${profile.caregivers.length !== 1 ? 's' : ''}`,
          icon: "people",
          iconColor: colors.accent,
          onPress: () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            router.push("/caregivers");
          },
        },
      ],
    },
    {
      title: "Cloud Sync",
      items: [
        {
          label: "Sync Mode",
          icon: authMode === "account" ? "cloud" : "phone-portrait",
          iconColor: authMode === "account" ? "#6366F1" : colors.primary,
          value: authMode === "account" ? "Account (cloud)" : "Local only",
        },
        ...(authMode === "account" ? [
          {
            label: "Sync Status",
            icon: "sync",
            iconColor: colors.success,
            value: cloudUserId ? `Last synced ${formatSyncTime(lastSyncedAt)}` : "Not linked",
            rightElement: (
              <Switch
                value={syncEnabled}
              accessibilityLabel="Sync Status"
                onValueChange={(v) => {
                  setSyncEnabled(v);
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                }}
                trackColor={{ false: colors.muted, true: colors.primary + "80" }}
                thumbColor={syncEnabled ? colors.primary : colors.mutedForeground}
              />
            ),
          },
          {
            label: isSyncing ? "Syncing..." : "Sync Now",
            icon: "cloud-upload",
            iconColor: "#6366F1",
            onPress: isSyncing ? undefined : () => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
              syncToCloud().then(({ ok, message }) => {
                Alert.alert(ok ? "Sync Complete" : "Sync Failed", message);
              });
            },
          },
        ] : [
          {
            label: "Enable Cloud Sync",
            value: "Create account for multi-device access",
            icon: "cloud-upload",
            iconColor: "#6366F1",
            onPress: () => {
              Alert.alert(
                "Enable Cloud Sync",
                "Create an account to enable cloud sync. Everything on this phone is kept and uploads to your new account.",
                [
                  { text: "Cancel", style: "cancel" },
                  { text: "Set Up Account", onPress: () => { void logout({ keepLocalData: true }); } },
                ]
              );
            },
          },
        ]),
      ],
    },
    {
      title: "Preferences",
      items: [
        {
          label: "Large Text",
          value: "Bigger text in Learn, Settings & alerts",
          icon: "text",
          iconColor: colors.primary,
          rightElement: (
            <Switch
              value={!!profile.largeText}
              accessibilityLabel="Large Text"
              onValueChange={(v) => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                updateProfile({ largeText: v });
              }}
              trackColor={{ false: colors.muted, true: colors.primary + "80" }}
              thumbColor={profile.largeText ? colors.primary : colors.mutedForeground}
            />
          ),
        },
        {
          label: "Notifications",
          icon: "notifications",
          iconColor: colors.primary,
          rightElement: (
            <Switch
              value={profile.notificationsEnabled}
              accessibilityLabel="Notifications"
              onValueChange={async (v) => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                if (!v) {
                  updateProfile({ notificationsEnabled: false });
                  try { await Notifications.cancelAllScheduledNotificationsAsync(); } catch {}
                  return;
                }
                // Ask for permission only now, when the user turns this on.
                try {
                  const { status } = await Notifications.requestPermissionsAsync();
                  if (status !== "granted") {
                    Alert.alert("Notifications are off for HEEDKEA", "Allow notifications in your device Settings to receive medication and check-in reminders.");
                    return;
                  }
                } catch {}
                updateProfile({ notificationsEnabled: true });
              }}
              trackColor={{ false: colors.muted, true: colors.primary + "80" }}
              thumbColor={profile.notificationsEnabled ? colors.primary : colors.mutedForeground}
            />
          ),
        },
      ],
    },

    {
      title: "Apple Health",
      items: [
        {
          label: healthSyncing ? "Syncing Apple Health…" : "Sync Apple Health Now",
          value: Platform.OS !== "ios"
            ? "iPhone only — no Android health sync yet"
            : !isPro
              ? "Included with HEEDKEA PRO"
              : healthSyncStatus ?? "Import glucose & BP from HealthKit",
          icon: "heart",
          iconColor: colors.destructive,
          onPress: handleHealthSync,
        },
      ],
    },
    {
      title: "Subscription",
      items: [
        {
          label: "Current Plan",
          value: isPro ? (promoPro && profile.subscriptionType === "free" ? "PRO · Promo" : `PRO${profile.subscriptionType !== "free" ? " " + profile.subscriptionType.toUpperCase() : ""}`) : "Free Member",
          icon: "star",
          iconColor: isPro ? "#B45309" : colors.mutedForeground,
          onPress: !isPro ? () => router.push("/paywall" as any) : undefined,
        },
        {
          label: "Promo Code",
          value: promoPro ? "PRO is open on this phone" : localPromoSet ? "Type your code to open PRO" : "Create your code on this phone",
          icon: "gift",
          iconColor: colors.primary,
          onPress: () => { setPromoInput(""); setPromoConfirm(""); setPromoMode(localPromoSet ? "enter" : "create"); setShowPromo(true); },
        },
        {
          label: restoring ? "Restoring…" : "Restore Purchases",
          value: "New phone? Same Google Play account",
          icon: "refresh-circle",
          iconColor: colors.primary,
          onPress: handleRestorePurchases,
        },
        ...(isPro && profile.subscriptionExpiry ? [
          {
            label: "Next Billing Date",
            value: new Date(profile.subscriptionExpiry).toLocaleDateString(),
            icon: "calendar",
            iconColor: colors.primary,
          },
          {
            label: "Manage Subscription",
            icon: "settings",
            iconColor: colors.primary,
            onPress: () => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
              const url = Platform.OS === "ios"
                ? "https://apps.apple.com/account/subscriptions"
                : "https://play.google.com/store/account/subscriptions";
              Alert.alert(
                "Manage Subscription",
                "You will be taken to your device's subscription settings to modify or cancel your plan.",
                [
                  { text: "Cancel", style: "cancel" },
                  { text: "Open Settings", onPress: () => Linking.openURL(url) },
                ]
              );
            },
          }
        ] : []),
      ],
    },
    {
      title: "Privacy & Data",
      items: [
        {
          label: authMode === "account" ? "Records sync to your cloud account" : "Readings stored on this device",
          icon: "shield-checkmark",
          iconColor: colors.success,
        },
        {
          label: "Privacy Policy",
          icon: "document-text",
          iconColor: colors.primary,
          onPress: () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            router.push("/privacy");
          },
        },
        {
          label: "Terms of Service",
          icon: "shield-half",
          iconColor: colors.primary,
          onPress: () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            router.push("/terms");
          },
        },
        {
          label: exporting ? "Exporting…" : "Export Health Data (CSV, free)",
          icon: "download",
          iconColor: colors.primary,
          onPress: exportCSV,
        },
        {
          label: backupBusy ? "Working…" : "Export Backup File (free)",
          value: backupStaleness(lastBackupExportAt).message,
          icon: "archive",
          iconColor: colors.primary,
          onPress: () => runBackupAction("export"),
        },
        {
          label: backupBusy ? "Working…" : "Import Backup File",
          value: "Restore a HEEDKEA backup",
          icon: "folder-open",
          iconColor: colors.primary,
          onPress: () => runBackupAction("import"),
        },
        {
          label: "Export Crash Log",
          value: "Stored only on this device",
          icon: "bug",
          iconColor: colors.primary,
          onPress: exportCrashLog,
        },
        {
          label: "Clear Crash Log",
          icon: "trash-outline",
          iconColor: colors.mutedForeground,
          onPress: () => Alert.alert("Clear crash log?", "Crash entries stored on this device will be erased.", [
            { text: "Cancel", style: "cancel" },
            { text: "Clear", style: "destructive", onPress: async () => {
              await AsyncStorage.removeItem(CRASH_LOG_KEY).catch(() => {});
              Alert.alert("Crash log cleared", "Crash entries on this device were erased.");
            } },
          ]),
        },
        {
          label: "Delete All Health Data",
          icon: "trash",
          iconColor: colors.destructive,
          danger: true,
          onPress: () =>
            Alert.alert("Delete Data", "This will permanently delete all your health data. Are you sure?", [
              { text: "Cancel", style: "cancel" },
              { text: "Delete", style: "destructive", onPress: async () => {
                try {
                  await clearAllData();
                  Alert.alert("Deleted", "Your health data on this device has been deleted, and cloud copies were requested for deletion if you have an account.");
                } catch {
                  Alert.alert("Delete failed", "HEEDKEA could not delete all data. Please try again, or email heedkea@gmail.com for help.");
                }
              } },
            ]),
        },
        {
          label: "Delete Account & Cloud Profile",
          icon: "person-remove",
          iconColor: colors.destructive,
          danger: true,
          onPress: () =>
            Alert.alert(
              "Delete Account Permanently",
              "This deletes your cloud health records and all data on this device. Your sign-in identity may need a follow-up email to heedkea@gmail.com to remove completely. This action cannot be undone.",
              [
                { text: "Cancel", style: "cancel" },
                {
                  text: "Delete Account",
                  style: "destructive",
                  onPress: async () => {
                    try {
                      const res = await deleteAccount();
                      if (res.ok) {
                        Alert.alert("Account data deleted", "Your cloud health records and local data have been deleted. If you want your sign-in identity removed completely, email heedkea@gmail.com.");
                      } else {
                        Alert.alert("Deletion incomplete", res.message || "HEEDKEA could not finish deleting your account. Please try again or email heedkea@gmail.com.");
                      }
                    } catch {
                      Alert.alert("Deletion incomplete", "HEEDKEA could not finish deleting your account. Please try again or email heedkea@gmail.com.");
                    }
                  },
                },
              ]
            ),
        },
      ],
    },
    {
      title: "About",
      items: [
        {
          label: "About HEEDKEA",
          value: "Meet Emmanuel — developer & nurse",
          icon: "heart",
          iconColor: colors.destructive,
          onPress: () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            router.push("/about" as any);
          },
        },
        {
          label: "Version",
          value: "HEEDKEA v1.0.1 · Track. Notice. Stay Prepared.",
          icon: "information-circle",
          iconColor: colors.primary,
        },
      ],
    },
  ];

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: tabScrollPaddingBottom(insets.bottom), paddingTop: topPad },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={[styles.header, { marginTop: insets.top + 12 }]}>
          <Image
            source={require("../../assets/images/icon.png")}
            style={styles.headerLogo}
            resizeMode="contain"
            accessibilityLabel="HEEDKEA logo"
          />
          <Text
            style={[styles.screenTitle, { color: colors.foreground }]}
            accessibilityRole="header"
          >
            Settings
          </Text>
        </View>

        <GradientCard padding={16} style={{ marginBottom: 16 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.success + "20", alignItems: "center", justifyContent: "center" }}>
              <Ionicons name={authMode === "account" && syncEnabled && cloudUserId ? "cloud-done" : "phone-portrait"} size={20} color={authMode === "account" && syncEnabled && cloudUserId ? colors.success : colors.mutedForeground} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 15, fontFamily: "Inter_700Bold", color: colors.foreground }}>
                {authMode !== "account"
                  ? "Local Only — Cloud Sync Off"
                  : !cloudUserId
                  ? "Cloud Account Not Linked"
                  : !syncEnabled
                  ? "Cloud Sync Paused"
                  : "Cloud Sync On"}
              </Text>
              <Text style={{ fontSize: 13, fontFamily: "Inter_400Regular", color: colors.mutedForeground }}>
                {authMode !== "account"
                  ? "Your readings stay on this device. Create an account below to sync."
                  : isSyncing
                  ? "Syncing now..."
                  : `Last synced: ${formatSyncTime(lastSyncedAt)}`}
              </Text>
            </View>
          </View>
        </GradientCard>

        {authMode !== "account" && (
          <View style={{ padding: 14, borderRadius: 14, backgroundColor: colors.warning + "22", borderWidth: 1, borderColor: colors.warning, marginBottom: 16 }}>
            <Text style={{ fontSize: 14, fontFamily: "Inter_700Bold", color: colors.foreground }}>
              No account = data only on this phone
            </Text>
            <Text style={{ fontSize: 13, fontFamily: "Inter_400Regular", color: colors.foreground, lineHeight: 19, marginTop: 4 }}>
              Export a backup or create an account before changing phones, or your readings, medications, and caregivers will not move with you. Automatic caregiver in-app/email alerts also need a cloud account — in local mode HEEDKEA opens a message for you to send yourself.
            </Text>
          </View>
        )}

        {editingName && (
          <GradientCard padding={16}>
            <Text style={[styles.editLabel, { color: colors.mutedForeground }]}>Update Name</Text>
            <View style={styles.editRow}>
              <TextInput
                style={[styles.editInput, { backgroundColor: colors.muted, borderColor: colors.border, color: colors.foreground }]}
                value={tempName}
                onChangeText={setTempName}
                autoFocus
              />
              <TouchableOpacity
                style={[styles.editSave, { backgroundColor: colors.muted }]}
                onPress={() => setEditingName(false)}
              >
                <Ionicons name="close" size={18} color={colors.foreground} />
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.editSave, { backgroundColor: colors.primary }]}
                onPress={() => {
                  updateProfile({ name: tempName.trim() });
                  setEditingName(false);
                  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                }}
              >
                <Ionicons name="checkmark" size={18} color="#fff" />
              </TouchableOpacity>
            </View>
          </GradientCard>
        )}
        {editingMetrics && (
          <GradientCard padding={16} style={{ marginBottom: 16 }}>
            <Text style={[styles.editLabel, { color: colors.mutedForeground }]}>Update Age & Weight</Text>
            <View style={{ marginBottom: 10 }}>
              <Text style={[styles.rowValue, { color: colors.mutedForeground, marginBottom: 4 }]}>Age (years)</Text>
              <TextInput
                style={[styles.editInput, { backgroundColor: colors.muted, borderColor: colors.border, color: colors.foreground }]}
                value={tempAge}
                onChangeText={setTempAge}
                keyboardType="numeric"
              />
            </View>
            <View style={{ marginBottom: 12 }}>
              <Text style={[styles.rowValue, { color: colors.mutedForeground, marginBottom: 4 }]}>Weight (kg)</Text>
              <TextInput
                style={[styles.editInput, { backgroundColor: colors.muted, borderColor: colors.border, color: colors.foreground }]}
                value={tempWeight}
                onChangeText={setTempWeight}
                keyboardType="numeric"
              />
            </View>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <TouchableOpacity
                style={[styles.editSave, { backgroundColor: colors.muted, flex: 1 }]}
                onPress={() => setEditingMetrics(false)}
              >
                <Text style={{ color: colors.foreground, fontFamily: "Inter_600SemiBold", fontSize: 14 }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.editSave, { backgroundColor: colors.primary, flex: 1 }]}
                onPress={() => {
                  const age = parseInt(tempAge, 10);
                  const weight = parseFloat(tempWeight);
                  if (isNaN(age) || age < 18 || age > 120 || isNaN(weight) || weight < 10 || weight > 400) {
                    Alert.alert("Invalid Values", "HEEDKEA is for adults: enter an age from 18 to 120 and a weight from 10 to 400 kg.");
                    return;
                  }
                  updateProfile({ age, weight });
                  setEditingMetrics(false);
                  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                }}
              >
                <Text style={{ color: "#fff", fontFamily: "Inter_600SemiBold", fontSize: 14 }}>Save</Text>
              </TouchableOpacity>
            </View>
          </GradientCard>
        )}
        {editingCaregiver && (
          <GradientCard padding={16} style={{ marginBottom: 16 }}>
            <Text style={[styles.editLabel, { color: colors.mutedForeground }]}>Update Primary Caregiver</Text>
            <View style={{ marginBottom: 10 }}>
              <Text style={[styles.rowValue, { color: colors.mutedForeground, marginBottom: 4 }]}>Caregiver Name</Text>
              <TextInput
                style={[styles.editInput, { backgroundColor: colors.muted, borderColor: colors.border, color: colors.foreground }]}
                value={tempCaregiverName}
                onChangeText={setTempCaregiverName}
                placeholder="e.g. Sarah Smith"
                placeholderTextColor={colors.mutedForeground}
              />
            </View>
            <View style={{ marginBottom: 12 }}>
              <Text style={[styles.rowValue, { color: colors.mutedForeground, marginBottom: 4 }]}>Caregiver Phone</Text>
              <TextInput
                style={[styles.editInput, { backgroundColor: colors.muted, borderColor: colors.border, color: colors.foreground }]}
                value={tempCaregiverPhone}
                onChangeText={setTempCaregiverPhone}
                keyboardType="phone-pad"
                placeholder="+233 24 000 0000"
                placeholderTextColor={colors.mutedForeground}
              />
            </View>
            <View style={{ marginBottom: 12 }}>
              <Text style={[styles.rowValue, { color: colors.mutedForeground, marginBottom: 4, textAlign: "left" }]}>Caregiver Email (automatic alerts)</Text>
              <TextInput
                style={[styles.editInput, { backgroundColor: colors.muted, borderColor: colors.border, color: colors.foreground }]}
                value={tempCaregiverEmail}
                onChangeText={setTempCaregiverEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="caregiver@example.com"
                placeholderTextColor={colors.mutedForeground}
              />
              {!tempCaregiverEmail.trim() && (
                <Text style={{ color: colors.destructive, fontSize: 12, marginTop: 6 }}>
                  Without an email, automatic in-app/email alerts cannot reach this caregiver — only a message you send yourself.
                </Text>
              )}
            </View>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <TouchableOpacity
                style={[styles.editSave, { backgroundColor: colors.muted, flex: 1 }]}
                onPress={() => setEditingCaregiver(false)}
              >
                <Text style={{ color: colors.foreground, fontFamily: "Inter_600SemiBold", fontSize: 14 }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.editSave, { backgroundColor: colors.primary, flex: 1 }]}
                onPress={() => {
                  const email = tempCaregiverEmail.trim().toLowerCase();
                  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                    Alert.alert("Check the email", "That caregiver email does not look valid. Fix it, or leave it empty.");
                    return;
                  }
                  updateProfile({ caregiverName: tempCaregiverName.trim(), caregiverPhone: tempCaregiverPhone.trim(), caregiverEmail: email });
                  setEditingCaregiver(false);
                  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                }}
              >
                <Text style={{ color: "#fff", fontFamily: "Inter_600SemiBold", fontSize: 14 }}>Save</Text>
              </TouchableOpacity>
            </View>
          </GradientCard>
        )}
        {editingDoctor && (
          <GradientCard padding={16} style={{ marginBottom: 16 }}>
            <Text style={[styles.editLabel, { color: colors.mutedForeground }]}>Update Doctor Details</Text>
            <View style={{ marginBottom: 10 }}>
              <Text style={[styles.rowValue, { color: colors.mutedForeground, marginBottom: 4 }]}>Doctor Name</Text>
              <TextInput
                style={[styles.editInput, { backgroundColor: colors.muted, borderColor: colors.border, color: colors.foreground }]}
                value={tempDoctorName}
                onChangeText={setTempDoctorName}
              />
            </View>
            <View style={{ marginBottom: 12 }}>
              <Text style={[styles.rowValue, { color: colors.mutedForeground, marginBottom: 4 }]}>Doctor Phone</Text>
              <TextInput
                style={[styles.editInput, { backgroundColor: colors.muted, borderColor: colors.border, color: colors.foreground }]}
                value={tempDoctorPhone}
                onChangeText={setTempDoctorPhone}
                keyboardType="phone-pad"
              />
            </View>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <TouchableOpacity
                style={[styles.editSave, { backgroundColor: colors.muted, flex: 1 }]}
                onPress={() => setEditingDoctor(false)}
              >
                <Text style={{ color: colors.foreground, fontFamily: "Inter_600SemiBold", fontSize: 14 }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.editSave, { backgroundColor: colors.primary, flex: 1 }]}
                onPress={() => {
                  updateProfile({ doctorName: tempDoctorName, doctorPhone: tempDoctorPhone });
                  setEditingDoctor(false);
                  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                }}
              >
                <Text style={{ color: "#fff", fontFamily: "Inter_600SemiBold", fontSize: 14 }}>Save</Text>
              </TouchableOpacity>
            </View>
          </GradientCard>
        )}

        {/* ISSUE-022: Glucose Threshold Editor */}
        {showThresholdEditor && (
          <GradientCard padding={16}>
            <Text style={[styles.editLabel, { color: colors.mutedForeground }]}>Edit Glucose Thresholds</Text>
            {[
              { label: `Baseline (${profile.glucoseUnit})`, val: tempBaseline, set: setTempBaseline },
              { label: `Low Threshold (${profile.glucoseUnit})`, val: tempLow, set: setTempLow },
              { label: `High Threshold (${profile.glucoseUnit})`, val: tempHigh, set: setTempHigh },
            ].map((field) => (
              <View key={field.label} style={{ marginBottom: 10 }}>
                <Text style={[styles.rowValue, { color: colors.mutedForeground, marginBottom: 4 }]}>{field.label}</Text>
                <TextInput
                  style={[styles.editInput, { backgroundColor: colors.muted, borderColor: colors.border, color: colors.foreground }]}
                  value={field.val}
                  onChangeText={field.set}
                  keyboardType="numeric"
                />
              </View>
            ))}
            <View style={{ flexDirection: "row", gap: 10, marginTop: 4 }}>
              <TouchableOpacity
                style={[styles.editSave, { backgroundColor: colors.muted, flex: 1 }]}
                onPress={() => setShowThresholdEditor(false)}
              >
                <Text style={{ color: colors.foreground, fontFamily: "Inter_600SemiBold", fontSize: 14 }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.editSave, { backgroundColor: colors.primary, flex: 1 }]}
                onPress={() => {
                  const lowMg = convertToStore(parseFloat(tempLow), profile.glucoseUnit);
                  const highMg = convertToStore(parseFloat(tempHigh), profile.glucoseUnit);
                  const baseMg = convertToStore(parseFloat(tempBaseline), profile.glucoseUnit);
                  // Bounds keep alerting meaningful: a low of 1 or high of
                  // 10000 would silently disable every alert.
                  if (
                    isNaN(lowMg) || isNaN(highMg) || isNaN(baseMg) ||
                    lowMg < 40 || lowMg > 120 ||
                    highMg < 100 || highMg > 400 ||
                    lowMg >= highMg ||
                    baseMg < 40 || baseMg > 400
                  ) {
                    Alert.alert(
                      "Check thresholds",
                      `Enter a low threshold between ${formatGlucose(40, profile.glucoseUnit)} and ${formatGlucose(120, profile.glucoseUnit)}, a high threshold between ${formatGlucose(100, profile.glucoseUnit)} and ${formatGlucose(400, profile.glucoseUnit)}, with low below high. Discuss targets with your clinician.`
                    );
                    return;
                  }
                  updateProfile({ lowThreshold: lowMg, highThreshold: highMg, glucoseBaseline: baseMg });
                  setShowThresholdEditor(false);
                  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                }}
              >
                <Text style={{ color: "#fff", fontFamily: "Inter_600SemiBold", fontSize: 14 }}>Save</Text>
              </TouchableOpacity>
            </View>
          </GradientCard>
        )}


        {sections.map((section) => (
          <View key={section.title}>
            <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>{section.title.toUpperCase()}</Text>
            <GradientCard padding={0}>
              {section.items.map((item, idx) => (
                <SettingRow
                  key={item.label}
                  label={item.label}
                  value={"value" in item ? item.value : undefined}
                  onPress={"onPress" in item ? item.onPress : undefined}
                  rightElement={"rightElement" in item ? item.rightElement : undefined}
                  icon={item.icon}
                  iconColor={item.iconColor}
                  danger={"danger" in item ? item.danger : false}
                />
              ))}
            </GradientCard>
          </View>
        ))}

        <TouchableOpacity
          style={[styles.logoutBtn, { borderColor: colors.destructive }]}
          onPress={() => {
            Alert.alert(
              "Sign out?",
              "Signing out erases HEEDKEA data from this phone (readings, profile, PIN) so the next person cannot see it. Anything synced to your cloud account stays in the cloud and comes back when you sign in again. Local-only data that was never synced or backed up will be lost.",
              [
                { text: "Cancel", style: "cancel" },
                { text: "Sign Out", style: "destructive", onPress: () => { void logout(); } },
              ]
            );
          }}
        >
          <Ionicons name="log-out" size={18} color={colors.destructive} />
          <Text style={[styles.logoutText, { color: colors.destructive }]}>Sign Out</Text>
        </TouchableOpacity>

        <Text style={[styles.version, { color: colors.mutedForeground }]}>
          HEEDKEA v1.0.1 · Track. Notice. Stay Prepared.
        </Text>
      </ScrollView>
      </KeyboardAvoidingView>

      {/* Country / emergency-number picker */}
      <Modal visible={showCountryPicker} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setShowCountryPicker(false)}>
        <View style={[styles.modalContainer, { backgroundColor: colors.background, paddingTop: Math.max(insets.top, 16), paddingBottom: insets.bottom + 16 }]}>
          <View style={styles.modalHeader}>
            <TouchableOpacity
              onPress={() => setShowCountryPicker(false)}
              accessibilityRole="button"
              accessibilityLabel="Close country picker"
              style={{ width: 48, height: 48, alignItems: "center", justifyContent: "center" }}
            >
              <Ionicons name="close" size={22} color={colors.mutedForeground} />
            </TouchableOpacity>
            <Text style={[styles.modalTitle, { color: colors.foreground }]} accessibilityRole="header">Country & Emergency Number</Text>
            <View style={styles.modalHeaderSpacer} />
          </View>
          <Text style={[styles.modalSubtitle, { color: colors.mutedForeground }]}>
            SOS and emergency messages will use this country's number. Currently: {countryByIso(emergencyCountry).name} · {emergencyNumber}
            {emergencyCountry === "OTHER" ? " (112 fallback — it may not be your local emergency number)" : ""}
          </Text>
          <TextInput
            style={[styles.editInput, { backgroundColor: colors.muted, borderColor: colors.border, color: colors.foreground, marginVertical: 12 }]}
            value={countrySearch}
            onChangeText={setCountrySearch}
            placeholder="Search country"
            placeholderTextColor={colors.mutedForeground}
            accessibilityLabel="Search country"
            autoCapitalize="none"
          />
          <ScrollView keyboardShouldPersistTaps="handled">
            {[...EMERGENCY_COUNTRIES, OTHER_COUNTRY]
              .filter((c) => c.name.toLowerCase().includes(countrySearch.trim().toLowerCase()))
              .map((c) => (
                <TouchableOpacity
                  key={c.iso}
                  style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 52, paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: colors.border }}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: emergencyCountry === c.iso }}
                  accessibilityLabel={`${c.name}, emergency number ${c.emergency}`}
                  onPress={() => {
                    setEmergencyCountry(c.iso);
                    setShowCountryPicker(false);
                    setCountrySearch("");
                    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                  }}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 15, fontFamily: "Inter_600SemiBold", color: colors.foreground }}>{c.name}</Text>
                    <Text style={{ fontSize: 13, fontFamily: "Inter_400Regular", color: colors.mutedForeground }}>
                      Emergency: {c.emergency}{c.note ? ` · ${c.note}` : ""}
                    </Text>
                  </View>
                  {emergencyCountry === c.iso && <Ionicons name="checkmark" size={20} color={colors.primary} />}
                </TouchableOpacity>
              ))}
          </ScrollView>
        </View>
      </Modal>

      {/* Promo code modal */}
      <Modal visible={showPromo} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setShowPromo(false)}>
        <View style={[styles.modalContainer, { backgroundColor: colors.background, paddingTop: Math.max(insets.top, 16), paddingBottom: insets.bottom + 16 }]}>
          <View style={styles.modalHeader}>
            <TouchableOpacity
              onPress={() => setShowPromo(false)}
              accessibilityRole="button"
              accessibilityLabel="Close promo code"
              style={styles.modalCloseBtn}
            >
              <Ionicons name="close" size={22} color={colors.mutedForeground} />
            </TouchableOpacity>
            <Text style={[styles.modalTitle, { color: colors.foreground }]} accessibilityRole="header">Promo Code</Text>
            <View style={styles.modalHeaderSpacer} />
          </View>
          <Text style={[styles.modalSubtitle, { color: colors.mutedForeground }]}>
            {promoMode === "create"
              ? "Make your own code for this phone. At least 8 letters or numbers. Write it down somewhere safe. No internet or account needed."
              : promoPro
              ? "PRO is already open on this phone."
              : "Type your code to open PRO on this phone. No internet needed."}
          </Text>
          <TextInput
            style={[styles.editInput, { backgroundColor: colors.muted, borderColor: colors.border, color: colors.foreground, marginVertical: 16 }]}
            value={promoInput}
            onChangeText={setPromoInput}
            placeholder={promoMode === "create" ? "Make a code (8+ letters/numbers)" : "Type your code"}
            placeholderTextColor={colors.mutedForeground}
            accessibilityLabel="Promo code"
            autoCapitalize="characters"
            autoCorrect={false}
            autoFocus
          />
          {promoMode === "create" && localPromoSet && (
            <TextInput
              style={[styles.editInput, { backgroundColor: colors.muted, borderColor: colors.border, color: colors.foreground, marginBottom: 16 }]}
              value={promoOld}
              onChangeText={setPromoOld}
              placeholder="Type your old code"
              placeholderTextColor={colors.mutedForeground}
              accessibilityLabel="Type your old code"
              autoCapitalize="characters"
              autoCorrect={false}
            />
          )}
          {promoMode === "create" && (
            <TextInput
              style={[styles.editInput, { backgroundColor: colors.muted, borderColor: colors.border, color: colors.foreground, marginBottom: 16 }]}
              value={promoConfirm}
              onChangeText={setPromoConfirm}
              placeholder="Type the code again"
              placeholderTextColor={colors.mutedForeground}
              accessibilityLabel="Type the code again"
              autoCapitalize="characters"
              autoCorrect={false}
            />
          )}
          <TouchableOpacity
            style={[styles.modalBtn, { backgroundColor: colors.primary, opacity: promoBusy || !promoInput.trim() ? 0.5 : 1 }]}
            onPress={handleRedeemPromo}
            disabled={promoBusy || !promoInput.trim()}
            accessibilityRole="button"
            accessibilityLabel="Unlock PRO with promo code"
          >
            {promoBusy
              ? <ActivityIndicator color="#fff" />
               : <Text style={[styles.modalBtnText, { color: "#fff" }]}>{promoMode === "create" ? "Save my code" : "Open PRO"}</Text>}
          </TouchableOpacity>
          {promoMode === "enter" && localPromoSet && (
            <TouchableOpacity onPress={() => { setPromoMode("create"); setPromoInput(""); setPromoConfirm(""); }} accessibilityRole="button" style={{ minHeight: 52, alignItems: "center", justifyContent: "center" }}>
              <Text style={{ fontSize: 16, fontFamily: "Inter_600SemiBold", color: colors.primary }}>Change my code</Text>
            </TouchableOpacity>
          )}
        </View>
      </Modal>

      {/* PIN Setup Modal */}
      <Modal visible={showPinSetup} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setShowPinSetup(false)}>
        <View style={[styles.modalContainer, { backgroundColor: colors.background, paddingTop: Math.max(insets.top, 16), paddingBottom: insets.bottom + 16 }]}>
          <View style={styles.modalHeader}>
            <TouchableOpacity
              onPress={() => { setShowPinSetup(false); setNewPin(""); setConfirmPin(""); setPinStep("enter"); }}
              accessibilityRole="button"
              accessibilityLabel="Close PIN setup"
              style={styles.modalCloseBtn}
            >
              <Ionicons name="close" size={22} color={colors.mutedForeground} />
            </TouchableOpacity>
            <Text style={[styles.modalTitle, { color: colors.foreground }]} accessibilityRole="header">
              {pinStep === "enter" ? "Set New PIN" : "Confirm PIN"}
            </Text>
            <View style={styles.modalHeaderSpacer} />
          </View>
          <Text style={[styles.modalSubtitle, { color: colors.mutedForeground }]}>
            {pinStep === "enter"
              ? "Enter a 6-digit PIN to protect your health data."
              : "Enter the same PIN again to confirm."}
          </Text>
          <View style={styles.pinDots}>
            {Array.from({ length: 6 }).map((_, i) => {
              const cur = pinStep === "confirm" ? confirmPin : newPin;
              const filled = i < cur.length;
              return (
                <View key={i} style={[styles.pinDot, { backgroundColor: filled ? colors.primary : "transparent", borderColor: filled ? colors.primary : colors.border }]} />
              );
            })}
          </View>
          <View style={styles.numPad}>
            {["1","2","3","4","5","6","7","8","9","","0","⌫"].map((k) => {
              if (k === "") return <View key="empty" style={styles.numKey} />;
              return (
                <TouchableOpacity
                  key={k}
                  style={[styles.numKey, { backgroundColor: colors.card, borderColor: colors.border }]}
                  onPress={() => k === "⌫" ? handlePinBack() : handlePinDigit(k)}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={k === "⌫" ? "Delete last digit" : `PIN digit ${k}`}
                >
                  <Text style={[styles.numKeyText, { color: k === "⌫" ? colors.mutedForeground : colors.foreground }]}>{k}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </Modal>

    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingHorizontal: 16, gap: 16 },
  header: { flexDirection: "row", alignItems: "center", gap: 12 },
  headerLogo: { width: 44, height: 44, borderRadius: 12 },
  screenTitle: { fontSize: 28, fontFamily: "Inter_700Bold", flexShrink: 1 },
  sectionTitle: { fontSize: 11, fontFamily: "Inter_600SemiBold", letterSpacing: 1, marginBottom: 8 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 56,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
  },
  rowLeft: { flexDirection: "row", alignItems: "center", gap: 12, flex: 1, flexShrink: 1, minWidth: 0 },
  rowIcon: { width: 32, height: 32, borderRadius: 8, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  rowText: { flex: 1, flexShrink: 1, minWidth: 0, gap: 2 },
  rowLabel: { fontSize: 15, fontFamily: "Inter_400Regular", flexShrink: 1 },
  // Short value on the right: one line, truncates instead of squeezing label.
  rowValue: { fontSize: 14, fontFamily: "Inter_400Regular", flexShrink: 1, maxWidth: "42%", textAlign: "right" },
  // Long value: full width under the label, wraps freely.
  rowValueStacked: { fontSize: 13, fontFamily: "Inter_400Regular", lineHeight: 18, flexShrink: 1 },
  // Fixed right-hand slots so switches/chevrons never move or get squeezed.
  rowSwitch: { width: 56, flexShrink: 0, alignItems: "flex-end", justifyContent: "center" },
  rowChevron: { width: 20, flexShrink: 0, alignItems: "flex-end", justifyContent: "center" },
  editLabel: { fontSize: 13, fontFamily: "Inter_500Medium", marginBottom: 8 },
  editRow: { flexDirection: "row", gap: 10 },
  editInput: {
    flex: 1,
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
    fontFamily: "Inter_400Regular",
  },
  editSave: { width: 48, height: 48, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  logoutBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingVertical: 16,
    borderRadius: 14,
    borderWidth: 1.5,
  },
  logoutText: { fontSize: 16, fontFamily: "Inter_600SemiBold" },
  version: { fontSize: 12, fontFamily: "Inter_400Regular", textAlign: "center", paddingVertical: 8 },
  modalOverlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.5)" },
  modalCard: { borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, gap: 12 },
  modalTitle: {
    fontSize: 20,
    fontFamily: "Inter_700Bold",
    flex: 1,
    flexShrink: 1,
    textAlign: "center",
  },
  modalCloseBtn: { width: 48, height: 48, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  modalHeaderSpacer: { width: 48, flexShrink: 0 },
  modalHint: { fontSize: 13, fontFamily: "Inter_400Regular", lineHeight: 18 },
  modalInput: {
    borderRadius: 12, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 12,
    fontSize: 14, fontFamily: "Inter_400Regular",
  },
  modalRow: { flexDirection: "row", gap: 10, marginTop: 4 },
  modalBtn: { paddingVertical: 14, borderRadius: 12, alignItems: "center" },
  modalBtnText: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  contactOption: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: 16, paddingVertical: 14, borderRadius: 12, borderWidth: 1.5,
  },
  modalContainer: {
    flex: 1, alignItems: "stretch", paddingHorizontal: 20, gap: 20,
  },
  modalHeader: {
    flexDirection: "row", alignItems: "center", width: "100%",
  },
  modalSubtitle: { fontSize: 14, fontFamily: "Inter_400Regular", textAlign: "center", lineHeight: 20, flexShrink: 1 },
  pinDots: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 14,
    justifyContent: "center",
    alignSelf: "center",
    width: "100%",
    maxWidth: 320,
  },
  pinDot: { width: 18, height: 18, borderRadius: 9, borderWidth: 2 },
  numPad: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
    justifyContent: "center",
    alignSelf: "center",
    width: "100%",
    maxWidth: 320,
  },
  numKey: {
    flexGrow: 1,
    flexBasis: "28%",
    maxWidth: 96,
    height: 68,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  numKeyText: { fontSize: 24, fontFamily: "Inter_600SemiBold" },
});
