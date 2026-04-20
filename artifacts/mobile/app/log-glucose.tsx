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
import { useApp, GlucoseReading } from "@/context/AppContext";

const MEAL_CONTEXTS: Array<{ value: GlucoseReading["mealContext"]; label: string; icon: string }> = [
  { value: "fasting", label: "Fasting", icon: "moon" },
  { value: "before_meal", label: "Before Meal", icon: "time" },
  { value: "after_meal", label: "After Meal", icon: "restaurant" },
  { value: "bedtime", label: "Bedtime", icon: "bed" },
];

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "CLR", "0", "DEL"];

export default function LogGlucoseScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { addGlucoseReading, profile, getGlucoseAlertLevel, getConditionConfig } = useApp();
  const config = getConditionConfig();

  const [display, setDisplay] = useState("");
  const [mealCtx, setMealCtx] = useState<GlucoseReading["mealContext"]>("before_meal");
  const [logged, setLogged] = useState(false);
  const [shakeAnim] = useState(new Animated.Value(0));

  const numVal = parseInt(display) || 0;
  const alertLevel = numVal > 0 ? getGlucoseAlertLevel(numVal) : "normal";

  const valueColor =
    !numVal
      ? colors.foreground
      : alertLevel === "critical"
      ? colors.critical
      : alertLevel === "medium" || alertLevel === "low"
      ? colors.warning
      : colors.success;

  const handleKey = (key: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (key === "DEL") setDisplay((p) => p.slice(0, -1));
    else if (key === "CLR") setDisplay("");
    else {
      if (display.length >= 3) return;
      const next = display + key;
      if (parseInt(next) > 600) return;
      setDisplay(next);
    }
  };

  const handleLog = () => {
    if (!numVal || numVal < 20 || numVal > 600) {
      Animated.sequence([
        Animated.timing(shakeAnim, { toValue: 10, duration: 50, useNativeDriver: true }),
        Animated.timing(shakeAnim, { toValue: -10, duration: 50, useNativeDriver: true }),
        Animated.timing(shakeAnim, { toValue: 10, duration: 50, useNativeDriver: true }),
        Animated.timing(shakeAnim, { toValue: 0, duration: 50, useNativeDriver: true }),
      ]).start();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    addGlucoseReading(numVal, mealCtx);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setLogged(true);
    setTimeout(() => router.back(), 1200);
  };

  const accentColor = config.accentColor;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { paddingTop: insets.top + 12, borderBottomColor: colors.border }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={22} color={colors.foreground} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>Log Glucose</Text>
        <View style={{ width: 40 }} />
      </View>

      {logged ? (
        <View style={styles.success}>
          <LinearGradient colors={[accentColor, colors.accent]} style={styles.successCircle}>
            <Ionicons name="checkmark" size={56} color="#fff" />
          </LinearGradient>
          <Text style={[styles.successTitle, { color: colors.foreground }]}>Logged!</Text>
          <Text style={[styles.successValue, { color: valueColor }]}>{numVal} mg/dL</Text>
          {alertLevel !== "normal" && (
            <View style={[styles.alertRow, { backgroundColor: valueColor + "20" }]}>
              <Ionicons name="alert-circle" size={16} color={valueColor} />
              <Text style={[styles.alertText, { color: valueColor }]}>
                {alertLevel === "critical" ? "Critical — caregiver notified" : "Alert recorded"}
              </Text>
            </View>
          )}
        </View>
      ) : (
        <>
          <View style={styles.display}>
            <Animated.View style={{ transform: [{ translateX: shakeAnim }] }}>
              <Text style={[styles.displayVal, { color: valueColor }]}>
                {display || "---"}
              </Text>
              <Text style={[styles.displayUnit, { color: colors.mutedForeground }]}>mg/dL</Text>
            </Animated.View>

            {numVal > 0 && (
              <View style={[styles.rangePill, { backgroundColor: valueColor + "20" }]}>
                <Text style={[styles.rangeText, { color: valueColor }]}>
                  {numVal < profile.lowThreshold
                    ? `Below target (< ${profile.lowThreshold})`
                    : numVal > profile.highThreshold
                    ? `Above target (> ${profile.highThreshold})`
                    : `Within target range`}
                </Text>
              </View>
            )}

            <View style={styles.rangeBar}>
              <View style={[styles.rangeSegment, { backgroundColor: "#EF444440", flex: profile.lowThreshold }]} />
              <View style={[styles.rangeSegment, { backgroundColor: "#10B98140", flex: profile.highThreshold - profile.lowThreshold }]} />
              <View style={[styles.rangeSegment, { backgroundColor: "#F59E0B40", flex: 600 - profile.highThreshold }]} />
              {numVal > 0 && numVal <= 600 && (
                <View style={[styles.rangeMarker, { backgroundColor: valueColor, left: `${(numVal / 600) * 100}%` as any }]} />
              )}
            </View>
            <View style={styles.rangeLabels}>
              <Text style={[styles.rangeLabelTxt, { color: "#EF4444" }]}>{profile.lowThreshold}</Text>
              <Text style={[styles.rangeLabelTxt, { color: "#10B981" }]}>Target</Text>
              <Text style={[styles.rangeLabelTxt, { color: "#F59E0B" }]}>{profile.highThreshold}</Text>
            </View>
          </View>

          <View style={styles.contextRow}>
            {MEAL_CONTEXTS.map((ctx) => (
              <TouchableOpacity
                key={ctx.value}
                style={[
                  styles.contextChip,
                  {
                    backgroundColor: mealCtx === ctx.value ? accentColor : colors.card,
                    borderColor: mealCtx === ctx.value ? accentColor : colors.border,
                  },
                ]}
                onPress={() => {
                  setMealCtx(ctx.value);
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                }}
              >
                <Ionicons name={ctx.icon as any} size={15} color={mealCtx === ctx.value ? "#fff" : colors.mutedForeground} />
                <Text style={[styles.contextLabel, { color: mealCtx === ctx.value ? "#fff" : colors.foreground }]}>
                  {ctx.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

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

          <View style={[styles.logBtnWrap, { paddingBottom: insets.bottom + 16 }]}>
            <TouchableOpacity
              style={[styles.logBtn, { backgroundColor: numVal ? accentColor : colors.muted }]}
              onPress={handleLog}
              disabled={!numVal}
              activeOpacity={0.85}
            >
              <Ionicons name="checkmark-circle" size={22} color={numVal ? "#fff" : colors.mutedForeground} />
              <Text style={[styles.logBtnTxt, { color: numVal ? "#fff" : colors.mutedForeground }]}>Log Reading</Text>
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
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  backBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  headerTitle: { fontSize: 17, fontFamily: "Inter_600SemiBold" },
  display: { alignItems: "center", paddingHorizontal: 32, paddingVertical: 24, gap: 12 },
  displayVal: { fontSize: 88, fontFamily: "Inter_700Bold", textAlign: "center", lineHeight: 96 },
  displayUnit: { fontSize: 18, fontFamily: "Inter_400Regular", textAlign: "center" },
  rangePill: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 20 },
  rangeText: { fontSize: 13, fontFamily: "Inter_500Medium" },
  rangeBar: { width: "100%", height: 6, borderRadius: 3, flexDirection: "row", overflow: "hidden", position: "relative" },
  rangeSegment: { height: "100%" },
  rangeMarker: { position: "absolute", top: -3, width: 12, height: 12, borderRadius: 6, marginLeft: -6, borderWidth: 2, borderColor: "#fff" },
  rangeLabels: { flexDirection: "row", justifyContent: "space-between", width: "100%" },
  rangeLabelTxt: { fontSize: 11, fontFamily: "Inter_500Medium" },
  contextRow: { flexDirection: "row", paddingHorizontal: 16, gap: 8, marginBottom: 8, flexWrap: "wrap", justifyContent: "center" },
  contextChip: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, borderWidth: 1 },
  contextLabel: { fontSize: 13, fontFamily: "Inter_500Medium" },
  keypad: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 20, gap: 12, justifyContent: "center", flex: 1, alignContent: "center" },
  key: { width: "28%", aspectRatio: 1.6, borderRadius: 14, alignItems: "center", justifyContent: "center", borderWidth: 1 },
  keyTxt: { fontSize: 28, fontFamily: "Inter_400Regular" },
  logBtnWrap: { paddingHorizontal: 20, paddingTop: 8 },
  logBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, paddingVertical: 18, borderRadius: 16 },
  logBtnTxt: { fontSize: 17, fontFamily: "Inter_600SemiBold" },
  success: { flex: 1, alignItems: "center", justifyContent: "center", gap: 20 },
  successCircle: { width: 110, height: 110, borderRadius: 55, alignItems: "center", justifyContent: "center" },
  successTitle: { fontSize: 32, fontFamily: "Inter_700Bold" },
  successValue: { fontSize: 48, fontFamily: "Inter_700Bold" },
  alertRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20 },
  alertText: { fontSize: 14, fontFamily: "Inter_500Medium" },
});
