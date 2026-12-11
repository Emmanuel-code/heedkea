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
  Modal,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useColors } from "@/hooks/useColors";
import { useApp } from "@/context/AppContext";
import { GradientCard } from "@/components/GradientCard";
import { convertToStore, convertToDisplay } from "@/lib/units";
import * as Haptics from "expo-haptics";
import * as Linking from "expo-linking";

export default function LogGlucoseScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { profile, addGlucoseReading, isPro, broadcastEmergency, medications, toggleMedicationTaken } = useApp();
  
  const [value, setValue] = useState("");
  const [mealContext, setMealContext] = useState<any>("before_meal");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [showCriticalModal, setShowCriticalModal] = useState(false);
  const [criticalType, setCriticalType] = useState<"low" | "high">("low");
  const [showSafetyCheck, setShowSafetyCheck] = useState(false);
  const [safetyAns1, setSafetyAns1] = useState<boolean | null>(null);
  const [safetyAns2, setSafetyAns2] = useState<boolean | null>(null);

  const displayUnit = profile.glucoseUnit || "mg/dL";

  const handleSave = async () => {
    const numVal = parseFloat(value);
    if (!numVal || isNaN(numVal)) {
      Alert.alert("Invalid Value", "Please enter a valid glucose number.");
      return;
    }

    setSubmitting(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

    // Convert display value back to mg/dL for standardized storage
    const storedValue = convertToStore(numVal, displayUnit);

    addGlucoseReading(storedValue, mealContext, notes);

    // Emergency automation for PRO users
    if (isPro) {
      if (storedValue < profile.lowThreshold - 20) {
        await broadcastEmergency(
          `Critical Low Glucose detected (${numVal} ${displayUnit})`,
          `${numVal} ${displayUnit}`
        );
      } else if (storedValue > profile.highThreshold + 100) {
        await broadcastEmergency(
          `Critical High Glucose detected (${numVal} ${displayUnit})`,
          `${numVal} ${displayUnit}`
        );
      }
    }

    if (storedValue < 70) {
      setCriticalType("low");
      setShowCriticalModal(true);
    } else if (storedValue > 250) {
      setCriticalType("high");
      setShowCriticalModal(true);
    } else {
      setTimeout(() => {
        router.back();
      }, 500);
    }
  };

  const contexts = [
    { id: "fasting", label: "Fasting", icon: "sunny" },
    { id: "before_meal", label: "Before Meal", icon: "restaurant-outline" },
    { id: "after_meal", label: "After Meal", icon: "restaurant" },
    { id: "bedtime", label: "Bedtime", icon: "moon" },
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
        {/* ISSUE-030: Prevent title font scaling to avoid header overflow */}
        <Text style={[styles.headerTitle, { color: colors.foreground }]} allowFontScaling={false}>Log Glucose</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.inputSection}>
          <Text style={[styles.label, { color: colors.mutedForeground }]} allowFontScaling={false}>BLOOD GLUCOSE LEVEL</Text>
          <View style={styles.valueRow}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.valueInput, { color: value ? colors.foreground : colors.muted }]} allowFontScaling={false}>
                {value || "0.0"}
              </Text>
            </View>
            <Text style={[styles.unitText, { color: colors.primary }]} allowFontScaling={false}>{displayUnit}</Text>
          </View>
        </View>

        <View style={styles.numpadContainer}>
          {[
            ['1', '2', '3'],
            ['4', '5', '6'],
            ['7', '8', '9'],
            ['.', '0', 'del'],
          ].map((row, i) => (
            <View key={i} style={styles.numpadRow}>
              {row.map((key) => (
                <TouchableOpacity
                  key={key}
                  style={[styles.numpadKey, { backgroundColor: colors.card, borderColor: colors.border }]}
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    if (key === 'del') {
                      setValue((v) => v.slice(0, -1));
                    } else if (key === '.') {
                      if (!value.includes('.')) setValue((v) => v + '.');
                    } else {
                      if (value.length < 5) setValue((v) => v + key);
                    }
                  }}
                >
                  {key === 'del' ? (
                    <Ionicons name="backspace-outline" size={28} color={colors.foreground} />
                  ) : (
                    <Text style={[styles.numpadKeyText, { color: colors.foreground }]}>{key}</Text>
                  )}
                </TouchableOpacity>
              ))}
            </View>
          ))}
        </View>

        <View style={styles.section}>
          <Text style={[styles.label, { color: colors.mutedForeground }]}>MEAL CONTEXT</Text>
          <View style={styles.contextGrid}>
            {contexts.map((ctx) => (
              <TouchableOpacity
                key={ctx.id}
                style={[
                  styles.contextBtn,
                  { 
                    backgroundColor: mealContext === ctx.id ? colors.primary : colors.card,
                    borderColor: mealContext === ctx.id ? colors.primary : colors.border
                  }
                ]}
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  setMealContext(ctx.id);
                }}
              >
                <Ionicons 
                  name={ctx.icon as any} 
                  size={20} 
                  color={mealContext === ctx.id ? "#fff" : colors.mutedForeground} 
                />
                <Text style={[styles.contextLabel, { color: mealContext === ctx.id ? "#fff" : colors.foreground }]}>
                  {ctx.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <View style={styles.section}>
          <Text style={[styles.label, { color: colors.mutedForeground }]}>NOTES (OPTIONAL)</Text>
          <TextInput
            style={[styles.notesInput, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]}
            value={notes}
            onChangeText={setNotes}
            placeholder="How are you feeling? Did you eat something specific?"
            placeholderTextColor={colors.muted}
            multiline
            numberOfLines={3}
          />
        </View>

        {isPro && (
          <GradientCard padding={16} style={styles.proCard}>
            <View style={styles.proHeader}>
              <Ionicons name="shield-checkmark" size={20} color="#fff" />
              <Text style={styles.proTitle}>PRO Safety Enabled</Text>
            </View>
            <Text style={styles.proDesc}>
              For critical readings, seek emergency care first. You can then alert your emergency contacts via WhatsApp/SMS from the app.
            </Text>
          </GradientCard>
        )}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
        <TouchableOpacity
          style={[styles.saveBtn, { backgroundColor: colors.primary, opacity: submitting ? 0.7 : 1 }]}
          onPress={handleSave}
          disabled={submitting}
        >
          <Text style={styles.saveBtnText}>{submitting ? "Saving..." : "Save Reading"}</Text>
        </TouchableOpacity>
      </View>

      <Modal
        visible={showCriticalModal}
        animationType="slide"
        transparent={true}
        onRequestClose={() => {
          setShowCriticalModal(false);
          router.back();
        }}
      >
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" }}>
          <View style={{ backgroundColor: colors.background, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, maxHeight: "90%", gap: 20 }}>
            
            {!showSafetyCheck ? (
              <>
                <View style={{ alignItems: "center", gap: 8 }}>
                  <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: colors.critical + "15", alignItems: "center", justifyContent: "center" }}>
                    <Ionicons name="warning" size={32} color={colors.critical} />
                  </View>
                  <Text style={{ fontSize: 20, fontFamily: "Inter_700Bold", color: colors.foreground }}>
                    Critical {criticalType === "low" ? "Low" : "High"} Blood Sugar!
                  </Text>
                  <Text style={{ fontSize: 14, fontFamily: "Inter_400Regular", color: colors.mutedForeground, textAlign: "center" }}>
                    You logged {value} {displayUnit}. Please take immediate action.
                  </Text>
                </View>

                <View style={{ backgroundColor: colors.card, padding: 16, borderRadius: 16, borderWidth: 1, borderColor: colors.border, gap: 8 }}>
                  <Text style={{ fontSize: 15, fontFamily: "Inter_700Bold", color: colors.foreground }}>
                    💡 Emergency Recommendations:
                  </Text>
                  <Text style={{ fontSize: 13, fontFamily: "Inter_400Regular", color: colors.foreground, lineHeight: 18 }}>
                    {criticalType === "low"
                      ? "Rule of 15: Consume 15g of fast-acting sugar (e.g. 4oz fruit juice, half can of regular soda, or 3-4 glucose tablets). Wait 15 minutes and test again."
                      : "Drink plenty of water, monitor ketones if possible, and take your corrective insulin dose if directed by your doctor. Avoid intense exercise."}
                  </Text>
                </View>

                <View style={{ gap: 10 }}>
                  <Text style={{ fontSize: 14, fontFamily: "Inter_700Bold", color: colors.mutedForeground }}>
                    MEDICATION CHECKLIST
                  </Text>
                  {medications.length === 0 ? (
                    <Text style={{ fontSize: 13, fontFamily: "Inter_400Regular", color: colors.muted }}>
                      No medications configured.
                    </Text>
                  ) : (
                    <ScrollView style={{ maxHeight: 150 }} contentContainerStyle={{ gap: 8 }}>
                      {medications.map((med) => {
                        const todayDate = new Date().toISOString().split("T")[0];
                        const takenArray = med.taken[todayDate] ?? [];
                        const isTaken = takenArray[0] === true;
                        return (
                          <TouchableOpacity
                            key={med.id}
                            onPress={() => {
                              toggleMedicationTaken(med.id, todayDate, 0);
                              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                            }}
                            style={{ flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderRadius: 12, backgroundColor: isTaken ? colors.success + "15" : colors.muted, borderWidth: 1, borderColor: isTaken ? colors.success : colors.border }}
                          >
                            <Ionicons name={isTaken ? "checkmark-circle" : "ellipse-outline"} size={20} color={isTaken ? colors.success : colors.mutedForeground} />
                            <View style={{ flex: 1 }}>
                              <Text style={{ fontSize: 14, fontFamily: "Inter_600SemiBold", color: colors.foreground }}>{med.name}</Text>
                              <Text style={{ fontSize: 12, fontFamily: "Inter_400Regular", color: colors.mutedForeground }}>{med.dosage} - {med.frequency}</Text>
                            </View>
                          </TouchableOpacity>
                        );
                      })}
                    </ScrollView>
                  )}
                </View>

                <View style={{ flexDirection: "row", gap: 12, marginTop: 10 }}>
                  <TouchableOpacity
                    onPress={async () => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
                      await broadcastEmergency(
                        `Glucose level critical at ${value} ${displayUnit}! Need immediate assistance.`,
                        `${value} ${displayUnit}`
                      );
                      Alert.alert("SOS Triggered", "Emergency alert message dispatched to your emergency contacts.");
                    }}
                    style={{ flex: 1, height: 48, borderRadius: 12, backgroundColor: colors.critical, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 6 }}
                  >
                    <Ionicons name="alert-circle" size={18} color="#fff" />
                    <Text style={{ color: "#fff", fontSize: 14, fontFamily: "Inter_700Bold" }}>Trigger SOS</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                      if (profile.doctorPhone) {
                        Linking.openURL(`tel:${profile.doctorPhone}`);
                      } else {
                        Alert.alert("Error", "No doctor phone number set. Please configure in settings.");
                      }
                    }}
                    style={{ flex: 1, height: 48, borderRadius: 12, borderWidth: 1.5, borderColor: colors.primary, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 6 }}
                  >
                    <Ionicons name="call" size={18} color={colors.primary} />
                    <Text style={{ color: colors.primary, fontSize: 14, fontFamily: "Inter_700Bold" }}>Call Doctor</Text>
                  </TouchableOpacity>
                </View>

                <TouchableOpacity
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                    setShowSafetyCheck(true);
                  }}
                  style={{ height: 48, borderRadius: 12, backgroundColor: colors.muted, alignItems: "center", justifyContent: "center", marginTop: 5 }}
                >
                  <Text style={{ fontSize: 14, fontFamily: "Inter_600SemiBold", color: colors.foreground }}>I'm Okay, Dismiss</Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                <View style={{ alignItems: "center", gap: 8 }}>
                  <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: colors.primary + "15", alignItems: "center", justifyContent: "center" }}>
                    <Ionicons name="shield-checkmark" size={32} color={colors.primary} />
                  </View>
                  <Text style={{ fontSize: 20, fontFamily: "Inter_700Bold", color: colors.foreground }}>
                    Safety Check-In
                  </Text>
                  <Text style={{ fontSize: 14, fontFamily: "Inter_400Regular", color: colors.mutedForeground, textAlign: "center" }}>
                    Please answer the following questions honestly to ensure you are safe to dismiss.
                  </Text>
                </View>

                <View style={{ gap: 16, marginVertical: 10 }}>
                  {criticalType === "low" ? (
                    <>
                      <View style={{ gap: 8 }}>
                        <Text style={{ fontSize: 14, fontFamily: "Inter_600SemiBold", color: colors.foreground }}>
                          1. Are you feeling confused, slurred speech, or extreme shakiness?
                        </Text>
                        <View style={{ flexDirection: "row", gap: 10 }}>
                          <TouchableOpacity
                            onPress={() => setSafetyAns1(true)}
                            style={{ flex: 1, padding: 12, borderRadius: 10, borderWidth: 1.5, borderColor: safetyAns1 === true ? colors.critical : colors.border, backgroundColor: safetyAns1 === true ? colors.critical + "10" : "transparent", alignItems: "center" }}
                          >
                            <Text style={{ color: safetyAns1 === true ? colors.critical : colors.foreground, fontWeight: "bold" }}>Yes</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            onPress={() => setSafetyAns1(false)}
                            style={{ flex: 1, padding: 12, borderRadius: 10, borderWidth: 1.5, borderColor: safetyAns1 === false ? colors.success : colors.border, backgroundColor: safetyAns1 === false ? colors.success + "10" : "transparent", alignItems: "center" }}
                          >
                            <Text style={{ color: safetyAns1 === false ? colors.success : colors.foreground, fontWeight: "bold" }}>No</Text>
                          </TouchableOpacity>
                        </View>
                      </View>

                      <View style={{ gap: 8 }}>
                        <Text style={{ fontSize: 14, fontFamily: "Inter_600SemiBold", color: colors.foreground }}>
                          2. Can you safely swallow fast-acting sugars (juice, candy)?
                        </Text>
                        <View style={{ flexDirection: "row", gap: 10 }}>
                          <TouchableOpacity
                            onPress={() => setSafetyAns2(true)}
                            style={{ flex: 1, padding: 12, borderRadius: 10, borderWidth: 1.5, borderColor: safetyAns2 === true ? colors.success : colors.border, backgroundColor: safetyAns2 === true ? colors.success + "10" : "transparent", alignItems: "center" }}
                          >
                            <Text style={{ color: safetyAns2 === true ? colors.success : colors.foreground, fontWeight: "bold" }}>Yes</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            onPress={() => setSafetyAns2(false)}
                            style={{ flex: 1, padding: 12, borderRadius: 10, borderWidth: 1.5, borderColor: safetyAns2 === false ? colors.critical : colors.border, backgroundColor: safetyAns2 === false ? colors.critical + "10" : "transparent", alignItems: "center" }}
                          >
                            <Text style={{ color: safetyAns2 === false ? colors.critical : colors.foreground, fontWeight: "bold" }}>No</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    </>
                  ) : (
                    <View style={{ gap: 8 }}>
                      <Text style={{ fontSize: 14, fontFamily: "Inter_600SemiBold", color: colors.foreground }}>
                        1. Are you experiencing nausea, deep rapid breathing, or extreme drowsiness?
                      </Text>
                      <View style={{ flexDirection: "row", gap: 10 }}>
                        <TouchableOpacity
                          onPress={() => setSafetyAns1(true)}
                          style={{ flex: 1, padding: 12, borderRadius: 10, borderWidth: 1.5, borderColor: safetyAns1 === true ? colors.critical : colors.border, backgroundColor: safetyAns1 === true ? colors.critical + "10" : "transparent", alignItems: "center" }}
                        >
                          <Text style={{ color: safetyAns1 === true ? colors.critical : colors.foreground, fontWeight: "bold" }}>Yes</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => setSafetyAns1(false)}
                          style={{ flex: 1, padding: 12, borderRadius: 10, borderWidth: 1.5, borderColor: safetyAns1 === false ? colors.success : colors.border, backgroundColor: safetyAns1 === false ? colors.success + "10" : "transparent", alignItems: "center" }}
                        >
                          <Text style={{ color: safetyAns1 === false ? colors.success : colors.foreground, fontWeight: "bold" }}>No</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  )}
                </View>

                <TouchableOpacity
                  onPress={async () => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
                    
                    const isLowFailed = criticalType === "low" && (safetyAns1 === true || safetyAns2 === false);
                    const isHighFailed = criticalType === "high" && safetyAns1 === true;

                    if (isLowFailed || isHighFailed) {
                      Alert.alert(
                        "⚠️ High Risk Detected!",
                        "Your symptoms indicate high risk. We are triggering the SOS emergency alert automatically.",
                        [
                          {
                            text: "OK",
                            onPress: async () => {
                              await broadcastEmergency(
                                `EMERGENCY: User flagged high-risk symptoms during critical ${criticalType} glucose check-in (${value} ${displayUnit}).`,
                                `${value} ${displayUnit}`
                              );
                              setShowCriticalModal(false);
                              router.back();
                            }
                          }
                        ]
                      );
                    } else if (safetyAns1 === null || (criticalType === "low" && safetyAns2 === null)) {
                      Alert.alert("Incomplete", "Please answer all safety check-in questions first.");
                    } else {
                      // Safe to dismiss
                      setShowCriticalModal(false);
                      router.back();
                    }
                  }}
                  style={{ height: 50, borderRadius: 12, backgroundColor: colors.primary, alignItems: "center", justifyContent: "center" }}
                >
                  <Text style={{ color: "#fff", fontSize: 15, fontFamily: "Inter_700Bold" }}>Verify & Submit</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => {
                    setShowSafetyCheck(false);
                    setSafetyAns1(null);
                    setSafetyAns2(null);
                  }}
                  style={{ height: 48, borderRadius: 12, backgroundColor: colors.muted, alignItems: "center", justifyContent: "center" }}
                >
                  <Text style={{ fontSize: 14, fontFamily: "Inter_600SemiBold", color: colors.foreground }}>Go Back</Text>
                </TouchableOpacity>
              </>
            )}

          </View>
        </View>
      </Modal>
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
  contextGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  contextBtn: {
    flex: 1, minWidth: "45%", flexDirection: "row", alignItems: "center", gap: 10,
    padding: 16, borderRadius: 16, borderWidth: 1.5,
  },
  contextLabel: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  notesInput: {
    borderRadius: 16, borderWidth: 1.5, padding: 16, fontSize: 15,
    fontFamily: "Inter_400Regular", textAlignVertical: "top", minHeight: 100,
  },
  proCard: { borderRadius: 16 },
  proHeader: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 6 },
  proTitle: { color: "#fff", fontSize: 15, fontFamily: "Inter_700Bold" },
  proDesc: {
    color: "rgba(255,255,255,0.85)",
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    lineHeight: 20,
  },
  numpadContainer: {
    paddingHorizontal: 20,
    paddingVertical: 16,
    gap: 12,
  },
  numpadRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
  },
  numpadKey: {
    flex: 1,
    height: 64,
    borderRadius: 16,
    borderWidth: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  numpadKeyText: {
    fontSize: 28,
    fontFamily: "Inter_500Medium",
  },
  footer: { paddingHorizontal: 20 },
  saveBtn: { height: 56, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  saveBtnText: { color: "#fff", fontSize: 16, fontFamily: "Inter_700Bold" },
});
