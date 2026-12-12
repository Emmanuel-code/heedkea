import { MaterialCommunityIcons } from "@expo/vector-icons";
import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { useColors } from "@/hooks/useColors";
import { TrendDirection } from "@/context/AppContext";

interface TrendArrowProps {
  trend: TrendDirection;
  size?: number;
  showLabel?: boolean;
}

const TREND_CONFIG: Record<TrendDirection, { icon: string; label: string; colorKey: "success" | "warning" | "critical" | "mutedForeground" }> = {
  rising_fast: { icon: "arrow-top-right", label: "Rising Fast", colorKey: "critical" },
  rising: { icon: "trending-up", label: "Rising", colorKey: "warning" },
  stable: { icon: "minus", label: "Stable", colorKey: "success" },
  falling: { icon: "trending-down", label: "Falling", colorKey: "warning" },
  falling_fast: { icon: "arrow-bottom-right", label: "Falling Fast", colorKey: "critical" },
};

export const TrendArrow = React.memo(function TrendArrow({ trend, size = 24, showLabel = false }: TrendArrowProps) {
  const colors = useColors();
  const config = TREND_CONFIG[trend];
  const color = colors[config.colorKey];

  return (
    <View style={styles.container} accessible accessibilityLabel={`Trend: ${config.label}`}>
      <MaterialCommunityIcons name={config.icon as any} size={size} color={color} />
      {showLabel && (
        <Text style={[styles.label, { color }]}>{config.label}</Text>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  label: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
});
