import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import React, { useEffect, useRef } from "react";
import { Animated, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Alert, AlertLevel } from "@/context/AppContext";

interface AlertBannerProps {
  alert: Alert;
  onDismiss?: () => void;
  onPress?: () => void;
}

// Explicit bg/text pairs with checked contrast. Theme warningForeground
// is white on amber (~2:1, unreadable), so warning levels use dark text.
const ALERT_CONFIG: Record<AlertLevel, { icon: string; bg: string; text: string }> = {
  normal: { icon: "checkmark-circle", bg: "#047857", text: "#FFFFFF" },
  low: { icon: "warning", bg: "#FBBF24", text: "#451A03" },
  medium: { icon: "alert-circle", bg: "#B45309", text: "#451A03" },
  critical: { icon: "alert-circle", bg: "#B91C1C", text: "#FFFFFF" },
};

export function AlertBanner({ alert, onDismiss, onPress }: AlertBannerProps) {
  const config = ALERT_CONFIG[alert.level];
  const translateY = useRef(new Animated.Value(-80)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const anim = Animated.parallel([
      Animated.spring(translateY, {
        toValue: 0,
        tension: 100,
        friction: 8,
        useNativeDriver: true,
      }),
      Animated.timing(opacity, {
        toValue: 1,
        duration: 200,
        useNativeDriver: true,
      }),
    ]);
    anim.start();

    if (alert.level === "critical") {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } else if (alert.level === "medium") {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    }
    return () => anim.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const bgColor = config.bg;
  const textColor = config.text;

  return (
    <Animated.View
      style={[
        styles.container,
        { backgroundColor: bgColor, transform: [{ translateY }], opacity },
      ]}
    >
      <TouchableOpacity
        style={styles.content}
        onPress={onPress}
        activeOpacity={0.8}
        disabled={!onPress}
        accessibilityRole={onPress ? "button" : undefined}
        accessibilityLabel={alert.message}
      >
        <Ionicons name={config.icon as any} size={20} color={textColor} />
        <Text style={[styles.message, { color: textColor }]} numberOfLines={2}>
          {alert.message}
        </Text>
      </TouchableOpacity>
      {onDismiss && (
        <TouchableOpacity onPress={onDismiss} style={styles.dismiss} accessibilityRole="button" accessibilityLabel="Dismiss alert">
          <Ionicons name="close" size={18} color={textColor} />
        </TouchableOpacity>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 12,
    marginHorizontal: 16,
    marginBottom: 8,
  },
  content: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 48,
  },
  message: {
    flex: 1,
    fontSize: 14,
    fontFamily: "Inter_500Medium",
    lineHeight: 18,
  },
  dismiss: {
    minWidth: 48,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: 4,
  },
});
