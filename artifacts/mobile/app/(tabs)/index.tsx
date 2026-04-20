import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import React, { useEffect, useRef } from "react";
import {
  Animated,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AlertBanner } from "@/components/AlertBanner";
import { AIChatBubble } from "@/components/AIChatBubble";
import { GradientCard } from "@/components/GradientCard";
import { RiskGauge } from "@/components/RiskGauge";
import { TrendArrow } from "@/components/TrendArrow";
import { useApp } from "@/context/AppContext";
import { useColors } from "@/hooks/useColors";

function TimeAgo({ timestamp }: { timestamp: number }) {
  const diff = Date.now() - timestamp;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return <Text>Just now</Text>;
  if (mins < 60) return <Text>{mins}m ago</Text>;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return <Text>{hrs}h ago</Text>;
  return <Text>{Math.floor(hrs / 24)}d ago</Text>;
}

function getBPCategory(systolic: number, diastolic: number): { label: string; color: string } {
  if (systolic >= 180 || diastolic >= 120) return { label: "Crisis", color: "#DC2626" };
  if (systolic >= 140 || diastolic >= 90) return { label: "High", color: "#EF4444" };
  if (systolic >= 130 || diastolic >= 80) return { label: "Elevated", color: "#F59E0B" };
  if (systolic < 90 || diastolic < 60) return { label: "Low", color: "#8B5CF6" };
  return { label: "Normal", color: "#10B981" };
}

function getGlucoseCategory(value: number, low: number, high: number): { label: string; color: string } {
  if (value < low - 15) return { label: "Critically Low", color: "#DC2626" };
  if (value < low) return { label: "Low", color: "#EF4444" };
  if (value > high + 40) return { label: "Very High", color: "#DC2626" };
  if (value > high) return { label: "High", color: "#F59E0B" };
  return { label: "In Range", color: "#10B981" };
}

