import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import React, { useState } from "react";
import {
  Alert,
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
    apiMode, apiKey, setApiMode, setApiKey, resetTour, userRole, setUserRole, agents,
  } = useApp();
  const condConfig = getConditionConfig();
  const [editingName, setEditingName] = useState(false);
  const [tempName, setTempName] = useState(profile.name);
  const [showApiKey, setShowApiKey] = useState(false);
  const [tempApiKey, setTempApiKey] = useState(apiKey);
  const [showContactPicker, setShowContactPicker] = useState(false);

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
          onPress: () => setEditingName(true),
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
        },
        {
          label: "Weight",
          value: `${profile.weight} kg`,
          icon: "body",
          iconColor: colors.accent,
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
        },
        {
          label: "Low Threshold",
          value: `${profile.lowThreshold} mg/dL`,
          icon: "trending-down",
          iconColor: colors.critical,
        },
        {
          label: "High Threshold",
          value: `${profile.highThreshold} mg/dL`,
          icon: "trending-up",
          iconColor: colors.warning,
        },
        {
          label: "Alert Sensitivity",
          value: profile.alertSensitivity.charAt(0).toUpperCase() + profile.alertSensitivity.slice(1),
          icon: "notifications",
          iconColor: colors.primary,
        },
      ],
    },
    {
      title: "Caregiver",
      items: [
        {
          label: "Caregiver Name",
          value: profile.caregiverName || "Not set",
          icon: "people",
          iconColor: colors.success,
        },
        {
          label: "Caregiver Phone",
          value: profile.caregiverPhone || "Not set",
          icon: "call",
          iconColor: colors.success,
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
        {
          label: "Doctor",
          value: profile.doctorName || "Not set",
          icon: "medical",
          iconColor: colors.accent,
        },
      ],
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
        {
          label: "PIN Lock",
          icon: "lock-closed",
          iconColor: colors.warning,
          rightElement: (
            <Switch
              value={profile.pinEnabled}
              onValueChange={(v) => {
                updateProfile({ pinEnabled: v });
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              }}
              trackColor={{ false: colors.muted, true: colors.primary + "80" }}
              thumbColor={profile.pinEnabled ? colors.primary : colors.mutedForeground}
            />
          ),
        },
      ],
    },
    {
      title: "Developer",
      items: [
        {
          label: "API Mode",
          value: apiMode === "live" ? "Live (using your key)" : "Demo (built-in responses)",
          icon: apiMode === "live" ? "cloud" : "construct",
          iconColor: apiMode === "live" ? "#10B981" : "#F59E0B",
          rightElement: (
            <Switch
              value={apiMode === "live"}
              onValueChange={(v) => {
                if (v && !apiKey) {
                  Alert.alert(
                    "API Key Required",
                    "Add an API key first to enable Live mode.",
                    [{ text: "OK" }]
                  );
                  return;
                }
                setApiMode(v ? "live" : "demo");
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              }}
              trackColor={{ false: colors.muted, true: colors.primary + "80" }}
              thumbColor={apiMode === "live" ? colors.primary : colors.mutedForeground}
            />
          ),
        },
        {
          label: "AI API Key",
          value: apiKey ? "•••• " + apiKey.slice(-4) : "Not set",
          icon: "key",
          iconColor: "#6366F1",
          onPress: () => {
            setTempApiKey(apiKey);
            setShowApiKey(true);
          },
        },
        {
          label: "Role",
          value: userRole.charAt(0).toUpperCase() + userRole.slice(1),
          icon: "shield",
          iconColor: userRole === "admin" ? "#DC2626" : colors.mutedForeground,
          onPress: () => {
            Alert.alert(
              "Switch Role",
              "Pick your role in the platform.",
              [
                { text: "User", onPress: () => setUserRole("user") },
                { text: "Agent", onPress: () => setUserRole("agent") },
                { text: "Admin", onPress: () => setUserRole("admin") },
                { text: "Cancel", style: "cancel" },
              ]
            );
          },
        },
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
          label: "Export Health Data",
          icon: "download",
          iconColor: colors.primary,
          onPress: () => Alert.alert("Export", "Data export coming soon"),
        },
        {
          label: "Delete All Data",
          icon: "trash",
          iconColor: colors.destructive,
          danger: true,
          onPress: () =>
            Alert.alert("Delete Data", "This will permanently delete all your health data. Are you sure?", [
              { text: "Cancel", style: "cancel" },
              { text: "Delete", style: "destructive", onPress: () => {} },
            ]),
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
                style={[styles.editSave, { backgroundColor: colors.primary }]}
                onPress={() => {
                  updateProfile({ name: tempName });
                  setEditingName(false);
                  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                }}
              >
                <Ionicons name="checkmark" size={18} color="#fff" />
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
          PulseGuard v1.0.0 · "We don't just track — we help you stay ahead."
        </Text>
      </ScrollView>

      {/* API Key modal */}
      <Modal visible={showApiKey} transparent animationType="slide" presentationStyle="overFullScreen">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: colors.card, paddingBottom: insets.bottom + 20 }]}>
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>AI API Key</Text>
            <Text style={[styles.modalHint, { color: colors.mutedForeground }]}>
              Paste your OpenAI or Anthropic key. Stored locally on your device only.
            </Text>
            <TextInput
              value={tempApiKey}
              onChangeText={setTempApiKey}
              placeholder="sk-..."
              placeholderTextColor={colors.mutedForeground}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
              style={[styles.modalInput, { backgroundColor: colors.muted, borderColor: colors.border, color: colors.foreground }]}
            />
            <View style={styles.modalRow}>
              <TouchableOpacity
                style={[styles.modalBtn, { backgroundColor: colors.muted, flex: 1 }]}
                onPress={() => setShowApiKey(false)}
              >
                <Text style={[styles.modalBtnText, { color: colors.foreground }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, { backgroundColor: colors.primary, flex: 1 }]}
                onPress={() => {
                  setApiKey(tempApiKey.trim());
                  setShowApiKey(false);
                  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                }}
              >
                <Text style={[styles.modalBtnText, { color: "#fff" }]}>Save</Text>
              </TouchableOpacity>
            </View>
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
});
