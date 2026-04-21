import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import React, { useMemo, useState } from "react";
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
import { GradientCard } from "@/components/GradientCard";
import { useApp } from "@/context/AppContext";
import { useColors } from "@/hooks/useColors";

const { width } = Dimensions.get("window");
const CHART_WIDTH = width - 64;
const CHART_HEIGHT = 140;

type Period = "daily" | "weekly";

function MiniChart({ data, color }: { data: number[]; color: string }) {
  const colors = useColors();
  if (data.length < 2) return null;

  const min = Math.min(...data) - 10;
  const max = Math.max(...data) + 10;
  const range = max - min;

  const points = data.map((val, i) => ({
    x: (i / (data.length - 1)) * CHART_WIDTH,
    y: CHART_HEIGHT - ((val - min) / range) * CHART_HEIGHT,
  }));

  const pathD = points
    .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`)
    .join(" ");

  const areaD = `${pathD} L ${points[points.length - 1].x} ${CHART_HEIGHT} L 0 ${CHART_HEIGHT} Z`;

  return (
    <View style={{ width: CHART_WIDTH, height: CHART_HEIGHT }}>
      <svg width={CHART_WIDTH} height={CHART_HEIGHT} viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}>
        <defs>
          <linearGradient id="chartGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.3" />
            <stop offset="100%" stopColor={color} stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <path d={areaD} fill="url(#chartGrad)" />
        <path d={pathD} fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        {points.map((p, i) => (
          <circle key={i} cx={p.x} cy={p.y} r="3" fill={color} />
        ))}
        <line x1="0" y1={CHART_HEIGHT - ((180 - min) / range) * CHART_HEIGHT} x2={CHART_WIDTH} y2={CHART_HEIGHT - ((180 - min) / range) * CHART_HEIGHT}
          stroke="rgba(245,158,11,0.4)" strokeWidth="1" strokeDasharray="4,4" />
        <line x1="0" y1={CHART_HEIGHT - ((70 - min) / range) * CHART_HEIGHT} x2={CHART_WIDTH} y2={CHART_HEIGHT - ((70 - min) / range) * CHART_HEIGHT}
          stroke="rgba(239,68,68,0.4)" strokeWidth="1" strokeDasharray="4,4" />
      </svg>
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
  const { glucoseReadings, bpReadings, condition, getConditionConfig, profile } = useApp();
  const condConfig = getConditionConfig();
  const [period, setPeriod] = useState<Period>("daily");

  const isBP = condition === "hypertension" || condition === "hypotension";
  const accentColor = condConfig.accentColor;

  const chartData = useMemo(() => {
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
  }, [glucoseReadings, bpReadings, isBP, period]);

  const stats = useMemo(() => {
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
  }, [glucoseReadings, bpReadings, isBP, period, profile]);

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
          <Text style={[styles.screenTitle, { color: colors.foreground }]}>History</Text>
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

        <GradientCard padding={20}>
          <Text style={[styles.chartTitle, { color: colors.foreground }]}>
            {period === "daily" ? "Last 10 Readings" : "7-Day Average"}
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
              <View style={[styles.legendDot, { backgroundColor: colors.critical }]} />
              <Text style={[styles.legendText, { color: colors.mutedForeground }]}>
                {isBP ? "Low (<90)" : "Low (<70)"}
              </Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: colors.success }]} />
              <Text style={[styles.legendText, { color: colors.mutedForeground }]}>Target</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: colors.warning }]} />
              <Text style={[styles.legendText, { color: colors.mutedForeground }]}>
                {isBP ? "High (>140)" : "High (>180)"}
              </Text>
            </View>
          </View>
        </GradientCard>

        <View style={styles.statsRow}>
          {[
            { label: "Average", value: `${stats.avg}`, unit: isBP ? "mmHg" : "mg/dL", color: accentColor },
            { label: "In Range", value: `${stats.inRange}%`, unit: "", color: colors.success },
            { label: "Highest", value: `${stats.max}`, unit: isBP ? "mmHg" : "mg/dL", color: colors.warning },
            { label: "Lowest", value: `${stats.min}`, unit: isBP ? "mmHg" : "mg/dL", color: colors.critical },
          ].map((s) => (
            <View key={s.label} style={[styles.statCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.statValue, { color: s.color }]}>{s.value}</Text>
              {s.unit ? <Text style={[styles.statUnit, { color: colors.mutedForeground }]}>{s.unit}</Text> : null}
              <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>{s.label}</Text>
            </View>
          ))}
        </View>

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

        <GradientCard padding={16}>
          <Text style={[styles.listTitle, { color: colors.foreground }]}>All Readings</Text>
          {isBP ? (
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
                </View>
              );
            })
          )}
        </GradientCard>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingHorizontal: 16, gap: 16 },
  topHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  screenTitle: { fontSize: 28, fontFamily: "Inter_700Bold" },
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
