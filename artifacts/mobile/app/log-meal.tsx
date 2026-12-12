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
import { VisualFoodModal } from "@/components/VisualFoodModal";
import * as Haptics from "expo-haptics";
import { isPlausibleCarbs } from "@/lib/clinical";

export default function LogMealScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { addHealthEvent, isPro } = useApp();
  
  const [food, setFood] = useState("");
  const [carbs, setCarbs] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [showScan, setShowScan] = useState(false);

  const handleSave = async () => {
    if (!food.trim()) {
      Alert.alert("Error", "Please describe what you ate.");
      return;
    }

    const carbsNum = carbs.trim() === "" ? undefined : parseFloat(carbs);
    if (carbsNum !== undefined && !isPlausibleCarbs(carbsNum)) {
      Alert.alert("Check the carbs", "Please enter estimated carbs between 0 and 500 grams, or leave it blank.");
      return;
    }
    setSubmitting(true);
    // A meal is its own event — never a 0 mg/dL glucose reading.
    const saved = addHealthEvent({
      kind: "meal",
      food: food.trim(),
      carbsGrams: carbsNum,
      notes: `Food: ${food.trim()}${carbsNum ? ` (${carbsNum}g carbs)` : ""}`,
    });
    if (!saved) {
      setSubmitting(false);
      Alert.alert("Not saved", "That meal entry did not look valid, so nothing was logged.");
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
        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.backBtn}
          accessibilityLabel="Go back"
          accessibilityRole="button"
        >
          <Ionicons name="arrow-back" size={24} color={colors.foreground} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>Log Meal</Text>
        <View style={{ width: 48 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.section}>
          <Text style={[styles.label, { color: colors.mutedForeground }]}>WHAT DID YOU EAT?</Text>
          <TextInput
            style={[styles.notesInput, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]}
            value={food}
            onChangeText={setFood}
            placeholder="e.g. Grilled chicken with brown rice and a side salad"
            placeholderTextColor={colors.mutedForeground}
            accessibilityLabel="What you ate"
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
            placeholderTextColor={colors.mutedForeground}
            accessibilityLabel="Estimated carbs in grams"
          />
        </View>

{isPro ? (
          <TouchableOpacity
            onPress={() => setShowScan(true)}
            accessibilityLabel="Scan your meal with AI Vision"
            accessibilityRole="button"
          >
            <GradientCard padding={16} style={{ ...styles.proCard, backgroundColor: colors.primary }}>
              <View style={styles.proHeader}>
                <Ionicons name="camera" size={20} color={colors.primaryForeground} />
                <Text style={[styles.proTitle, { color: colors.primaryForeground }]}>Scan Meal with AI Vision · PRO</Text>
              </View>
              <Text style={[styles.proDesc, { color: colors.primaryForeground }]}>
                Take a photo of your plate and let HEEDKEA AI estimate carbs and calories. Check the estimate before saving.
              </Text>
            </GradientCard>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            onPress={() => router.push("/paywall" as any)}
            accessibilityLabel="AI Vision meal scan is a HEEDKEA PRO feature. View PRO plans"
            accessibilityRole="button"
          >
            <GradientCard padding={16} style={{ ...styles.proCard, backgroundColor: colors.primary }}>
              <View style={styles.proHeader}>
                <Ionicons name="camera" size={20} color={colors.primaryForeground} />
                <Text style={[styles.proTitle, { color: colors.primaryForeground }]}>AI Vision Meal Scan · PRO</Text>
              </View>
              <Text style={[styles.proDesc, { color: colors.primaryForeground }]}>
                Photograph your plate for an AI estimate of carbs and calories with HEEDKEA PRO. Logging meals by hand and scanning a glucometer/BP screen stay free.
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
          <Text style={[styles.saveBtnText, { color: colors.primaryForeground }]}>{submitting ? "Saving..." : "Save Meal Log"}</Text>
        </TouchableOpacity>
      </View>
      <VisualFoodModal visible={showScan} onClose={() => setShowScan(false)} />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: 16, paddingBottom: 12,
  },
  backBtn: { width: 48, height: 48, justifyContent: "center", alignItems: "center" },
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
  proTitle: { fontSize: 15, fontFamily: "Inter_700Bold" },
  proDesc: { fontSize: 13, fontFamily: "Inter_400Regular", lineHeight: 18 },
  footer: { paddingHorizontal: 20 },
  saveBtn: { height: 56, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  saveBtnText: { fontSize: 16, fontFamily: "Inter_700Bold" },
});
