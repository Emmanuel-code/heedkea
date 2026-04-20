import { Feather, Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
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
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return <Text>Just now</Text>;
  if (minutes < 60) return <Text>{minutes}m ago</Text>;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return <Text>{hours}h ago</Text>;
  return <Text>{Math.floor(hours / 24)}d ago</Text>;
}

function GlucoseValueLabel({ value }: { value: number }) {
  if (value < 70) return <Text style={{ color: "#EF4444" }}>Low</Text>;
  if (value > 180) return <Text style={{ color: "#F59E0B" }}>High</Text>;
  return <Text style={{ color: "#10B981" }}>In Range</Text>;
}

export default function DashboardScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const {
    profile,
    alerts,
    markAlertRead,
    getLatestGlucose,
    getTrend,
    getRiskLevel,
    getMedicationAdherence,
    glucoseReadings,
    isOffline,
    pendingSyncCount,
  } = useApp();

  const latest = getLatestGlucose();
  const trend = getTrend();
  const riskLevel = getRiskLevel();
  const adherence = getMedicationAdherence();
  const unreadAlerts = alerts.filter((a) => !a.read);
  const pulseAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (latest && (latest.value < 70 || latest.value > 180)) {
      const loop = Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, { toValue: 1.05, duration: 600, useNativeDriver: true }),
          Animated.timing(pulseAnim, { toValue: 1, duration: 600, useNativeDriver: true }),
        ])
      );
      loop.start();
      return () => loop.stop();
    }
  }, [latest?.value]);

  const glucoseColor = !latest
    ? colors.primary
    : latest.value < 70
    ? colors.critical
    : latest.value > 180
    ? colors.warning
    : colors.success;

  const today = new Date().toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });

  const inRangeCount = glucoseReadings.filter((r) => r.value >= 70 && r.value <= 180).length;
  const inRangePercent = glucoseReadings.length > 0 ? Math.round((inRangeCount / glucoseReadings.length) * 100) : 0;
  const avgGlucose = glucoseReadings.length > 0
    ? Math.round(glucoseReadings.slice(0, 10).reduce((s, r) => s + r.value, 0) / Math.min(glucoseReadings.length, 10))
    : 0;

  const topPad = Platform.OS === "web" ? 67 : 0;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {isOffline && (
        <View style={[styles.offlineBanner, { backgroundColor: colors.warning }]}>
          <Ionicons name="cloud-offline" size={14} color={colors.warningForeground} />
          <Text style={[styles.offlineText, { color: colors.warningForeground }]}>
            Offline — changes saved locally
          </Text>
        </View>
      )}

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: insets.bottom + (Platform.OS === "web" ? 100 : 90), paddingTop: topPad },
        ]}
      >
        <View style={[styles.topHeader, { paddingTop: insets.top + 8 }]}>
          <View>
            <Text style={[styles.greeting, { color: colors.mutedForeground }]}>
              Good {new Date().getHours() < 12 ? "morning" : new Date().getHours() < 18 ? "afternoon" : "evening"},
            </Text>
            <Text style={[styles.name, { color: colors.foreground }]}>
              {profile.name || "there"}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => router.push("/(tabs)/alerts")}
            style={[styles.alertBell, { backgroundColor: colors.card, borderColor: colors.border }]}
          >
            <Ionicons name="notifications" size={20} color={unreadAlerts.length > 0 ? colors.critical : colors.mutedForeground} />
            {unreadAlerts.length > 0 && (
              <View style={[styles.alertBadge, { backgroundColor: colors.critical }]}>
                <Text style={styles.alertBadgeText}>{unreadAlerts.length}</Text>
              </View>
            )}
          </TouchableOpacity>
        </View>

        <Text style={[styles.dateText, { color: colors.mutedForeground }]}>{today}</Text>

        {unreadAlerts.slice(0, 1).map((alert) => (
          <AlertBanner
            key={alert.id}
            alert={alert}
            onDismiss={() => markAlertRead(alert.id)}
            onPress={() => router.push("/(tabs)/alerts")}
          />
        ))}

        <Animated.View style={[{ transform: [{ scale: pulseAnim }] }]}>
          <LinearGradient
            colors={[colors.gradientStart, colors.gradientEnd]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[styles.heroCard, { borderRadius: colors.radius + 4 }]}
          >
            <View style={styles.heroTop}>
              <View>
                <Text style={styles.heroLabel}>Current Glucose</Text>
                <View style={styles.heroValueRow}>
                  <Text style={styles.heroValue}>{latest?.value ?? "--"}</Text>
                  <Text style={styles.heroUnit}>mg/dL</Text>
                </View>
                {latest && (
                  <View style={styles.heroStatus}>
                    <GlucoseValueLabel value={latest.value} />
                    <Text style={styles.heroStatusDivider}> · </Text>
                    <Text style={styles.heroTime}>
                      <TimeAgo timestamp={latest.timestamp} />
                    </Text>
                  </View>
                )}
              </View>
              {latest && (
                <View style={styles.heroTrendArea}>
                  <TrendArrow trend={trend} size={36} />
                  <Text style={styles.heroTrendLabel}>{trend.replace("_", " ")}</Text>
                </View>
              )}
            </View>

            <View style={styles.heroFooter}>
              <View style={styles.heroStat}>
                <Text style={styles.heroStatVal}>{inRangePercent}%</Text>
                <Text style={styles.heroStatLabel}>In Range</Text>
              </View>
              <View style={styles.heroStatDivider} />
              <View style={styles.heroStat}>
                <Text style={styles.heroStatVal}>{avgGlucose}</Text>
                <Text style={styles.heroStatLabel}>Avg Today</Text>
              </View>
              <View style={styles.heroStatDivider} />
              <View style={styles.heroStat}>
                <Text style={styles.heroStatVal}>{glucoseReadings.length}</Text>
                <Text style={styles.heroStatLabel}>Readings</Text>
              </View>
            </View>
          </LinearGradient>
        </Animated.View>

        <View style={styles.quickActions}>
          {[
            { label: "Log Glucose", icon: "water" as const, color: colors.primary, route: "/log-glucose" as const },
            { label: "Log Meal", icon: "restaurant" as const, color: colors.accent, route: "/(tabs)/history" as const },
            { label: "Medication", icon: "medkit" as const, color: colors.success, route: "/(tabs)/medication" as const },
          ].map((action) => (
            <TouchableOpacity
              key={action.label}
              style={[styles.quickBtn, { backgroundColor: action.color + "15", borderColor: action.color + "40" }]}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                router.push(action.route as any);
              }}
              activeOpacity={0.75}
            >
              <View style={[styles.quickBtnIcon, { backgroundColor: action.color + "25" }]}>
                <Ionicons name={action.icon} size={22} color={action.color} />
              </View>
              <Text style={[styles.quickBtnLabel, { color: colors.foreground }]}>{action.label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <GradientCard style={styles.riskCard} padding={20}>
          <View style={styles.riskHeader}>
            <View>
              <Text style={[styles.cardTitle, { color: colors.foreground }]}>Spike Risk</Text>
              <Text style={[styles.cardSubtitle, { color: colors.mutedForeground }]}>Next 2 hours</Text>
            </View>
            <Ionicons name="analytics" size={22} color={colors.primary} />
          </View>
          <RiskGauge riskLevel={riskLevel} />
        </GradientCard>

        <GradientCard style={styles.statsCard} padding={20}>
          <Text style={[styles.cardTitle, { color: colors.foreground }]}>Daily Summary</Text>
          <View style={styles.statsGrid}>
            {[
              { label: "Time in Range", value: `${inRangePercent}%`, icon: "checkmark-circle", color: colors.success },
              { label: "Avg Glucose", value: `${avgGlucose}`, icon: "pulse", color: colors.primary },
              { label: "Med Adherence", value: `${adherence}%`, icon: "medkit", color: colors.accent },
              { label: "Total Readings", value: `${glucoseReadings.filter(r => {
                const d = new Date(r.timestamp);
                const now = new Date();
                return d.toDateString() === now.toDateString();
              }).length}`, icon: "list", color: colors.warning },
            ].map((stat) => (
              <View key={stat.label} style={[styles.statItem, { backgroundColor: colors.muted }]}>
                <Ionicons name={stat.icon as any} size={20} color={stat.color} />
                <Text style={[styles.statValue, { color: colors.foreground }]}>{stat.value}</Text>
                <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>{stat.label}</Text>
              </View>
            ))}
          </View>
        </GradientCard>

        {glucoseReadings.length > 0 && (
          <GradientCard style={styles.recentCard} padding={16}>
            <View style={styles.recentHeader}>
              <Text style={[styles.cardTitle, { color: colors.foreground }]}>Recent Readings</Text>
              <TouchableOpacity onPress={() => router.push("/(tabs)/history")}>
                <Text style={[styles.viewAll, { color: colors.primary }]}>View All</Text>
              </TouchableOpacity>
            </View>
            {glucoseReadings.slice(0, 4).map((reading) => (
              <View key={reading.id} style={[styles.readingRow, { borderBottomColor: colors.border }]}>
                <View style={[styles.readingDot, {
                  backgroundColor: reading.value < 70 ? colors.critical : reading.value > 180 ? colors.warning : colors.success
                }]} />
                <Text style={[styles.readingValue, { color: colors.foreground }]}>
                  {reading.value} <Text style={{ color: colors.mutedForeground, fontSize: 12 }}>mg/dL</Text>
                </Text>
                <Text style={[styles.readingContext, { color: colors.mutedForeground }]}>
                  {reading.mealContext?.replace("_", " ") ?? ""}
                </Text>
                <Text style={[styles.readingTime, { color: colors.mutedForeground }]}>
                  <TimeAgo timestamp={reading.timestamp} />
                </Text>
              </View>
            ))}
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
  offlineText: { fontSize: 12, fontFamily: "Inter_500Medium" },
  scrollContent: { paddingHorizontal: 16, gap: 16 },
  topHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
  },
  greeting: { fontSize: 14, fontFamily: "Inter_400Regular" },
  name: { fontSize: 24, fontFamily: "Inter_700Bold" },
  dateText: { fontSize: 13, fontFamily: "Inter_400Regular", marginTop: -8 },
  alertBell: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
  },
  alertBadge: {
    position: "absolute",
    top: -2,
    right: -2,
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  alertBadgeText: { color: "#fff", fontSize: 10, fontFamily: "Inter_700Bold" },
  heroCard: {
    padding: 24,
    gap: 20,
    shadowColor: "#0EA5E9",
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
  heroStatus: { flexDirection: "row", alignItems: "center", marginTop: 4 },
  heroStatusDivider: { color: "rgba(255,255,255,0.5)" },
  heroTime: { color: "rgba(255,255,255,0.75)", fontSize: 13, fontFamily: "Inter_400Regular" },
  heroTrendArea: { alignItems: "center", gap: 6 },
  heroTrendLabel: { color: "rgba(255,255,255,0.8)", fontSize: 11, fontFamily: "Inter_500Medium", textTransform: "capitalize" },
  heroFooter: { flexDirection: "row", justifyContent: "space-between" },
  heroStat: { alignItems: "center", gap: 2 },
  heroStatVal: { color: "#fff", fontSize: 20, fontFamily: "Inter_700Bold" },
  heroStatLabel: { color: "rgba(255,255,255,0.7)", fontSize: 11, fontFamily: "Inter_400Regular" },
  heroStatDivider: { width: 1, backgroundColor: "rgba(255,255,255,0.25)" },
  quickActions: { flexDirection: "row", gap: 10 },
  quickBtn: {
    flex: 1,
    alignItems: "center",
    gap: 8,
    paddingVertical: 16,
    borderRadius: 14,
    borderWidth: 1,
  },
  quickBtnIcon: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  quickBtnLabel: { fontSize: 11, fontFamily: "Inter_500Medium", textAlign: "center" },
  riskCard: {},
  riskHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 16 },
  cardTitle: { fontSize: 17, fontFamily: "Inter_600SemiBold" },
  cardSubtitle: { fontSize: 12, fontFamily: "Inter_400Regular" },
  statsCard: {},
  statsGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 14 },
  statItem: {
    flex: 1,
    minWidth: "45%",
    alignItems: "center",
    gap: 6,
    paddingVertical: 14,
    borderRadius: 12,
  },
  statValue: { fontSize: 20, fontFamily: "Inter_700Bold" },
  statLabel: { fontSize: 11, fontFamily: "Inter_400Regular", textAlign: "center" },
  recentCard: {},
  recentHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 12 },
  viewAll: { fontSize: 13, fontFamily: "Inter_500Medium" },
  readingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  readingDot: { width: 8, height: 8, borderRadius: 4 },
  readingValue: { flex: 1, fontSize: 16, fontFamily: "Inter_600SemiBold" },
  readingContext: { fontSize: 12, fontFamily: "Inter_400Regular", textTransform: "capitalize" },
  readingTime: { fontSize: 12, fontFamily: "Inter_400Regular" },
});
