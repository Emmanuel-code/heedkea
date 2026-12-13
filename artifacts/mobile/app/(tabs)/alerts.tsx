import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import React, { useCallback, useMemo } from "react";
import {
  Alert as RNAlert,
  FlatList,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GradientCard } from "@/components/GradientCard";
import { useApp } from "@/context/AppContext";
import { Alert, AlertLevel } from "@/context/AppContext";
import { useColors } from "@/hooks/useColors";
import { tabScrollPaddingBottom } from "@/constants/layout";
import { formatGlucose, GlucoseUnit } from "@/lib/units";

const ALERT_ICONS: Record<AlertLevel, string> = {
  normal: "checkmark-circle",
  low: "warning",
  medium: "alert-circle",
  critical: "alert-circle",
};

const ALERT_LABELS: Record<AlertLevel, string> = {
  normal: "Info",
  low: "Low",
  medium: "Medium",
  critical: "Critical",
};

const AlertCard = React.memo(function AlertCard({ alert, onRead, unit }: { alert: Alert; onRead: () => void; unit: GlucoseUnit }) {
  const colors = useColors();
  const color =
    alert.level === "critical"
      ? colors.critical
      : alert.level === "medium"
      ? colors.warning
      : alert.level === "low"
      ? colors.warning
      : colors.success;

  const date = new Date(alert.timestamp);

  return (
    <TouchableOpacity
      onPress={() => {
        onRead();
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      }}
      activeOpacity={0.8}
    >
      <View
        style={[
          styles.alertCard,
          {
            backgroundColor: alert.read ? colors.card : color + "10",
            borderColor: alert.read ? colors.border : color + "40",
          },
        ]}
      >
        <View style={[styles.alertIconWrapper, { backgroundColor: color + "20" }]}>
          <Ionicons name={ALERT_ICONS[alert.level] as any} size={24} color={color} />
        </View>
        <View style={styles.alertContent}>
          <View style={styles.alertMeta}>
            <View style={[styles.levelBadge, { backgroundColor: color + "20" }]}>
              <Text style={[styles.levelText, { color }]}>{ALERT_LABELS[alert.level]}</Text>
            </View>
            {!alert.read && <View style={[styles.unreadDot, { backgroundColor: color }]} />}
          </View>
          <Text style={[styles.alertMessage, { color: colors.foreground }]}>{alert.message}</Text>
          {alert.glucoseValue != null && (
            <Text style={[styles.glucoseValue, { color }]}>{formatGlucose(alert.glucoseValue, unit)}</Text>
          )}
          <Text style={[styles.alertTime, { color: colors.mutedForeground }]}>
            {date.toLocaleDateString([], { month: "short", day: "numeric" })} at{" "}
            {date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
          </Text>
        </View>
      </View>
    </TouchableOpacity>
  );
});

export default function AlertsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { alerts, markAlertRead, clearAlerts, profile, emergencyNumber } = useApp();

  const { unreadCount, criticalCount } = useMemo(() => {
    let unreadCount = 0, criticalCount = 0;
    for (const a of alerts) {
      if (!a.read) unreadCount++;
      if (a.level === "critical" && !a.read) criticalCount++;
    }
    return { unreadCount, criticalCount };
  }, [alerts]);
  const renderAlert = useCallback(
    ({ item }: { item: Alert }) => (
      <AlertCard alert={item} unit={profile.glucoseUnit} onRead={() => markAlertRead(item.id)} />
    ),
    [markAlertRead, profile.glucoseUnit]
  );
  const topPad = Platform.OS === "web" ? 67 : 0;

  const header = (
    <View style={{ gap: 16 }}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <View>
          <Text style={[styles.screenTitle, { color: colors.foreground }]}>Alerts</Text>
          {unreadCount > 0 && (
            <Text style={[styles.unreadCount, { color: colors.mutedForeground }]}>
              {unreadCount} unread
            </Text>
          )}
        </View>
        {alerts.length > 0 && (
          <TouchableOpacity
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              // Confirm: clearing removes the alert history on this device.
              RNAlert.alert("Clear all alerts?", "This removes your alert history on this device. Your readings are not deleted.", [
                { text: "Cancel", style: "cancel" },
                { text: "Clear All", style: "destructive", onPress: clearAlerts },
              ]);
            }}
            style={[styles.clearBtn, { borderColor: colors.border, backgroundColor: colors.card }]}
            accessibilityRole="button"
            accessibilityLabel="Clear all alerts"
          >
            <Text style={[styles.clearText, { color: colors.destructive }]}>Clear All</Text>
          </TouchableOpacity>
        )}
      </View>

      {criticalCount > 0 && (
        <GradientCard style={styles.criticalSection} padding={16}>
          <View style={styles.criticalHeader}>
            <Ionicons name="alert-circle" size={20} color={colors.critical} />
            <Text style={[styles.criticalTitle, { color: colors.critical }]}>
              {criticalCount} Unread Critical Alert{criticalCount > 1 ? "s" : ""}
            </Text>
          </View>
          <Text style={[styles.criticalDesc, { color: colors.mutedForeground }]}>
            Critical readings you logged are recorded here. HEEDKEA does not monitor you continuously and cannot guarantee a caregiver was notified — if you feel unwell, seek care or call {emergencyNumber}.
          </Text>
        </GradientCard>
      )}
    </View>
  );

  const footer = (
    <GradientCard padding={18} style={{ marginTop: 16 }}>
      <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Alert Levels</Text>
      <View style={styles.levelList}>
        {[
          { level: "critical", label: "Critical", desc: "Far outside your target range. Act now and consider seeking emergency care.", color: colors.critical },
          { level: "medium", label: "Medium", desc: "Above your target range. Monitor closely and follow your care plan.", color: "#D97706" },
          { level: "low", label: "Low", desc: "Below your target range. Follow your care plan for low readings.", color: "#0369A1" },
        ].map((item) => (
          <View key={item.level} style={styles.levelRow}>
            <View style={[styles.levelDot, { backgroundColor: item.color }]} />
            <View style={styles.levelContent}>
              <Text style={[styles.levelName, { color: colors.foreground }]}>{item.label}</Text>
              <Text style={[styles.levelDesc, { color: colors.mutedForeground }]}>{item.desc}</Text>
            </View>
          </View>
        ))}
      </View>
    </GradientCard>
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <FlatList
        data={alerts}
        keyExtractor={(a) => a.id}
        renderItem={renderAlert}
        ListHeaderComponent={header}
        ListFooterComponent={footer}
        ListEmptyComponent={
          <View style={[styles.emptyState, { backgroundColor: colors.card, borderColor: colors.border, marginTop: 16 }]}>
            <View style={[styles.emptyIcon, { backgroundColor: colors.success + "20" }]}>
              <Ionicons name="shield-checkmark" size={48} color={colors.success} />
            </View>
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>No Alerts</Text>
            <Text style={[styles.emptySubtitle, { color: colors.mutedForeground }]}>
              Alerts appear here when a reading you log is outside your target range. HEEDKEA does not monitor you between readings.
            </Text>
          </View>
        }
        contentContainerStyle={[
          styles.content,
          { paddingBottom: tabScrollPaddingBottom(insets.bottom), paddingTop: topPad },
        ]}
        showsVerticalScrollIndicator={false}
        initialNumToRender={12}
        maxToRenderPerBatch={12}
        windowSize={7}
        removeClippedSubviews={Platform.OS === "android"}
        ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingHorizontal: 16, gap: 16 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" },
  screenTitle: { fontSize: 28, fontFamily: "Inter_700Bold" },
  unreadCount: { fontSize: 13, fontFamily: "Inter_400Regular" },
  clearBtn: { paddingHorizontal: 14, minHeight: 48, justifyContent: "center", borderRadius: 10, borderWidth: 1 },
  clearText: { fontSize: 13, fontFamily: "Inter_500Medium" },
  criticalSection: { borderWidth: 1 },
  criticalHeader: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 8 },
  criticalTitle: { fontSize: 16, fontFamily: "Inter_600SemiBold" },
  criticalDesc: { fontSize: 13, fontFamily: "Inter_400Regular", lineHeight: 20 },
  emptyState: {
    alignItems: "center",
    paddingVertical: 56,
    gap: 16,
    borderRadius: 20,
    borderWidth: 1,
  },
  emptyIcon: { width: 88, height: 88, borderRadius: 44, alignItems: "center", justifyContent: "center" },
  emptyTitle: { fontSize: 22, fontFamily: "Inter_700Bold" },
  emptySubtitle: { fontSize: 14, fontFamily: "Inter_400Regular", textAlign: "center", paddingHorizontal: 32, lineHeight: 22 },
  alertsList: { gap: 12 },
  alertCard: {
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: "row",
    gap: 14,
    alignItems: "flex-start",
  },
  alertIconWrapper: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  alertContent: { flex: 1, gap: 6 },
  alertMeta: { flexDirection: "row", alignItems: "center", gap: 8 },
  levelBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
  levelText: { fontSize: 11, fontFamily: "Inter_700Bold", textTransform: "uppercase" },
  unreadDot: { width: 8, height: 8, borderRadius: 4 },
  alertMessage: { fontSize: 14, fontFamily: "Inter_500Medium", lineHeight: 20 },
  glucoseValue: { fontSize: 16, fontFamily: "Inter_700Bold" },
  alertTime: { fontSize: 12, fontFamily: "Inter_400Regular" },
  caregiverBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    alignSelf: "flex-start",
  },
  caregiverText: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
  sectionTitle: { fontSize: 16, fontFamily: "Inter_600SemiBold", marginBottom: 14 },
  levelList: { gap: 14 },
  levelRow: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
  levelDot: { width: 10, height: 10, borderRadius: 5, marginTop: 4 },
  levelContent: { flex: 1, gap: 2 },
  levelName: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  levelDesc: { fontSize: 13, fontFamily: "Inter_400Regular", lineHeight: 20 },
});
