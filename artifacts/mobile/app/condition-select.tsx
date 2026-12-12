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

const GROUPS = [
  {
    id: "diabetes",
    label: "Diabetes",
    icon: "water",
    description: "Manage blood sugar levels, insulin tracking, and carbs.",
    accentColor: "#F43F5E",
    gradientColors: ["#F43F5E", "#FB7185"],
    options: [
      { id: "type1_diabetes", label: "Type 1 Diabetes", desc: "For autoimmune insulin-dependent diabetes" },
      { id: "type2_diabetes", label: "Type 2 Diabetes", desc: "For insulin-resistant or lifestyle-managed diabetes" },
      { id: "type2_diabetes", label: "I don't know which type", desc: "We'll set up standard blood glucose logs to start" }
    ]
  },
  {
    id: "bp",
    label: "Blood Pressure",
    icon: "heart",
    description: "Track systolic & diastolic trends, hydration, and sodium.",
    accentColor: "#8B5CF6",
    gradientColors: ["#8B5CF6", "#A78BFA"],
    options: [
      { id: "hypertension", label: "Hypertension (High BP)", desc: "For managing high blood pressure levels" },
      { id: "hypotension", label: "Hypotension (Low BP)", desc: "For monitoring low blood pressure or orthostatic symptoms" },
      { id: "hypertension", label: "I don't know yet", desc: "We'll setup standard blood pressure checks to start" }
    ]
  },
  {
    id: "other",
    label: "General Wellness",
    icon: "happy",
    description: "Daily self-care, symptom logs, and lifestyle tracking.",
    accentColor: "#0F766E",
    gradientColors: ["#0F766E", "#2DD4BF"],
    options: [
      { id: "other", label: "General Wellness & Self-Care", desc: "Log daily energy, check symptoms, and coordinate with doctors" }
    ]
  }
];

export default function ConditionSelectScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { setCondition } = useApp();
  const [selected, setSelected] = useState<ConditionType | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [expandedGroup, setExpandedGroup] = useState<string | null>(null);
  // Track the exact option tapped: two options can share a condition id
  // (e.g. "I don't know which type"), so id alone highlights both.
  const [selectedLabel, setSelectedLabel] = useState<string | null>(null);

  const handleGroupTap = (groupId: string, optionsCount: number) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (optionsCount === 1) {
      setSelected("other");
      setSelectedLabel("General Wellness & Self-Care");
      setExpandedGroup(null);
    } else {
      const nextExpanded = expandedGroup === groupId ? null : groupId;
      setExpandedGroup(nextExpanded);
      if (nextExpanded) {
        // No silent pre-selection: the user picks the exact option.
        setSelected(null);
        setSelectedLabel(null);
      } else {
        // If collapsed and the selected option belonged to this group, clear selection
        setSelected(null);
        setSelectedLabel(null);
      }
    }
  };

  const handleSelectOption = (optionId: ConditionType, label: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setSelected(optionId);
    setSelectedLabel(label);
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
          <Text style={[styles.stepText, { color: colors.primary }]}>A few quick questions next</Text>
        </View>
        <Text style={[styles.title, { color: colors.foreground }]}>
          What are you{"\n"}managing?
        </Text>
        <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
          This sets which readings and cards HEEDKEA shows you. You can change it later.
        </Text>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 120 }]}
        showsVerticalScrollIndicator={false}
      >
        {GROUPS.map((group) => {
          const isExpanded = expandedGroup === group.id;
          const hasSelectedOption = group.options.some(opt => opt.id === selected);
          
          return (
            <View
              key={group.id}
              style={[
                styles.groupWrapper,
                {
                  backgroundColor: colors.card,
                  borderColor: isExpanded || hasSelectedOption ? group.accentColor : colors.border,
                  borderWidth: isExpanded || hasSelectedOption ? 2 : 1,
                  borderRadius: 18,
                  overflow: "hidden"
                }
              ]}
            >
              <TouchableOpacity
                style={[
                  styles.card,
                  { borderWidth: 0, shadowOpacity: 0, elevation: 0 }
                ]}
                onPress={() => handleGroupTap(group.id, group.options.length)}
                activeOpacity={0.85}
              >
                <LinearGradient
                  colors={
                    (isExpanded || hasSelectedOption
                      ? [...group.gradientColors]
                      : [group.accentColor + "20", group.accentColor + "10"]) as [string, string, ...string[]]
                  }
                  style={styles.cardIconBg}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                >
                  <Ionicons
                    name={group.icon as any}
                    size={28}
                    color={isExpanded || hasSelectedOption ? "#fff" : group.accentColor}
                  />
                </LinearGradient>

                <View style={styles.cardContent}>
                  <View style={styles.cardTop}>
                    <Text style={[styles.cardLabel, { color: colors.foreground }]}>
                      {group.label}
                    </Text>
                    <Text
                      style={[styles.cardTagline, { color: group.accentColor }]}
                    >
                      {group.options.length > 1 ? `${group.options.length} options available` : "General health tracking"}
                    </Text>
                  </View>
                  <Text
                    style={[styles.cardDescription, { color: colors.mutedForeground }]}
                    numberOfLines={2}
                  >
                    {group.description}
                  </Text>
                </View>
                {group.options.length > 1 && (
                  <Ionicons
                    name={isExpanded ? "chevron-up" : "chevron-down"}
                    size={20}
                    color={colors.mutedForeground}
                    style={{ marginTop: 4 }}
                  />
                )}
              </TouchableOpacity>

              {isExpanded && group.options.length > 1 && (
                <View style={[styles.subOptionsContainer, { borderTopColor: colors.border, borderTopWidth: 1, backgroundColor: colors.muted + "20" }]}>
                  {group.options.map((opt, optIndex) => {
                    const isOptionSelected = selectedLabel === opt.label;
                    return (
                      <TouchableOpacity
                        key={optIndex}
                        style={[
                          styles.subOptionCard,
                          {
                            backgroundColor: isOptionSelected ? group.accentColor + "15" : colors.card,
                            borderColor: isOptionSelected ? group.accentColor : colors.border
                          }
                        ]}
                        onPress={() => handleSelectOption(opt.id as any, opt.label)}
                        activeOpacity={0.7}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.subOptionTitle, { color: colors.foreground }]}>{opt.label}</Text>
                          <Text style={{ fontSize: 12, color: colors.mutedForeground, marginTop: 2 }}>{opt.desc}</Text>
                        </View>
                        {isOptionSelected && (
                          <View style={[styles.subCheckmark, { backgroundColor: group.accentColor }]}>
                            <Ionicons name="checkmark" size={12} color="#fff" />
                          </View>
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            </View>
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
              {selectedLabel ?? selectedConfig?.label} selected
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
  groupWrapper: {
    marginBottom: 12,
  },
  subOptionsContainer: {
    padding: 16,
    gap: 10,
  },
  subOptionCard: {
    flexDirection: "row",
    alignItems: "center",
    padding: 14,
    borderRadius: 12,
    borderWidth: 1.5,
  },
  subOptionTitle: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  subCheckmark: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: 10,
  },
});
