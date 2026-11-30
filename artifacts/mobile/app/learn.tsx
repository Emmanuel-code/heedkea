import { Ionicons } from "@expo/vector-icons";
import { Stack, router } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import React, { useState } from "react";
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  Modal,
  Share,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useApp } from "@/context/AppContext";
import { useColors } from "@/hooks/useColors";
import { getTreatmentGuide, MedicationInfo } from "@/constants/treatmentGuides";
import * as Haptics from "expo-haptics";

type Tab = "overview" | "meds" | "diet" | "exercise" | "lifestyle" | "tutorials";

const TABS: Array<{ id: Tab; label: string; icon: string }> = [
  { id: "overview", label: "Overview", icon: "information-circle" },
  { id: "meds", label: "Medications", icon: "medical" },
  { id: "diet", label: "Diet", icon: "restaurant" },
  { id: "exercise", label: "Exercise", icon: "fitness" },
  { id: "lifestyle", label: "Lifestyle", icon: "leaf" },
  { id: "tutorials", label: "Tutorials", icon: "play-circle" },
];

export default function LearnScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { condition, getConditionConfig } = useApp();
  const condConfig = getConditionConfig();
  const guide = getTreatmentGuide(condition ?? "type2_diabetes");
  const accent = condConfig.accentColor;
  const [tab, setTab] = useState<Tab>("overview");
  const [selectedMed, setSelectedMed] = useState<MedicationInfo | null>(null);
  const [selectedTutorial, setSelectedTutorial] = useState<{ title: string; body: string } | null>(null);

  const handleShareGuide = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      await Share.share({
        title: `${condConfig.label} Management Guide - HEEDKEA`,
        message: `📚 Helpful ${condConfig.label} Guide & Clinical Best Practices from HEEDKEA:\n\nIncludes meal tips, medication schedules, and lifestyle routines to stay in healthy range.\n\nGet HEEDKEA: https://play.google.com/store/apps/details?id=com.heedkea.app`,
      });
    } catch (e) {
      console.error(e);
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />

      <LinearGradient
        colors={[accent, accent + "CC"]}
        style={[styles.header, { paddingTop: insets.top + 12 }]}
      >
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", width: "100%" }}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
            <Ionicons name="chevron-back" size={24} color="#fff" />
          </TouchableOpacity>
          <TouchableOpacity onPress={handleShareGuide} style={styles.backBtn} accessibilityLabel="Share health guide">
            <Ionicons name="share-social" size={20} color="#fff" />
          </TouchableOpacity>
        </View>
        <Text style={styles.headerTitle} allowFontScaling={false}>{condConfig.label} Guide</Text>
        <Text style={styles.headerSubtitle} allowFontScaling={false}>Evidence-based info • Tap any item to learn more</Text>
      </LinearGradient>

      {/* Tab pills */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.tabsRow}
        style={{ flexGrow: 0 }}
      >
        {TABS.map((t) => (
          <TouchableOpacity
            key={t.id}
            onPress={() => setTab(t.id)}
            style={[
              styles.tabPill,
              { backgroundColor: tab === t.id ? accent : colors.card, borderColor: colors.border },
            ]}
          >
            <Ionicons
              name={t.icon as any}
              size={15}
              color={tab === t.id ? "#fff" : colors.mutedForeground}
            />
            <Text
              style={[
                styles.tabPillText,
                { color: tab === t.id ? "#fff" : colors.foreground },
              ]}
              allowFontScaling={false}
            >
              {t.label}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 100, gap: 12 }}>
        {tab === "overview" && (
          <>
            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.body, { color: colors.foreground }]}>{guide.overview}</Text>
            </View>

            <View style={[styles.card, { backgroundColor: "#FEF2F2", borderColor: "#FECACA" }]}>
              <View style={styles.alertHeader}>
                <Ionicons name="warning" size={20} color="#DC2626" />
                <Text style={[styles.cardTitle, { color: "#991B1B" }]}>Call 911 if you experience</Text>
              </View>
              {guide.whenToCall911.map((s, i) => (
                <View key={i} style={styles.bulletRow}>
                  <View style={[styles.bullet, { backgroundColor: "#DC2626" }]} />
                  <Text style={[styles.bulletText, { color: "#7F1D1D" }]}>{s}</Text>
                </View>
              ))}
            </View>
          </>
        )}

        {tab === "meds" && (
          <>
            <Text style={[styles.sectionHint, { color: colors.mutedForeground }]}>
              Tap any medication for full details. Always confirm with your prescriber.
            </Text>
            {guide.medications.map((m, i) => (
              <TouchableOpacity
                key={i}
                onPress={() => setSelectedMed(m)}
                style={[styles.medCard, { backgroundColor: colors.card, borderColor: colors.border }]}
              >
                <View style={[styles.medIcon, { backgroundColor: accent + "20" }]}>
                  <Ionicons name="medical" size={20} color={accent} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.medName, { color: colors.foreground }]}>{m.name}</Text>
                  <Text style={[styles.medClass, { color: colors.mutedForeground }]}>{m.class}</Text>
                  <Text style={[styles.medPurpose, { color: colors.foreground }]} numberOfLines={1}>{m.purpose}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.mutedForeground} />
              </TouchableOpacity>
            ))}
          </>
        )}

        {tab === "diet" && (
          <>
            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.cardHeaderRow}>
                <Ionicons name="checkmark-circle" size={20} color="#10B981" />
                <Text style={[styles.cardTitle, { color: colors.foreground }]}>Encourage</Text>
              </View>
              {guide.diet.encourage.map((s, i) => (
                <View key={i} style={styles.bulletRow}>
                  <View style={[styles.bullet, { backgroundColor: "#10B981" }]} />
                  <Text style={[styles.bulletText, { color: colors.foreground }]}>{s}</Text>
                </View>
              ))}
            </View>

            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.cardHeaderRow}>
                <Ionicons name="alert-circle" size={20} color="#F59E0B" />
                <Text style={[styles.cardTitle, { color: colors.foreground }]}>Limit</Text>
              </View>
              {guide.diet.limit.map((s, i) => (
                <View key={i} style={styles.bulletRow}>
                  <View style={[styles.bullet, { backgroundColor: "#F59E0B" }]} />
                  <Text style={[styles.bulletText, { color: colors.foreground }]}>{s}</Text>
                </View>
              ))}
            </View>

            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.cardHeaderRow}>
                <Ionicons name="close-circle" size={20} color="#EF4444" />
                <Text style={[styles.cardTitle, { color: colors.foreground }]}>Avoid</Text>
              </View>
              {guide.diet.avoid.map((s, i) => (
                <View key={i} style={styles.bulletRow}>
                  <View style={[styles.bullet, { backgroundColor: "#EF4444" }]} />
                  <Text style={[styles.bulletText, { color: colors.foreground }]}>{s}</Text>
                </View>
              ))}
            </View>

            <View style={[styles.tipCard, { backgroundColor: accent + "12", borderColor: accent + "30" }]}>
              <Ionicons name="bulb" size={18} color={accent} />
              <Text style={[styles.tipText, { color: colors.foreground }]}>{guide.diet.tip}</Text>
            </View>
          </>
        )}

        {tab === "exercise" && (
          <>
            <View style={[styles.goalCard, { backgroundColor: accent }]}>
              <Ionicons name="trophy" size={22} color="#fff" />
              <Text style={styles.goalText}>{guide.exercise.weeklyGoal}</Text>
            </View>
            {guide.exercise.recommended.map((e, i) => (
              <View key={i} style={[styles.exerciseCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <View style={[styles.exerciseIcon, { backgroundColor: accent + "20" }]}>
                  <Ionicons name={e.icon as any} size={22} color={accent} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.exerciseName, { color: colors.foreground }]}>{e.name}</Text>
                  <Text style={[styles.exerciseMeta, { color: colors.mutedForeground }]}>
                    {e.durationMin} min • {e.intensity} intensity
                  </Text>
                </View>
              </View>
            ))}
            <View style={[styles.card, { backgroundColor: "#FFFBEB", borderColor: "#FDE68A" }]}>
              <View style={styles.cardHeaderRow}>
                <Ionicons name="warning" size={18} color="#D97706" />
                <Text style={[styles.cardTitle, { color: "#92400E" }]}>Important cautions</Text>
              </View>
              {guide.exercise.caution.map((s, i) => (
                <View key={i} style={styles.bulletRow}>
                  <View style={[styles.bullet, { backgroundColor: "#D97706" }]} />
                  <Text style={[styles.bulletText, { color: "#78350F" }]}>{s}</Text>
                </View>
              ))}
            </View>
          </>
        )}

        {tab === "lifestyle" && (
          <>
            {guide.lifestyle.map((tip, i) => (
              <View key={i} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, flexDirection: "row", gap: 12 }]}>
                <View style={[styles.lifestyleIcon, { backgroundColor: accent + "20" }]}>
                  <Ionicons name={tip.icon as any} size={22} color={accent} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.cardTitle, { color: colors.foreground }]}>{tip.title}</Text>
                  <Text style={[styles.body, { color: colors.mutedForeground, marginTop: 4 }]}>{tip.body}</Text>
                </View>
              </View>
            ))}
          </>
        )}

        {tab === "tutorials" && (
          <>
            <Text style={[styles.sectionHint, { color: colors.mutedForeground }]}>
              Quick walkthroughs to help you get the most from HEEDKEA.
            </Text>
            {guide.tutorials.map((t, i) => (
              <TouchableOpacity
                key={i}
                onPress={() => setSelectedTutorial({ title: t.title, body: t.description })}
                style={[styles.tutorialCard, { backgroundColor: colors.card, borderColor: colors.border }]}
              >
                <View style={[styles.playIcon, { backgroundColor: accent }]}>
                  <Ionicons name="play" size={18} color="#fff" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.medName, { color: colors.foreground }]}>{t.title}</Text>
                  <Text style={[styles.medClass, { color: colors.mutedForeground }]}>{t.minutes} min • Watch</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.mutedForeground} />
              </TouchableOpacity>
            ))}
          </>
        )}
      </ScrollView>

      {/* Medication detail modal */}
      <Modal visible={!!selectedMed} animationType="slide" transparent presentationStyle="overFullScreen">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalSheet, { backgroundColor: colors.card, paddingBottom: insets.bottom + 24 }]}>
            <View style={styles.modalHandle} />
            {selectedMed && (
              <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
                <View>
                  <Text style={[styles.modalTitle, { color: colors.foreground }]}>{selectedMed.name}</Text>
                  <Text style={[styles.medClass, { color: accent, marginTop: 4 }]}>{selectedMed.class}</Text>
                </View>
                <View>
                  <Text style={[styles.modalLabel, { color: colors.mutedForeground }]}>What it does</Text>
                  <Text style={[styles.body, { color: colors.foreground }]}>{selectedMed.purpose}</Text>
                </View>
                {selectedMed.takenWith && (
                  <View>
                    <Text style={[styles.modalLabel, { color: colors.mutedForeground }]}>How to take</Text>
                    <Text style={[styles.body, { color: colors.foreground }]}>{selectedMed.takenWith}</Text>
                  </View>
                )}
                <View>
                  <Text style={[styles.modalLabel, { color: colors.mutedForeground }]}>Common side effects</Text>
                  {selectedMed.commonSideEffects.map((s, i) => (
                    <View key={i} style={styles.bulletRow}>
                      <View style={[styles.bullet, { backgroundColor: accent }]} />
                      <Text style={[styles.bulletText, { color: colors.foreground }]}>{s}</Text>
                    </View>
                  ))}
                </View>
                <Text style={[styles.disclaimer, { color: colors.mutedForeground }]}>
                  Educational only. Always confirm dosing and side effects with your prescriber.
                </Text>
                <TouchableOpacity
                  style={[styles.modalCta, { backgroundColor: accent }]}
                  onPress={() => setSelectedMed(null)}
                >
                  <Text style={styles.modalCtaText}>Close</Text>
                </TouchableOpacity>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* Tutorial modal */}
      <Modal visible={!!selectedTutorial} animationType="slide" transparent presentationStyle="overFullScreen">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalSheet, { backgroundColor: colors.card, paddingBottom: insets.bottom + 24 }]}>
            <View style={styles.modalHandle} />
            {selectedTutorial && (
              <View style={{ padding: 20, gap: 16 }}>
                <View style={[styles.videoPlaceholder, { backgroundColor: accent + "20" }]}>
                  <Ionicons name="play-circle" size={64} color={accent} />
                  <Text style={[styles.videoLabel, { color: colors.foreground }]}>Tutorial Preview</Text>
                  <Text style={[styles.videoSubtle, { color: colors.mutedForeground }]}>
                    Video player coming soon
                  </Text>
                </View>
                <Text style={[styles.modalTitle, { color: colors.foreground }]}>{selectedTutorial.title}</Text>
                <Text style={[styles.body, { color: colors.mutedForeground }]}>{selectedTutorial.body}</Text>
                <TouchableOpacity
                  style={[styles.modalCta, { backgroundColor: accent }]}
                  onPress={() => setSelectedTutorial(null)}
                >
                  <Text style={styles.modalCtaText}>Done</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { paddingHorizontal: 20, paddingBottom: 24, gap: 4 },
  backBtn: {
    width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.2)", marginBottom: 8,
  },
  headerTitle: { color: "#fff", fontSize: 24, fontFamily: "Inter_700Bold" },
  headerSubtitle: { color: "rgba(255,255,255,0.85)", fontSize: 13, fontFamily: "Inter_400Regular" },
  tabsRow: { paddingHorizontal: 16, paddingVertical: 12, gap: 8 },
  tabPill: {
    flexDirection: "row", alignItems: "center", gap: 6,
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, borderWidth: 1,
  },
  tabPillText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  card: { padding: 16, borderRadius: 16, borderWidth: 1, gap: 8 },
  cardHeaderRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 4 },
  cardTitle: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  body: { fontSize: 14, fontFamily: "Inter_400Regular", lineHeight: 20 },
  sectionHint: { fontSize: 12, fontFamily: "Inter_500Medium", paddingHorizontal: 4, marginBottom: 4 },
  alertHeader: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 8 },
  bulletRow: { flexDirection: "row", alignItems: "flex-start", gap: 10, paddingVertical: 4 },
  bullet: { width: 6, height: 6, borderRadius: 3, marginTop: 8 },
  bulletText: { flex: 1, fontSize: 14, fontFamily: "Inter_400Regular", lineHeight: 20 },
  medCard: {
    flexDirection: "row", alignItems: "center", gap: 12,
    padding: 14, borderRadius: 14, borderWidth: 1,
  },
  medIcon: { width: 42, height: 42, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  medName: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  medClass: { fontSize: 12, fontFamily: "Inter_500Medium", marginTop: 2 },
  medPurpose: { fontSize: 13, fontFamily: "Inter_400Regular", marginTop: 2 },
  tipCard: {
    flexDirection: "row", alignItems: "flex-start", gap: 10,
    padding: 14, borderRadius: 12, borderWidth: 1,
  },
  tipText: { flex: 1, fontSize: 13, fontFamily: "Inter_500Medium", lineHeight: 18 },
  goalCard: {
    flexDirection: "row", alignItems: "center", gap: 12,
    padding: 16, borderRadius: 16,
  },
  goalText: { flex: 1, color: "#fff", fontSize: 14, fontFamily: "Inter_600SemiBold", lineHeight: 20 },
  exerciseCard: {
    flexDirection: "row", alignItems: "center", gap: 12,
    padding: 14, borderRadius: 14, borderWidth: 1,
  },
  exerciseIcon: { width: 42, height: 42, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  exerciseName: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  exerciseMeta: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
  lifestyleIcon: { width: 42, height: 42, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  tutorialCard: {
    flexDirection: "row", alignItems: "center", gap: 12,
    padding: 14, borderRadius: 14, borderWidth: 1,
  },
  playIcon: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center" },
  modalOverlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.5)" },
  modalSheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: "85%" },
  modalHandle: { width: 36, height: 4, borderRadius: 2, backgroundColor: "#9CA3AF", alignSelf: "center", marginTop: 10 },
  modalTitle: { fontSize: 22, fontFamily: "Inter_700Bold" },
  modalLabel: { fontSize: 12, fontFamily: "Inter_600SemiBold", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 6 },
  modalCta: { paddingVertical: 14, borderRadius: 12, alignItems: "center", marginTop: 4 },
  modalCtaText: { color: "#fff", fontSize: 15, fontFamily: "Inter_600SemiBold" },
  disclaimer: { fontSize: 11, fontFamily: "Inter_400Regular", fontStyle: "italic", lineHeight: 16 },
  videoPlaceholder: {
    height: 200, borderRadius: 16, alignItems: "center", justifyContent: "center", gap: 8,
  },
  videoLabel: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  videoSubtle: { fontSize: 12, fontFamily: "Inter_400Regular" },
});
