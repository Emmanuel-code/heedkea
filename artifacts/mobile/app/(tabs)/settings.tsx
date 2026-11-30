import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import * as LocalAuthentication from "expo-local-authentication";
import { router } from "expo-router";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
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
import { useApp, CaregiverContactMethod } from "@/context/AppContext";
import { useColors } from "@/hooks/useColors";
import { getPIN } from "@/lib/secureStorage";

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
  return (
    <TouchableOpacity
      style={[styles.row, { borderBottomColor: colors.border }]}
      onPress={onPress}
      disabled={!onPress && !rightElement}
      activeOpacity={onPress ? 0.7 : 1}
    >
      <View style={styles.rowLeft}>
        {icon && (
          <View style={[styles.rowIcon, { backgroundColor: (iconColor ?? colors.primary) + "20" }]}>
            <Ionicons name={icon as any} size={18} color={iconColor ?? colors.primary} />
          </View>
        )}
        <Text style={[styles.rowLabel, { color: danger ? colors.destructive : colors.foreground }]}>
          {label}
        </Text>
      </View>
      <View style={styles.rowRight}>
        {value ? <Text style={[styles.rowValue, { color: colors.mutedForeground }]}>{value}</Text> : null}
        {rightElement ?? null}
        {onPress && !rightElement && (
          <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
        )}
      </View>
    </TouchableOpacity>
  );
}

