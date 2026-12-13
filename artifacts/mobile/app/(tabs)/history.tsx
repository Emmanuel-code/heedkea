import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import React, { useCallback, useMemo, useState, useEffect } from "react";
import {
  Alert,
  Dimensions,
  FlatList,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path, Circle, Line, Defs, LinearGradient as SvgLinearGradient, Stop } from "react-native-svg";
import { GradientCard } from "@/components/GradientCard";
import { useApp } from "@/context/AppContext";
import { useColors } from "@/hooks/useColors";
import { tabScrollPaddingBottom } from "@/constants/layout";
import * as Haptics from "expo-haptics";
import { getHydrationHistory, HydrationDay } from "@/lib/hydration";
import * as FileSystem from "expo-file-system";
import * as Sharing from "expo-sharing";
import { convertToDisplay } from "@/lib/units";
import { shareClinicalSummary } from "@/services/clinicalExportService";

const { width } = Dimensions.get("window");
const CHART_WIDTH = width - 64;
const CHART_HEIGHT = 140;

// Period means a real calendar window. "all" removes the old 7-day
// amputation: the FlatList is virtualized, so full history is fine.
type Period = "today" | "week" | "month" | "all";
const PERIOD_DAYS: Record<Period, number | null> = { today: 1, week: 7, month: 30, all: null };
const PERIOD_LABEL: Record<Period, string> = {
  today: "Today", week: "Last 7 Days", month: "Last 30 Days", all: "All Time",
};

function startOfLocalDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function csvCell(v: unknown): string {
  const s = v == null ? "" : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function MiniChart({ data, color, low, high }: { data: number[]; color: string; low: number; high: number }) {
  if (data.length < 2) return null;
  const min = Math.min(...data, low) - 10;
  const max = Math.max(...data, high) + 10;
  const range = Math.max(max - min, 1);
  const points = data.map((val, i) => ({
    x: (i / (data.length - 1)) * CHART_WIDTH,
    y: CHART_HEIGHT - ((val - min) / range) * CHART_HEIGHT,
  }));
  const pathD = points.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
  const areaD = `${pathD} L ${points[points.length - 1].x.toFixed(1)} ${CHART_HEIGHT} L 0 ${CHART_HEIGHT} Z`;
  const highY = CHART_HEIGHT - ((high - min) / range) * CHART_HEIGHT;
  const lowY = CHART_HEIGHT - ((low - min) / range) * CHART_HEIGHT;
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
          <Line x1={0} y1={highY} x2={CHART_WIDTH} y2={highY} stroke="rgba(245,158,11,0.6)" strokeWidth={1} strokeDasharray="4,4" />
        )}
        {lowY > 0 && lowY < CHART_HEIGHT && (
          <Line x1={0} y1={lowY} x2={CHART_WIDTH} y2={lowY} stroke="rgba(239,68,68,0.6)" strokeWidth={1} strokeDasharray="4,4" />
        )}
      </Svg>
    </View>
  );
}

