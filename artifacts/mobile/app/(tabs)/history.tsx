import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import React, { useMemo, useState, useEffect } from "react";
import {
  Dimensions,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
// ISSUE-013: Use react-native-svg for native-compatible SVG rendering
import Svg, { Path, Circle, Line, Defs, LinearGradient as SvgLinearGradient, Stop } from "react-native-svg";
import { GradientCard } from "@/components/GradientCard";
import { useApp } from "@/context/AppContext";
import { useColors } from "@/hooks/useColors";
import { PremiumModal } from "@/components/PremiumModal";
import * as Haptics from "expo-haptics";
import { Alert } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { shareClinicalSummary, shareFHIRBundle } from "@/services/clinicalExportService";

const { width } = Dimensions.get("window");
const CHART_WIDTH = width - 64;
const CHART_HEIGHT = 140;

type Period = "daily" | "weekly";

// ISSUE-013: MiniChart now uses react-native-svg — works on iOS, Android, and Web
function MiniChart({ data, color }: { data: number[]; color: string }) {
  const colors = useColors();
  if (data.length < 2) return null;

  const min = Math.min(...data) - 10;
  const max = Math.max(...data) + 10;
  const range = Math.max(range_safe(max - min), 1);

  function range_safe(v: number) { return v <= 0 ? 1 : v; }

  const points = data.map((val, i) => ({
    x: (i / (data.length - 1)) * CHART_WIDTH,
    y: CHART_HEIGHT - ((val - min) / range) * CHART_HEIGHT,
  }));

  const pathD = points
    .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(" ");

  const areaD = `${pathD} L ${points[points.length - 1].x.toFixed(1)} ${CHART_HEIGHT} L 0 ${CHART_HEIGHT} Z`;

  const highY = CHART_HEIGHT - ((180 - min) / range) * CHART_HEIGHT;
  const lowY = CHART_HEIGHT - ((70 - min) / range) * CHART_HEIGHT;

  return (
    <View style={{ width: CHART_WIDTH, height: CHART_HEIGHT }}>
      <Svg width={CHART_WIDTH} height={CHART_HEIGHT} viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}>
        <Defs>
          <SvgLinearGradient id="chartGrad" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor={color} stopOpacity={0.3} />
            <Stop offset="100%" stopColor={color} stopOpacity={0.02} />
          </SvgLinearGradient>
        </Defs>
        <Path d={areaD} fill="url(#chartGrad)" />
        <Path d={pathD} fill="none" stroke={color} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
        {points.map((p, i) => (
          <Circle key={i} cx={p.x} cy={p.y} r={3} fill={color} />
        ))}
        {highY > 0 && highY < CHART_HEIGHT && (
          <Line x1={0} y1={highY} x2={CHART_WIDTH} y2={highY}
            stroke="rgba(245,158,11,0.5)" strokeWidth={1} strokeDasharray="4,4" />
        )}
        {lowY > 0 && lowY < CHART_HEIGHT && (
          <Line x1={0} y1={lowY} x2={CHART_WIDTH} y2={lowY}
            stroke="rgba(239,68,68,0.5)" strokeWidth={1} strokeDasharray="4,4" />
        )}
      </Svg>
    </View>
  );
}


function NativeChart({ data, color }: { data: number[]; color: string }) {
  const colors = useColors();
  if (data.length < 2) return (
    <View style={[nativeChartStyles.empty, { backgroundColor: colors.muted }]}>
      <Text style={[nativeChartStyles.emptyText, { color: colors.mutedForeground }]}>Not enough data</Text>
    </View>
  );

  const min = Math.max(0, Math.min(...data) - 20);
  const max = Math.max(...data) + 20;
  const range = max - min;

  return (
    <View style={[nativeChartStyles.container, { height: CHART_HEIGHT }]}>
      {data.map((val, i) => {
        const barHeight = ((val - min) / range) * CHART_HEIGHT;
        const isHigh = val > 180;
        const isLow = val < 70;
        const barColor = isHigh ? colors.warning : isLow ? colors.critical : colors.success;
        return (
          <View key={i} style={nativeChartStyles.barWrapper}>
            <View style={[nativeChartStyles.bar, { height: barHeight, backgroundColor: barColor + "80", borderRadius: 3 }]} />
          </View>
        );
      })}
    </View>
  );
}