export default function SettingsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const {
    profile, updateProfile, logout, phoneNumber, condition, resetSetup, getConditionConfig,
    resetTour, userRole, setUserRole, agents,
    authMode, cloudUserId, lastSyncedAt, syncEnabled, isSyncing,
    setPin, setSyncEnabled, syncToCloud, lock,
    isPro, exportDataAsCSV, setGlucoseUnit, setEnvMode, envMode, setIsPro, clearAllData, deleteAccount,
    apiKey, setApiKey,
  } = useApp();
  const condConfig = getConditionConfig();
  const [editingName, setEditingName] = useState(false);
  const [tempName, setTempName] = useState(profile.name);
  const [showContactPicker, setShowContactPicker] = useState(false);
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
  const [editingMetrics, setEditingMetrics] = useState(false);
  const [tempAge, setTempAge] = useState(String(profile.age));
  const [tempWeight, setTempWeight] = useState(String(profile.weight));
  const [showSensitivityPicker, setShowSensitivityPicker] = useState(false);

  useEffect(() => {
    getPIN().then((p) => setHasStoredPin(!!p));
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
        setTimeout(() => {
          if (next === newPin) {
            setPin(next);
            setHasStoredPin(true);
            updateProfile({ pinEnabled: true });
            setShowPinSetup(false);
            setNewPin(""); setConfirmPin(""); setPinStep("enter");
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

  const contactMethodLabel: Record<CaregiverContactMethod, string> = {
    sms: "Text message",
    call: "Phone call",
    both: "Text & call",
    in_app: "In-app only",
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
          value: phoneNumber ? `+1 ${phoneNumber}` : "Not set",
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
          value: `${profile.glucoseBaseline} mg/dL`,
          icon: "pulse",
          iconColor: colors.primary,
          // ISSUE-022: Open threshold editor
          onPress: () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            setTempLow(String(profile.lowThreshold));
            setTempHigh(String(profile.highThreshold));
            setTempBaseline(String(profile.glucoseBaseline));
            setShowThresholdEditor(true);
          },
        },
        {
          label: "Low Threshold",
          value: `${profile.lowThreshold} mg/dL`,
          icon: "trending-down",
          iconColor: colors.critical,
          onPress: () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            setTempLow(String(profile.lowThreshold));
            setTempHigh(String(profile.highThreshold));
            setTempBaseline(String(profile.glucoseBaseline));
            setShowThresholdEditor(true);
          },
        },
        {
          label: "High Threshold",
          value: `${profile.highThreshold} mg/dL`,
          icon: "trending-up",
          iconColor: colors.warning,
          onPress: () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            setTempLow(String(profile.lowThreshold));
            setTempHigh(String(profile.highThreshold));
            setTempBaseline(String(profile.glucoseBaseline));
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
        {
          label: "Alert Sensitivity",
          value: profile.alertSensitivity.charAt(0).toUpperCase() + profile.alertSensitivity.slice(1),
          icon: "notifications",
          iconColor: colors.primary,
          onPress: () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            setShowSensitivityPicker(true);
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
            setEditingCaregiver(true);
          },
        },
        {
          label: "Contact Method",
          value: contactMethodLabel[profile.caregiverContactMethod] ?? "Text message",
          icon: "send",
          iconColor: colors.primary,
          onPress: () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            setShowContactPicker(true);
          },
        },
      ],
    },
    {
      title: "Clinical Medical Support",
      items: [
        {
          label: "Primary Care Doctor (Free)",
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
        {
          label: "24/7 Clinical Support Line",
          value: isPro ? "Call Premium Nurse Coach" : "🔒 HEEDKEA PRO Feature",
          icon: "call-outline",
          iconColor: isPro ? colors.success : "#D1D5DB",
          onPress: () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            if (isPro) {
              Linking.openURL("tel:+18005550199");
            } else {
              Alert.alert(
                "HEEDKEA PRO Feature",
                "Unlock instant 24/7 speed-dial access to our on-call clinical nurse help desk.",
                [
                  { text: "Cancel", style: "cancel" },
                  { text: "View Plans", onPress: () => router.push("/paywall") }
                ]
              );
            }
          }
        }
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
          label: "Talk to a Coach",
          value: `${agents.filter((a) => a.online).length} online now`,
          icon: "chatbubbles",
          iconColor: "#10B981",
          onPress: () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            router.push("/live-chat");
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
          iconColor: "#F59E0B",
          rightElement: (
            <Switch
              value={profile.pinEnabled}
              onValueChange={(v) => {
                if (v && !hasStoredPin) {
                  setShowPinSetup(true);
                } else if (!v) {
                  setPin("");
                  setHasStoredPin(false);
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                } else {
                  updateProfile({ pinEnabled: v });
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                }
              }}
              trackColor={{ false: colors.muted, true: colors.primary + "80" }}
              thumbColor={profile.pinEnabled ? colors.primary : colors.mutedForeground}
            />
          ),
        },
        ...(profile.pinEnabled ? [{
          label: "Change PIN",
          icon: "keypad",
          iconColor: "#F59E0B",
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
          value: biometricAvail ? "Available" : "Not enrolled on device",
          rightElement: biometricAvail ? (
            <Switch
              value={!!profile.pinEnabled}
              onValueChange={(v) => {
                // ISSUE-001: Only allow biometrics if a PIN is already set
                if (v && !hasStoredPin) {
                  Alert.alert(
                    "Set PIN First",
                    "You need to set a PIN before enabling biometric unlock.",
                    [
                      { text: "Cancel", style: "cancel" },
                      { text: "Set PIN", onPress: () => { setNewPin(""); setConfirmPin(""); setPinStep("enter"); setShowPinSetup(true); } },
                    ]
                  );
                  return;
                }
                if (!v) {
                  setPin("");
                  setHasStoredPin(false);
                } else {
                  updateProfile({ pinEnabled: v });
                }
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              }}
              trackColor={{ false: colors.muted, true: colors.primary + "80" }}
              thumbColor={profile.pinEnabled ? colors.primary : colors.mutedForeground}
            />
          ) : undefined,
        },
        {
          label: "Lock Now",
          icon: "shield-checkmark",
          iconColor: "#10B981",
          onPress: () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            lock();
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
                "Sign out and create an account to enable cloud sync. Your local data will be preserved.",
                [
                  { text: "Cancel", style: "cancel" },
                  { text: "Set Up Account", onPress: logout },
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
          label: "Notifications",
          icon: "notifications",
          iconColor: colors.primary,
          rightElement: (
            <Switch
              value={profile.notificationsEnabled}
              onValueChange={(v) => {
                updateProfile({ notificationsEnabled: v });
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              }}
              trackColor={{ false: colors.muted, true: colors.primary + "80" }}
              thumbColor={profile.notificationsEnabled ? colors.primary : colors.mutedForeground}
            />
          ),
        },
      ],
    },

    {
      title: "Subscription",
      items: [
        {
          label: "Current Plan",
          value: profile.subscriptionType === "free" ? "Free Member" : `PRO ${profile.subscriptionType.toUpperCase()}`,
          icon: "star",
          iconColor: isPro ? "#F59E0B" : colors.mutedForeground,
          onPress: !isPro ? () => router.push("/paywall" as any) : undefined,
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
          label: "Data is stored locally on your device",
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
          label: "Export Health Data",
          icon: "download",
          iconColor: colors.primary,
          onPress: () => {
            if (!isPro) {
              Alert.alert("PRO Feature", "Data export (CSV) is available for PRO members. Would you like to upgrade?", [
                { text: "Later", style: "cancel" },
                { text: "View Plans", onPress: () => router.push("/paywall" as any) },
              ]);
            } else {
              exportDataAsCSV();
            }
          },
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
                await clearAllData();
                Alert.alert("Success", "All health data has been deleted.");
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
              "This will permanently delete your account, authentication tokens, and all recorded health logs from the cloud and this device. This action cannot be undone.",
              [
                { text: "Cancel", style: "cancel" },
                {
                  text: "Delete Account",
                  style: "destructive",
                  onPress: async () => {
                    const res = await deleteAccount();
                    Alert.alert("Account Deleted", res.message || "Your account and data have been removed.");
                    router.replace("/(tabs)/index" as any);
                  },
                },
              ]
            ),
        },
      ],
    },
  ];

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + (Platform.OS === "web" ? 100 : 90), paddingTop: topPad },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <Text style={[styles.screenTitle, { color: colors.foreground, paddingTop: insets.top + 8 }]}>
          Settings
        </Text>

        <GradientCard padding={16} style={{ marginBottom: 16 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.success + "20", alignItems: "center", justifyContent: "center" }}>
              <Ionicons name="cloud-done" size={20} color={colors.success} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 15, fontFamily: "Inter_700Bold", color: colors.foreground }}>
                Cloud Sync Active
              </Text>
              <Text style={{ fontSize: 13, fontFamily: "Inter_400Regular", color: colors.mutedForeground }}>
                {isSyncing ? "Syncing now..." : `Last synced: ${formatSyncTime(lastSyncedAt)}`}
              </Text>
            </View>
          </View>
        </GradientCard>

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
                  if (isNaN(age) || age < 1 || age > 120 || isNaN(weight) || weight < 10 || weight > 400) {
                    Alert.alert("Invalid Values", "Please enter a valid age (1-120) and weight (10-400 kg).");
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
                placeholder="+1 555 019 2834"
                placeholderTextColor={colors.mutedForeground}
              />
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
                  updateProfile({ caregiverName: tempCaregiverName.trim(), caregiverPhone: tempCaregiverPhone.trim() });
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
              { label: "Baseline (mg/dL)", val: tempBaseline, set: setTempBaseline },
              { label: "Low Threshold (mg/dL)", val: tempLow, set: setTempLow },
              { label: "High Threshold (mg/dL)", val: tempHigh, set: setTempHigh },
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
                  const low = parseFloat(tempLow);
                  const high = parseFloat(tempHigh);
                  const base = parseFloat(tempBaseline);
                  if (isNaN(low) || isNaN(high) || isNaN(base) || low >= high) {
                    Alert.alert("Invalid Values", "Low threshold must be less than High threshold.");
                    return;
                  }
                  updateProfile({ lowThreshold: low, highThreshold: high, glucoseBaseline: base });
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
            Alert.alert("Sign Out", "Are you sure you want to sign out?", [
              { text: "Cancel", style: "cancel" },
              { text: "Sign Out", style: "destructive", onPress: logout },
            ]);
          }}
        >
          <Ionicons name="log-out" size={18} color={colors.destructive} />
          <Text style={[styles.logoutText, { color: colors.destructive }]}>Sign Out</Text>
        </TouchableOpacity>

        <Text style={[styles.version, { color: colors.mutedForeground }]}>
          HEEDKEA v1.0.0 · "We don't just track — we help you stay ahead."
        </Text>
      </ScrollView>

      {/* PIN Setup Modal */}
      <Modal visible={showPinSetup} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setShowPinSetup(false)}>
        <View style={[styles.modalContainer, { backgroundColor: colors.background }]}>
          <View style={styles.modalHeader}>
            <TouchableOpacity onPress={() => { setShowPinSetup(false); setNewPin(""); setConfirmPin(""); setPinStep("enter"); }}>
              <Ionicons name="close" size={22} color={colors.mutedForeground} />
            </TouchableOpacity>
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>
              {pinStep === "enter" ? "Set New PIN" : "Confirm PIN"}
            </Text>
            <View style={{ width: 22 }} />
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
                >
                  <Text style={[styles.numKeyText, { color: k === "⌫" ? colors.mutedForeground : colors.foreground }]}>{k}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </Modal>

      {/* Contact method picker */}
      <Modal visible={showContactPicker} transparent animationType="slide" presentationStyle="overFullScreen">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: colors.card, paddingBottom: insets.bottom + 20 }]}>
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>Contact Method</Text>
            <Text style={[styles.modalHint, { color: colors.mutedForeground }]}>
              How should we reach your caregiver in an emergency?
            </Text>
            {(["sms", "call", "both", "in_app"] as CaregiverContactMethod[]).map((m) => (
              <TouchableOpacity
                key={m}
                style={[
                  styles.contactOption,
                  {
                    backgroundColor: profile.caregiverContactMethod === m ? colors.primary + "15" : colors.muted,
                    borderColor: profile.caregiverContactMethod === m ? colors.primary : colors.border,
                  },
                ]}
                onPress={() => {
                  updateProfile({ caregiverContactMethod: m });
                  setShowContactPicker(false);
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                }}
              >
                <Text style={[styles.modalBtnText, { color: colors.foreground }]}>{contactMethodLabel[m]}</Text>
                {profile.caregiverContactMethod === m && (
                  <Ionicons name="checkmark-circle" size={20} color={colors.primary} />
                )}
              </TouchableOpacity>
            ))}
            <TouchableOpacity
              style={[styles.modalBtn, { backgroundColor: colors.muted, marginTop: 8 }]}
              onPress={() => setShowContactPicker(false)}
            >
              <Text style={[styles.modalBtnText, { color: colors.foreground }]}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Alert Sensitivity picker */}
      <Modal visible={showSensitivityPicker} transparent animationType="slide" presentationStyle="overFullScreen">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: colors.card, paddingBottom: insets.bottom + 20 }]}>
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>Alert Sensitivity</Text>
            <Text style={[styles.modalHint, { color: colors.mutedForeground }]}>
              Choose how early you want to receive glucose and blood pressure alerts.
            </Text>
            {([
              { key: "high", label: "High — Earliest warnings (±10 mg/dL)" },
              { key: "medium", label: "Medium — Balanced (±15 mg/dL)" },
              { key: "low", label: "Low — Only major spikes (±25 mg/dL)" },
            ] as const).map((opt) => (
              <TouchableOpacity
                key={opt.key}
                style={[
                  styles.contactOption,
                  {
                    backgroundColor: profile.alertSensitivity === opt.key ? colors.primary + "15" : colors.muted,
                    borderColor: profile.alertSensitivity === opt.key ? colors.primary : colors.border,
                  },
                ]}
                onPress={() => {
                  updateProfile({ alertSensitivity: opt.key });
                  setShowSensitivityPicker(false);
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                }}
              >
                <Text style={[styles.modalBtnText, { color: colors.foreground }]}>{opt.label}</Text>
                {profile.alertSensitivity === opt.key && (
                  <Ionicons name="checkmark-circle" size={20} color={colors.primary} />
                )}
              </TouchableOpacity>
            ))}
            <TouchableOpacity
              style={[styles.modalBtn, { backgroundColor: colors.muted, marginTop: 8 }]}
              onPress={() => setShowSensitivityPicker(false)}
            >
              <Text style={[styles.modalBtnText, { color: colors.foreground }]}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingHorizontal: 16, gap: 16 },
  screenTitle: { fontSize: 28, fontFamily: "Inter_700Bold" },
  sectionTitle: { fontSize: 11, fontFamily: "Inter_600SemiBold", letterSpacing: 1, marginBottom: 8 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
  },
  rowLeft: { flexDirection: "row", alignItems: "center", gap: 12, flex: 1 },
  rowIcon: { width: 32, height: 32, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  rowLabel: { fontSize: 15, fontFamily: "Inter_400Regular", flex: 1 },
  rowRight: { flexDirection: "row", alignItems: "center", gap: 8 },
  rowValue: { fontSize: 14, fontFamily: "Inter_400Regular" },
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
  editSave: { width: 44, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center" },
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
  modalTitle: { fontSize: 20, fontFamily: "Inter_700Bold" },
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
    flex: 1, alignItems: "center", paddingHorizontal: 24, paddingTop: 24, gap: 24,
  },
  modalHeader: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between", width: "100%",
  },
  modalSubtitle: { fontSize: 14, fontFamily: "Inter_400Regular", textAlign: "center", lineHeight: 20 },
  pinDots: { flexDirection: "row", gap: 14 },
  pinDot: { width: 18, height: 18, borderRadius: 9, borderWidth: 2 },
  numPad: { flexDirection: "row", flexWrap: "wrap", gap: 12, justifyContent: "center", width: 280 },
  numKey: {
    width: 80, height: 72, borderRadius: 16, borderWidth: 1,
    alignItems: "center", justifyContent: "center",
  },
  numKeyText: { fontSize: 24, fontFamily: "Inter_600SemiBold" },
});
