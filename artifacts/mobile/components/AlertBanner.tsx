import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import React, { useEffect, useRef } from "react";
import { Animated, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useColors } from "@/hooks/useColors";
import { Alert, AlertLevel } from "@/context/AppContext";

interface AlertBannerProps {
  alert: Alert;
  onDismiss?: () => void;
  onPress?: () => void;
}

const ALERT_CONFIG: Record<AlertLevel, { icon: string; bgKey: string; textKey: string }> = {
  normal: { icon: "checkmark-circle", bgKey: "success", textKey: "successForeground" },
  low: { icon: "warning", bgKey: "warning", textKey: "warningForeground" },
  medium: { icon: "alert-circle", bgKey: "warning", textKey: "warningForeground" },
  critical: { icon: "alert-circle", bgKey: "critical", textKey: "criticalForeground" },
};

export function AlertBanner({ alert, onDismiss, onPress }: AlertBannerProps) {
  const colors = useColors();
  const config = ALERT_CONFIG[alert.level];
  const translateY = useRef(new Animated.Value(-80)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.parallel([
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
    ]).start();

    if (alert.level === "critical") {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } else if (alert.level === "medium") {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    }
  }, []);

  const bgColor = (colors as any)[config.bgKey];
  const textColor = (colors as any)[config.textKey];

  return (
    <Animated.View
      style={[
        styles.container,
        { backgroundColor: bgColor, transform: [{ translateY }], opacity },
      ]}
    >
      <TouchableOpacity style={styles.content} onPress={onPress} activeOpacity={0.8}>
        <Ionicons name={config.icon as any} size={20} color={textColor} />
        <Text style={[styles.message, { color: textColor }]} numberOfLines={2}>
          {alert.message}
        </Text>
      </TouchableOpacity>
      {onDismiss && (
        <TouchableOpacity onPress={onDismiss} style={styles.dismiss}>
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
  },
  message: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    lineHeight: 18,
  },
  dismiss: {
    padding: 4,
    marginLeft: 8,
  },
});
