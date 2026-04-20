import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import React, { useState } from "react";
import {
  Animated,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";
import { useApp } from "@/context/AppContext";

type BPField = "systolic" | "diastolic" | "pulse";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "CLR", "0", "DEL"];

function getBPCategory(sys: number, dia: number): { label: string; subtitle: string; color: string } {
  if (sys >= 180 || dia >= 120) return { label: "Hypertensive Crisis", subtitle: "Seek emergency care immediately", color: "#DC2626" };
  if (sys >= 160 || dia >= 100) return { label: "Stage 2 High", subtitle: "Contact your doctor today", color: "#EF4444" };
  if (sys >= 140 || dia >= 90) return { label: "Stage 1 High", subtitle: "Schedule a checkup", color: "#F97316" };
  if (sys >= 130 || dia >= 80) return { label: "Elevated", subtitle: "Lifestyle changes recommended", color: "#F59E0B" };
  if (sys < 90 || dia < 60) return { label: "Low BP", subtitle: "Sit down, stay hydrated", color: "#8B5CF6" };
  if (sys < 100 || dia < 65) return { label: "Borderline Low", subtitle: "Monitor closely", color: "#A78BFA" };
  return { label: "Normal", subtitle: "Excellent reading!", color: "#10B981" };
}

export default function LogBPScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { addBPReading, getBPAlertLevel, getConditionConfig } = useApp();
  const config = getConditionConfig();

  const [activeField, setActiveField] = useState<BPField>("systolic");
  const [systolicVal, setSystolicVal] = useState("");
  const [diastolicVal, setDiastolicVal] = useState("");
  const [pulseVal, setPulseVal] = useState("");
  const [logged, setLogged] = useState(false);
  const [shakeAnim] = useState(new Animated.Value(0));

  const sys = parseInt(systolicVal) || 0;
  const dia = parseInt(diastolicVal) || 0;
  const pulse = parseInt(pulseVal) || undefined;

  const cat = sys > 0 && dia > 0 ? getBPCategory(sys, dia) : null;
  const alertLevel = sys > 0 && dia > 0 ? getBPAlertLevel(sys, dia) : "normal";
  const accentColor = config.accentColor;

  const getSetter = (field: BPField) => {
    if (field === "systolic") return setSystolicVal;
    if (field === "diastolic") return setDiastolicVal;
    return setPulseVal;
  };

  const getVal = (field: BPField) => {
    if (field === "systolic") return systolicVal;
    if (field === "diastolic") return diastolicVal;
    return pulseVal;
  };

  const getMax = (field: BPField) => {
    if (field === "systolic") return 300;
    if (field === "diastolic") return 200;
    return 250;
  };

  const handleKey = (key: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const curr = getVal(activeField);
    const set = getSetter(activeField);
    const max = getMax(activeField);

    if (key === "DEL") { set(curr.slice(0, -1)); return; }
    if (key === "CLR") { set(""); return; }
    if (curr.length >= 3) return;
    const next = curr + key;
    if (parseInt(next) > max) return;
    set(next);

    // Auto-advance field when complete
    if (next.length === 3 || parseInt(next) > 99) {
      if (activeField === "systolic") setTimeout(() => setActiveField("diastolic"), 200);
      else if (activeField === "diastolic") setTimeout(() => setActiveField("pulse"), 200);
    }
  };

  const handleLog = () => {
    if (!sys || !dia || sys < 50 || sys > 300 || dia < 30 || dia > 200) {
      Animated.sequence([
        Animated.timing(shakeAnim, { toValue: 10, duration: 50, useNativeDriver: true }),
        Animated.timing(shakeAnim, { toValue: -10, duration: 50, useNativeDriver: true }),
        Animated.timing(shakeAnim, { toValue: 10, duration: 50, useNativeDriver: true }),
        Animated.timing(shakeAnim, { toValue: 0, duration: 50, useNativeDriver: true }),
      ]).start();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    addBPReading(sys, dia, pulse);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setLogged(true);
    setTimeout(() => router.back(), 1500);
  };

  const isReady = sys > 0 && dia > 0;
  const fieldConfig: Array<{ field: BPField; label: string; unit: string; hint: string }> = [
    { field: "systolic", label: "Systolic", unit: "mmHg", hint: "Top number" },
    { field: "diastolic", label: "Diastolic", unit: "mmHg", hint: "Bottom number" },
    { field: "pulse", label: "Pulse", unit: "bpm", hint: "Optional" },
  ];

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { paddingTop: insets.top + 12, borderBottomColor: colors.border }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={22} color={colors.foreground} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>Log Blood Pressure</Text>
        <View style={{ width: 40 }} />
      </View>

      {logged ? (
        <View style={styles.success}>
          <LinearGradient colors={[accentColor, "#6366F1"]} style={styles.successCircle}>
            <Ionicons name="checkmark" size={56} color="#fff" />
          </LinearGradient>
          <Text style={[styles.successTitle, { color: colors.foreground }]}>Logged!</Text>
          <Text style={[styles.successBP, { color: accentColor }]}>
            {sys}/{dia} <Text style={{ fontSize: 22 }}>mmHg</Text>
          </Text>
          {cat && (
            <View style={[styles.catBadge, { backgroundColor: cat.color + "20" }]}>
              <Text style={[styles.catLabel, { color: cat.color }]}>{cat.label}</Text>
              <Text style={[styles.catSub, { color: cat.color }]}>{cat.subtitle}</Text>
            </View>
          )}
          {alertLevel !== "normal" && (
            <View style={[styles.alertRow, { backgroundColor: cat?.color + "15" }]}>
              <Ionicons name="notifications" size={16} color={cat?.color} />
              <Text style={[styles.alertTxt, { color: cat?.color }]}>
                {alertLevel === "critical" ? "Critical alert — caregiver notified" : "Alert recorded"}
              </Text>
            </View>
          )}
        </View>
      ) : (
        <>
          {/* BP Display */}
          <View style={styles.displayArea}>
            <Animated.View style={[styles.bpDisplay, { transform: [{ translateX: shakeAnim }] }]}>
              {fieldConfig.map(({ field, label, unit, hint }) => (
                <TouchableOpacity
                  key={field}
                  style={[
                    styles.bpField,
                    {
                      backgroundColor:
                        activeField === field
                          ? accentColor + "12"
                          : colors.card,
                      borderColor: activeField === field ? accentColor : colors.border,
                      borderWidth: activeField === field ? 2 : 1,
                    },
                  ]}
                  onPress={() => setActiveField(field)}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.bpFieldLabel, { color: colors.mutedForeground }]}>{label}</Text>
                  <Text
                    style={[
                      styles.bpFieldVal,
                      {
                        color: activeField === field ? accentColor : getVal(field) ? colors.foreground : colors.border,
                      },
                    ]}
                  >
                    {getVal(field) || "--"}
                  </Text>
                  <Text style={[styles.bpFieldUnit, { color: colors.mutedForeground }]}>{unit}</Text>
                  <Text style={[styles.bpFieldHint, { color: colors.mutedForeground }]}>{hint}</Text>
                </TouchableOpacity>
              ))}
            </Animated.View>

            {/* Category indicator */}
            {cat && (
              <View style={[styles.catIndicator, { backgroundColor: cat.color + "18", borderColor: cat.color + "40" }]}>
                <View style={[styles.catDot, { backgroundColor: cat.color }]} />
                <View>
                  <Text style={[styles.catIndicatorLabel, { color: cat.color }]}>{cat.label}</Text>
                  <Text style={[styles.catIndicatorSub, { color: colors.mutedForeground }]}>{cat.subtitle}</Text>
                </View>
              </View>
            )}

            {/* Tips */}
            <View style={[styles.tipBox, { backgroundColor: colors.muted }]}>
              <Ionicons name="information-circle" size={16} color={colors.mutedForeground} />
              <Text style={[styles.tipText, { color: colors.mutedForeground }]}>
                Sit quietly for 5 minutes before measuring. Take readings at the same time each day.
              </Text>
            </View>
          </View>

          {/* Active field indicator */}
          <View style={styles.fieldTabs}>
            {fieldConfig.map(({ field, label }) => (
              <TouchableOpacity
                key={field}
                style={[
                  styles.fieldTab,
                  {
                    backgroundColor: activeField === field ? accentColor : colors.muted,
                    borderColor: activeField === field ? accentColor : colors.border,
                  },
                ]}
                onPress={() => setActiveField(field)}
              >
                <Text
                  style={[
                    styles.fieldTabTxt,
                    { color: activeField === field ? "#fff" : colors.mutedForeground },
                  ]}
                >
                  {label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* Keypad */}
          <View style={styles.keypad}>
            {KEYS.map((key) => (
              <TouchableOpacity
                key={key}
                style={[
                  styles.key,
                  { backgroundColor: key === "DEL" || key === "CLR" ? colors.muted : colors.card, borderColor: colors.border },
                ]}
                onPress={() => handleKey(key)}
                activeOpacity={0.7}
              >
                {key === "DEL"
                  ? <Ionicons name="backspace" size={22} color={colors.foreground} />
                  : <Text style={[styles.keyTxt, { color: colors.foreground }]}>{key}</Text>}
              </TouchableOpacity>
            ))}
          </View>

          <View style={[styles.footerBtn, { paddingBottom: insets.bottom + 16 }]}>
            <TouchableOpacity
              style={[styles.logBtn, { backgroundColor: isReady ? accentColor : colors.muted }]}
              onPress={handleLog}
              disabled={!isReady}
              activeOpacity={0.85}
            >
              <Ionicons name="heart" size={22} color={isReady ? "#fff" : colors.mutedForeground} />
              <Text style={[styles.logBtnTxt, { color: isReady ? "#fff" : colors.mutedForeground }]}>
                Log Reading
              </Text>
            </TouchableOpacity>
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: 1,
  },
  backBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  headerTitle: { fontSize: 17, fontFamily: "Inter_600SemiBold" },
  displayArea: { paddingHorizontal: 20, paddingVertical: 16, gap: 12 },
  bpDisplay: { flexDirection: "row", gap: 10 },
  bpField: {
    flex: 1, alignItems: "center", padding: 14, borderRadius: 16, gap: 4,
  },
  bpFieldLabel: { fontSize: 11, fontFamily: "Inter_500Medium", textTransform: "uppercase", letterSpacing: 0.5 },
  bpFieldVal: { fontSize: 40, fontFamily: "Inter_700Bold", lineHeight: 48 },
  bpFieldUnit: { fontSize: 11, fontFamily: "Inter_400Regular" },
  bpFieldHint: { fontSize: 10, fontFamily: "Inter_400Regular" },
  catIndicator: {
    flexDirection: "row", alignItems: "center", gap: 12, padding: 14,
    borderRadius: 12, borderWidth: 1,
  },
  catDot: { width: 10, height: 10, borderRadius: 5 },
  catIndicatorLabel: { fontSize: 15, fontFamily: "Inter_700Bold" },
  catIndicatorSub: { fontSize: 12, fontFamily: "Inter_400Regular" },
  tipBox: { flexDirection: "row", gap: 10, padding: 12, borderRadius: 10, alignItems: "flex-start" },
  tipText: { fontSize: 12, fontFamily: "Inter_400Regular", flex: 1, lineHeight: 18 },
  fieldTabs: { flexDirection: "row", paddingHorizontal: 20, gap: 8, marginBottom: 8 },
  fieldTab: { flex: 1, alignItems: "center", paddingVertical: 10, borderRadius: 10, borderWidth: 1 },
  fieldTabTxt: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  keypad: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 20, gap: 10, justifyContent: "center", flex: 1, alignContent: "center" },
  key: { width: "28%", aspectRatio: 1.6, borderRadius: 14, alignItems: "center", justifyContent: "center", borderWidth: 1 },
  keyTxt: { fontSize: 28, fontFamily: "Inter_400Regular" },
  footerBtn: { paddingHorizontal: 20, paddingTop: 8 },
  logBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, paddingVertical: 18, borderRadius: 16 },
  logBtnTxt: { fontSize: 17, fontFamily: "Inter_600SemiBold" },
  success: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16 },
  successCircle: { width: 110, height: 110, borderRadius: 55, alignItems: "center", justifyContent: "center" },
  successTitle: { fontSize: 32, fontFamily: "Inter_700Bold" },
  successBP: { fontSize: 48, fontFamily: "Inter_700Bold" },
  catBadge: { alignItems: "center", paddingHorizontal: 20, paddingVertical: 14, borderRadius: 16, gap: 4 },
  catLabel: { fontSize: 18, fontFamily: "Inter_700Bold" },
  catSub: { fontSize: 13, fontFamily: "Inter_400Regular" },
  alertRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20 },
  alertTxt: { fontSize: 14, fontFamily: "Inter_500Medium" },
});
