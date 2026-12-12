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
import { isCriticalGlucose, isExtremeGlucoseMgDl, isPlausibleGlucoseMgDl, localDateKey, generateId } from "@/lib/clinical";
import * as Haptics from "expo-haptics";
import * as Linking from "expo-linking";

export default function LogGlucoseScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { profile, addGlucoseReading, broadcastEmergency, medications, toggleMedicationTaken, emergencyNumber } = useApp();
  
  const [value, setValue] = useState("");
  const [mealContext, setMealContext] = useState<any>("before_meal");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [showCriticalModal, setShowCriticalModal] = useState(false);
  const [criticalType, setCriticalType] = useState<"low" | "high">("low");
  const [showSafetyCheck, setShowSafetyCheck] = useState(false);
  const [safetyAns1, setSafetyAns1] = useState<boolean | null>(null);
  const [safetyAns2, setSafetyAns2] = useState<boolean | null>(null);

  const displayUnit = profile.glucoseUnit || "mmol/L";
  const [emergencyStatus, setEmergencyStatus] = useState<string | null>(null);
  // One event key for the auto-dispatch and every modal SOS button:
  // caregivers are alerted exactly once for this reading.
  const [eventKey, setEventKey] = useState<string>("");

  const doSave = async (numVal: number, storedValue: number) => {
    const key = `glucose:${generateId()}`;
    setEventKey(key);
    setSubmitting(true);
    const saved = addGlucoseReading(storedValue, mealContext, notes, undefined, undefined, {
      eventKey: key, showDispatchResult: false,
    });
    if (!saved) {
      setSubmitting(false);
      Alert.alert("Not saved", "That reading did not look plausible, so nothing was logged.");
      return;
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    if (isCriticalGlucose(storedValue)) {
      setCriticalType(storedValue < 70 ? "low" : "high");
      setShowCriticalModal(true);
      // Same eventKey as the dispatch inside addGlucoseReading: this returns
      // that dispatch's result (deduped), it does not send a second alert.
      const result = await broadcastEmergency(
        `Critical ${storedValue < 70 ? "low" : "high"} glucose detected (${numVal} ${displayUnit})`,
        `${numVal} ${displayUnit}`,
        { eventKey: key }
      );
      setEmergencyStatus(result.message);
    } else {
      setTimeout(() => router.back(), 500);
    }
  };

  const handleSave = async () => {
    const numVal = parseFloat(value);
    const storedValue = Number.isFinite(numVal) ? convertToStore(numVal, displayUnit) : NaN;
    if (!isPlausibleGlucoseMgDl(storedValue)) {
      Alert.alert(
        "Check the value",
        displayUnit === "mmol/L"
          ? "Please enter a glucose value between 0.6 and 55.5 mmol/L. Check the unit on your meter."
          : "Please enter a glucose value between 10 and 1000 mg/dL. Check the unit on your meter."
      );
      return;
    }
    if (isExtremeGlucoseMgDl(storedValue)) {
      // Genuine HI/LO extremes are logged + alerted, after confirming the
      // meter really said that (not a typo / wrong unit).
      Alert.alert(
        storedValue > 600 ? "Meter says HI?" : "Meter says LO?",
        `That is an extreme reading (${numVal} ${displayUnit}). If your meter really shows this, log it now and your caregivers will be alerted. If it was a typo, go back and correct it.`,
        [
          { text: "Correct it", style: "cancel" },
          { text: "Yes, log it", style: "destructive", onPress: () => doSave(numVal, storedValue) },
        ]
      );
      return;
    }
    doSave(numVal, storedValue);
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
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} accessibilityLabel="Go back" accessibilityRole="button">
          <Ionicons name="arrow-back" size={24} color={colors.foreground} />
        </TouchableOpacity>
        {/* ISSUE-030: Prevent title font scaling to avoid header overflow */}
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>Log Glucose</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.inputSection}>
          <Text style={[styles.label, { color: colors.mutedForeground }]}>BLOOD GLUCOSE LEVEL</Text>
          <View style={styles.valueRow}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.valueInput, { color: value ? colors.foreground : colors.muted }]}>
                {value || "0.0"}
              </Text>
            </View>
            <Text style={[styles.unitText, { color: colors.primary }]}>{displayUnit}</Text>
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
                  accessibilityLabel={key === 'del' ? 'Delete digit' : `Digit ${key}`}
                  accessibilityRole="button"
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
                accessibilityLabel={`Meal context: ${ctx.label}`}
                accessibilityRole="radio"
                accessibilityState={{ checked: mealContext === ctx.id }}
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
            placeholderTextColor={colors.mutedForeground}
            multiline
            numberOfLines={3}
            accessibilityLabel="Glucose notes"
          />
        </View>

        <GradientCard padding={16} style={{ ...styles.proCard, backgroundColor: colors.primary }}>
          <View style={styles.proHeader}>
            <Ionicons name="shield-checkmark" size={20} color="#fff" />
            <Text style={styles.proTitle}>Critical-reading alerts are free</Text>
          </View>
          <Text style={styles.proDesc}>
            For critical readings, seek emergency care first (call {emergencyNumber}). The app will also try to alert your emergency contacts and will tell you honestly whether the alert was sent or only prepared for you to send.
          </Text>
        </GradientCard>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
        <TouchableOpacity
          style={[styles.saveBtn, { backgroundColor: colors.primary, opacity: submitting ? 0.7 : 1 }]}
          onPress={handleSave}
          disabled={submitting}
          accessibilityLabel="Save glucose reading"
          accessibilityRole="button"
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
          <ScrollView style={{ backgroundColor: colors.background, borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: "92%" }} contentContainerStyle={{ padding: 24, gap: 20 }}>
            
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
                    You logged {value} {displayUnit}. Please take immediate action. Call {emergencyNumber} if you feel unsafe.
                  </Text>
                  {emergencyStatus ? (
                    <Text style={{ fontSize: 13, fontFamily: "Inter_600SemiBold", color: colors.foreground, textAlign: "center" }}>
                      {emergencyStatus}
                    </Text>
                  ) : (
                    <Text style={{ fontSize: 13, fontFamily: "Inter_400Regular", color: colors.mutedForeground, textAlign: "center" }}>
                      Alerting your emergency contacts…
                    </Text>
                  )}
                </View>

                <View style={{ backgroundColor: colors.card, padding: 16, borderRadius: 16, borderWidth: 1, borderColor: colors.border, gap: 8 }}>
                  <Text style={{ fontSize: 15, fontFamily: "Inter_700Bold", color: colors.foreground }}>
                    💡 Emergency Recommendations:
                  </Text>
                  <Text style={{ fontSize: 13, fontFamily: "Inter_400Regular", color: colors.foreground, lineHeight: 18 }}>
                    {criticalType === "low"
                      ? "Rule of 15: Consume 15g of fast-acting sugar (e.g. about 120 ml fruit juice, half a can of regular soda, or 3-4 glucose tablets). Wait 15 minutes and test again."
                      : "Drink plenty of water, monitor ketones if possible, and take your corrective insulin dose if directed by your doctor. Avoid intense exercise."}
                  </Text>
                </View>

                {criticalType !== "low" && (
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
                        const todayDate = localDateKey();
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
                )}

                <View style={{ flexDirection: "row", gap: 12, marginTop: 10 }}>
                  <TouchableOpacity
                    onPress={async () => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
                      const result = await broadcastEmergency(
                        `Glucose level critical at ${value} ${displayUnit}! Need immediate assistance.`,
                        `${value} ${displayUnit}`,
                        { force: true, eventKey: `sos-manual:${Date.now()}` }
                      );
                      setEmergencyStatus(result.message);
                      Alert.alert("Emergency alert status", result.message);
                    }}
                    accessibilityLabel="Alert emergency contacts"
                    accessibilityRole="button"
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
                        Alert.alert("No doctor number saved", "Add your doctor's phone in Settings so this button can call them.", [{ text: "Cancel", style: "cancel" }, { text: "Open Settings", onPress: () => { setShowCriticalModal(false); router.push("/(tabs)/settings" as any); } }]);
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
                              const result = await broadcastEmergency(
                                `EMERGENCY: User flagged high-risk symptoms during critical ${criticalType} glucose check-in (${value} ${displayUnit}).`,
                                `${value} ${displayUnit}`,
                                { force: true, eventKey: `sos-safety:${Date.now()}` }
                              );
                              Alert.alert("Emergency alert status", result.message, [
                                { text: "OK", onPress: () => { setShowCriticalModal(false); router.back(); } },
                              ]);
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

          </ScrollView>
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
