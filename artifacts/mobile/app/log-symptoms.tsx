import React, { useState } from "react";
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ScrollView,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useColors } from "@/hooks/useColors";
import { useApp } from "@/context/AppContext";
import * as Haptics from "expo-haptics";

export default function LogSymptomsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { addSymptomEntry, condition } = useApp();
  
  const [selected, setSelected] = useState<string[]>([]);
  const [severity, setSeverity] = useState<1 | 2 | 3>(1);

  const symptomList = condition === "hypertension" 
    ? ["Headache", "Neck pain", "Palpitations", "Blurred vision", "Shortness of breath", "Fatigue"]
    : condition === "hypotension"
    ? ["Dizziness", "Fainting", "Blurred vision", "Nausea", "Cold sweat", "Confusion"]
    : ["Fatigue", "Thirst", "Frequent urination", "Blurred vision", "Slow healing", "Hunger"];

  const handleSave = () => {
    if (selected.length === 0) return;
    addSymptomEntry(selected, severity);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    router.back();
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={24} color={colors.foreground} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>Log Symptoms</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={[styles.label, { color: colors.mutedForeground }]}>WHAT ARE YOU FEELING?</Text>
        <View style={styles.chipGrid}>
          {symptomList.map((s) => {
            const active = selected.includes(s);
            return (
              <TouchableOpacity
                key={s}
                style={[
                  styles.chip,
                  { 
                    backgroundColor: active ? colors.primary : colors.card,
                    borderColor: active ? colors.primary : colors.border
                  }
                ]}
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  setSelected(p => active ? p.filter(x => x !== s) : [...p, s]);
                }}
              >
                <Text style={[styles.chipText, { color: active ? "#fff" : colors.foreground }]}>{s}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={styles.section}>
          <Text style={[styles.label, { color: colors.mutedForeground }]}>SEVERITY</Text>
          <View style={styles.severityRow}>
            {[1, 2, 3].map((s) => (
              <TouchableOpacity
                key={s}
                style={[
                  styles.severityBtn,
                  { 
                    backgroundColor: severity === s ? (s === 1 ? "#10B981" : s === 2 ? "#F59E0B" : "#EF4444") : colors.card,
                    borderColor: severity === s ? "transparent" : colors.border
                  }
                ]}
                onPress={() => setSeverity(s as any)}
              >
                <Text style={[styles.severityLabel, { color: severity === s ? "#fff" : colors.foreground }]}>
                  {s === 1 ? "Mild" : s === 2 ? "Moderate" : "Severe"}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
        <TouchableOpacity
          style={[styles.saveBtn, { backgroundColor: colors.primary, opacity: selected.length === 0 ? 0.5 : 1 }]}
          onPress={handleSave}
          disabled={selected.length === 0}
        >
          <Text style={styles.saveBtnText}>Save Symptom Log</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 12 },
  backBtn: { width: 40, height: 40, justifyContent: "center" },
  headerTitle: { fontSize: 18, fontFamily: "Inter_700Bold" },
  scroll: { padding: 20, gap: 32 },
  label: { fontSize: 11, fontFamily: "Inter_700Bold", letterSpacing: 1, marginBottom: 12 },
  chipGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  chip: { paddingHorizontal: 16, paddingVertical: 12, borderRadius: 20, borderWidth: 1.5 },
  chipText: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  section: { gap: 12 },
  severityRow: { flexDirection: "row", gap: 10 },
  severityBtn: { flex: 1, padding: 16, borderRadius: 16, borderWidth: 1.5, alignItems: "center" },
  severityLabel: { fontSize: 14, fontFamily: "Inter_700Bold" },
  footer: { paddingHorizontal: 20 },
  saveBtn: { height: 56, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  saveBtnText: { color: "#fff", fontSize: 16, fontFamily: "Inter_700Bold" },
});