export default function DashboardScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const {
    profile,
    alerts,
    markAlertRead,
    condition,
    getConditionConfig,
    glucoseReadings,
    bpReadings,
    getLatestGlucose,
    getLatestBP,
    getGlucoseTrend,
    getBPTrend,
    getPrimaryRiskLevel,
    getMedicationAdherence,
    isOffline,
  } = useApp();

  const condConfig = getConditionConfig();
  const isBP = condition === "hypertension" || condition === "hypotension";
  const accentColor = condConfig.accentColor;

  const latestGlucose = getLatestGlucose();
  const latestBP = getLatestBP();
  const glucoseTrend = getGlucoseTrend();
  const bpTrend = getBPTrend();
  const riskLevel = getPrimaryRiskLevel();
  const adherence = getMedicationAdherence();
  const unreadAlerts = alerts.filter((a) => !a.read);

  const pulseAnim = useRef(new Animated.Value(1)).current;

  const isAbnormal = isBP
    ? latestBP && (latestBP.systolic >= 140 || latestBP.systolic < 90)
    : latestGlucose && (latestGlucose.value < profile.lowThreshold || latestGlucose.value > profile.highThreshold);

  useEffect(() => {
    if (isAbnormal) {
      const loop = Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, { toValue: 1.03, duration: 700, useNativeDriver: true }),
          Animated.timing(pulseAnim, { toValue: 1, duration: 700, useNativeDriver: true }),
        ])
      );
      loop.start();
      return () => loop.stop();
    }
    pulseAnim.setValue(1);
  }, [isAbnormal]);

  const today = new Date().toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";

  // Stats for glucose
  const inRangeCount = glucoseReadings.filter(
    (r) => r.value >= profile.lowThreshold && r.value <= profile.highThreshold
  ).length;
  const inRangePct = glucoseReadings.length > 0
    ? Math.round((inRangeCount / glucoseReadings.length) * 100)
    : 0;
  const avgGlucose = glucoseReadings.length > 0
    ? Math.round(glucoseReadings.slice(0, 10).reduce((s, r) => s + r.value, 0) / Math.min(glucoseReadings.length, 10))
    : 0;

  // Stats for BP
  const recentBPs = bpReadings.slice(0, 10);
  const avgSystolic = recentBPs.length > 0
    ? Math.round(recentBPs.reduce((s, r) => s + r.systolic, 0) / recentBPs.length)
    : 0;
  const avgDiastolic = recentBPs.length > 0
    ? Math.round(recentBPs.reduce((s, r) => s + r.diastolic, 0) / recentBPs.length)
    : 0;
  const inBPTarget = recentBPs.filter(
    (r) => r.systolic < profile.bpSystolicTarget && r.diastolic < profile.bpDiastolicTarget
  ).length;
  const inBPPct = recentBPs.length > 0 ? Math.round((inBPTarget / recentBPs.length) * 100) : 0;

  const glucoseCat = latestGlucose
    ? getGlucoseCategory(latestGlucose.value, profile.lowThreshold, profile.highThreshold)
    : null;
  const bpCat = latestBP ? getBPCategory(latestBP.systolic, latestBP.diastolic) : null;

  const heroGradient = condConfig.gradientColors as [string, string];
  const logRoute = isBP ? "/log-bp" : "/log-glucose";

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {isOffline && (
        <View style={[styles.offlineBanner, { backgroundColor: colors.warning }]}>
          <Ionicons name="cloud-offline" size={14} color="#fff" />
          <Text style={styles.offlineText}>Offline — data saved locally</Text>
        </View>
      )}

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scroll,
          { paddingBottom: insets.bottom + (Platform.OS === "web" ? 100 : 90), paddingTop: Platform.OS === "web" ? 67 : 0 },
        ]}
      >
        {/* Header */}
        <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
          <View>
            <Text style={[styles.greeting, { color: colors.mutedForeground }]}>
              Good {greeting},
            </Text>
            <Text style={[styles.name, { color: colors.foreground }]}>
              {profile.name || "there"}
            </Text>
          </View>
          <View style={styles.headerRight}>
            <View style={[styles.conditionPill, { backgroundColor: accentColor + "18" }]}>
              <Ionicons name={condConfig.icon as any} size={13} color={accentColor} />
              <Text style={[styles.conditionPillText, { color: accentColor }]}>
                {condConfig.shortLabel}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => router.push("/(tabs)/alerts")}
              style={[styles.bellBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
            >
              <Ionicons
                name="notifications"
                size={20}
                color={unreadAlerts.length > 0 ? colors.critical : colors.mutedForeground}
              />
              {unreadAlerts.length > 0 && (
                <View style={[styles.bellBadge, { backgroundColor: colors.critical }]}>
                  <Text style={styles.bellBadgeText}>{unreadAlerts.length}</Text>
                </View>
              )}
            </TouchableOpacity>
          </View>
        </View>

        <Text style={[styles.dateText, { color: colors.mutedForeground }]}>{today}</Text>

        {/* Alert banner */}
        {unreadAlerts.slice(0, 1).map((alert) => (
          <AlertBanner
            key={alert.id}
            alert={alert}
            onDismiss={() => markAlertRead(alert.id)}
            onPress={() => router.push("/(tabs)/alerts")}
          />
        ))}

        {/* Hero Card */}
        <Animated.View style={{ transform: [{ scale: pulseAnim }] }}>
          <LinearGradient
            colors={heroGradient}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[styles.heroCard, { shadowColor: accentColor }]}
          >
            {isBP ? (
              /* BP Hero */
              <>
                <View style={styles.heroTop}>
                  <View>
                    <Text style={styles.heroLabel}>
                      {condition === "hypotension" ? "Blood Pressure" : "Blood Pressure"}
                    </Text>
                    {latestBP ? (
                      <View style={styles.bpValueRow}>
                        <Text style={styles.bpSystolic}>{latestBP.systolic}</Text>
                        <Text style={styles.bpSlash}>/</Text>
                        <Text style={styles.bpDiastolic}>{latestBP.diastolic}</Text>
                        <Text style={styles.bpUnit}>mmHg</Text>
                      </View>
                    ) : (
                      <Text style={[styles.heroValue, { fontSize: 56 }]}>--/--</Text>
                    )}
                    {latestBP && bpCat && (
                      <View style={styles.heroStatusRow}>
                        <Text style={[styles.heroStatusBadge, { color: "#fff" }]}>
                          {bpCat.label}
                        </Text>
                        <Text style={styles.heroStatusDot}> · </Text>
                        <Text style={styles.heroTime}>
                          <TimeAgo timestamp={latestBP.timestamp} />
                        </Text>
                      </View>
                    )}
                    {latestBP?.pulse && (
                      <Text style={styles.bpPulse}>
                        ♥ {latestBP.pulse} bpm
                      </Text>
                    )}
                  </View>
                  {latestBP && (
                    <View style={styles.trendArea}>
                      <TrendArrow trend={bpTrend} size={32} />
                      <Text style={styles.trendLabel}>{bpTrend.replace("_", " ")}</Text>
                    </View>
                  )}
                </View>
                <View style={styles.heroFooter}>
                  {[
                    { val: `${inBPPct}%`, label: "In Target" },
                    { val: avgSystolic ? `${avgSystolic}` : "--", label: "Avg Systolic" },
                    { val: `${bpReadings.length}`, label: "Readings" },
                  ].map((stat, i) => (
                    <React.Fragment key={stat.label}>
                      {i > 0 && <View style={styles.heroStatDiv} />}
                      <View style={styles.heroStat}>
                        <Text style={styles.heroStatVal}>{stat.val}</Text>
                        <Text style={styles.heroStatLabel}>{stat.label}</Text>
                      </View>
                    </React.Fragment>
                  ))}
                </View>
              </>
            ) : (
              /* Glucose Hero */
              <>
                <View style={styles.heroTop}>
                  <View>
                    <Text style={styles.heroLabel}>Current Glucose</Text>
                    <View style={styles.heroValueRow}>
                      <Text style={styles.heroValue}>{latestGlucose?.value ?? "--"}</Text>
                      <Text style={styles.heroUnit}>mg/dL</Text>
                    </View>
                    {latestGlucose && glucoseCat && (
                      <View style={styles.heroStatusRow}>
                        <Text style={[styles.heroStatusBadge, { color: "#fff" }]}>
                          {glucoseCat.label}
                        </Text>
                        <Text style={styles.heroStatusDot}> · </Text>
                        <Text style={styles.heroTime}>
                          <TimeAgo timestamp={latestGlucose.timestamp} />
                        </Text>
                      </View>
                    )}
                  </View>
                  {latestGlucose && (
                    <View style={styles.trendArea}>
                      <TrendArrow trend={glucoseTrend} size={36} />
                      <Text style={styles.trendLabel}>{glucoseTrend.replace("_", " ")}</Text>
                    </View>
                  )}
                </View>
                <View style={styles.heroFooter}>
                  {[
                    { val: `${inRangePct}%`, label: "In Range" },
                    { val: avgGlucose ? `${avgGlucose}` : "--", label: "Avg Today" },
                    { val: `${glucoseReadings.length}`, label: "Readings" },
                  ].map((stat, i) => (
                    <React.Fragment key={stat.label}>
                      {i > 0 && <View style={styles.heroStatDiv} />}
                      <View style={styles.heroStat}>
                        <Text style={styles.heroStatVal}>{stat.val}</Text>
                        <Text style={styles.heroStatLabel}>{stat.label}</Text>
                      </View>
                    </React.Fragment>
                  ))}
                </View>
              </>
            )}
          </LinearGradient>
        </Animated.View>

        {/* Quick Actions */}
        <View style={styles.quickActions}>
          {condConfig.quickActions.map((action) => (
            <TouchableOpacity
              key={action.label}
              style={[
                styles.quickBtn,
                { backgroundColor: action.color + "14", borderColor: action.color + "35" },
              ]}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                if (action.route === "/log-glucose" && isBP) {
                  router.push("/log-bp" as any);
                } else {
                  router.push(action.route as any);
                }
              }}
              activeOpacity={0.75}
            >
              <View style={[styles.quickIcon, { backgroundColor: action.color + "25" }]}>
                <Ionicons name={action.icon as any} size={22} color={action.color} />
              </View>
              <Text style={[styles.quickLabel, { color: colors.foreground }]}>{action.label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Risk Card */}
        <GradientCard style={{}} padding={20}>
          <View style={styles.riskHeader}>
            <View>
              <Text style={[styles.cardTitle, { color: colors.foreground }]}>
                {isBP ? "Spike Risk" : "Spike Risk"}
              </Text>
              <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>Next 2 hours</Text>
            </View>
            <View style={[styles.riskBadge, { backgroundColor: accentColor + "18" }]}>
              <Ionicons name="analytics" size={18} color={accentColor} />
            </View>
          </View>
          <RiskGauge riskLevel={riskLevel} accentColor={accentColor} />
        </GradientCard>

        {/* Medication Adherence */}
        <GradientCard style={{}} padding={20}>
          <View style={styles.adherenceHeader}>
            <View>
              <Text style={[styles.cardTitle, { color: colors.foreground }]}>Today's Medications</Text>
              <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>Adherence this session</Text>
            </View>
            <TouchableOpacity onPress={() => router.push("/(tabs)/medication")}>
              <Text style={[styles.viewAll, { color: accentColor }]}>View All</Text>
            </TouchableOpacity>
          </View>
          <View style={[styles.adherenceBar, { backgroundColor: colors.border }]}>
            <View
              style={[
                styles.adherenceFill,
                {
                  width: `${adherence}%`,
                  backgroundColor: adherence >= 80 ? "#10B981" : adherence >= 50 ? "#F59E0B" : "#EF4444",
                },
              ]}
            />
          </View>
          <Text style={[styles.adherencePct, { color: colors.foreground }]}>
            {adherence}%{" "}
            <Text style={{ color: colors.mutedForeground, fontSize: 13, fontFamily: "Inter_400Regular" }}>
              {adherence >= 80 ? "— on track" : adherence >= 50 ? "— needs attention" : "— missed doses"}
            </Text>
          </Text>
        </GradientCard>

        {/* Daily Summary */}
        <GradientCard style={{}} padding={20}>
          <Text style={[styles.cardTitle, { color: colors.foreground }]}>Daily Summary</Text>
          <View style={styles.statsGrid}>
            {isBP
              ? [
                  { label: "In Target", value: `${inBPPct}%`, icon: "checkmark-circle", color: "#10B981" },
                  { label: "Avg Systolic", value: avgSystolic ? `${avgSystolic}` : "--", icon: "heart", color: accentColor },
                  { label: "Medication", value: `${adherence}%`, icon: "medkit", color: "#14B8A6" },
                  { label: "Readings", value: `${bpReadings.length}`, icon: "list", color: "#6366F1" },
                ]
              : [
                  { label: "Time in Range", value: `${inRangePct}%`, icon: "checkmark-circle", color: "#10B981" },
                  { label: "Avg Glucose", value: avgGlucose ? `${avgGlucose}` : "--", icon: "pulse", color: accentColor },
                  { label: "Medication", value: `${adherence}%`, icon: "medkit", color: "#14B8A6" },
                  { label: "Readings Today", value: `${glucoseReadings.filter((r) => {
                      const d = new Date(r.timestamp);
                      return d.toDateString() === new Date().toDateString();
                    }).length}`, icon: "list", color: "#6366F1" },
                ]}
              .map((stat) => (
                <View key={stat.label} style={[styles.statBox, { backgroundColor: colors.muted }]}>
                  <Ionicons name={stat.icon as any} size={20} color={stat.color} />
                  <Text style={[styles.statVal, { color: colors.foreground }]}>{stat.value}</Text>
                  <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>{stat.label}</Text>
                </View>
              ))}
          </View>
        </GradientCard>

        {/* Recent Readings */}
        {(isBP ? bpReadings.length > 0 : glucoseReadings.length > 0) && (
          <GradientCard style={{}} padding={16}>
            <View style={styles.recentHeader}>
              <Text style={[styles.cardTitle, { color: colors.foreground }]}>Recent Readings</Text>
              <TouchableOpacity onPress={() => router.push("/(tabs)/history")}>
                <Text style={[styles.viewAll, { color: accentColor }]}>View All</Text>
              </TouchableOpacity>
            </View>
            {isBP
              ? bpReadings.slice(0, 4).map((r) => {
                  const cat = getBPCategory(r.systolic, r.diastolic);
                  return (
                    <View key={r.id} style={[styles.readingRow, { borderBottomColor: colors.border }]}>
                      <View style={[styles.readingDot, { backgroundColor: cat.color }]} />
                      <Text style={[styles.readingPrimary, { color: colors.foreground }]}>
                        {r.systolic}/{r.diastolic}{" "}
                        <Text style={{ color: colors.mutedForeground, fontSize: 12 }}>mmHg</Text>
                      </Text>
                      {r.pulse && (
                        <Text style={[styles.readingSecondary, { color: colors.mutedForeground }]}>
                          ♥ {r.pulse}
                        </Text>
                      )}
                      <Text style={[styles.readingTime, { color: colors.mutedForeground }]}>
                        <TimeAgo timestamp={r.timestamp} />
                      </Text>
                    </View>
                  );
                })
              : glucoseReadings.slice(0, 4).map((r) => {
                  const cat = getGlucoseCategory(r.value, profile.lowThreshold, profile.highThreshold);
                  return (
                    <View key={r.id} style={[styles.readingRow, { borderBottomColor: colors.border }]}>
                      <View style={[styles.readingDot, { backgroundColor: cat.color }]} />
                      <Text style={[styles.readingPrimary, { color: colors.foreground }]}>
                        {r.value}{" "}
                        <Text style={{ color: colors.mutedForeground, fontSize: 12 }}>mg/dL</Text>
                      </Text>
                      <Text style={[styles.readingSecondary, { color: colors.mutedForeground }]}>
                        {r.mealContext?.replace("_", " ") ?? ""}
                      </Text>
                      <Text style={[styles.readingTime, { color: colors.mutedForeground }]}>
                        <TimeAgo timestamp={r.timestamp} />
                      </Text>
                    </View>
                  );
                })}
          </GradientCard>
        )}
      </ScrollView>

      <AIChatBubble />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  offlineBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 8,
    zIndex: 10,
  },
  offlineText: { fontSize: 12, fontFamily: "Inter_500Medium", color: "#fff" },
  scroll: { paddingHorizontal: 16, gap: 16 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" },
  greeting: { fontSize: 14, fontFamily: "Inter_400Regular" },
  name: { fontSize: 26, fontFamily: "Inter_700Bold" },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 10 },
  conditionPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 20,
  },
  conditionPillText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  bellBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
  },
  bellBadge: {
    position: "absolute",
    top: -2,
    right: -2,
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  bellBadgeText: { color: "#fff", fontSize: 10, fontFamily: "Inter_700Bold" },
  dateText: { fontSize: 13, fontFamily: "Inter_400Regular", marginTop: -8 },
  heroCard: {
    padding: 24,
    borderRadius: 24,
    gap: 20,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.3,
    shadowRadius: 20,
    elevation: 10,
  },
  heroTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" },
  heroLabel: { color: "rgba(255,255,255,0.75)", fontSize: 13, fontFamily: "Inter_500Medium" },
  heroValueRow: { flexDirection: "row", alignItems: "flex-end", gap: 6, marginTop: 4 },
  heroValue: { color: "#fff", fontSize: 72, fontFamily: "Inter_700Bold", lineHeight: 80 },
  heroUnit: { color: "rgba(255,255,255,0.8)", fontSize: 18, fontFamily: "Inter_400Regular", marginBottom: 12 },
  heroStatusRow: { flexDirection: "row", alignItems: "center", marginTop: 4 },
  heroStatusBadge: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  heroStatusDot: { color: "rgba(255,255,255,0.5)" },
  heroTime: { color: "rgba(255,255,255,0.7)", fontSize: 13, fontFamily: "Inter_400Regular" },
  bpValueRow: { flexDirection: "row", alignItems: "flex-end", gap: 4, marginTop: 4 },
  bpSystolic: { color: "#fff", fontSize: 64, fontFamily: "Inter_700Bold", lineHeight: 72 },
  bpSlash: { color: "rgba(255,255,255,0.6)", fontSize: 36, fontFamily: "Inter_400Regular", marginBottom: 8 },
  bpDiastolic: { color: "#fff", fontSize: 40, fontFamily: "Inter_700Bold", lineHeight: 72 },
  bpUnit: { color: "rgba(255,255,255,0.8)", fontSize: 14, fontFamily: "Inter_400Regular", marginBottom: 12, marginLeft: 4 },
  bpPulse: { color: "rgba(255,255,255,0.7)", fontSize: 13, fontFamily: "Inter_400Regular", marginTop: 4 },
  trendArea: { alignItems: "center", gap: 6 },
  trendLabel: {
    color: "rgba(255,255,255,0.8)",
    fontSize: 11,
    fontFamily: "Inter_500Medium",
    textTransform: "capitalize",
  },
  heroFooter: { flexDirection: "row", justifyContent: "space-between" },
  heroStat: { alignItems: "center", gap: 2, flex: 1 },
  heroStatVal: { color: "#fff", fontSize: 20, fontFamily: "Inter_700Bold" },
  heroStatLabel: { color: "rgba(255,255,255,0.7)", fontSize: 11, fontFamily: "Inter_400Regular" },
  heroStatDiv: { width: 1, backgroundColor: "rgba(255,255,255,0.2)" },
  quickActions: { flexDirection: "row", gap: 10 },
  quickBtn: {
    flex: 1,
    alignItems: "center",
    gap: 8,
    paddingVertical: 16,
    borderRadius: 14,
    borderWidth: 1,
  },
  quickIcon: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  quickLabel: { fontSize: 11, fontFamily: "Inter_500Medium", textAlign: "center" },
  riskHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 16 },
  riskBadge: { width: 38, height: 38, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  cardTitle: { fontSize: 17, fontFamily: "Inter_600SemiBold" },
  cardSub: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
  adherenceHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 12 },
  adherenceBar: { height: 8, borderRadius: 4, overflow: "hidden", marginBottom: 8 },
  adherenceFill: { height: "100%", borderRadius: 4 },
  adherencePct: { fontSize: 22, fontFamily: "Inter_700Bold" },
  viewAll: { fontSize: 13, fontFamily: "Inter_500Medium" },
  statsGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 14 },
  statBox: {
    flex: 1,
    minWidth: "45%",
    alignItems: "center",
    gap: 6,
    paddingVertical: 14,
    borderRadius: 12,
  },
  statVal: { fontSize: 20, fontFamily: "Inter_700Bold" },
  statLabel: { fontSize: 11, fontFamily: "Inter_400Regular", textAlign: "center" },
  recentHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 12 },
  readingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  readingDot: { width: 8, height: 8, borderRadius: 4 },
  readingPrimary: { flex: 1, fontSize: 16, fontFamily: "Inter_600SemiBold" },
  readingSecondary: { fontSize: 12, fontFamily: "Inter_400Regular", textTransform: "capitalize" },
  readingTime: { fontSize: 12, fontFamily: "Inter_400Regular" },
});
