import React, { useState } from "react";
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  TextInput,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Alert,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useColors } from "@/hooks/useColors";
import * as Haptics from "expo-haptics";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useApp } from "@/context/AppContext";
import { isPlausibleA1C } from "@/lib/clinical";

export default function LogA1CScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { addHealthEvent, healthEvents } = useApp();
  const pastA1c = healthEvents.filter((e) => e.kind === "a1c");
  
  const [value, setValue] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSave = async () => {
    if (submitting) return;
    // Strict parse: parseFloat("5.7abc") would silently log 5.7.
    const trimmed = value.trim();
    if (!/^\d+(\.\d+)?$/.test(trimmed)) {
      Alert.alert("Invalid Value", "Please enter the A1C as a plain number, e.g. 5.7 — no letters or symbols.");
      return;
    }
    const numVal = Number(trimmed);
    if (!isPlausibleA1C(numVal)) {
      Alert.alert("Invalid Value", "Please enter a valid A1C percentage between 3 and 20 (e.g. 5.7).");
      return;
    }
    setSubmitting(true);
    try {
      const a1cData = { value: numVal, timestamp: Date.now() };
      await AsyncStorage.setItem("latestA1C", JSON.stringify(a1cData));
      // Dated history record in the synced store — previous values are
      // kept, and it appears in History + CSV + backup. A rejected event
      // is a failure, never a success.
      const saved = addHealthEvent({ kind: "a1c", a1cValue: numVal });
      if (!saved) {
        await AsyncStorage.removeItem("latestA1C").catch(() => {});
        throw new Error("a1c-event-rejected");
      }
    } catch {
      // Failure must never look like success.
      setSubmitting(false);
      Alert.alert("Not saved", "Your A1C could not be saved on this device. Please try again.");
      return;
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

    setTimeout(() => {
      router.back();
    }, 500);
  };

  return (
    <KeyboardAvoidingView 
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      style={[styles.container, { backgroundColor: colors.background }]}
    >
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} accessible={true} accessibilityRole="button" accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={24} color={colors.foreground} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>Log A1C</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.inputSection}>
          <Text style={[styles.label, { color: colors.mutedForeground }]}>A1C PERCENTAGE</Text>
          <View style={styles.valueRow}>
            <TextInput
              style={[styles.valueInput, { color: colors.foreground }]}
              value={value}
              onChangeText={setValue}
              keyboardType="decimal-pad"
              placeholder="0.0"
              placeholderTextColor={colors.mutedForeground}
              accessibilityLabel="A1C percentage"
              autoFocus
            />
            <Text style={[styles.unitText, { color: colors.primary }]}>%</Text>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={[styles.infoText, { color: colors.mutedForeground }]}>
            Hemoglobin A1c (HbA1c) is a blood test that shows your average blood sugar levels over the past 2 to 3 months. Normal range is usually below 5.7%.
          </Text>
          {pastA1c.length > 0 && (
            <View style={{ gap: 6, marginTop: 8 }}>
              <Text style={[styles.label, { color: colors.mutedForeground }]}>PAST A1C RESULTS</Text>
              {pastA1c.slice(0, 10).map((e) => (
                <Text key={e.id} style={{ fontSize: 15, fontFamily: "Inter_500Medium", color: colors.foreground, textAlign: "center" }}>
                  {e.a1cValue}% · {new Date(e.timestamp).toLocaleDateString()}
                </Text>
              ))}
            </View>
          )}
        </View>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
        <TouchableOpacity
          style={[styles.saveBtn, { backgroundColor: colors.primary, opacity: submitting ? 0.7 : 1 }]}
          onPress={handleSave}
          disabled={submitting}
          accessible={true}
          accessibilityRole="button"
          accessibilityLabel="Save A1C Reading"
        >
          <Text style={styles.saveBtnText}>{submitting ? "Saving..." : "Save A1C"}</Text>
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: 16, paddingBottom: 12,
  },
  backBtn: { width: 48, height: 48, justifyContent: "center" },
  headerTitle: { fontSize: 18, fontFamily: "Inter_700Bold" },
  scroll: { padding: 20, gap: 32 },
  inputSection: { alignItems: "center", marginTop: 20 },
  label: { fontSize: 11, fontFamily: "Inter_700Bold", letterSpacing: 1, marginBottom: 12 },
  valueRow: { flexDirection: "row", alignItems: "baseline", gap: 10 },
  valueInput: { fontSize: 72, fontFamily: "Inter_800ExtraBold", textAlign: "center" },
  unitText: { fontSize: 24, fontFamily: "Inter_700Bold" },
  section: { gap: 12 },
  infoText: { fontSize: 14, fontFamily: "Inter_400Regular", lineHeight: 22, textAlign: "center" },
  footer: { paddingHorizontal: 20 },
  saveBtn: { height: 56, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  saveBtnText: { color: "#fff", fontSize: 16, fontFamily: "Inter_700Bold" },
});
