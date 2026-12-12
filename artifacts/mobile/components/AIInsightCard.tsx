import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '@/context/AppContext';
import { useColors } from '@/hooks/useColors';
import { analyzeGlucoseVelocity, analyzeBPVelocity } from '@/services/velocityEngine';
import { formatGlucose, convertToDisplay } from '@/lib/units';

/**
 * Home trend summary — deliberately LOCAL and free.
 *
 * This card previously called askAI() (paid cloud AI) automatically on
 * mount, ungated, while AI chat is sold as PRO. That made the paywall
 * untrue in one direction and burned paid requests in the other. It now
 * derives a plain descriptive summary from the readings already on the
 * device: no network, no AI, no cost, nothing to gate. AI chat remains
 * the PRO surface (paywall copy is owned elsewhere). The summary only
 * describes logged numbers — it gives no medical advice.
 */

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function average(values: number[]): number {
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

export function AIInsightCard() {
  const { glucoseReadings, bpReadings, profile, condition } = useApp();
  const colors = useColors();
  // Refresh simply recomputes the local summary (e.g. after the clock
  // moves a reading out of the 7-day window). It never calls the network.
  const [refreshTick, setRefreshTick] = useState(0);

  const isBP = condition === 'hypertension' || condition === 'hypotension';

  const velocityAlert = useMemo(
    () =>
      isBP
        ? analyzeBPVelocity(bpReadings, profile.bpSystolicTarget)
        : analyzeGlucoseVelocity(glucoseReadings, profile.lowThreshold, profile.highThreshold),
    [isBP, bpReadings, glucoseReadings, profile.bpSystolicTarget, profile.lowThreshold, profile.highThreshold]
  );

  const summary = useMemo(() => {
    void refreshTick;
    const unit = profile.glucoseUnit || 'mmol/L';
    const now = Date.now();

    const glucoseSummary = (): string | null => {
      if (glucoseReadings.length === 0) return null;
      const sorted = [...glucoseReadings].sort((a, b) => b.timestamp - a.timestamp);
      const recent = sorted.filter((r) => now - r.timestamp <= WEEK_MS);
      const window = recent.length >= 2 ? recent : sorted.slice(0, 10);
      const scope = recent.length >= 2 ? 'in the last 7 days' : `from your last ${window.length} reading${window.length === 1 ? '' : 's'}`;
      const avg = average(window.map((r) => r.value));
      const inRange = window.filter(
        (r) => r.value >= profile.lowThreshold && r.value <= profile.highThreshold
      ).length;
      const inRangePct = Math.round((inRange / window.length) * 100);
      const lows = window.filter((r) => r.value < profile.lowThreshold).length;

      let text =
        `You logged ${window.length} glucose reading${window.length === 1 ? '' : 's'} ${scope}. ` +
        `Average ${formatGlucose(avg, unit)}; ${inRangePct}% were between ` +
        `${formatGlucose(profile.lowThreshold, unit)} and ${formatGlucose(profile.highThreshold, unit)}` +
        (lows > 0 ? `, with ${lows} below that range` : '') +
        `. Most recent: ${formatGlucose(sorted[0].value, unit)}.`;

      if (sorted.length >= 6) {
        const latest3 = average(sorted.slice(0, 3).map((r) => r.value));
        const previous3 = average(sorted.slice(3, 6).map((r) => r.value));
        const diff = latest3 - previous3;
        if (Math.abs(convertToDisplay(Math.abs(diff), unit)) >= (unit === 'mmol/L' ? 0.3 : 5)) {
          text += ` Your latest 3 readings average about ${formatGlucose(Math.abs(diff), unit)} ${diff > 0 ? 'higher' : 'lower'} than the 3 before them.`;
        }
      }
      return text;
    };

    const bpSummary = (): string | null => {
      if (bpReadings.length === 0) return null;
      const sorted = [...bpReadings].sort((a, b) => b.timestamp - a.timestamp);
      const recent = sorted.filter((r) => now - r.timestamp <= WEEK_MS);
      const window = recent.length >= 2 ? recent : sorted.slice(0, 10);
      const scope = recent.length >= 2 ? 'in the last 7 days' : `from your last ${window.length} reading${window.length === 1 ? '' : 's'}`;
      const avgSys = Math.round(average(window.map((r) => r.systolic)));
      const avgDia = Math.round(average(window.map((r) => r.diastolic)));
      const aboveTarget = window.filter(
        (r) => r.systolic > profile.bpSystolicTarget || r.diastolic > profile.bpDiastolicTarget
      ).length;
      return (
        `You logged ${window.length} blood pressure reading${window.length === 1 ? '' : 's'} ${scope}. ` +
        `Average ${avgSys}/${avgDia} mmHg; ${aboveTarget} of ${window.length} were above your ` +
        `${profile.bpSystolicTarget}/${profile.bpDiastolicTarget} mmHg target. ` +
        `Most recent: ${sorted[0].systolic}/${sorted[0].diastolic} mmHg.`
      );
    };

    const primary = isBP ? bpSummary() : glucoseSummary();
    const secondary = isBP ? glucoseSummary() : bpSummary();
    return (
      primary ??
      secondary ??
      'Log your first reading and HEEDKEA will summarize your trends here, on this device.'
    );
  }, [refreshTick, glucoseReadings, bpReadings, isBP, profile.glucoseUnit, profile.lowThreshold, profile.highThreshold, profile.bpSystolicTarget, profile.bpDiastolicTarget]);

  const velocityColor = velocityAlert?.urgency === 'critical' ? colors.critical : colors.warning;

  return (
    <View style={[styles.container, { backgroundColor: colors.card, borderColor: velocityAlert ? velocityColor : colors.border }]}>
      {velocityAlert && (
        <View style={[styles.velocityBanner, { backgroundColor: velocityColor + '20' }]}>
          <View style={styles.velocityHeader}>
            <Ionicons
              name={velocityAlert.urgency === 'critical' ? 'alert-circle' : 'warning'}
              size={18}
              color={velocityColor}
            />
            <Text style={[styles.velocityTitle, { color: velocityColor }]}>
              {velocityAlert.title}
            </Text>
          </View>
          <Text style={[styles.velocityRec, { color: colors.foreground }]}>
            {velocityAlert.recommendation}
          </Text>
          {velocityAlert.disclaimer && (
            <Text style={{ fontSize: 12, fontFamily: "Inter_400Regular", color: colors.mutedForeground, marginTop: 4, fontStyle: "italic", lineHeight: 17 }}>
              {velocityAlert.disclaimer}
            </Text>
          )}
        </View>
      )}

      <View style={styles.header}>
        <View style={styles.titleRow}>
          <Ionicons name="stats-chart" size={18} color={colors.accent} />
          <Text style={[styles.title, { color: colors.foreground }]}>YOUR TRENDS</Text>
        </View>
        <TouchableOpacity
          onPress={() => setRefreshTick((t) => t + 1)}
          accessibilityLabel="Refresh trend summary"
          accessibilityRole="button"
          hitSlop={{ top: 14, bottom: 14, left: 14, right: 14 }}
        >
          <Ionicons name="refresh" size={16} color={colors.accent} />
        </TouchableOpacity>
      </View>

      <Text style={[styles.insightText, { color: colors.mutedForeground }]}>
        {summary}
      </Text>

      <View style={[styles.footer, { borderTopColor: colors.border }]}>
        <Text style={[styles.sourceText, { color: colors.mutedForeground }]}>
          Calculated on this device from your logged readings — not AI-generated and not medical advice. Confirm decisions with your clinician.
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    marginVertical: 8,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  title: {
    fontSize: 12,
    fontWeight: '800',
    marginLeft: 6,
    letterSpacing: 1,
  },
  insightText: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '500',
  },
  footer: {
    marginTop: 12,
    borderTopWidth: 1,
    paddingTop: 8,
  },
  sourceText: {
    fontSize: 12,
    lineHeight: 17,
    fontStyle: 'italic',
  },
  velocityBanner: {
    padding: 12,
    borderRadius: 12,
    marginBottom: 12,
    gap: 4,
  },
  velocityHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  velocityTitle: {
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  velocityRec: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '500',
  },
});
