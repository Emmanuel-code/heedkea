import React, { useState, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import Svg, { Path, Circle, Line } from "react-native-svg";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useApp } from "@/context/AppContext";
import { useColors } from "@/hooks/useColors";
import * as Haptics from "expo-haptics";
import { runWhatIfSimulation, WhatIfScenario, DigitalTwinResult } from "@/services/digitalTwinService";
import { formatGlucose } from "@/lib/units";
import { useWindowDimensions } from "react-native";

const CHART_H = 140;

function PredictionChart({ predictions, condition, width }: { predictions: DigitalTwinResult["predictions"]; condition: string; width: number }) {
  const CHART_W = Math.max(200, width);
  if (!predictions || predictions.length < 2) return null;
  const isGlucose = !condition.includes("hypertension") && !condition.includes("hypotension");
  const values = predictions.map((p) => p.predictedValue);
  const min = Math.min(...values) - 20;
  const max = Math.max(...values) + 20;
  const range = Math.max(max - min, 1);

  const pts = values.map((v, i) => ({
    x: (i / (values.length - 1)) * CHART_W,
    y: CHART_H - ((v - min) / range) * CHART_H,
  }));

  const pathD = pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
  const areaD = `${pathD} L ${pts[pts.length - 1].x.toFixed(1)} ${CHART_H} L 0 ${CHART_H} Z`;

  // Threshold lines
  const highY = isGlucose ? CHART_H - ((180 - min) / range) * CHART_H : CHART_H - ((140 - min) / range) * CHART_H;
  const lowY = isGlucose ? CHART_H - ((70 - min) / range) * CHART_H : CHART_H - ((90 - min) / range) * CHART_H;

  return (
    <View style={{ width: CHART_W, height: CHART_H, alignSelf: "center" }}>
      <Svg width={CHART_W} height={CHART_H} viewBox={`0 0 ${CHART_W} ${CHART_H}`}>
        <Path d={areaD} fill="rgba(99,102,241,0.15)" />
        <Path d={pathD} fill="none" stroke="#6366F1" strokeWidth={2.5} strokeLinecap="round" />
        {pts.map((p, i) => (
          <Circle key={i} cx={p.x} cy={p.y} r={4} fill="#6366F1" />
        ))}
        {highY > 0 && highY < CHART_H && (
          <Line x1={0} y1={highY} x2={CHART_W} y2={highY} stroke="rgba(245,158,11,0.6)" strokeWidth={1} strokeDasharray="4,4" />
        )}
        {lowY > 0 && lowY < CHART_H && (
          <Line x1={0} y1={lowY} x2={CHART_W} y2={lowY} stroke="rgba(239,68,68,0.6)" strokeWidth={1} strokeDasharray="4,4" />
        )}
      </Svg>
    </View>
  );
}

