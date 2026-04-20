import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import React, { useState } from "react";
import {
  Alert,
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
  const { profile, updateProfile, logout, phoneNumber, condition, resetSetup, getConditionConfig } = useApp();
  const condConfig = getConditionConfig();
  const [editingName, setEditingName] = useState(false);
  const [tempName, setTempName] = useState(profile.name);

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
          label: "Doctor",
          value: profile.doctorName || "Not set",
          icon: "medical",
          iconColor: colors.accent,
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
});
