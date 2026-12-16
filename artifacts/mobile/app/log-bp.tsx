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
import * as Haptics from "expo-haptics";
import * as Linking from "expo-linking";
import { bpAlertLevel, isExtremeBP, isPlausibleBP, localDateKey, generateId } from "@/lib/clinical";

export default function LogBPScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { profile, addBPReading, broadcastEmergency, medications, toggleMedicationTaken, emergencyNumber } = useApp();
  const [emergencyStatus, setEmergencyStatus] = useState<string | null>(null);
  const [eventKey, setEventKey] = useState<string>("");
  
  const [systolic, setSystolic] = useState("");
  const [diastolic, setDiastolic] = useState("");
  const [activeField, setActiveField] = useState<"sys" | "dia">("sys");
  const [pulse, setPulse] = useState("");
  const [notes, setNotes] = useState("");
  const [position, setPosition] = useState<"sitting" | "standing" | "lying">("sitting");
  const [submitting, setSubmitting] = useState(false);
  const [showCriticalModal, setShowCriticalModal] = useState(false);
  const [criticalType, setCriticalType] = useState<"low" | "high">("low");
  const [showSafetyCheck, setShowSafetyCheck] = useState(false);
  const [safetyAns1, setSafetyAns1] = useState<boolean | null>(null);

  const doSave = async (sys: number, dia: number, pls?: number) => {
    const key = `bp:${generateId()}`;
    setEventKey(key);
    setSubmitting(true);
    const saved = addBPReading(sys, dia, pls, notes, position, {
      eventKey: key, showDispatchResult: false,
    });
    if (!saved) {
      setSubmitting(false);
      Alert.alert("Not saved", "That reading did not look plausible, so nothing was logged.");
      return;
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    if (bpAlertLevel(sys, dia, profile) === "critical") {
      // Crisis check FIRST: 190/55 is hypertensive crisis, not "Critical
      // Low" — a low diastolic must not mask a crisis systolic (or the
      // reverse: 150/125). Only a non-crisis critical reading is "low".
      setCriticalType(sys >= 180 || dia >= 120 ? "high" : "low");
      setShowCriticalModal(true);
      const result = await broadcastEmergency(
        `Critical blood pressure detected (${sys}/${dia} mmHg)`,
        `${sys}/${dia} mmHg`,
        { eventKey: key }
      );
      setEmergencyStatus(result.message);
    } else {
      setTimeout(() => router.back(), 500);
    }
  };

  const handleSave = async () => {
    const sys = parseInt(systolic);
    const dia = parseInt(diastolic);
    const pls = pulse.trim() === "" ? undefined : parseInt(pulse);
    if (!isPlausibleBP(sys, dia, pls)) {
      Alert.alert(
        "Check the values",
        "Please enter a plausible blood pressure (systolic 30–350, diastolic 15–250, systolic higher than diastolic, pulse 20–260 if entered)."
      );
      return;
    }
    if (isExtremeBP(sys, dia)) {
      Alert.alert(
        "Extreme reading — is this right?",
        `${sys}/${dia} mmHg is outside the usual meter range. If your monitor really shows this, log it now and your caregivers will be alerted. If it was a typo, go back and correct it.`,
        [
          { text: "Correct it", style: "cancel" },
          { text: "Yes, log it", style: "destructive", onPress: () => doSave(sys, dia, pls) },
        ]
      );
      return;
    }
    doSave(sys, dia, pls);
  };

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
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>Log Blood Pressure</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.inputGrid}>
          <TouchableOpacity 
            style={styles.inputGroup} 
            onPress={() => setActiveField("sys")}
            activeOpacity={0.7}
            accessibilityLabel={`Systolic field, ${systolic || "empty"}`}
            accessibilityRole="button"
          >
            <Text style={[styles.label, { color: activeField === "sys" ? colors.primary : colors.mutedForeground }]}>SYSTOLIC</Text>
            <Text style={[styles.mainInput, { color: systolic ? colors.foreground : colors.mutedForeground, borderBottomWidth: 2, borderBottomColor: activeField === "sys" ? colors.primary : "transparent" }]}>
              {systolic || "120"}
            </Text>
          </TouchableOpacity>
          <View style={styles.separator}><Text style={[styles.separatorText, { color: colors.muted }]}>/</Text></View>
          <TouchableOpacity 
            style={styles.inputGroup} 
            onPress={() => setActiveField("dia")}
            activeOpacity={0.7}
            accessibilityLabel={`Diastolic field, ${diastolic || "empty"}`}
            accessibilityRole="button"
          >
            <Text style={[styles.label, { color: activeField === "dia" ? colors.primary : colors.mutedForeground }]}>DIASTOLIC</Text>
            <Text style={[styles.mainInput, { color: diastolic ? colors.foreground : colors.mutedForeground, borderBottomWidth: 2, borderBottomColor: activeField === "dia" ? colors.primary : "transparent" }]}>
              {diastolic || "80"}
            </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.numpadContainer}>
          {[
            ['1', '2', '3'],
            ['4', '5', '6'],
            ['7', '8', '9'],
            ['next', '0', 'del'],
          ].map((row, i) => (
            <View key={i} style={styles.numpadRow}>
              {row.map((key) => (
                <TouchableOpacity
                  key={key}
                  accessibilityLabel={key === 'del' ? 'Delete digit' : key === 'next' ? 'Next field' : `Digit ${key}`}
                  accessibilityRole="button"
                  style={[styles.numpadKey, { backgroundColor: colors.card, borderColor: colors.border }]}
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    if (key === 'del') {
                      if (activeField === "sys") {
                        if (systolic === "") setActiveField("dia");
                        else setSystolic((v) => v.slice(0, -1));
                      } else {
                        if (diastolic === "") setActiveField("sys");
                        else setDiastolic((v) => v.slice(0, -1));
                      }
                    } else if (key === 'next') {
                      setActiveField(activeField === "sys" ? "dia" : "sys");
                    } else {
                      if (activeField === "sys") {
                        if (systolic.length < 3) setSystolic((v) => v + key);
                        if (systolic.length === 2) setActiveField("dia"); // Auto-advance
                      } else {
                        if (diastolic.length < 3) setDiastolic((v) => v + key);
                      }
                    }
                  }}
                >
                  {key === 'del' ? (
                    <Ionicons name="backspace-outline" size={28} color={colors.foreground} />
                  ) : key === 'next' ? (
                    <Ionicons name="arrow-forward-outline" size={28} color={colors.foreground} />
                  ) : (
                    <Text style={[styles.numpadKeyText, { color: colors.foreground }]}>{key}</Text>
                  )}
                </TouchableOpacity>
              ))}
            </View>
          ))}
        </View>

        {/* ISSUE-012: Posture/Position Selector */}
        <View style={styles.section}>
          <Text style={[styles.label, { color: colors.mutedForeground }]}>MEASUREMENT POSTURE</Text>
          <View style={{ flexDirection: "row", gap: 8, marginTop: 6 }}>
            {(["sitting", "standing", "lying"] as const).map((pos) => {
              const active = position === pos;
              return (
                <TouchableOpacity
                  key={pos}
                  style={[
                    styles.posturePill,
                    {
                      backgroundColor: active ? colors.primary : colors.card,
                      borderColor: active ? colors.primary : colors.border,
                    },
                  ]}
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    setPosition(pos);
                  }}
                  accessibilityLabel={`Posture: ${pos}`}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: active }}
                >
                  <Text style={{ color: active ? "#fff" : colors.foreground, fontSize: 14, fontFamily: "Inter_600SemiBold", textTransform: "capitalize" }}>
                    {pos}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        <View style={styles.section}>
          <Text style={[styles.label, { color: colors.mutedForeground }]}>PULSE (BPM)</Text>
          <TextInput
            style={[styles.pulseInput, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]}
            value={pulse}
            onChangeText={setPulse}
            keyboardType="number-pad"
            placeholder="72"
            placeholderTextColor={colors.mutedForeground}
           
          />
        </View>

        <View style={styles.section}>
          <Text style={[styles.label, { color: colors.mutedForeground }]}>NOTES</Text>
          <TextInput
            style={[styles.notesInput, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]}
            value={notes}
            onChangeText={setNotes}
            placeholder="Feeling stressed? Just finished exercise?"
            placeholderTextColor={colors.mutedForeground}
            multiline
            numberOfLines={3}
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
          accessibilityLabel="Save blood pressure reading"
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
          <View style={{ backgroundColor: colors.background, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, maxHeight: "90%", gap: 20 }}>
            
            {!showSafetyCheck ? (
              <>
                <View style={{ alignItems: "center", gap: 8 }}>
                  <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: colors.critical + "15", alignItems: "center", justifyContent: "center" }}>
                    <Ionicons name="warning" size={32} color={colors.critical} />
                  </View>
                  <Text style={{ fontSize: 20, fontFamily: "Inter_700Bold", color: colors.foreground }}>
                    Critical {criticalType === "low" ? "Low" : "High"} Blood Pressure!
                  </Text>
                  <Text style={{ fontSize: 14, fontFamily: "Inter_400Regular", color: colors.mutedForeground, textAlign: "center" }}>
                    You logged {systolic}/{diastolic} mmHg. Please take immediate action. Call {emergencyNumber} if you feel unsafe.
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
                      ? "Sit or lie down immediately with your legs elevated to improve blood flow. Drink a large glass of water. If you feel dizzy, fainting, or confused, trigger SOS."
                      : `Hypertensive Crisis: Sit quietly for 5 minutes and rest. If you experience chest pain, shortness of breath, back pain, numbness, or difficulty speaking, call ${emergencyNumber} immediately.`}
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

                <View style={{ flexDirection: "row", gap: 12, marginTop: 10 }}>
                  <TouchableOpacity
                    onPress={async () => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
                      const result = await broadcastEmergency(
                        `Blood pressure level critical at ${systolic}/${diastolic} mmHg! Need immediate assistance.`,
                        `${systolic}/${diastolic} mmHg`
                      , { eventKey }
                      );
                      setEmergencyStatus(result.message);
                      Alert.alert("Emergency alert status", result.message);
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
                  {criticalType === "high" ? (
                    <View style={{ gap: 8 }}>
                      <Text style={{ fontSize: 14, fontFamily: "Inter_600SemiBold", color: colors.foreground }}>
                        1. Do you have chest pain, shortness of breath, blurred vision, or severe numbness?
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
                  ) : (
                    <View style={{ gap: 8 }}>
                      <Text style={{ fontSize: 14, fontFamily: "Inter_600SemiBold", color: colors.foreground }}>
                        1. Are you feeling extremely faint, dizzy, or unable to stand safely?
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
                    
                    const isFailed = safetyAns1 === true;

                    if (isFailed) {
                      Alert.alert(
                        "⚠️ High Risk Detected!",
                        `Your symptoms indicate high risk. We will attempt to alert your emergency contacts and tell you whether it was sent. Call ${emergencyNumber} if you feel unsafe.`,
                        [
                          {
                            text: "OK",
                            onPress: async () => {
                              const result = await broadcastEmergency(
                                `EMERGENCY: User flagged high-risk symptoms during critical ${criticalType} blood pressure check-in (${systolic}/${diastolic} mmHg).`,
                                `${systolic}/${diastolic} mmHg`,
                                { eventKey }
                              );
                              Alert.alert("Emergency alert status", result.message, [
                                { text: "OK", onPress: () => { setShowCriticalModal(false); router.back(); } },
                              ]);
                            }
                          }
                        ]
                      );
                    } else if (safetyAns1 === null) {
                      Alert.alert("Incomplete", "Please answer the safety check-in question first.");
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
  inputGrid: { flexDirection: "row", alignItems: "center", justifyContent: "center", marginTop: 20 },
  inputGroup: { alignItems: "center", flex: 1 },
  label: { fontSize: 11, fontFamily: "Inter_700Bold", letterSpacing: 1, marginBottom: 8 },
  mainInput: { fontSize: 64, fontFamily: "Inter_800ExtraBold", textAlign: "center", width: "100%" },
  separator: { paddingHorizontal: 10, paddingTop: 20 },
  separatorText: { fontSize: 48, fontFamily: "Inter_300Light" },
  contextGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  contextBtn: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 12, borderWidth: 1.5 },
  contextLabel: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  section: { gap: 12 },
  pulseInput: {
    borderRadius: 16, borderWidth: 1.5, padding: 16, fontSize: 18,
    fontFamily: "Inter_600SemiBold", textAlign: "center",
  },
  notesInput: {
    borderRadius: 16, borderWidth: 1.5, padding: 16, fontSize: 15,
    fontFamily: "Inter_400Regular", textAlignVertical: "top", minHeight: 80,
  },
  proCard: { borderRadius: 16 },
  proHeader: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 6 },
  proTitle: { color: "#fff", fontSize: 15, fontFamily: "Inter_700Bold" },
  proDesc: { color: "rgba(255,255,255,0.8)", fontSize: 13, fontFamily: "Inter_400Regular", lineHeight: 18 },
  footer: { paddingHorizontal: 20, paddingTop: 16, borderTopWidth: 1, backgroundColor: "transparent" },
  saveBtn: { padding: 16, borderRadius: 16, alignItems: "center" },
  saveBtnText: { color: "#fff", fontSize: 16, fontFamily: "Inter_700Bold" },
  posturePill: {
    flex: 1,
    height: 48,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  numpadContainer: {
    paddingHorizontal: 0,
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
    height: 60,
    borderRadius: 16,
    borderWidth: 1.5,
    justifyContent: "center",
    alignItems: "center",
  },
  numpadKeyText: {
    fontSize: 28,
    fontFamily: "Inter_600SemiBold",
  },
});