function SliderRow({
  label,
  value,
  min,
  max,
  step,
  unit,
  color,
  onDecrease,
  onIncrease,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  color: string;
  onDecrease: () => void;
  onIncrease: () => void;
}) {
  const colors = useColors();
  const pct = ((value - min) / (max - min)) * 100;

  return (
    <View style={styles.sliderRow}>
      <View style={styles.sliderHeader}>
        <Text style={[styles.sliderLabel, { color: colors.foreground }]}>{label}</Text>
        <Text style={[styles.sliderValue, { color }]}>
          {value} {unit}
        </Text>
      </View>
      <View style={styles.sliderControls}>
        <TouchableOpacity
          style={[styles.sliderBtn, { borderColor: colors.border, opacity: value <= min ? 0.4 : 1 }]}
          onPress={() => { onDecrease(); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }}
          disabled={value <= min}
          accessibilityRole="button"
          accessibilityLabel={`Decrease ${label}, currently ${value} ${unit}`}
          accessibilityState={{ disabled: value <= min }}
        >
          <Ionicons name="remove" size={18} color={value <= min ? colors.mutedForeground : colors.foreground} />
        </TouchableOpacity>
        <View style={[styles.sliderTrack, { backgroundColor: colors.muted }]}>
          <View style={[styles.sliderFill, { width: `${pct}%` as any, backgroundColor: color }]} />
        </View>
        <TouchableOpacity
          style={[styles.sliderBtn, { borderColor: colors.border, opacity: value >= max ? 0.4 : 1 }]}
          onPress={() => { onIncrease(); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }}
          disabled={value >= max}
          accessibilityRole="button"
          accessibilityLabel={`Increase ${label}, currently ${value} ${unit}`}
          accessibilityState={{ disabled: value >= max }}
        >
          <Ionicons name="add" size={18} color={value >= max ? colors.mutedForeground : colors.foreground} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

export default function DigitalTwinScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { condition, glucoseReadings, bpReadings, profile, apiKey } = useApp();

  const isGlucose = !condition?.includes("hypertension") && !condition?.includes("hypotension");
  const hasReading = isGlucose ? glucoseReadings.length > 0 : bpReadings.length > 0;
  const latestReading = isGlucose
    ? glucoseReadings[0]?.value ?? profile.glucoseBaseline
    : bpReadings[0]?.systolic ?? profile.bpSystolicTarget;

  const [scenario, setScenario] = useState<WhatIfScenario>({
    carbsGrams: 60,
    exerciseMinutes: 0,
    sleepHours: 7,
    medicationTaken: true,
    stressLevel: 2,
    mealType: "medium",
    timeOfDay: "evening",
  });
  const [result, setResult] = useState<DigitalTwinResult | null>(null);
  const { width: windowWidth } = useWindowDimensions();
  const chartWidth = windowWidth - 32 - 40 - 44; // screen pad + card pad + y-axis
  const fmt = (v: number) => (isGlucose ? formatGlucose(v, profile.glucoseUnit || "mg/dL") : `${Math.round(v)} mmHg`);
  const updateScenario = (fn: (s: WhatIfScenario) => WhatIfScenario) => {
    setResult(null); // stale result must not sit under changed controls
    setScenario(fn);
  };
  const [loading, setLoading] = useState(false);

  const handleSimulate = useCallback(async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setLoading(true);
    setResult(null);

    const readings = isGlucose
      ? glucoseReadings.slice(0, 10)
      : bpReadings.slice(0, 10).map((r) => ({ value: r.systolic, timestamp: r.timestamp }));

    try {
      const res = await runWhatIfSimulation(
        scenario,
        condition ?? "type2_diabetes",
        latestReading,
        readings,
        apiKey
      );
      setResult(res);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch {
      Alert.alert("Simulation Error", "Could not complete simulation. Please try again.");
    } finally {
      setLoading(false);
    }
  }, [scenario, condition, glucoseReadings, bpReadings, apiKey, latestReading, isGlucose]);

  const riskColor = result
    ? result.overallRisk === "safe" ? "#047857" : result.overallRisk === "caution" ? "#B45309" : result.overallRisk === "unknown" ? "#6B7280" : "#B91C1C"
    : colors.primary;


  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 100 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={[styles.backBtn, { backgroundColor: colors.card }]} accessibilityRole="button" accessibilityLabel="Go back">
            <Ionicons name="arrow-back" size={22} color={colors.foreground} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={[styles.title, { color: colors.foreground }]}>What-If Simulation</Text>
            <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
              A rough educational estimate — not a prediction of your body
            </Text>
          </View>
          <View style={[styles.twinBadge, { backgroundColor: "#6366F1" + "20" }]}>
            <Ionicons name="analytics" size={22} color="#6366F1" />
          </View>
        </View>

        {/* Current baseline */}
        <LinearGradient colors={["#4338CA", "#6D28D9"]} style={styles.baselineCard} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}>
          <Text style={styles.baselineLabel}>Current {isGlucose ? "Glucose" : "BP"}</Text>
          <Text style={styles.baselineValue}>{fmt(latestReading)}</Text>
          <Text style={styles.baselineNote}>
            {hasReading
              ? "Estimate starts from your latest logged reading"
              : "No readings logged yet, so this uses your profile baseline. Log a reading for a more relevant estimate."}
          </Text>
        </LinearGradient>

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: "#B45309" }]}>
          <Text style={[styles.disclaimerTop, { color: colors.foreground }]}>
            Educational simulation only. This is a simplified estimate, not a medical device and not a prediction of what your {isGlucose ? "glucose" : "blood pressure"} will do. Do not use it to decide medication or insulin doses — follow your clinician's plan.
          </Text>
        </View>

        {/* Scenario Controls */}
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Your Scenario</Text>

          <SliderRow
            label={isGlucose ? "Carbohydrates" : "Salty / heavy meal"}
            value={scenario.carbsGrams}
            min={0} max={200} step={5} unit="g" color="#B45309"
            onDecrease={() => updateScenario((s) => ({ ...s, carbsGrams: Math.max(0, s.carbsGrams - 10) }))}
            onIncrease={() => updateScenario((s) => ({ ...s, carbsGrams: Math.min(200, s.carbsGrams + 10) }))}
          />
          <SliderRow
            label="Exercise Planned"
            value={scenario.exerciseMinutes}
            min={0} max={120} step={10} unit="min" color="#047857"
            onDecrease={() => updateScenario((s) => ({ ...s, exerciseMinutes: Math.max(0, s.exerciseMinutes - 10) }))}
            onIncrease={() => updateScenario((s) => ({ ...s, exerciseMinutes: Math.min(120, s.exerciseMinutes + 10) }))}
          />
          <SliderRow
            label="Stress Level"
            value={scenario.stressLevel}
            min={1} max={5} step={1} unit="/5" color="#B91C1C"
            onDecrease={() => updateScenario((s) => ({ ...s, stressLevel: Math.max(1, s.stressLevel - 1) }))}
            onIncrease={() => updateScenario((s) => ({ ...s, stressLevel: Math.min(5, s.stressLevel + 1) }))}
          />

          {/* Medication toggle */}
          <TouchableOpacity
            style={[styles.toggleRow, { backgroundColor: scenario.medicationTaken ? "#047857" + "15" : colors.muted, borderColor: scenario.medicationTaken ? "#047857" : colors.border }]}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              updateScenario((s) => ({ ...s, medicationTaken: !s.medicationTaken }));
            }}
            accessibilityRole="switch"
            accessibilityState={{ checked: scenario.medicationTaken }}
            accessibilityLabel="Medication taken in this scenario"
          >
            <Ionicons name={scenario.medicationTaken ? "checkmark-circle" : "close-circle"} size={22} color={scenario.medicationTaken ? "#047857" : colors.mutedForeground} />
            <Text style={[styles.toggleLabel, { color: colors.foreground }]}>
              Medication Taken: <Text style={{ color: scenario.medicationTaken ? "#047857" : colors.mutedForeground }}>{scenario.medicationTaken ? "Yes" : "No"}</Text>
            </Text>
          </TouchableOpacity>

          {/* Meal size sets the carbohydrate amount used by the estimate,
              so this control genuinely changes the result. */}
          <Text style={[styles.fieldLabel, { color: colors.mutedForeground, marginTop: 12 }]}>Meal Size (sets carbohydrates above)</Text>
          <View style={styles.pillRow}>
            {([
              { id: "none", label: "none · 0g", carbs: 0 },
              { id: "small", label: "small · 30g", carbs: 30 },
              { id: "medium", label: "medium · 60g", carbs: 60 },
              { id: "large", label: "large · 90g", carbs: 90 },
              { id: "high_glycemic", label: "high GI · 75g", carbs: 75 },
            ] as Array<{ id: WhatIfScenario["mealType"]; label: string; carbs: number }>).map((m) => (
              <TouchableOpacity
                key={m.id}
                style={[styles.pill, { backgroundColor: scenario.mealType === m.id ? "#4F46E5" : colors.muted, borderColor: scenario.mealType === m.id ? "#4F46E5" : colors.border }]}
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  updateScenario((s) => ({ ...s, mealType: m.id, carbsGrams: m.carbs }));
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: scenario.mealType === m.id }}
                accessibilityLabel={`Meal size ${m.label} carbohydrates`}
              >
                <Text style={[styles.pillText, { color: scenario.mealType === m.id ? "#fff" : colors.foreground }]}>
                  {m.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Simulate Button */}
        <TouchableOpacity style={[styles.simulateBtn, { opacity: loading ? 0.7 : 1 }]} onPress={handleSimulate} disabled={loading} accessibilityRole="button" accessibilityLabel="Run the what-if estimate" accessibilityState={{ disabled: loading }}>
          <LinearGradient colors={["#4338CA", "#6D28D9"]} style={styles.simulateBtnInner} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}>
            {loading ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <>
                <Ionicons name="flash" size={20} color="#fff" />
                <Text style={styles.simulateBtnText}>Run Estimate</Text>
              </>
            )}
          </LinearGradient>
        </TouchableOpacity>

        {/* Result */}
        {result && (
          <View style={[styles.resultCard, { backgroundColor: colors.card, borderColor: riskColor + "40" }]}>
            <View style={[styles.riskBadge, { backgroundColor: riskColor + "15" }]}>
              <Ionicons
                name={result.overallRisk === "safe" ? "checkmark-circle" : result.overallRisk === "caution" ? "warning" : result.overallRisk === "unknown" ? "help-circle" : "alert-circle"}
                size={22}
                color={riskColor}
              />
              <Text style={[styles.riskLabel, { color: riskColor }]}>
                {result.overallRisk === "safe"
                  ? "LOWER-RISK ESTIMATE — NOT A GUARANTEE"
                  : result.overallRisk === "caution"
                    ? "CAUTION ESTIMATE"
                    : result.overallRisk === "unknown"
                      ? "NOT ENOUGH DATA — NO ESTIMATE"
                      : "HIGH-RISK ESTIMATE"}
              </Text>
            </View>

            {/* Chart */}
            <View style={styles.chartContainer}>
              <View style={styles.chartYAxis}>
                {[result.peakValue, Math.round(((result.peakValue ?? 0) + (result.troughValue ?? 0)) / 2), result.troughValue]
                  .filter((v): v is number => typeof v === "number")
                  .map((v, i) => (
                    <Text key={i} style={[styles.chartAxisLabel, { color: colors.mutedForeground }]}>
                      {isGlucose ? formatGlucose(v, profile.glucoseUnit || "mg/dL").replace(/\s*(mg\/dL|mmol\/L)$/, "") : Math.round(v)}
                    </Text>
                  ))}
              </View>
              <PredictionChart predictions={result.predictions} condition={condition ?? ""} width={chartWidth} />
            </View>
            <View style={styles.chartXAxis}>
              {[0, 2, 4, 6, 8].map((h) => (
                <Text key={h} style={[styles.chartAxisLabel, { color: colors.mutedForeground }]}>
                  +{h}h
                </Text>
              ))}
            </View>

            {/* Stats */}
            <View style={styles.statRow}>
              <View style={styles.stat}>
                <Text style={[styles.statVal, { color: "#B91C1C" }]}>{result.peakValue != null ? fmt(result.peakValue) : "--"}</Text>
                <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>Estimated peak</Text>
                <Text style={[styles.statSub, { color: colors.mutedForeground }]}>at +{result.peakHour ?? 0}h</Text>
              </View>
              <View style={[styles.statDiv, { backgroundColor: colors.border }]} />
              <View style={styles.stat}>
                <Text style={[styles.statVal, { color: "#6366F1" }]}>{result.troughValue != null ? fmt(result.troughValue) : "--"}</Text>
                <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>Estimated low</Text>
                <Text style={[styles.statSub, { color: colors.mutedForeground }]}>at +{result.troughHour ?? 0}h</Text>
              </View>
            </View>

            {/* Narrative */}
            <Text style={[styles.narrative, { color: colors.foreground }]}>{result.narrative}</Text>

            {/* Action Tips */}
            <View style={styles.tipsSection}>
              <Text style={[styles.tipsTitle, { color: colors.foreground }]}>General ideas to discuss with your clinician</Text>
              {result.actionTips.map((tip, i) => (
                <View key={i} style={styles.tipRow}>
                  <View style={[styles.tipDot, { backgroundColor: riskColor }]} />
                  <Text style={[styles.tipText, { color: colors.mutedForeground }]}>{tip}</Text>
                </View>
              ))}
            </View>

            <Text style={[styles.disclaimer, { color: colors.mutedForeground }]}>
              {result.disclaimer}
            </Text>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingHorizontal: 16, gap: 16 },
  header: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 4 },
  backBtn: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  disclaimerTop: { fontSize: 14, fontFamily: "Inter_500Medium", lineHeight: 20 },
  title: { fontSize: 24, fontFamily: "Inter_700Bold" },
  subtitle: { fontSize: 13, fontFamily: "Inter_400Regular" },
  twinBadge: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  baselineCard: { borderRadius: 20, padding: 20 },
  baselineLabel: { color: "#FFFFFF", fontSize: 13, fontFamily: "Inter_500Medium" },
  baselineValue: { color: "#fff", fontSize: 44, fontFamily: "Inter_800ExtraBold" },
  baselineNote: { color: "#FFFFFF", fontSize: 13, marginTop: 4, lineHeight: 18 },
  card: { borderRadius: 20, padding: 20, borderWidth: 1, gap: 16 },
  sectionTitle: { fontSize: 16, fontFamily: "Inter_700Bold" },
  sliderRow: { gap: 8 },
  sliderHeader: { flexDirection: "row", justifyContent: "space-between" },
  sliderLabel: { fontSize: 14, fontFamily: "Inter_500Medium" },
  sliderValue: { fontSize: 14, fontFamily: "Inter_700Bold" },
  sliderControls: { flexDirection: "row", alignItems: "center", gap: 12 },
  sliderBtn: { width: 48, height: 48, borderRadius: 24, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  sliderTrack: { flex: 1, height: 8, borderRadius: 4, overflow: "hidden" },
  sliderFill: { height: "100%", borderRadius: 4 },
  toggleRow: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, minHeight: 56, borderRadius: 12, borderWidth: 1.5 },
  toggleLabel: { fontSize: 14, fontFamily: "Inter_500Medium" },
  fieldLabel: { fontSize: 12, fontFamily: "Inter_500Medium" },
  pillRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 },
  pill: { paddingHorizontal: 14, minHeight: 48, justifyContent: "center", borderRadius: 24, borderWidth: 1.5 },
  pillText: { fontSize: 13, fontFamily: "Inter_500Medium" },
  simulateBtn: { borderRadius: 20, overflow: "hidden" },
  simulateBtnInner: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, paddingVertical: 18 },
  simulateBtnText: { color: "#fff", fontSize: 17, fontFamily: "Inter_700Bold" },
  resultCard: { borderRadius: 20, padding: 20, borderWidth: 1.5, gap: 16 },
  riskBadge: { flexDirection: "row", alignItems: "center", gap: 8, padding: 12, borderRadius: 12 },
  riskLabel: { fontSize: 14, fontFamily: "Inter_800ExtraBold", letterSpacing: 0.5 },
  chartContainer: { flexDirection: "row", gap: 8, alignItems: "center" },
  chartYAxis: { justifyContent: "space-between", height: 140 },
  chartAxisLabel: { fontSize: 11, fontFamily: "Inter_400Regular" },
  chartXAxis: { flexDirection: "row", justifyContent: "space-between", paddingLeft: 32 },
  statRow: { flexDirection: "row", alignItems: "center" },
  stat: { flex: 1, alignItems: "center", gap: 2 },
  statDiv: { width: 1, height: 50 },
  statVal: { fontSize: 28, fontFamily: "Inter_800ExtraBold" },
  statLabel: { fontSize: 12, fontFamily: "Inter_500Medium" },
  statSub: { fontSize: 11, fontFamily: "Inter_400Regular" },
  narrative: { fontSize: 15, fontFamily: "Inter_400Regular", lineHeight: 22 },
  tipsSection: { gap: 8 },
  tipsTitle: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  tipRow: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  tipDot: { width: 6, height: 6, borderRadius: 3, marginTop: 6 },
  tipText: { flex: 1, fontSize: 13, fontFamily: "Inter_400Regular", lineHeight: 19 },
  disclaimer: { fontSize: 12, fontFamily: "Inter_400Regular", fontStyle: "italic", lineHeight: 17 },
});