function NativeChart({ data, low, high }: { data: number[]; low: number; high: number }) {
  const colors = useColors();
  if (data.length < 2) return (
    <View style={[nativeChartStyles.empty, { backgroundColor: colors.muted }]}>
      <Text style={[nativeChartStyles.emptyText, { color: colors.mutedForeground }]}>Not enough data in this period</Text>
    </View>
  );
  const min = Math.max(0, Math.min(...data, low) - 10);
  const max = Math.max(...data, high) + 10;
  const range = Math.max(max - min, 1);
  return (
    <View style={[nativeChartStyles.container, { height: CHART_HEIGHT }]}>
      {data.map((val, i) => {
        const barHeight = Math.max(((val - min) / range) * CHART_HEIGHT, 3);
        const barColor = val > high ? colors.warning : val < low ? colors.critical : colors.success;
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

type Row =
  | { kind: "glucose"; id: string; timestamp: number; value: number; mealContext?: string; notes?: string }
  | { kind: "bp"; id: string; timestamp: number; systolic: number; diastolic: number; pulse?: number; notes?: string }
  | { kind: "symptom"; id: string; timestamp: number; symptoms: string[]; severity: 1 | 2 | 3 }
  | { kind: "hydration"; id: string; timestamp: number; glasses: number }
  | { kind: "event"; id: string; timestamp: number; eventKind: string; label: string; detail: string };

export default function HistoryScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const {
    glucoseReadings, bpReadings, symptomEntries, condition, getConditionConfig, profile,
    deleteGlucoseReading, deleteBPReading, deleteSymptomEntry, getMedicationAdherence, pendingSyncCount,
    healthEvents, medications,
  } = useApp();
  const condConfig = getConditionConfig();
  const [period, setPeriod] = useState<Period>("week");
  const [activeTab, setActiveTab] = useState<"readings" | "hydration">("readings");
  const [hydrationDays, setHydrationDays] = useState<HydrationDay[]>([]);
  const [exporting, setExporting] = useState(false);

  const isBP = condition === "hypertension" || condition === "hypotension";
  const accentColor = condConfig.accentColor;
  const unit = profile.glucoseUnit;

  useEffect(() => {
    getHydrationHistory(PERIOD_DAYS[period])
      .then(setHydrationDays)
      .catch(() => setHydrationDays([]));
  }, [period]);

  const windowStart = useMemo(() => {
    const days = PERIOD_DAYS[period];
    if (days === null) return 0;
    return startOfLocalDay(Date.now()) - (days - 1) * 86400000;
  }, [period]);

  const inWindow = useCallback(
    (ts: number) => ts >= windowStart,
    [windowStart]
  );

  // Rows for the list, newest first, filtered to the selected period.
  const rows = useMemo<Row[]>(() => {
    if (activeTab === "hydration") {
      return hydrationDays
        .filter((d) => period === "all" ? d.glasses > 0 : true)
        .map((d) => ({
          kind: "hydration" as const,
          id: `hydration-${d.dateKey}`,
          timestamp: d.timestamp,
          glasses: d.glasses,
        }))
        .filter((r) => inWindow(r.timestamp))
        .reverse();
    }
    // Unified timeline: everything logged appears here, whatever the
    // primary condition — logged data must never seem to vanish.
    const list: Row[] = [];
    for (const r of glucoseReadings) if (inWindow(r.timestamp)) list.push({ kind: "glucose", ...r });
    for (const r of bpReadings) if (inWindow(r.timestamp)) list.push({ kind: "bp", ...r });
    for (const e of symptomEntries) if (inWindow(e.timestamp)) list.push({ kind: "symptom", ...e });
    for (const e of healthEvents) {
      if (!inWindow(e.timestamp)) continue;
      list.push({
        kind: "event", id: e.id, timestamp: e.timestamp, eventKind: e.kind,
        label: e.kind === "meal" ? `Meal${e.food ? `: ${e.food}` : ""}`
          : e.kind === "insulin" ? `Insulin ${e.insulinDose ?? ""} units${e.insulinType ? ` (${e.insulinType.replace(/_/g, " ")})` : ""}`
          : `HbA1c ${e.a1cValue ?? ""}%`,
        detail: e.kind === "meal" && e.carbsGrams ? `${e.carbsGrams}g carbs` : e.notes ?? "",
      });
    }
    return list.sort((a, b) => b.timestamp - a.timestamp);
  }, [activeTab, hydrationDays, symptomEntries, bpReadings, glucoseReadings, healthEvents, inWindow]);

  // Chart/stats use only the primary metric rows.
  const primaryRows = useMemo(() => {
    if (activeTab === "hydration") return rows;
    const kind = condition === "other" ? "symptom" : isBP ? "bp" : "glucose";
    return rows.filter((r) => r.kind === kind);
  }, [rows, activeTab, condition, isBP]);

  // Chart thresholds per metric, in display units.
  const thresholds = useMemo(() => {
    if (activeTab === "hydration") return { low: 4, high: 8, unitLabel: "glasses" };
    if (condition === "other") return { low: 1, high: 3, unitLabel: "symptoms" };
    if (isBP) return { low: 90, high: 140, unitLabel: "mmHg" };
    return {
      low: convertToDisplay(profile.lowThreshold, unit),
      high: convertToDisplay(profile.highThreshold, unit),
      unitLabel: unit,
    };
  }, [activeTab, condition, isBP, profile.lowThreshold, profile.highThreshold, unit]);

  const chartData = useMemo(() => {
    if (activeTab === "hydration") {
      return hydrationDays.slice(-31).map((d) => d.glasses);
    }
    const valueOf = (r: Row): number =>
      r.kind === "glucose" ? convertToDisplay(r.value, unit)
      : r.kind === "bp" ? r.systolic
      : r.kind === "symptom" ? r.symptoms.length
      : r.kind === "hydration" ? r.glasses
      : 0;
    if (period === "today") {
      return primaryRows.slice(0, 12).map(valueOf).reverse();
    }
    // Daily averages across the 7 local days (days with no data are skipped,
    // not plotted as zero).
    const byDay = new Map<number, number[]>();
    for (const r of primaryRows) {
      const day = startOfLocalDay(r.timestamp);
      const arr = byDay.get(day) ?? [];
      arr.push(valueOf(r));
      byDay.set(day, arr);
    }
    return [...byDay.entries()]
      .sort((a, b) => a[0] - b[0])
      .slice(-31) // chart: most recent 31 days; list: everything
      .map(([, vals]) => Math.round((vals.reduce((s, v) => s + v, 0) / vals.length) * 10) / 10);
  }, [activeTab, period, hydrationDays, primaryRows, unit]);

  const stats = useMemo(() => {
    const vals = primaryRows.map((r) =>
      r.kind === "glucose" ? convertToDisplay(r.value, unit)
      : r.kind === "bp" ? r.systolic
      : r.kind === "symptom" ? r.symptoms.length
      : r.kind === "hydration" ? r.glasses
      : 0
    );
    if (!vals.length) return { avg: 0, min: 0, max: 0, inRange: 0, count: 0 };
    const avg = Math.round((vals.reduce((s, v) => s + v, 0) / vals.length) * 10) / 10;
    const inRangeCount = primaryRows.filter((r) => {
      if (r.kind === "glucose") return r.value >= profile.lowThreshold && r.value <= profile.highThreshold;
      if (r.kind === "bp") return r.systolic < profile.bpSystolicTarget && r.diastolic < profile.bpDiastolicTarget;
      if (r.kind === "symptom") return r.severity === 1;
      return r.kind === "hydration" ? r.glasses >= 8 : false;
    }).length;
    return {
      avg,
      min: Math.min(...vals),
      max: Math.max(...vals),
      inRange: Math.round((inRangeCount / primaryRows.length) * 100),
      count: primaryRows.length,
    };
  }, [primaryRows, unit, profile.lowThreshold, profile.highThreshold, profile.bpSystolicTarget, profile.bpDiastolicTarget]);

  // Honest, data-derived summary. No canned/AI text.
  const summary = useMemo(() => {
    const periodLabel = period === "today" ? "today" : period === "all" ? "in your full history" : `in the last ${PERIOD_DAYS[period]} days`;
    if (stats.count === 0) return `No readings logged ${periodLabel}. Log a reading and your summary will appear here.`;
    if (activeTab === "hydration") {
      return `You logged hydration on ${stats.count} day${stats.count === 1 ? "" : "s"} ${periodLabel}, averaging ${stats.avg} glasses. You met the 8-glass goal on ${stats.inRange}% of those days.`;
    }
    if (condition === "other") {
      return `You logged ${stats.count} symptom entr${stats.count === 1 ? "y" : "ies"} ${periodLabel}, averaging ${stats.avg} symptoms per entry. ${stats.inRange}% were marked mild.`;
    }
    if (isBP) {
      return `You logged ${stats.count} blood pressure reading${stats.count === 1 ? "" : "s"} ${periodLabel}. Average systolic was ${stats.avg} mmHg (range ${stats.min}–${stats.max}), and ${stats.inRange}% were below your ${profile.bpSystolicTarget}/${profile.bpDiastolicTarget} target.`;
    }
    return `You logged ${stats.count} glucose reading${stats.count === 1 ? "" : "s"} ${periodLabel}. Average was ${stats.avg} ${unit} (range ${stats.min}–${stats.max} ${unit}), and ${stats.inRange}% were within your ${thresholds.low}–${thresholds.high} ${unit} target range.`;
  }, [stats, period, activeTab, condition, isBP, unit, thresholds, profile.bpSystolicTarget, profile.bpDiastolicTarget]);

  // Real CSV export of the user's own data. Free for everyone.
  const exportCSV = useCallback(async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const lines: string[] = [
        ["type", "date_iso", "value", "unit", "secondary_value", "secondary_unit", "context", "notes"].map(csvCell).join(","),
      ];
      const sortedGlucose = [...glucoseReadings].sort((a, b) => a.timestamp - b.timestamp);
      for (const r of sortedGlucose) {
        lines.push([
          "glucose", new Date(r.timestamp).toISOString(),
          convertToDisplay(r.value, unit), unit, r.value, "mg/dL",
          r.mealContext ?? "", r.notes ?? "",
        ].map(csvCell).join(","));
      }
      const sortedBP = [...bpReadings].sort((a, b) => a.timestamp - b.timestamp);
      for (const r of sortedBP) {
        lines.push([
          "blood_pressure", new Date(r.timestamp).toISOString(),
          r.systolic, "mmHg systolic", r.diastolic, "mmHg diastolic",
          r.pulse ? `pulse ${r.pulse} bpm` : "", r.notes ?? "",
        ].map(csvCell).join(","));
      }
      const sortedSymptoms = [...symptomEntries].sort((a, b) => a.timestamp - b.timestamp);
      for (const e of sortedSymptoms) {
        lines.push([
          "symptoms", new Date(e.timestamp).toISOString(),
          e.severity, "severity 1-3", "", "",
          e.symptoms.join("; "), e.notes ?? "",
        ].map(csvCell).join(","));
      }
      for (const e of [...healthEvents].sort((a, b) => a.timestamp - b.timestamp)) {
        lines.push([
          e.kind, new Date(e.timestamp).toISOString(),
          e.kind === "insulin" ? e.insulinDose ?? "" : e.kind === "meal" ? e.carbsGrams ?? "" : e.a1cValue ?? "",
          e.kind === "insulin" ? "units" : e.kind === "meal" ? "g carbs" : "% HbA1c",
          "", "", e.insulinType ?? e.food ?? "", e.notes ?? "",
        ].map(csvCell).join(","));
      }
      const hyd = await getHydrationHistory(null).catch(() => []);
      for (const d of hyd) {
        if (d.glasses > 0) lines.push([
          "hydration", new Date(d.timestamp).toISOString(), d.glasses, "glasses", "", "", "", "",
        ].map(csvCell).join(","));
      }
      for (const m of medications) {
        lines.push([
          "medication", "", m.dosage ?? "", "", "", "",
          `${m.name} · ${m.frequency ?? ""} · ${(m.times ?? []).join(" ")}`, "",
        ].map(csvCell).join(","));
      }
      if (lines.length === 1) {
        Alert.alert("Nothing to export", "Log a reading first, then export your data.");
        return;
      }
      const filename = `heedkea_export_${new Date().toISOString().split("T")[0]}.csv`;
      const uri = `${FileSystem.cacheDirectory}${filename}`;
      await FileSystem.writeAsStringAsync(uri, lines.join("\n"), { encoding: FileSystem.EncodingType.UTF8 });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: "text/csv", dialogTitle: "Export your HEEDKEA data" });
      } else {
        Alert.alert("Export saved", `Your CSV was saved to:\n${uri}`);
      }
    } catch {
      Alert.alert("Export failed", "HEEDKEA could not create the CSV file. Please try again.");
    } finally {
      setExporting(false);
    }
  }, [exporting, glucoseReadings, bpReadings, symptomEntries, unit, healthEvents, medications]);

  const confirmDelete = useCallback((label: string, onDelete: () => void) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    Alert.alert("Delete entry", `Delete this ${label}? This cannot be undone.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: onDelete },
    ]);
  }, []);

  const renderRow = useCallback(({ item }: { item: Row }) => {
    const date = new Date(item.timestamp);
    const dateText = `${date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}\n${date.toLocaleDateString([], { month: "short", day: "numeric" })}`;
    let dotColor = colors.success;
    let value: React.ReactNode = null;
    let context = "";
    let onDelete: (() => void) | null = null;
    let deleteLabel = "entry";
    if (item.kind === "glucose") {
      dotColor = item.value < profile.lowThreshold ? colors.critical : item.value > profile.highThreshold ? colors.warning : colors.success;
      value = <>{convertToDisplay(item.value, unit)} <Text style={{ color: colors.mutedForeground, fontSize: 12 }}>{unit}</Text></>;
      context = item.mealContext?.replace(/_/g, " ") ?? "";
      onDelete = () => deleteGlucoseReading(item.id);
      deleteLabel = "glucose reading";
    } else if (item.kind === "bp") {
      const isHigh = item.systolic >= 140 || item.diastolic >= 90;
      const isLow = item.systolic < 90 || item.diastolic < 60;
      dotColor = isLow ? colors.critical : isHigh ? colors.warning : colors.success;
      value = <>{item.systolic}/{item.diastolic} <Text style={{ color: colors.mutedForeground, fontSize: 12 }}>mmHg</Text></>;
      context = item.pulse ? `Pulse ${item.pulse} bpm` : "";
      onDelete = () => deleteBPReading(item.id);
      deleteLabel = "blood pressure reading";
    } else if (item.kind === "symptom") {
      dotColor = item.severity === 1 ? colors.success : item.severity === 2 ? colors.warning : colors.critical;
      value = item.symptoms.join(", ");
      context = `Severity: ${item.severity === 1 ? "Mild" : item.severity === 2 ? "Moderate" : "Severe"}`;
      onDelete = () => deleteSymptomEntry(item.id);
      deleteLabel = "symptom entry";
    } else if (item.kind === "hydration") {
      dotColor = item.glasses >= 8 ? colors.success : item.glasses >= 4 ? colors.warning : colors.critical;
      value = <>{item.glasses} <Text style={{ color: colors.mutedForeground, fontSize: 12 }}>glasses</Text></>;
      context = "Goal: 8 glasses";
    } else {
      dotColor = colors.primary;
      value = item.label;
      context = item.detail;
    }
    return (
      <View style={[styles.readingRow, { borderBottomColor: colors.border, backgroundColor: colors.card, paddingHorizontal: 16 }]}>
        <View style={[styles.readingDot, { backgroundColor: dotColor }]} />
        <View style={styles.readingInfo}>
          <Text style={[styles.readingValue, { color: colors.foreground }]}>{value}</Text>
          {context ? <Text style={[styles.readingContext, { color: colors.mutedForeground }]}>{context}</Text> : null}
        </View>
        <Text style={[styles.readingDate, { color: colors.mutedForeground }]}>{dateText}</Text>
        {onDelete && (
          <TouchableOpacity
            onPress={() => confirmDelete(deleteLabel, onDelete!)}
            style={{ padding: 8, minWidth: 48, minHeight: 48, justifyContent: "center", alignItems: "center" }}
            accessibilityRole="button"
            accessibilityLabel={`Delete ${deleteLabel}`}
          >
            <Ionicons name="trash-outline" size={18} color={colors.critical} />
          </TouchableOpacity>
        )}
      </View>
    );
  }, [colors, profile.lowThreshold, profile.highThreshold, unit, deleteGlucoseReading, deleteBPReading, deleteSymptomEntry, confirmDelete]);

  const topPad = Platform.OS === "web" ? 67 : 0;
  const periodLabel = PERIOD_LABEL[period];

  const header = (
    <View style={{ gap: 16 }}>
      <View style={[styles.topHeader, { paddingTop: insets.top + 8, flexDirection: "column", alignItems: "stretch", gap: 12 }]}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.screenTitle, { color: colors.foreground }]}>History</Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginTop: 4, flexWrap: "wrap" }}>
            <TouchableOpacity
              style={[styles.exportBtn, { minHeight: 48 }]}
              onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); exportCSV(); }}
              accessibilityRole="button"
              accessibilityLabel="Export your data as CSV"
            >
              <Ionicons name="share-outline" size={16} color={colors.accent} />
              <Text style={[styles.exportText, { color: colors.accent }]}>{exporting ? "Exporting…" : "Export CSV (free)"}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.exportBtn, { minHeight: 48 }]}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                shareClinicalSummary({
                  profile,
                  condition: condition ?? "type2_diabetes",
                  glucoseReadings,
                  bpReadings,
                  adherencePercentage: getMedicationAdherence(),
                }).then((r: any) => {
                  if (r && r.ok === false) Alert.alert("Doctor summary not shared", r.message || "The summary could not be created. Please try again.");
                }).catch(() => Alert.alert("Doctor summary not shared", "The summary could not be created. Please try again."));
              }}
              accessibilityRole="button"
              accessibilityLabel="Share doctor summary"
            >
              <Ionicons name="medical" size={14} color={colors.primary} />
              <Text style={[styles.exportText, { color: colors.primary }]}>Doctor Summary</Text>
            </TouchableOpacity>
          </View>
        </View>
        <View style={[styles.periodToggle, { backgroundColor: colors.muted }]}>
          {([["today", "Today"], ["week", "7 Days"], ["month", "30 Days"], ["all", "All"]] as [Period, string][]).map(([p, label]) => (
            <TouchableOpacity
              key={p}
              style={[styles.periodBtn, period === p && { backgroundColor: colors.card }]}
              onPress={() => setPeriod(p)}
              accessibilityRole="button"
              accessibilityState={{ selected: period === p }}
              accessibilityLabel={`Show ${label}`}
            >
              <Text style={[styles.periodText, { color: period === p ? colors.primary : colors.mutedForeground }]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {pendingSyncCount > 0 && (
        <Text style={{ fontSize: 13, fontFamily: "Inter_500Medium", color: colors.warning }}>
          {pendingSyncCount} change{pendingSyncCount === 1 ? "" : "s"} waiting to sync to your account. They are saved on this phone and will upload when you are online and signed in.
        </Text>
      )}

      <View style={{ flexDirection: "row", gap: 10 }}>
        {([["readings", "Health Readings"], ["hydration", "Hydration"]] as const).map(([tab, label]) => (
          <TouchableOpacity
            key={tab}
            onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); setActiveTab(tab); }}
            style={{
              flex: 1, paddingVertical: 12, minHeight: 48, borderRadius: 12,
              backgroundColor: activeTab === tab ? colors.primary + "15" : colors.card,
              borderWidth: 1.5, borderColor: activeTab === tab ? colors.primary : colors.border,
              alignItems: "center", justifyContent: "center",
            }}
            accessibilityRole="button"
            accessibilityState={{ selected: activeTab === tab }}
          >
            <Text style={{ fontSize: 13, fontFamily: "Inter_700Bold", color: activeTab === tab ? colors.primary : colors.foreground }}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <GradientCard padding={20}>
        <Text style={[styles.chartTitle, { color: colors.foreground }]}>
          {activeTab === "hydration" ? `Hydration — ${periodLabel}` : `${periodLabel}${period !== "today" ? " (daily averages)" : ""}`}
        </Text>
        <View style={styles.chartContainer}>
          {Platform.OS === "web" ? (
            <MiniChart data={chartData} color={accentColor} low={thresholds.low} high={thresholds.high} />
          ) : (
            <NativeChart data={chartData} low={thresholds.low} high={thresholds.high} />
          )}
        </View>
        <View style={styles.chartLegend}>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: colors.success }]} />
            <Text style={[styles.legendText, { color: colors.mutedForeground }]}>In target</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: colors.warning }]} />
            <Text style={[styles.legendText, { color: colors.mutedForeground }]}>Above {thresholds.high} {thresholds.unitLabel}</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: colors.critical }]} />
            <Text style={[styles.legendText, { color: colors.mutedForeground }]}>Below {thresholds.low} {thresholds.unitLabel}</Text>
          </View>
        </View>
      </GradientCard>

      <View style={styles.statsRow}>
        {[
          { label: "Average", value: stats.count ? `${stats.avg}` : "—", unit: stats.count ? thresholds.unitLabel : "", color: accentColor },
          { label: activeTab === "hydration" ? "Goal Rate" : condition === "other" ? "Mild Entries" : "In Target", value: stats.count ? `${stats.inRange}%` : "—", unit: "", color: colors.success },
          { label: "Highest", value: stats.count ? `${stats.max}` : "—", unit: stats.count ? thresholds.unitLabel : "", color: colors.warning },
          { label: "Lowest", value: stats.count ? `${stats.min}` : "—", unit: stats.count ? thresholds.unitLabel : "", color: colors.critical },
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
            <Ionicons name="calculator" size={16} color={colors.accentForeground} />
          </View>
          <Text style={[styles.insightTitle, { color: colors.foreground }]}>Summary of Your Logged Data</Text>
        </View>
        <Text style={[styles.insightText, { color: colors.foreground }]}>{summary}</Text>
        <Text style={{ fontSize: 12, fontFamily: "Inter_400Regular", color: colors.mutedForeground }}>
          Calculated on this device from your readings — not AI and not medical advice.
        </Text>
      </LinearGradient>

      <Text style={[styles.listTitle, { color: colors.foreground, marginBottom: 0 }]}>
        {activeTab === "hydration" ? `Hydration — ${periodLabel}` : `Readings — ${periodLabel}`}
      </Text>
    </View>
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <FlatList
        data={rows}
        keyExtractor={(r) => `${r.kind}-${r.id}`}
        renderItem={renderRow}
        ListHeaderComponent={header}
        ListEmptyComponent={
          <View style={[styles.emptyState, { backgroundColor: colors.card, borderRadius: 16, marginTop: 8 }]}>
            <Ionicons name="pulse" size={40} color={colors.mutedForeground} />
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>No readings {period === "today" ? "today" : period === "all" ? "yet" : `in the last ${PERIOD_DAYS[period]} days`}</Text>
            <Text style={[styles.emptySubtext, { color: colors.mutedForeground }]}>Log a reading, or switch the period above.</Text>
          </View>
        }
        contentContainerStyle={[
          styles.content,
          { paddingBottom: tabScrollPaddingBottom(insets.bottom), paddingTop: topPad },
        ]}
        showsVerticalScrollIndicator={false}
        initialNumToRender={14}
        maxToRenderPerBatch={14}
        windowSize={7}
        removeClippedSubviews={Platform.OS === "android"}
      />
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
  periodBtn: { flex: 1, minHeight: 48, alignItems: "center", justifyContent: "center", paddingHorizontal: 8, borderRadius: 8 },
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