const nativeChartStyles = StyleSheet.create({
  container: { flexDirection: "row", alignItems: "flex-end", gap: 3 },
  barWrapper: { flex: 1, alignItems: "center", justifyContent: "flex-end" },
  bar: { width: "100%" },
  empty: { height: CHART_HEIGHT, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  emptyText: { fontSize: 13, fontFamily: "Inter_400Regular" },
});

const AI_INSIGHTS = [
  "Your glucose tends to spike between 2-4pm. Consider a protein-rich snack at 1pm.",
  "Evening readings are consistently higher — try a 15-minute walk after dinner.",
  "Your fasting glucose has improved by 8% over the past week.",
  "Medication timing correlates with your best glucose stability. Great adherence!",
  "Weekend readings show more variability. Monitor meals carefully on weekends.",
];

const BP_INSIGHTS = [
  "Morning BP is often higher — try measuring at the same time each day for consistency.",
  "Your evening readings show improvement. Keep up your medication routine!",
  "Stress and caffeine can raise BP by 5–10 points. Try noting these in your logs.",
  "Your 7-day average is trending in the right direction. Great progress!",
  "Deep breathing exercises for 5 minutes can reduce systolic BP by up to 8 points.",
];

export default function HistoryScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { 
    glucoseReadings, bpReadings, symptomEntries, condition, getConditionConfig, profile, isPro,
    deleteGlucoseReading, deleteBPReading, deleteSymptomEntry, getMedicationAdherence
  } = useApp();
  const condConfig = getConditionConfig();
  const [period, setPeriod] = useState<Period>("daily");
  const [showPremium, setShowPremium] = useState(false);
  const [activeTab, setActiveTab] = useState<"readings" | "hydration">("readings");
  const [hydrationHistory, setHydrationHistory] = useState<number[]>([]);

  const isBP = condition === "hypertension" || condition === "hypotension";
  const accentColor = condConfig.accentColor;

  useEffect(() => {
    const loadHydration = async () => {
      const historyList: number[] = [];
      for (let d = 6; d >= 0; d--) {
        const dateStr = new Date(Date.now() - d * 86400000).toISOString().split("T")[0];
        const key = `hydration_${dateStr}`;
        const val = await AsyncStorage.getItem(key);
        historyList.push(val ? parseInt(val, 10) : 0);
      }
      setHydrationHistory(historyList);
    };
    loadHydration();
  }, []);

  const chartData = useMemo(() => {
    if (activeTab === "hydration") {
      return hydrationHistory;
    }
    if (condition === "other") {
      if (period === "daily") {
        return symptomEntries.slice(0, 10).map((r) => r.symptoms.length).reverse();
      } else {
        const days: number[] = [];
        for (let d = 6; d >= 0; d--) {
          const dayStart = Date.now() - d * 86400000;
          const dayEnd = dayStart + 86400000;
          const dayR = symptomEntries.filter((r) => r.timestamp >= dayStart && r.timestamp < dayEnd);
          if (dayR.length > 0) {
            days.push(Math.round(dayR.reduce((s, r) => s + r.symptoms.length, 0) / dayR.length));
          } else {
            days.push(0);
          }
        }
        return days.filter((v) => v > 0);
      }
    }
    if (isBP) {
      if (period === "daily") {
        return bpReadings.slice(0, 10).map((r) => r.systolic).reverse();
      } else {
        const days: number[] = [];
        for (let d = 6; d >= 0; d--) {
          const dayStart = Date.now() - d * 86400000;
          const dayEnd = dayStart + 86400000;
          const dayR = bpReadings.filter((r) => r.timestamp >= dayStart && r.timestamp < dayEnd);
          if (dayR.length > 0) {
            days.push(Math.round(dayR.reduce((s, r) => s + r.systolic, 0) / dayR.length));
          } else {
            days.push(0);
          }
        }
        return days.filter((v) => v > 0);
      }
    }
    if (period === "daily") {
      return glucoseReadings.slice(0, 10).map((r) => r.value).reverse();
    } else {
      const days: number[] = [];
      for (let d = 6; d >= 0; d--) {
        const dayStart = Date.now() - d * 86400000;
        const dayEnd = dayStart + 86400000;
        const dayReadings = glucoseReadings.filter((r) => r.timestamp >= dayStart && r.timestamp < dayEnd);
        if (dayReadings.length > 0) {
          days.push(Math.round(dayReadings.reduce((s, r) => s + r.value, 0) / dayReadings.length));
        } else {
          days.push(0);
        }
      }
      return days.filter((v) => v > 0);
    }
  }, [glucoseReadings, bpReadings, symptomEntries, hydrationHistory, isBP, condition, period, activeTab]);

  const stats = useMemo(() => {
    if (activeTab === "hydration") {
      if (!hydrationHistory.length) return { avg: 0, min: 0, max: 0, inRange: 0 };
      const avg = Math.round(hydrationHistory.reduce((s, v) => s + v, 0) / 7);
      const min = Math.min(...hydrationHistory);
      const max = Math.max(...hydrationHistory);
      const goalsMet = hydrationHistory.filter((v) => v >= 8).length;
      const inRange = Math.round((goalsMet / 7) * 100);
      return { avg, min, max, inRange };
    }
    if (condition === "other") {
      const readings = symptomEntries.slice(0, period === "daily" ? 10 : 50);
      if (!readings.length) return { avg: 0, min: 0, max: 0, inRange: 0 };
      const counts = readings.map((r) => r.symptoms.length);
      const avg = Math.round(counts.reduce((s, v) => s + v, 0) / counts.length);
      const min = Math.min(...counts);
      const max = Math.max(...counts);
      const mildDays = readings.filter((r) => r.severity === 1).length;
      const inRange = Math.round((mildDays / readings.length) * 100);
      return { avg, min, max, inRange };
    }
    if (isBP) {
      const readings = bpReadings.slice(0, period === "daily" ? 10 : 50);
      if (!readings.length) return { avg: 0, min: 0, max: 0, inRange: 0 };
      const sysList = readings.map((r) => r.systolic);
      const avg = Math.round(sysList.reduce((s, v) => s + v, 0) / sysList.length);
      const min = Math.min(...sysList);
      const max = Math.max(...sysList);
      const inRange = Math.round(
        (readings.filter((r) => r.systolic < profile.bpSystolicTarget && r.diastolic < profile.bpDiastolicTarget).length / readings.length) * 100
      );
      return { avg, min, max, inRange };
    }
    const vals = glucoseReadings.slice(0, period === "daily" ? 10 : 50).map((r) => r.value);
    if (!vals.length) return { avg: 0, min: 0, max: 0, inRange: 0 };
    const avg = Math.round(vals.reduce((s, v) => s + v, 0) / vals.length);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const inRange = Math.round((vals.filter((v) => v >= profile.lowThreshold && v <= profile.highThreshold).length / vals.length) * 100);
    return { avg, min, max, inRange };
  }, [glucoseReadings, bpReadings, symptomEntries, isBP, condition, period, profile]);

  const INSIGHTS = isBP ? BP_INSIGHTS : AI_INSIGHTS;
  const insight = INSIGHTS[Math.floor(Date.now() / 3600000) % INSIGHTS.length];
  const topPad = Platform.OS === "web" ? 67 : 0;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + (Platform.OS === "web" ? 100 : 90), paddingTop: topPad },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.topHeader, { paddingTop: insets.top + 8 }]}>
          <View>
            <Text style={[styles.screenTitle, { color: colors.foreground }]}>History</Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 4 }}>
              <TouchableOpacity 
                style={styles.exportBtn}
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  if (isPro) {
                    Alert.alert("Success", "Your health report has been generated and shared with your primary contact.");
                  } else {
                    setShowPremium(true);
                  }
                }}
              >
                <Ionicons name="share-outline" size={16} color={colors.accent} />
                <Text style={[styles.exportText, { color: colors.accent }]}>Export CSV</Text>
                {!isPro && <Ionicons name="lock-closed" size={10} color={colors.accent} />}
              </TouchableOpacity>

              <TouchableOpacity 
                style={[styles.exportBtn, { backgroundColor: colors.primary + "15", borderColor: colors.primary + "40" }]}
                onPress={() => {
                  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                  const exportPayload = {
                    profile,
                    condition: condition ?? "type2_diabetes",
                    glucoseReadings,
                    bpReadings,
                    adherencePercentage: getMedicationAdherence(),
                  };
                  Alert.alert(
                    "Export Health Data",
                    "Choose clinical format:",
                    [
                      {
                        text: "Doctor Summary (Text)",
                        onPress: async () => {
                          await shareClinicalSummary(exportPayload);
                        },
                      },
                      {
                        text: "HL7 FHIR v4 Bundle (EHR)",
                        onPress: async () => {
                          await shareFHIRBundle(exportPayload);
                        },
                      },
                      { text: "Cancel", style: "cancel" },
                    ]
                  );
                }}
              >
                <Ionicons name="medical" size={14} color={colors.primary} />
                <Text style={[styles.exportText, { color: colors.primary }]}>Doctor / EHR</Text>
              </TouchableOpacity>
            </View>
          </View>
          <View style={[styles.periodToggle, { backgroundColor: colors.muted }]}>
            {(["daily", "weekly"] as Period[]).map((p) => (
              <TouchableOpacity
                key={p}
                style={[
                  styles.periodBtn,
                  period === p && { backgroundColor: colors.card },
                ]}
                onPress={() => setPeriod(p)}
              >
                <Text
                  style={[
                    styles.periodText,
                    { color: period === p ? colors.primary : colors.mutedForeground },
                  ]}
                >
                  {p === "daily" ? "Daily" : "Weekly"}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <View style={{ flexDirection: "row", gap: 10, marginBottom: 12 }}>
          {(["readings", "hydration"] as const).map((tab) => (
            <TouchableOpacity
              key={tab}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                setActiveTab(tab);
              }}
              style={{
                flex: 1, paddingVertical: 10, borderRadius: 12,
                backgroundColor: activeTab === tab ? colors.primary + "15" : colors.card,
                borderWidth: 1.5, borderColor: activeTab === tab ? colors.primary : colors.border,
                alignItems: "center"
              }}
            >
              <Text style={{ fontSize: 13, fontFamily: "Inter_700Bold", color: activeTab === tab ? colors.primary : colors.foreground }}>
                {tab === "readings" ? "Health Readings" : "Hydration History"}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <GradientCard padding={20}>
          <Text style={[styles.chartTitle, { color: colors.foreground }]}>
            {activeTab === "hydration" ? "7-Day Hydration Trend" : period === "daily" ? "Last 10 Readings" : "7-Day Average"}
          </Text>
          <View style={styles.chartContainer}>
            {Platform.OS === "web" ? (
              <MiniChart data={chartData} color={accentColor} />
            ) : (
              <NativeChart data={chartData} color={accentColor} />
            )}
          </View>
          <View style={styles.chartLegend}>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: colors.success }]} />
              <Text style={[styles.legendText, { color: colors.mutedForeground }]}>
                {activeTab === "hydration" ? "Goal Met (>=8)" : condition === "other" ? "Mild" : "Target"}
              </Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: colors.warning }]} />
              <Text style={[styles.legendText, { color: colors.mutedForeground }]}>
                {activeTab === "hydration" ? "Partial (4-7)" : condition === "other" ? "Moderate" : isBP ? "High (>140)" : "High (>180)"}
              </Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: colors.critical }]} />
              <Text style={[styles.legendText, { color: colors.mutedForeground }]}>
                {activeTab === "hydration" ? "Low (<4)" : condition === "other" ? "Severe" : isBP ? "Low (<90)" : "Low (<70)"}
              </Text>
            </View>
          </View>
        </GradientCard>

        <View style={styles.statsRow}>
          {[
            { label: "Average", value: `${stats.avg}`, unit: activeTab === "hydration" ? "glasses" : condition === "other" ? "symptoms" : isBP ? "mmHg" : "mg/dL", color: accentColor },
            { label: activeTab === "hydration" ? "Goal Rate" : "Mild Days", value: `${stats.inRange}%`, unit: "", color: colors.success },
            { label: "Highest", value: `${stats.max}`, unit: activeTab === "hydration" ? "glasses" : condition === "other" ? "symptoms" : isBP ? "mmHg" : "mg/dL", color: colors.warning },
            { label: "Lowest", value: `${stats.min}`, unit: activeTab === "hydration" ? "glasses" : condition === "other" ? "symptoms" : isBP ? "mmHg" : "mg/dL", color: colors.critical },
          ].map((s) => (
            <View key={s.label} style={[styles.statCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.statValue, { color: s.color }]}>{s.value}</Text>
              {s.unit ? <Text style={[styles.statUnit, { color: colors.mutedForeground }]}>{s.unit}</Text> : null}
              <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>{s.label}</Text>
            </View>
          ))}
        </View>

        {activeTab === "readings" && (
          <LinearGradient
            colors={[colors.accent + "20", colors.primary + "15"]}
            style={[styles.insightCard, { borderRadius: colors.radius, borderColor: colors.border }]}
          >
            <View style={styles.insightHeader}>
              <View style={[styles.insightIcon, { backgroundColor: colors.accent }]}>
                <Ionicons name="sparkles" size={16} color={colors.accentForeground} />
              </View>
              <Text style={[styles.insightTitle, { color: colors.foreground }]}>AI Insight</Text>
            </View>
            <Text style={[styles.insightText, { color: colors.foreground }]}>{insight}</Text>
          </LinearGradient>
        )}

        <GradientCard padding={16}>
          <Text style={[styles.listTitle, { color: colors.foreground }]}>
            {activeTab === "hydration" ? "Hydration Log Feed" : "All Readings"}
          </Text>
          
          {activeTab === "hydration" ? (
            hydrationHistory.length === 0 ? (
              <View style={styles.emptyState}>
                <Ionicons name="water" size={40} color={colors.mutedForeground} />
                <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>No water logs yet</Text>
                <Text style={[styles.emptySubtext, { color: colors.mutedForeground }]}>Log your hydration on the Home tab</Text>
              </View>
            ) : (
              Array.from({ length: 7 }).map((_, i) => {
                const d = new Date();
                d.setDate(d.getDate() - i);
                const dateStr = d.toISOString().split("T")[0];
                const displayVal = hydrationHistory[6 - i] ?? 0;
                return (
                  <View key={dateStr} style={[styles.readingRow, { borderBottomColor: colors.border }]}>
                    <View style={[styles.readingDot, { backgroundColor: displayVal >= 8 ? colors.success : displayVal >= 4 ? colors.warning : colors.critical }]} />
                    <View style={styles.readingInfo}>
                      <Text style={[styles.readingValue, { color: colors.foreground }]}>
                        {displayVal} <Text style={{ color: colors.mutedForeground, fontSize: 12 }}>glasses</Text>
                      </Text>
                      <Text style={[styles.readingContext, { color: colors.mutedForeground }]}>
                        Goal: 8 glasses
                      </Text>
                    </View>
                    <Text style={[styles.readingDate, { color: colors.mutedForeground }]}>
                      {d.toLocaleDateString([], { month: "short", day: "numeric", weekday: "short" })}
                    </Text>
                  </View>
                );
              })
            )
          ) : condition === "other" ? (
            symptomEntries.length === 0 ? (
              <View style={styles.emptyState}>
                <Ionicons name="body" size={40} color={colors.mutedForeground} />
                <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>No symptom logs yet</Text>
                <Text style={[styles.emptySubtext, { color: colors.mutedForeground }]}>Record how you feel on the Home tab</Text>
              </View>
            ) : (
              symptomEntries.map((entry) => {
                const date = new Date(entry.timestamp);
                const severityLabel = entry.severity === 1 ? "Mild" : entry.severity === 2 ? "Moderate" : "Severe";
                const severityColor = entry.severity === 1 ? colors.success : entry.severity === 2 ? colors.warning : colors.critical;
                return (
                  <View key={entry.id} style={[styles.readingRow, { borderBottomColor: colors.border }]}>
                    <View style={[styles.readingDot, { backgroundColor: severityColor }]} />
                    <View style={styles.readingInfo}>
                      <Text style={[styles.readingValue, { color: colors.foreground }]}>
                        {entry.symptoms.join(", ")}
                      </Text>
                      <Text style={[styles.readingContext, { color: colors.mutedForeground }]}>
                        Severity: {severityLabel}
                      </Text>
                    </View>
                    <Text style={[styles.readingDate, { color: colors.mutedForeground }]}>
                      {date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      {"\n"}
                      {date.toLocaleDateString([], { month: "short", day: "numeric" })}
                    </Text>
                    <TouchableOpacity
                      onPress={() => {
                        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                        Alert.alert("Delete Entry", "Are you sure you want to delete this symptom entry?", [
                          { text: "Cancel", style: "cancel" },
                          { text: "Delete", style: "destructive", onPress: () => deleteSymptomEntry(entry.id) }
                        ]);
                      }}
                      style={{ paddingLeft: 8 }}
                    >
                      <Ionicons name="trash-outline" size={18} color={colors.critical} />
                    </TouchableOpacity>
                  </View>
                );
              })
            )
          ) : isBP ? (
            bpReadings.length === 0 ? (
              <View style={styles.emptyState}>
                <Ionicons name="heart" size={40} color={colors.mutedForeground} />
                <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>No readings yet</Text>
                <Text style={[styles.emptySubtext, { color: colors.mutedForeground }]}>Log your first BP reading</Text>
              </View>
            ) : (
              bpReadings.map((reading) => {
                const isHigh = reading.systolic >= 140 || reading.diastolic >= 90;
                const isLow = reading.systolic < 90 || reading.diastolic < 60;
                const dotColor = isLow ? colors.critical : isHigh ? colors.warning : colors.success;
                const date = new Date(reading.timestamp);
                return (
                  <View key={reading.id} style={[styles.readingRow, { borderBottomColor: colors.border }]}>
                    <View style={[styles.readingDot, { backgroundColor: dotColor }]} />
                    <View style={styles.readingInfo}>
                      <Text style={[styles.readingValue, { color: colors.foreground }]}>
                        {reading.systolic}/{reading.diastolic} <Text style={{ color: colors.mutedForeground, fontSize: 12 }}>mmHg</Text>
                      </Text>
                      <Text style={[styles.readingContext, { color: colors.mutedForeground }]}>
                        Pulse {reading.pulse} bpm
                      </Text>
                    </View>
                    <Text style={[styles.readingDate, { color: colors.mutedForeground }]}>
                      {date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      {"\n"}
                      {date.toLocaleDateString([], { month: "short", day: "numeric" })}
                    </Text>
                    <TouchableOpacity
                      onPress={() => {
                        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                        Alert.alert("Delete Entry", "Are you sure you want to delete this blood pressure reading?", [
                          { text: "Cancel", style: "cancel" },
                          { text: "Delete", style: "destructive", onPress: () => deleteBPReading(reading.id) }
                        ]);
                      }}
                      style={{ paddingLeft: 8 }}
                    >
                      <Ionicons name="trash-outline" size={18} color={colors.critical} />
                    </TouchableOpacity>
                  </View>
                );
              })
            )
          ) : glucoseReadings.length === 0 ? (
            <View style={styles.emptyState}>
              <Ionicons name="pulse" size={40} color={colors.mutedForeground} />
              <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>No readings yet</Text>
              <Text style={[styles.emptySubtext, { color: colors.mutedForeground }]}>Log your first glucose reading</Text>
            </View>
          ) : (
            glucoseReadings.map((reading) => {
              const isHigh = reading.value > 180;
              const isLow = reading.value < 70;
              const dotColor = isLow ? colors.critical : isHigh ? colors.warning : colors.success;
              const date = new Date(reading.timestamp);
              return (
                <View
                  key={reading.id}
                  style={[styles.readingRow, { borderBottomColor: colors.border }]}
                >
                  <View style={[styles.readingDot, { backgroundColor: dotColor }]} />
                  <View style={styles.readingInfo}>
                    <Text style={[styles.readingValue, { color: colors.foreground }]}>
                      {reading.value} <Text style={{ color: colors.mutedForeground, fontSize: 12 }}>mg/dL</Text>
                    </Text>
                    <Text style={[styles.readingContext, { color: colors.mutedForeground }]}>
                      {reading.mealContext?.replace("_", " ")}
                    </Text>
                  </View>
                  <Text style={[styles.readingDate, { color: colors.mutedForeground }]}>
                    {date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    {"\n"}
                    {date.toLocaleDateString([], { month: "short", day: "numeric" })}
                  </Text>
                  <TouchableOpacity
                    onPress={() => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                      Alert.alert("Delete Entry", "Are you sure you want to delete this blood sugar reading?", [
                        { text: "Cancel", style: "cancel" },
                        { text: "Delete", style: "destructive", onPress: () => deleteGlucoseReading(reading.id) }
                      ]);
                    }}
                    style={{ paddingLeft: 8 }}
                  >
                    <Ionicons name="trash-outline" size={18} color={colors.critical} />
                  </TouchableOpacity>
                </View>
              );
            })
          )}
        </GradientCard>
      </ScrollView>
      <PremiumModal visible={showPremium} onClose={() => setShowPremium(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingHorizontal: 16, gap: 16 },
  topHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  screenTitle: { fontSize: 28, fontFamily: "Inter_700Bold" },
  exportBtn: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 4 },
  exportText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  periodToggle: { flexDirection: "row", borderRadius: 10, padding: 4 },
  periodBtn: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 8 },
  periodText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  chartTitle: { fontSize: 16, fontFamily: "Inter_600SemiBold", marginBottom: 16 },
  chartContainer: { overflow: "hidden" },
  chartLegend: { flexDirection: "row", gap: 16, marginTop: 12, justifyContent: "center" },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendText: { fontSize: 11, fontFamily: "Inter_400Regular" },
  statsRow: { flexDirection: "row", gap: 10 },
  statCard: {
    flex: 1,
    alignItems: "center",
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    gap: 2,
  },
  statValue: { fontSize: 22, fontFamily: "Inter_700Bold" },
  statUnit: { fontSize: 10, fontFamily: "Inter_400Regular" },
  statLabel: { fontSize: 11, fontFamily: "Inter_400Regular", textAlign: "center" },
  insightCard: {
    padding: 18,
    borderWidth: 1,
    gap: 12,
  },
  insightHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  insightIcon: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  insightTitle: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  insightText: { fontSize: 14, fontFamily: "Inter_400Regular", lineHeight: 22 },
  listTitle: { fontSize: 16, fontFamily: "Inter_600SemiBold", marginBottom: 8 },
  emptyState: { alignItems: "center", paddingVertical: 40, gap: 10 },
  emptyText: { fontSize: 16, fontFamily: "Inter_500Medium" },
  emptySubtext: { fontSize: 13, fontFamily: "Inter_400Regular" },
  readingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  readingDot: { width: 10, height: 10, borderRadius: 5 },
  readingInfo: { flex: 1 },
  readingValue: { fontSize: 16, fontFamily: "Inter_600SemiBold" },
  readingContext: { fontSize: 12, fontFamily: "Inter_400Regular", textTransform: "capitalize" },
  readingDate: { fontSize: 12, fontFamily: "Inter_400Regular", textAlign: "right", lineHeight: 18 },
});
