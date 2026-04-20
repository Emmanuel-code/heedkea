import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import React, { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";
import { useApp } from "@/context/AppContext";

type SetupStep = "personal" | "medical" | "caregiver" | "alerts";

const STEPS: { id: SetupStep; title: string; subtitle: string; icon: string }[] = [
  { id: "personal", title: "Personal Info", subtitle: "Tell us about yourself", icon: "person" },
  { id: "medical", title: "Medical Baseline", subtitle: "Set your glucose targets", icon: "fitness" },
  { id: "caregiver", title: "Caregiver Contact", subtitle: "Who to alert in critical cases", icon: "people" },
  { id: "alerts", title: "Alert Sensitivity", subtitle: "How proactive should we be?", icon: "notifications" },
];

interface InputFieldProps {
  label: string;
  value: string;
  onChangeText: (t: string) => void;
  keyboardType?: "default" | "numeric" | "phone-pad" | "email-address";
  placeholder?: string;
}

function InputField({ label, value, onChangeText, keyboardType = "default", placeholder }: InputFieldProps) {
  const colors = useColors();
  return (
    <View style={fieldStyles.container}>
      <Text style={[fieldStyles.label, { color: colors.mutedForeground }]}>{label}</Text>
      <TextInput
        style={[
          fieldStyles.input,
          { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground },
        ]}
        value={value}
        onChangeText={onChangeText}
        keyboardType={keyboardType}
        placeholder={placeholder}
        placeholderTextColor={colors.mutedForeground}
      />
    </View>
  );
}

const fieldStyles = StyleSheet.create({
  container: { gap: 6 },
  label: { fontSize: 13, fontFamily: "Inter_500Medium" },
  input: {
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
    fontFamily: "Inter_400Regular",
  },
});

export default function SetupScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { updateProfile } = useApp();
  const [stepIndex, setStepIndex] = useState(0);
  const currentStep = STEPS[stepIndex];

  const [name, setName] = useState("");
  const [age, setAge] = useState("45");
  const [weight, setWeight] = useState("75");
  const [height, setHeight] = useState("170");
  const [glucoseBaseline, setGlucoseBaseline] = useState("120");
  const [lowThreshold, setLowThreshold] = useState("70");
  const [highThreshold, setHighThreshold] = useState("180");
  const [caregiverName, setCaregiverName] = useState("");
  const [caregiverPhone, setCaregiverPhone] = useState("");
  const [doctorName, setDoctorName] = useState("");
  const [alertSensitivity, setAlertSensitivity] = useState<"low" | "medium" | "high">("medium");

  const handleNext = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (stepIndex < STEPS.length - 1) {
      setStepIndex(stepIndex + 1);
    } else {
      handleFinish();
    }
  };

  const handleBack = () => {
    if (stepIndex > 0) {
      setStepIndex(stepIndex - 1);
    }
  };

  const handleFinish = () => {
    updateProfile({
      name: name || "User",
      age: parseInt(age) || 45,
      weight: parseInt(weight) || 75,
      height: parseInt(height) || 170,
      glucoseBaseline: parseInt(glucoseBaseline) || 120,
      lowThreshold: parseInt(lowThreshold) || 70,
      highThreshold: parseInt(highThreshold) || 180,
      caregiverName,
      caregiverPhone,
      doctorName,
      alertSensitivity,
    });
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    router.replace("/(tabs)");
  };

  const SENSITIVITY_OPTIONS: Array<{ value: "low" | "medium" | "high"; label: string; description: string; color: string }> = [
    { value: "low", label: "Relaxed", description: "Alert only for significant changes", color: colors.success },
    { value: "medium", label: "Balanced", description: "Standard alert thresholds", color: colors.warning },
    { value: "high", label: "Proactive", description: "Early warnings for small changes", color: colors.critical },
  ];

  return (
    <LinearGradient
      colors={[colors.gradientStart + "10", colors.background]}
      style={[styles.container, { paddingTop: insets.top }]}
    >
      <View style={styles.header}>
        <View style={styles.stepProgress}>
          {STEPS.map((s, i) => (
            <View
              key={s.id}
              style={[
                styles.stepDot,
                {
                  backgroundColor: i <= stepIndex ? colors.primary : colors.muted,
                  width: i === stepIndex ? 24 : 8,
                },
              ]}
            />
          ))}
        </View>
        <Text style={[styles.stepCount, { color: colors.mutedForeground }]}>
          Step {stepIndex + 1} of {STEPS.length}
        </Text>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView style={styles.content} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <View style={styles.stepHeader}>
            <View style={[styles.stepIconContainer, { backgroundColor: colors.primary + "20" }]}>
              <Ionicons name={currentStep.icon as any} size={32} color={colors.primary} />
            </View>
            <Text style={[styles.stepTitle, { color: colors.foreground }]}>{currentStep.title}</Text>
            <Text style={[styles.stepSubtitle, { color: colors.mutedForeground }]}>{currentStep.subtitle}</Text>
          </View>

          {currentStep.id === "personal" && (
            <View style={styles.formGroup}>
              <InputField label="Your Name" value={name} onChangeText={setName} placeholder="e.g. Alex Johnson" />
              <InputField label="Age" value={age} onChangeText={setAge} keyboardType="numeric" placeholder="45" />
              <InputField label="Weight (kg)" value={weight} onChangeText={setWeight} keyboardType="numeric" placeholder="75" />
              <InputField label="Height (cm)" value={height} onChangeText={setHeight} keyboardType="numeric" placeholder="170" />
            </View>
          )}

          {currentStep.id === "medical" && (
            <View style={styles.formGroup}>
              <View style={[styles.infoBox, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
                <Ionicons name="information-circle" size={18} color={colors.primary} />
                <Text style={[styles.infoText, { color: colors.foreground }]}>
                  These values help calculate your risk. You can update them anytime in Settings.
                </Text>
              </View>
              <InputField label="Glucose Baseline (mg/dL)" value={glucoseBaseline} onChangeText={setGlucoseBaseline} keyboardType="numeric" placeholder="120" />
              <InputField label="Low Alert Threshold (mg/dL)" value={lowThreshold} onChangeText={setLowThreshold} keyboardType="numeric" placeholder="70" />
              <InputField label="High Alert Threshold (mg/dL)" value={highThreshold} onChangeText={setHighThreshold} keyboardType="numeric" placeholder="180" />
              <InputField label="Doctor / Clinic Name" value={doctorName} onChangeText={setDoctorName} placeholder="Optional" />
            </View>
          )}

          {currentStep.id === "caregiver" && (
            <View style={styles.formGroup}>
              <View style={[styles.infoBox, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
                <Ionicons name="shield-checkmark" size={18} color={colors.primary} />
                <Text style={[styles.infoText, { color: colors.foreground }]}>
                  In critical situations, PulseGuard will alert your caregiver via SMS.
                </Text>
              </View>
              <InputField label="Caregiver Name" value={caregiverName} onChangeText={setCaregiverName} placeholder="e.g. Sarah Johnson" />
              <InputField label="Caregiver Phone" value={caregiverPhone} onChangeText={setCaregiverPhone} keyboardType="phone-pad" placeholder="+1 (555) 000-0000" />
              <Text style={[styles.optionalNote, { color: colors.mutedForeground }]}>
                This step is optional but recommended for critical glucose events.
              </Text>
            </View>
          )}

          {currentStep.id === "alerts" && (
            <View style={styles.formGroup}>
              {SENSITIVITY_OPTIONS.map((opt) => (
                <TouchableOpacity
                  key={opt.value}
                  style={[
                    styles.sensitivityOption,
                    {
                      backgroundColor: alertSensitivity === opt.value ? opt.color + "15" : colors.card,
                      borderColor: alertSensitivity === opt.value ? opt.color : colors.border,
                    },
                  ]}
                  onPress={() => {
                    setAlertSensitivity(opt.value);
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  }}
                >
                  <View style={[styles.sensitivityDot, { backgroundColor: opt.color }]} />
                  <View style={styles.sensitivityText}>
                    <Text style={[styles.sensitivityLabel, { color: colors.foreground }]}>{opt.label}</Text>
                    <Text style={[styles.sensitivityDesc, { color: colors.mutedForeground }]}>{opt.description}</Text>
                  </View>
                  {alertSensitivity === opt.value && (
                    <Ionicons name="checkmark-circle" size={22} color={opt.color} />
                  )}
                </TouchableOpacity>
              ))}
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
        {stepIndex > 0 && (
          <TouchableOpacity
            style={[styles.backBtn, { borderColor: colors.border, backgroundColor: colors.card }]}
            onPress={handleBack}
          >
            <Ionicons name="arrow-back" size={20} color={colors.foreground} />
          </TouchableOpacity>
        )}
        <TouchableOpacity
          style={[styles.nextBtn, { backgroundColor: colors.primary, flex: stepIndex > 0 ? 1 : undefined }]}
          onPress={handleNext}
          activeOpacity={0.85}
        >
          <Text style={styles.nextBtnText}>
            {stepIndex === STEPS.length - 1 ? "Finish Setup" : "Continue"}
          </Text>
          <Ionicons
            name={stepIndex === STEPS.length - 1 ? "checkmark" : "arrow-forward"}
            size={20}
            color="#fff"
          />
        </TouchableOpacity>
      </View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { paddingHorizontal: 24, paddingTop: 16, paddingBottom: 8, gap: 8 },
  stepProgress: { flexDirection: "row", gap: 6, alignItems: "center" },
  stepDot: { height: 8, borderRadius: 4 },
  stepCount: { fontSize: 13, fontFamily: "Inter_400Regular" },
  content: { flex: 1 },
  scrollContent: { padding: 24, gap: 28, paddingBottom: 40 },
  stepHeader: { alignItems: "center", gap: 12 },
  stepIconContainer: { width: 72, height: 72, borderRadius: 36, alignItems: "center", justifyContent: "center" },
  stepTitle: { fontSize: 26, fontFamily: "Inter_700Bold", textAlign: "center" },
  stepSubtitle: { fontSize: 14, fontFamily: "Inter_400Regular", textAlign: "center" },
  formGroup: { gap: 16 },
  infoBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
  },
  infoText: { flex: 1, fontSize: 13, fontFamily: "Inter_400Regular", lineHeight: 20 },
  optionalNote: { fontSize: 13, fontFamily: "Inter_400Regular", textAlign: "center" },
  sensitivityOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    padding: 18,
    borderRadius: 14,
    borderWidth: 1.5,
  },
  sensitivityDot: { width: 12, height: 12, borderRadius: 6 },
  sensitivityText: { flex: 1, gap: 2 },
  sensitivityLabel: { fontSize: 16, fontFamily: "Inter_600SemiBold" },
  sensitivityDesc: { fontSize: 13, fontFamily: "Inter_400Regular" },
  footer: {
    flexDirection: "row",
    gap: 12,
    paddingHorizontal: 24,
    paddingTop: 12,
  },
  backBtn: {
    width: 52,
    height: 52,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
  },
  nextBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    height: 52,
    borderRadius: 14,
    width: "100%",
  },
  nextBtnText: { color: "#fff", fontSize: 16, fontFamily: "Inter_600SemiBold" },
});
