import { LinearGradient } from "expo-linear-gradient";
import React from "react";
import { StyleSheet, View, ViewStyle } from "react-native";
import { useColors } from "@/hooks/useColors";

interface GradientCardProps {
  children: React.ReactNode;
  style?: ViewStyle;
  gradient?: boolean;
  colors?: [string, string, ...string[]];
  padding?: number;
  borderRadius?: number;
}

export function GradientCard({
  children,
  style,
  gradient = false,
  colors: gradColors,
  padding = 20,
  borderRadius,
}: GradientCardProps) {
  const appColors = useColors();
  const radius = borderRadius ?? appColors.radius;

  if (gradient) {
    return (
      <LinearGradient
        colors={gradColors ?? [appColors.gradientStart, appColors.gradientEnd]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.card, { borderRadius: radius, padding }, style]}
      >
        {children}
      </LinearGradient>
    );
  }

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: appColors.card,
          borderRadius: radius,
          padding,
          borderColor: appColors.border,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    shadowColor: "#0EA5E9",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 3,
    overflow: "hidden",
  },
});
