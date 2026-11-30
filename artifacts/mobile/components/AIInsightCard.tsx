import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View, ActivityIndicator, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '@/context/AppContext';
import { useColors } from '@/hooks/useColors';
import { analyzeGlucoseVelocity, analyzeBPVelocity, VelocityAnalysis } from '@/services/velocityEngine';

export function AIInsightCard() {
  const { askAI, glucoseReadings, bpReadings, profile, condition } = useApp();
  const colors = useColors();
  const [insight, setInsight] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [velocityAlert, setVelocityAlert] = useState<VelocityAnalysis | null>(null);

  useEffect(() => {
    // Check real-time rate of change velocity
    const isBP = condition === 'hypertension' || condition === 'hypotension';
    if (isBP) {
      const bpAlert = analyzeBPVelocity(bpReadings, profile.bpSystolicTarget);
      setVelocityAlert(bpAlert);
    } else {
      const glucoseAlert = analyzeGlucoseVelocity(glucoseReadings, profile.lowThreshold, profile.highThreshold);
      setVelocityAlert(glucoseAlert);
    }

    generateInsight();
  }, [glucoseReadings.length, bpReadings.length, condition]);

  const generateInsight = async () => {
    if (glucoseReadings.length === 0 && bpReadings.length === 0) {
      setInsight("Log your first reading to get personalized AI insights! 📊");
      return;
    }

    setLoading(true);
    try {
      const response = await askAI("How am I doing with my trends?");
      setInsight(response.text);
    } catch (err) {
      setInsight("Stay consistent with your logs to see patterns!");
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
              color={velocityAlert.urgency === 'critical' ? '#EF4444' : '#F59E0B'}
            />
            <Text style={[styles.velocityTitle, { color: velocityAlert.urgency === 'critical' ? '#EF4444' : '#F59E0B' }]}>
              {velocityAlert.title}
            </Text>
          </View>
          <Text style={[styles.velocityRec, { color: colors.foreground }]}>
            {velocityAlert.recommendation}
          </Text>
          {velocityAlert.disclaimer && (
            <Text style={{ fontSize: 11, fontFamily: "Inter_400Regular", color: colors.mutedForeground, marginTop: 4, fontStyle: "italic" }}>
              {velocityAlert.disclaimer}
            </Text>
          )}
        </View>
      )}

      <View style={styles.header}>
        <View style={styles.titleRow}>
          <Ionicons name="sparkles" size={18} color={colors.accent} />
          <Text style={[styles.title, { color: colors.foreground }]}>HEEDKEA PREDICTIVE GUARDIAN</Text>
        </View>
        <TouchableOpacity
          onPress={generateInsight}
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

      <View style={styles.footer}>
        <Text style={styles.sourceText}>Powered by HEEDKEA Clinical AI Engine</Text>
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
    fontSize: 10,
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
    borderTopColor: 'rgba(0,0,0,0.05)',
    paddingTop: 8,
  },
  sourceText: {
    fontSize: 10,
    color: 'rgba(0,0,0,0.3)',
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
