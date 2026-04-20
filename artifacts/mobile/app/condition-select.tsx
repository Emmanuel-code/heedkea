import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import React, { useRef, useState } from "react";
import {
  Animated,
  Dimensions,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";
import { useApp } from "@/context/AppContext";
import { CONDITIONS, ConditionType } from "@/constants/conditions";

const { width } = Dimensions.get("window");

export default function ConditionSelectScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { setCondition } = useApp();
  const [selected, setSelected] = useState<ConditionType | null>(null);
  const [confirming, setConfirming] = useState(false);
  const scaleAnims = useRef(CONDITIONS.map(() => new Animated.Value(1))).current;

  const handleSelect = (id: ConditionType, index: number) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setSelected(id);

    Animated.sequence([
      Animated.spring(scaleAnims[index], {
        toValue: 0.96,
        tension: 400,
        friction: 10,
        useNativeDriver: true,
      }),
      Animated.spring(scaleAnims[index], {
        toValue: 1,
        tension: 300,
        friction: 12,
        useNativeDriver: true,
      }),
    ]).start();
  };

  const handleContinue = () => {
    if (!selected) return;
    setConfirming(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setCondition(selected);
    setTimeout(() => router.replace("/setup"), 400);
  };

  const selectedConfig = CONDITIONS.find((c) => c.id === selected);

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <LinearGradient
        colors={
          selectedConfig
            ? [selectedConfig.accentColor + "18", colors.background]
            : [colors.gradientStart + "10", colors.background]
        }
        style={StyleSheet.absoluteFill}
      />

      <View style={[styles.header, { paddingTop: insets.top + 20 }]}>
        <View style={[styles.stepPill, { backgroundColor: colors.primary + "20" }]}>
          <Text style={[styles.stepText, { color: colors.primary }]}>Step 1 of 3</Text>
        </View>
        <Text style={[styles.title, { color: colors.foreground }]}>
          What are you{"\n"}managing?
        </Text>
        <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
          PulseGuard tailors every feature to your specific condition
        </Text>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 120 }]}
        showsVerticalScrollIndicator={false}
      >
        {CONDITIONS.map((condition, index) => {
          const isSelected = selected === condition.id;
          return (
            <Animated.View
              key={condition.id}
              style={{ transform: [{ scale: scaleAnims[index] }] }}
            >
              <TouchableOpacity
                style={[
                  styles.card,
                  {
                    backgroundColor: isSelected
                      ? condition.accentColor + "12"
                      : colors.card,
                    borderColor: isSelected ? condition.accentColor : colors.border,
                    borderWidth: isSelected ? 2 : 1,
                  },
                ]}
                onPress={() => handleSelect(condition.id, index)}
                activeOpacity={0.85}
              >
                <LinearGradient
                  colors={
                    isSelected
                      ? [...condition.gradientColors]
                      : [condition.accentColor + "20", condition.accentColor + "10"]
                  }
                  style={styles.cardIconBg}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                >
                  <Ionicons
                    name={condition.icon as any}
                    size={28}
                    color={isSelected ? "#fff" : condition.accentColor}
                  />
                </LinearGradient>

                <View style={styles.cardContent}>
                  <View style={styles.cardTop}>
                    <Text style={[styles.cardLabel, { color: colors.foreground }]}>
                      {condition.label}
                    </Text>
                    <Text
                      style={[styles.cardTagline, { color: condition.accentColor }]}
                    >
                      {condition.tagline}
                    </Text>
                  </View>
                  <Text
                    style={[styles.cardDescription, { color: colors.mutedForeground }]}
                    numberOfLines={2}
                  >
                    {condition.description}
                  </Text>

                  <View style={styles.featurePills}>
                    {[
                      condition.features.glucoseTracking && "Glucose",
                      condition.features.bpTracking && "Blood Pressure",
                      condition.features.insulinTracking && "Insulin",
                      condition.features.symptomTracking && "Symptoms",
                      condition.features.a1cTracking && "A1c",
                    ]
                      .filter(Boolean)
                      .slice(0, 3)
                      .map((feat) => (
                        <View
                          key={feat as string}
                          style={[
                            styles.featurePill,
                            { backgroundColor: condition.accentColor + "18" },
                          ]}
                        >
                          <Text
                            style={[styles.featurePillText, { color: condition.accentColor }]}
                          >
                            {feat}
                          </Text>
                        </View>
                      ))}
                  </View>
                </View>

                {isSelected && (
                  <View
                    style={[
                      styles.checkmark,
                      { backgroundColor: condition.accentColor },
                    ]}
                  >
                    <Ionicons name="checkmark" size={14} color="#fff" />
                  </View>
                )}
              </TouchableOpacity>
            </Animated.View>
          );
        })}
      </ScrollView>

      <View
        style={[
          styles.footer,
          {
            backgroundColor: colors.background,
            borderTopColor: colors.border,
            paddingBottom: insets.bottom + 16,
          },
        ]}
      >
        {selected && (
          <View style={styles.selectionInfo}>
            <View
              style={[
                styles.selectionDot,
                { backgroundColor: selectedConfig?.accentColor },
              ]}
            />
            <Text style={[styles.selectionText, { color: colors.mutedForeground }]}>
              {selectedConfig?.label} selected
            </Text>
          </View>
        )}
        <TouchableOpacity
          style={[
            styles.continueBtn,
            {
              backgroundColor: selected
                ? selectedConfig?.accentColor ?? colors.primary
                : colors.muted,
            },
          ]}
          onPress={handleContinue}
          disabled={!selected || confirming}
          activeOpacity={0.85}
        >
          <Text
            style={[
              styles.continueBtnText,
              { color: selected ? "#fff" : colors.mutedForeground },
            ]}
          >
            {confirming ? "Setting up..." : "Continue"}
          </Text>
          {selected && !confirming && (
            <Ionicons name="arrow-forward" size={20} color="#fff" />
          )}
        </TouchableOpacity>
        <Text style={[styles.footerNote, { color: colors.mutedForeground }]}>
          You can change this later in Settings
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { paddingHorizontal: 24, paddingBottom: 20, gap: 12 },
  stepPill: {
    alignSelf: "flex-start",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
  },
  stepText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  title: { fontSize: 32, fontFamily: "Inter_700Bold", lineHeight: 40 },
  subtitle: { fontSize: 14, fontFamily: "Inter_400Regular", lineHeight: 22 },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: 16, gap: 12 },
  card: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 14,
    padding: 16,
    borderRadius: 18,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  cardIconBg: {
    width: 56,
    height: 56,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  cardContent: { flex: 1, gap: 6 },
  cardTop: { gap: 2 },
  cardLabel: { fontSize: 17, fontFamily: "Inter_700Bold" },
  cardTagline: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  cardDescription: { fontSize: 13, fontFamily: "Inter_400Regular", lineHeight: 19 },
  featurePills: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  featurePill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
  featurePillText: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
  checkmark: {
    position: "absolute",
    top: 12,
    right: 12,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  footer: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 20,
    paddingTop: 16,
    borderTopWidth: 1,
    gap: 10,
  },
  selectionInfo: { flexDirection: "row", alignItems: "center", gap: 8, justifyContent: "center" },
  selectionDot: { width: 8, height: 8, borderRadius: 4 },
  selectionText: { fontSize: 13, fontFamily: "Inter_400Regular" },
  continueBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingVertical: 18,
    borderRadius: 16,
  },
  continueBtnText: { fontSize: 17, fontFamily: "Inter_600SemiBold" },
  footerNote: { fontSize: 12, fontFamily: "Inter_400Regular", textAlign: "center" },
});
