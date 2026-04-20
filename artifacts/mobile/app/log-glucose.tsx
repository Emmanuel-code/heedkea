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
import { GlucoseReading } from "@/context/AppContext";

const MEAL_CONTEXTS: Array<{ value: GlucoseReading["mealContext"]; label: string; icon: string }> = [
  { value: "fasting", label: "Fasting", icon: "moon" },
  { value: "before_meal", label: "Before Meal", icon: "time" },
  { value: "after_meal", label: "After Meal", icon: "restaurant" },
  { value: "bedtime", label: "Bedtime", icon: "bed" },
];

export default function LogGlucoseScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { addGlucoseReading, profile, getAlertLevel } = useApp();

  const [displayValue, setDisplayValue] = useState("");
  const [mealContext, setMealContext] = useState<GlucoseReading["mealContext"]>("before_meal");
  const [logged, setLogged] = useState(false);
  const [shakeAnim] = useState(new Animated.Value(0));

  const numValue = parseInt(displayValue) || 0;
  const alertLevel = numValue > 0 ? getAlertLevel(numValue) : "normal";

  const getValueColor = () => {
    if (!numValue) return colors.foreground;
    if (alertLevel === "critical") return colors.critical;
    if (alertLevel === "medium" || alertLevel === "low") return colors.warning;
    return colors.success;
  };

  const handleKey = (key: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (key === "DEL") {
      setDisplayValue((prev) => prev.slice(0, -1));
    } else if (key === "CLR") {
      setDisplayValue("");
    } else {
      if (displayValue.length >= 3) return;
      const newVal = displayValue + key;
      const num = parseInt(newVal);
      if (num > 600) return;
      setDisplayValue(newVal);
    }
  };

  const handleLog = () => {
    if (!numValue || numValue < 20 || numValue > 600) {
      Animated.sequence([
        Animated.timing(shakeAnim, { toValue: 10, duration: 50, useNativeDriver: true }),
        Animated.timing(shakeAnim, { toValue: -10, duration: 50, useNativeDriver: true }),
        Animated.timing(shakeAnim, { toValue: 10, duration: 50, useNativeDriver: true }),
        Animated.timing(shakeAnim, { toValue: 0, duration: 50, useNativeDriver: true }),
      ]).start();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }

    addGlucoseReading(numValue, mealContext);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setLogged(true);
    setTimeout(() => {
      router.back();
    }, 1200);
  };

  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "CLR", "0", "DEL"];

  const valueColor = getValueColor();

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { paddingTop: insets.top + 12, borderBottomColor: colors.border }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.headerBack}>
          <Ionicons name="arrow-back" size={22} color={colors.foreground} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>Log Glucose</Text>
        <View style={{ width: 40 }} />
      </View>

      {logged ? (
        <View style={styles.successContainer}>
          <LinearGradient colors={[colors.success, colors.accent]} style={styles.successCircle}>
            <Ionicons name="checkmark" size={56} color="#fff" />
          </LinearGradient>
          <Text style={[styles.successTitle, { color: colors.foreground }]}>Logged!</Text>
          <Text style={[styles.successValue, { color: valueColor }]}>{numValue} mg/dL</Text>
          {alertLevel !== "normal" && (
            <View style={[styles.alertBadgeRow, { backgroundColor: valueColor + "20" }]}>
              <Ionicons name="alert-circle" size={16} color={valueColor} />
              <Text style={[styles.alertBadgeText, { color: valueColor }]}>
                {alertLevel === "critical" ? "Critical alert sent to caregiver" : "Alert recorded"}
              </Text>
            </View>
          )}
        </View>
      ) : (
        <>
          <View style={styles.displayArea}>
            <Animated.View style={{ transform: [{ translateX: shakeAnim }] }}>
              <Text style={[styles.displayValue, { color: valueColor }]}>
                {displayValue || "---"}
              </Text>
              <Text style={[styles.displayUnit, { color: colors.mutedForeground }]}>mg/dL</Text>
            </Animated.View>

            {numValue > 0 && (
              <View style={[styles.rangeIndicator, { backgroundColor: valueColor + "20" }]}>
                <Text style={[styles.rangeText, { color: valueColor }]}>
                  {numValue < profile.lowThreshold
                    ? "Below target range"
                    : numValue > profile.highThreshold
                    ? "Above target range"
                    : "Within target range"}
                </Text>
              </View>
            )}

            <View style={styles.rangeBar}>
              <View style={[styles.rangeSection, { backgroundColor: colors.critical + "40", flex: profile.lowThreshold }]} />
              <View style={[styles.rangeSection, { backgroundColor: colors.success + "40", flex: profile.highThreshold - profile.lowThreshold }]} />
              <View style={[styles.rangeSection, { backgroundColor: colors.warning + "40", flex: 600 - profile.highThreshold }]} />
              {numValue > 0 && numValue <= 600 && (
                <View style={[styles.rangeMarker, { backgroundColor: valueColor, left: `${(numValue / 600) * 100}%` as any }]} />
              )}
            </View>
            <View style={styles.rangeLabels}>
              <Text style={[styles.rangeLabelText, { color: colors.critical }]}>{profile.lowThreshold}</Text>
              <Text style={[styles.rangeLabelText, { color: colors.success }]}>Target</Text>
              <Text style={[styles.rangeLabelText, { color: colors.warning }]}>{profile.highThreshold}</Text>
            </View>
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.contextScroll} contentContainerStyle={styles.contextRow}>
            {MEAL_CONTEXTS.map((ctx) => (
              <TouchableOpacity
                key={ctx.value}
                style={[
                  styles.contextChip,
                  {
                    backgroundColor: mealContext === ctx.value ? colors.primary : colors.card,
                    borderColor: mealContext === ctx.value ? colors.primary : colors.border,
                  },
                ]}
                onPress={() => {
                  setMealContext(ctx.value);
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                }}
              >
                <Ionicons name={ctx.icon as any} size={16} color={mealContext === ctx.value ? "#fff" : colors.mutedForeground} />
                <Text style={[styles.contextLabel, { color: mealContext === ctx.value ? "#fff" : colors.foreground }]}>
                  {ctx.label}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          <View style={styles.keypad}>
            {keys.map((key) => (
              <TouchableOpacity
                key={key}
                style={[
                  styles.key,
                  {
                    backgroundColor: key === "DEL" || key === "CLR" ? colors.muted : colors.card,
                    borderColor: colors.border,
                  },
                ]}
                onPress={() => handleKey(key)}
                activeOpacity={0.7}
              >
                {key === "DEL" ? (
                  <Ionicons name="backspace" size={22} color={colors.foreground} />
                ) : (
                  <Text style={[styles.keyText, { color: colors.foreground }]}>{key}</Text>
                )}
              </TouchableOpacity>
            ))}
          </View>

          <View style={[styles.logBtnContainer, { paddingBottom: insets.bottom + 16 }]}>
            <TouchableOpacity
              style={[
                styles.logBtn,
                { backgroundColor: numValue ? colors.primary : colors.muted },
              ]}
              onPress={handleLog}
              disabled={!numValue}
              activeOpacity={0.85}
            >
              <Ionicons name="checkmark-circle" size={22} color={numValue ? "#fff" : colors.mutedForeground} />
              <Text style={[styles.logBtnText, { color: numValue ? "#fff" : colors.mutedForeground }]}>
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
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  headerBack: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  headerTitle: { fontSize: 17, fontFamily: "Inter_600SemiBold" },
  displayArea: {
    alignItems: "center",
    paddingHorizontal: 32,
    paddingVertical: 24,
    gap: 12,
  },
  displayValue: { fontSize: 88, fontFamily: "Inter_700Bold", textAlign: "center", lineHeight: 96 },
  displayUnit: { fontSize: 18, fontFamily: "Inter_400Regular", textAlign: "center" },
  rangeIndicator: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
  },
  rangeText: { fontSize: 13, fontFamily: "Inter_500Medium" },
  rangeBar: {
    width: "100%",
    height: 6,
    borderRadius: 3,
    flexDirection: "row",
    overflow: "hidden",
    position: "relative",
  },
  rangeSection: { height: "100%" },
  rangeMarker: {
    position: "absolute",
    top: -3,
    width: 12,
    height: 12,
    borderRadius: 6,
    marginLeft: -6,
    borderWidth: 2,
    borderColor: "#fff",
  },
  rangeLabels: { flexDirection: "row", justifyContent: "space-between", width: "100%" },
  rangeLabelText: { fontSize: 11, fontFamily: "Inter_500Medium" },
  contextScroll: { maxHeight: 56 },
  contextRow: { paddingHorizontal: 16, gap: 10, paddingVertical: 8 },
  contextChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
  },
  contextLabel: { fontSize: 13, fontFamily: "Inter_500Medium" },
  keypad: {
    flexDirection: "row",
    flexWrap: "wrap",
    paddingHorizontal: 20,
    gap: 12,
    justifyContent: "center",
    flex: 1,
    alignContent: "center",
  },
  key: {
    width: "28%",
    aspectRatio: 1.6,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
  },
  keyText: { fontSize: 28, fontFamily: "Inter_400Regular" },
  logBtnContainer: { paddingHorizontal: 20, paddingTop: 8 },
  logBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingVertical: 18,
    borderRadius: 16,
  },
  logBtnText: { fontSize: 17, fontFamily: "Inter_600SemiBold" },
  successContainer: { flex: 1, alignItems: "center", justifyContent: "center", gap: 20 },
  successCircle: { width: 110, height: 110, borderRadius: 55, alignItems: "center", justifyContent: "center" },
  successTitle: { fontSize: 32, fontFamily: "Inter_700Bold" },
  successValue: { fontSize: 48, fontFamily: "Inter_700Bold" },
  alertBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
  },
  alertBadgeText: { fontSize: 14, fontFamily: "Inter_500Medium" },
});
