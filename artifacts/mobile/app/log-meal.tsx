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
import { GradientCard } from "@/components/GradientCard";
import * as Haptics from "expo-haptics";

export default function LogMealScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { addGlucoseReading, isPro } = useApp();
  
  const [food, setFood] = useState("");
  const [carbs, setCarbs] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSave = async () => {
    if (!food.trim()) {
      Alert.alert("Error", "Please describe what you ate.");
      return;
    }

    setSubmitting(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

    // In this unified architecture, meals are attached to glucose readings or logged as notes
    // For now, we'll log it as a special reading entry with 0 glucose if no reading is provided
    const carbsNum = parseInt(carbs) || 0;
    addGlucoseReading(0, "after_meal", `Food: ${food}${carbsNum ? ` (${carbsNum}g carbs)` : ""}`);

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
        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.backBtn}
          accessibilityLabel="Go back"
          accessibilityRole="button"
        >
          <Ionicons name="arrow-back" size={24} color={colors.foreground} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>Log Meal</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.section}>
          <Text style={[styles.label, { color: colors.mutedForeground }]}>WHAT DID YOU EAT?</Text>
          <TextInput
            style={[styles.notesInput, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]}
            value={food}
            onChangeText={setFood}
            placeholder="e.g. Grilled chicken with brown rice and a side salad"
            placeholderTextColor={colors.muted}
            multiline
            numberOfLines={4}
            autoFocus
          />
        </View>

        <View style={styles.section}>
          <Text style={[styles.label, { color: colors.mutedForeground }]}>ESTIMATED CARBS (GRAMS)</Text>
          <TextInput
            style={[styles.pulseInput, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]}
            value={carbs}
            onChangeText={setCarbs}
            keyboardType="number-pad"
            placeholder="0"
            placeholderTextColor={colors.muted}
          />
        </View>

        {!isPro && (
          <TouchableOpacity
            onPress={() => router.push("/paywall" as any)}
            accessibilityLabel="Upgrade to PRO for AI Vision"
            accessibilityRole="button"
          >
            <GradientCard padding={16} style={styles.proCard}>
              <View style={styles.proHeader}>
                <Ionicons name="camera" size={20} color="#fff" />
                <Text style={styles.proTitle}>Upgrade to PRO for AI Vision</Text>
              </View>
              <Text style={styles.proDesc}>
                Take a photo of your plate and let HEEDKEA AI estimate carbs and calories automatically.
              </Text>
            </GradientCard>
          </TouchableOpacity>
        )}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
        <TouchableOpacity
          style={[styles.saveBtn, { backgroundColor: colors.primary, opacity: submitting ? 0.7 : 1 }]}
          onPress={handleSave}
          disabled={submitting}
          accessibilityLabel="Save meal log"
          accessibilityRole="button"
        >
          <Text style={styles.saveBtnText}>{submitting ? "Saving..." : "Save Meal Log"}</Text>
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
  section: { gap: 12 },
  notesInput: {
    borderRadius: 16, borderWidth: 1.5, padding: 16, fontSize: 15,
    fontFamily: "Inter_400Regular", textAlignVertical: "top", minHeight: 120,
  },
  label: { fontSize: 13, fontFamily: "Inter_600SemiBold", letterSpacing: 0.5, marginBottom: 4 },
  pulseInput: {
    borderRadius: 16, borderWidth: 1.5, padding: 16, fontSize: 18,
    fontFamily: "Inter_600SemiBold", textAlign: "center",
  },
  proCard: { borderRadius: 16 },
  proHeader: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 6 },
  proTitle: { color: "#fff", fontSize: 15, fontFamily: "Inter_700Bold" },
  proDesc: { color: "rgba(255,255,255,0.8)", fontSize: 13, fontFamily: "Inter_400Regular", lineHeight: 18 },
  footer: { paddingHorizontal: 20 },
  saveBtn: { height: 56, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  saveBtnText: { color: "#fff", fontSize: 16, fontFamily: "Inter_700Bold" },
});
