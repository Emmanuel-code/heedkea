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
import { useApp } from "@/context/AppContext";
import * as Haptics from "expo-haptics";

export default function LogInsulinScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { addGlucoseReading } = useApp();
  
  const [dose, setDose] = useState("");
  const [type, setType] = useState<"rapid" | "basal" | "mixed">("rapid");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSave = async () => {
    const doseNum = parseFloat(dose);
    if (!doseNum || isNaN(doseNum)) {
      Alert.alert("Error", "Please enter a valid insulin dose.");
      return;
    }

    setSubmitting(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

    // In this unified architecture, insulin is logged as a special entry
    addGlucoseReading(0, undefined, `Insulin: ${doseNum} units (${type})${notes ? ` - ${notes}` : ""}`);

    setTimeout(() => {
      router.back();
    }, 500);
  };

  const types = [
    { id: "rapid", label: "Rapid Acting", icon: "flash" },
    { id: "basal", label: "Long Acting (Basal)", icon: "time" },
    { id: "mixed", label: "Mixed / Other", icon: "layers" },
  ];

  return (
    <KeyboardAvoidingView 
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      style={[styles.container, { backgroundColor: colors.background }]}
    >
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={24} color={colors.foreground} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>Log Insulin</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.inputSection}>
          <Text style={[styles.label, { color: colors.mutedForeground }]}>UNITS OF INSULIN</Text>
          <View style={styles.valueRow}>
            <TextInput
              style={[styles.valueInput, { color: colors.foreground }]}
              value={dose}
              onChangeText={setDose}
              keyboardType="decimal-pad"
              placeholder="0.0"
              placeholderTextColor={colors.muted}
              autoFocus
            />
            <Text style={[styles.unitText, { color: colors.primary }]}>Units</Text>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={[styles.label, { color: colors.mutedForeground }]}>INSULIN TYPE</Text>
          <View style={styles.typeList}>
            {types.map((t) => (
              <TouchableOpacity
                key={t.id}
                style={[
                  styles.typeBtn,
                  { 
                    backgroundColor: type === t.id ? colors.primary + "15" : colors.card,
                    borderColor: type === t.id ? colors.primary : colors.border
                  }
                ]}
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  setType(t.id as any);
                }}
              >
                <View style={[styles.typeIcon, { backgroundColor: type === t.id ? colors.primary : colors.muted }]}>
                  <Ionicons name={t.icon as any} size={20} color="#fff" />
                </View>
                <Text style={[styles.typeLabel, { color: colors.foreground }]}>{t.label}</Text>
                {type === t.id && (
                  <Ionicons name="checkmark-circle" size={20} color={colors.primary} />
                )}
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <View style={styles.section}>
          <Text style={[styles.label, { color: colors.mutedForeground }]}>ADDITIONAL NOTES</Text>
          <TextInput
            style={[styles.notesInput, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]}
            value={notes}
            onChangeText={setNotes}
            placeholder="e.g. Injection site: abdomen"
            placeholderTextColor={colors.muted}
          />
        </View>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
        <TouchableOpacity
          style={[styles.saveBtn, { backgroundColor: colors.primary, opacity: submitting ? 0.7 : 1 }]}
          onPress={handleSave}
          disabled={submitting}
        >
          <Text style={styles.saveBtnText}>{submitting ? "Saving..." : "Log Insulin Dose"}</Text>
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
  backBtn: { width: 40, height: 40, justifyContent: "center" },
  headerTitle: { fontSize: 18, fontFamily: "Inter_700Bold" },
  scroll: { padding: 20, gap: 32 },
  inputSection: { alignItems: "center", marginTop: 20 },
  label: { fontSize: 11, fontFamily: "Inter_700Bold", letterSpacing: 1, marginBottom: 12 },
  valueRow: { flexDirection: "row", alignItems: "baseline", gap: 10 },
  valueInput: { fontSize: 72, fontFamily: "Inter_800ExtraBold", textAlign: "center" },
  unitText: { fontSize: 24, fontFamily: "Inter_700Bold" },
  section: { gap: 12 },
  typeList: { gap: 10 },
  typeBtn: {
    flexDirection: "row", alignItems: "center", gap: 12,
    padding: 16, borderRadius: 16, borderWidth: 1.5,
  },
  typeIcon: { width: 36, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  typeLabel: { flex: 1, fontSize: 15, fontFamily: "Inter_600SemiBold" },
  notesInput: {
    borderRadius: 16, borderWidth: 1.5, padding: 16, fontSize: 15,
    fontFamily: "Inter_400Regular",
  },
  footer: { paddingHorizontal: 20 },
  saveBtn: { height: 56, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  saveBtnText: { color: "#fff", fontSize: 16, fontFamily: "Inter_700Bold" },
});
