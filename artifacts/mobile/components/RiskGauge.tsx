import React, { useEffect, useRef } from "react";
import { Animated, StyleSheet, Text, View } from "react-native";
import { useColors } from "@/hooks/useColors";

export type RiskMetric = "glucose" | "bp" | "wellness";

interface RiskGaugeProps {
  riskLevel: number;
  compact?: boolean;
  accentColor?: string;
  /**
   * Which metric this score describes. Callers should pass it so the
   * label matches the number (previously every gauge claimed to be a
   * glucose-spike prediction, including BP/wellness gauges).
   */
  metric?: RiskMetric;
}

const METRIC_LABELS: Record<RiskMetric, string> = {
  glucose: "Glucose risk score from your recent readings — not a prediction",
  bp: "Blood pressure risk score from your recent readings — not a prediction",
  wellness: "Wellness score from your recent readings — not a prediction",
};

function getRiskLabel(level: number): { label: string; colorKey: string } {
  if (level < 25) return { label: "Low Risk", colorKey: "success" };
  if (level < 50) return { label: "Moderate", colorKey: "warning" };
  if (level < 75) return { label: "Elevated", colorKey: "warning" };
  return { label: "High Risk", colorKey: "critical" };
}

export function RiskGauge({ riskLevel: rawRiskLevel, compact = false, accentColor, metric }: RiskGaugeProps) {
  const riskLevel = Math.min(100, Math.max(0, Math.round(rawRiskLevel) || 0));
  const colors = useColors();
  const animatedWidth = useRef(new Animated.Value(0)).current;
  const { label, colorKey } = getRiskLabel(riskLevel);
  const barColor = accentColor && riskLevel < 25 ? accentColor : (colors as any)[colorKey];

  useEffect(() => {
    const anim = Animated.spring(animatedWidth, {
      toValue: riskLevel,
      tension: 80,
      friction: 12,
      useNativeDriver: false,
    });
    anim.start();
    return () => anim.stop();
  }, [riskLevel, animatedWidth]);

  const a11yLabel = `${metric ? METRIC_LABELS[metric] : "Risk score from your recent readings — not a prediction"}: ${riskLevel} percent, ${label}`;

  if (compact) {
    return (
      <View style={styles.compactContainer} accessible accessibilityRole="progressbar" accessibilityLabel={a11yLabel} accessibilityValue={{ min: 0, max: 100, now: riskLevel }}>
        <View style={[styles.compactBar, { backgroundColor: colors.muted }]}>
          <Animated.View
            style={[
              styles.compactFill,
              {
                backgroundColor: barColor,
                width: animatedWidth.interpolate({
                  inputRange: [0, 100],
                  outputRange: ["0%", "100%"],
                }),
              },
            ]}
          />
        </View>
        <Text style={[styles.compactLabel, { color: barColor }]}>{riskLevel}%</Text>
      </View>
    );
  }

  return (
    <View style={styles.container} accessible accessibilityRole="progressbar" accessibilityLabel={a11yLabel} accessibilityValue={{ min: 0, max: 100, now: riskLevel }}>
      <View style={styles.header}>
        <Text style={[styles.riskLabel, { color: barColor }]}>{label}</Text>
        <Text style={[styles.riskPercent, { color: barColor }]}>{riskLevel}%</Text>
      </View>
      <View style={[styles.bar, { backgroundColor: colors.muted }]}>
        <Animated.View
          style={[
            styles.fill,
            {
              backgroundColor: barColor,
              width: animatedWidth.interpolate({
                inputRange: [0, 100],
                outputRange: ["0%", "100%"],
              }),
            },
          ]}
        />
      </View>
      <Text style={[styles.sublabel, { color: colors.mutedForeground }]}>
        {metric ? METRIC_LABELS[metric] : "Risk score from your recent readings — not a prediction"}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 10,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  riskLabel: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
  },
  riskPercent: {
    fontSize: 18,
    fontFamily: "Inter_700Bold",
  },
  bar: {
    height: 8,
    borderRadius: 4,
    overflow: "hidden",
  },
  fill: {
    height: "100%",
    borderRadius: 4,
  },
  sublabel: {
    fontSize: 12,
    lineHeight: 17,
    fontFamily: "Inter_400Regular",
  },
  compactContainer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  compactBar: {
    flex: 1,
    height: 6,
    borderRadius: 3,
    overflow: "hidden",
  },
  compactFill: {
    height: "100%",
    borderRadius: 3,
  },
  compactLabel: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    minWidth: 32,
    textAlign: "right",
  },
});
