import { LinearGradient } from "expo-linear-gradient";
import { BlurView } from "expo-blur";
import React from "react";
import { StyleSheet, View, ViewStyle, Platform, useColorScheme } from "react-native";
import { useColors } from "@/hooks/useColors";

interface GradientCardProps {
  children: React.ReactNode;
  style?: ViewStyle;
  gradient?: boolean;
  colors?: [string, string, ...string[]];
  padding?: number;
  borderRadius?: number;
  glass?: boolean;
}

export function GradientCard({
  children,
  style,
  gradient = false,
  colors: gradColors,
  padding = 20,
  borderRadius,
  glass = false,
}: GradientCardProps) {
  const appColors = useColors();
  const scheme = useColorScheme();
  const radius = borderRadius ?? appColors.radius;

  if (gradient) {
    return (
      <LinearGradient
        // Fixed dark pair (white text 5.93:1 / 5.47:1) in both schemes:
        // dark-mode gradient tokens are light sky/teal, where white
        // text would fail contrast. Callers passing `colors` must keep
        // their pair dark enough for the text they place on it.
        colors={gradColors ?? ["#0369A1", "#0F766E"]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.card, { borderRadius: radius, padding }, style]}
      >
        {children}
      </LinearGradient>
    );
  }

  if (glass) {
    // Theme-aware glass: a permanently dark card made theme-foreground
    // (near-black in light mode) text invisible on it.
    const isDark = scheme === "dark";
    if (Platform.OS === 'android') {
      return (
        <View style={[styles.card, { backgroundColor: isDark ? "rgba(15, 23, 42, 0.85)" : "rgba(255, 255, 255, 0.92)", borderRadius: radius, padding, borderColor: appColors.border, borderWidth: 1 }, style]}>
          {children}
        </View>
      );
    }

    return (
      <View style={[styles.card, { borderRadius: radius, overflow: "hidden", borderColor: appColors.border, borderWidth: 1 }, style]}>
        <BlurView
          intensity={40}
          tint={isDark ? "dark" : "light"}
          style={{ padding, flex: 1 }}
        >
          {children}
        </BlurView>
      </View>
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
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 3,
    overflow: "hidden",
  },
});
