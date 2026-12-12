import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View, ActivityIndicator, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '@/context/AppContext';
import { useColors } from '@/hooks/useColors';
import { analyzeGlucoseVelocity, analyzeBPVelocity, VelocityAnalysis } from '@/services/velocityEngine';

type InsightSource = "ai" | "general-tip" | "none";

// Module-level cache: survives remounts (tab switches) so Home does not
// fire a paid AI request on every mount or every new reading. Keyed by a
// hash of the recent readings; entries expire after the TTL. A manual
// refresh bypasses the cache but is still rate-limited by `loading`.
const INSIGHT_TTL_MS = 6 * 60 * 60 * 1000;
const insightCache = new Map<string, { text: string; source: InsightSource; at: number }>();

function readingsHash(
  glucose: Array<{ value: number; timestamp: number }>,
  bp: Array<{ systolic: number; diastolic: number; timestamp: number }>,
  condition: string | null
): string {
  const g = glucose.slice(0, 5).map((r) => `${r.value}@${r.timestamp}`).join(",");
  const b = bp.slice(0, 5).map((r) => `${r.systolic}/${r.diastolic}@${r.timestamp}`).join(",");
  return `${condition ?? ""}|${glucose.length}|${bp.length}|${g}|${b}`;
}

export function AIInsightCard() {
  const { askAI, glucoseReadings, bpReadings, profile, condition } = useApp();
  const colors = useColors();
  const [insight, setInsight] = useState<string>("");
  const [source, setSource] = useState<InsightSource>("none");
  const [loading, setLoading] = useState(false);
  const [velocityAlert, setVelocityAlert] = useState<VelocityAnalysis | null>(null);

  const hash = readingsHash(glucoseReadings, bpReadings, condition);

  useEffect(() => {
    const isBP = condition === 'hypertension' || condition === 'hypotension';
    setVelocityAlert(
      isBP
        ? analyzeBPVelocity(bpReadings, profile.bpSystolicTarget)
        : analyzeGlucoseVelocity(glucoseReadings, profile.lowThreshold, profile.highThreshold)
    );
  }, [bpReadings, glucoseReadings, condition, profile.bpSystolicTarget, profile.lowThreshold, profile.highThreshold]);

  useEffect(() => {
    if (glucoseReadings.length === 0 && bpReadings.length === 0) {
      setInsight("Log your first reading and HEEDKEA can summarize your trends here.");
      setSource("general-tip");
      return;
    }
    const cached = insightCache.get(hash);
    if (cached && Date.now() - cached.at < INSIGHT_TTL_MS) {
      setInsight(cached.text);
      setSource(cached.source);
      return;
    }
    // Debounce: logging several readings in a row triggers one request.
    let cancelled = false;
    const timer = setTimeout(() => {
      if (!cancelled) generateInsight(false);
    }, 1500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hash]);

  const generateInsight = async (force: boolean) => {
    if (loading) return;
    if (glucoseReadings.length === 0 && bpReadings.length === 0) {
      setInsight("Log your first reading and HEEDKEA can summarize your trends here.");
      setSource("general-tip");
      return;
    }
    if (!force) {
      const cached = insightCache.get(hash);
      if (cached && Date.now() - cached.at < INSIGHT_TTL_MS) {
        setInsight(cached.text);
        setSource(cached.source);
        return;
      }
    }
    setLoading(true);
    try {
      const response = await askAI("How am I doing with my trends?");
      // askAI reports where the text came from; local/error text must not
      // be dressed up as an AI insight.
      const src: InsightSource = response.source === "cloud" ? "ai" : "general-tip";
      insightCache.set(hash, { text: response.text, source: src, at: Date.now() });
      setInsight(response.text);
      setSource(src);
    } catch (err) {
      const fallback = "General tip: logging at consistent times makes your trends easier to read. This tip is not AI-generated and is not medical advice.";
      setInsight(fallback);
      setSource("general-tip");
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.card, borderColor: velocityAlert ? (velocityAlert.urgency === 'critical' ? '#EF4444' : '#F59E0B') : colors.border }]}>
      {velocityAlert && (
        <View style={[styles.velocityBanner, { backgroundColor: velocityAlert.urgency === 'critical' ? 'rgba(239,68,68,0.15)' : 'rgba(245,158,11,0.15)' }]}>
          <View style={styles.velocityHeader}>
            <Ionicons
              name={velocityAlert.urgency === 'critical' ? 'alert-circle' : 'warning'}
              size={18}
              color={velocityAlert.urgency === 'critical' ? '#DC2626' : '#B45309'}
            />
            <Text style={[styles.velocityTitle, { color: velocityAlert.urgency === 'critical' ? '#DC2626' : '#B45309' }]}>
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
          <Ionicons name="sparkles" size={18} color={colors.accent} />
          <Text style={[styles.title, { color: colors.foreground }]}>HEEDKEA INSIGHT</Text>
        </View>
        <TouchableOpacity
          onPress={() => generateInsight(true)}
          disabled={loading}
          accessibilityLabel="Refresh AI insight"
          accessibilityRole="button"
          hitSlop={{ top: 14, bottom: 14, left: 14, right: 14 }}
        >
          <Ionicons name="refresh" size={16} color={loading ? colors.mutedForeground : colors.accent} />
        </TouchableOpacity>
      </View>

      {loading ? (
        <ActivityIndicator size="small" color={colors.accent} style={styles.loader} />
      ) : (
        <Text style={[styles.insightText, { color: colors.mutedForeground }]}>
          {insight}
        </Text>
      )}

      <View style={[styles.footer, { borderTopColor: colors.border }]}>
        <Text style={[styles.sourceText, { color: colors.mutedForeground }]}>
          {source === "ai"
            ? "AI-generated summary of your logged readings. Not medical advice — confirm decisions with your clinician."
            : "General information, not AI-generated and not medical advice."}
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
  loader: {
    marginVertical: 10,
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
