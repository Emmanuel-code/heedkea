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
  Linking,
  Alert,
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
  { id: "tutorials", label: "Guides", icon: "book" },
];

/**
 * Real step-by-step text guides. There are no videos in HEEDKEA, so
 * nothing here pretends to play one. Steps describe what the app
 * actually does today.
 */
function guideSteps(title: string, description: string, emergencyNumber: string): string[] {
  const t = title.toLowerCase();
  if (t.includes("reminder")) {
    return [
      "Open the Meds tab and tap + to add a medication, or tap an existing one to check its dose times.",
      "Set the dose times to match the schedule your prescriber gave you.",
      "Allow notifications for HEEDKEA in your phone settings, otherwise reminders cannot reach you.",
      "When you take a dose, tap it in the Meds tab to mark it taken. Only mark doses you actually took.",
    ];
  }
  if (t.includes("insulin")) {
    return [
      "Follow the insulin plan your own clinician gave you — HEEDKEA does not calculate or recommend doses.",
      "Log your glucose before meals and at bedtime so patterns are visible in History.",
      "Keep fast-acting carbohydrate with you at all times in case of a low.",
      `If you feel unwell or your reading is critical, seek medical help first and call ${emergencyNumber} in an emergency.`,
    ];
  }
  if (t.includes("log") || t.includes("reading") || t.includes("glucose") || t.includes("blood pressure") || t.includes("bp")) {
    return [
      "Wash and dry your hands before a finger-prick glucose test.",
      "Take the reading with your meter or cuff, following its instructions.",
      "In HEEDKEA, tap the + / log button and enter the exact value and unit your device showed.",
      "Add a note (for example, before or after a meal) so the reading makes sense later.",
    ];
  }
  if (t.includes("caregiver") || t.includes("circle") || t.includes("family")) {
    return [
      "Open Circle of Care from Settings and add a caregiver with a correct phone number or email.",
      "Free accounts can add 1 caregiver and critical-reading alerts to that caregiver are free; HEEDKEA PRO only lifts the limit so you can add more than one. Automatic in-app/email alerts need a cloud account — in local mode HEEDKEA opens a message for you to send yourself.",
      "Caregivers can receive critical-reading alerts and summaries you send — they cannot watch your readings live.",
      "Check the contact details are correct; alerts cannot reach a wrong number.",
    ];
  }
  return [
    description,
    "Use the tabs at the bottom of HEEDKEA to log readings, check History, and manage medications.",
    "If anything in this guide conflicts with advice from your own clinician, follow your clinician.",
  ];
}

/**
 * Strip/qualify prescribing & dosing instructions from guide data at
 * render time. This screen is education, not a prescription: no dose,
 * ratio, timing schedule or dose-change instruction from the guide data
 * may reach the user as an instruction for them personally.
 */
function qualifyDosing(text: string): string {
  return text
    .replace(/Reduce bolus by 25[–-]50% before sustained activity/gi,
      "Talk to your clinician in advance about whether your insulin plan should change around sustained activity — do not change doses based on this guide")
    .replace(/\b(reduce|increase|adjust|change)\b[^.]{0,40}\b(bolus|basal|insulin|dose|dosage)\b[^.]*/gi,
      "Talk to your clinician before any insulin or dose change — do not change doses based on this guide")
    .replace(/1 unit of bolus typically covers 10[–-]15 g carbs[^.]*/gi,
      "Carb ratios vary a lot between people and are set by your own clinician")
    .replace(/\b\d+(?:\.\d+)?\s*units?\b[^.]{0,30}\bcovers?\b[^.]*/gi,
      "Carb ratios vary a lot between people and are set by your own clinician")
    .replace(/Pair every carbohydrate-containing meal with the appropriate bolus\.?/gi,
      "Follow the insulin plan your own clinician gave you for meals.")
    .replace(/after a correction dose/gi,
      "after following your clinician's correction plan")
    .replace(/Configure bolus \+ basal alerts that match your routine\.?/gi,
      "Set reminders that match the plan your clinician gave you.");
}

/** Medication timing in guide data is general information only. */
function qualifyTiming(text: string): string {
  return `${qualifyDosing(text)} — general information only; take it exactly as your own prescription label and prescriber direct, not by this guide.`;
}

export default function LearnScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { condition, getConditionConfig, emergencyNumber, profile } = useApp();
  const lt = !!profile.largeText;
  const bodyStyle = [styles.body, lt && { fontSize: 17, lineHeight: 25 }];
  const bulletStyle = [styles.bulletText, lt && { fontSize: 17, lineHeight: 25 }];
  // Guide thresholds are written in mg/dL; show mmol/L users their unit.
  const unitize = (text: string) =>
    profile.glucoseUnit === "mmol/L"
      ? text.replace(/(\d+(?:\.\d+)?)\s*mg\/dL/g, (_m, n) => `${(Number(n) / 18).toFixed(1)} mmol/L`)
      : text;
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
        message: `I use HEEDKEA to track my ${condConfig.label.toLowerCase()} readings and medications. The app includes a general management guide with meal tips and routines.\n\nGet HEEDKEA: https://play.google.com/store/apps/details?id=com.heedkea.app`,
      });
    } catch (e) {
      console.error(e);
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />

      <LinearGradient
        colors={["#0C4A6E", "#134E4A"]}
        style={[styles.header, { paddingTop: insets.top + 12 }]}
      >
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", width: "100%" }}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} accessibilityRole="button" accessibilityLabel="Go back">
            <Ionicons name="chevron-back" size={24} color="#fff" />
          </TouchableOpacity>
          <TouchableOpacity onPress={handleShareGuide} style={styles.backBtn} accessibilityRole="button" accessibilityLabel="Share HEEDKEA with someone">
            <Ionicons name="share-social" size={20} color="#fff" />
          </TouchableOpacity>
        </View>
        <Text style={styles.headerTitle}>{condConfig.label} Guide</Text>
        <Text style={styles.headerSubtitle}>General information only — not medical advice for you personally</Text>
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
              { backgroundColor: tab === t.id ? "#0F766E" : colors.card, borderColor: colors.border },
            ]}
            accessibilityRole="button"
            accessibilityState={{ selected: tab === t.id }}
            accessibilityLabel={`Show ${t.label}`}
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
            >
              {t.label}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 100, gap: 12 }}>
        <View style={[styles.card, { backgroundColor: "#FFFBEB", borderColor: "#FDE68A" }]}>
          <Text style={[...bodyStyle, { color: "#78350F" }]}>
            Educational information only — not medical advice and not a prescription. Never start, stop, substitute or change the dose or timing of any medication or insulin based on this guide. Follow your own prescriber; if this guide conflicts with their advice, follow them. In an emergency call {emergencyNumber}.
          </Text>
        </View>
        {tab === "overview" && (
          <>
            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[...bodyStyle, { color: colors.foreground }]}>{qualifyDosing(guide.overview)}</Text>
            </View>

            <View style={[styles.card, { backgroundColor: "#FEF2F2", borderColor: "#FECACA" }]}>
              <View style={styles.alertHeader}>
                <Ionicons name="warning" size={20} color="#DC2626" />
                <Text style={[styles.cardTitle, { color: "#991B1B" }]}>Call {emergencyNumber} (emergency) if you experience</Text>
              </View>
              {guide.whenToCallEmergency.map((s, i) => (
                <View key={i} style={styles.bulletRow}>
                  <View style={[styles.bullet, { backgroundColor: "#DC2626" }]} />
                  <Text style={[...bulletStyle, { color: "#7F1D1D" }]}>{unitize(qualifyDosing(s))}</Text>
                </View>
              ))}
              <TouchableOpacity
                style={styles.callBtn}
                onPress={() => Linking.openURL(`tel:${emergencyNumber}`).catch(() => Alert.alert("Could not dial", `Please dial ${emergencyNumber} on your phone.`))}
                accessibilityRole="button"
                accessibilityLabel={`Call emergency number ${emergencyNumber}`}
              >
                <Ionicons name="call" size={18} color="#fff" />
                <Text style={styles.callBtnText}>Call {emergencyNumber}</Text>
              </TouchableOpacity>
            </View>

            {/* Reachable entry points for screens that had none */}
            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.cardTitle, { color: colors.foreground }]}>Tools</Text>
              {[
                { label: "Voice Journal", desc: "Record a private spoken journal entry", route: "/voice-journal", icon: "mic" },
                { label: "Log Hydration", desc: "Record glasses of water you drink", route: "/log-hydration", icon: "water" },
                { label: "What-If Simulation", desc: "Educational estimate of how choices may affect readings", route: "/digital-twin", icon: "analytics" },
                { label: "Pharmacy Directory", desc: "Browse listed partner pharmacies (ordering is PRO)", route: "/(tabs)/marketplace", icon: "storefront" },
                { label: "AI Companion Chat · PRO", desc: "Automated AI — not a clinician. Included with HEEDKEA PRO", route: "/live-chat", icon: "chatbubbles" },
              ].map((tool) => (
                <TouchableOpacity
                  key={tool.route}
                  style={styles.toolRow}
                  onPress={() => router.push(tool.route as any)}
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${tool.label}`}
                >
                  <View style={[styles.medIcon, { backgroundColor: accent + "20" }]}>
                    <Ionicons name={tool.icon as any} size={20} color={accent} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.medName, { color: colors.foreground }]}>{tool.label}</Text>
                    <Text style={[styles.medClass, { color: colors.mutedForeground }]}>{tool.desc}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={colors.mutedForeground} />
                </TouchableOpacity>
              ))}
            </View>

            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.cardTitle, { color: colors.foreground }]}>Support</Text>
              <Text style={[...bodyStyle, { color: colors.mutedForeground }]}>
                Stuck or found a bug? Email us — include what you tapped and what happened. For a medical emergency, call {emergencyNumber} first, not support.
              </Text>
              <TouchableOpacity
                style={[styles.callBtn, { backgroundColor: "#0369A1" }]}
                accessibilityRole="button"
                accessibilityLabel="Email HEEDKEA support at heedkea@gmail.com"
                onPress={async () => {
                  const url = `mailto:heedkea@gmail.com?subject=${encodeURIComponent("HEEDKEA support")}`;
                  try {
                    if (!(await Linking.canOpenURL(url))) throw new Error("no-mail");
                    await Linking.openURL(url);
                  } catch {
                    Alert.alert("Could not open email", "No email app could be opened, so nothing was sent. You can email heedkea@gmail.com yourself.");
                  }
                }}
              >
                <Ionicons name="mail" size={18} color="#fff" />
                <Text style={styles.callBtnText}>Email heedkea@gmail.com</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.toolRow}
                onPress={() => router.push("/privacy" as any)}
                accessibilityRole="button" accessibilityLabel="Open Privacy Policy"
              >
                <Text style={[...bodyStyle, { color: colors.foreground, flex: 1 }]}>Privacy Policy</Text>
                <Ionicons name="chevron-forward" size={18} color={colors.mutedForeground} />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.toolRow}
                onPress={() => router.push("/terms" as any)}
                accessibilityRole="button" accessibilityLabel="Open Terms of Service"
              >
                <Text style={[...bodyStyle, { color: colors.foreground, flex: 1 }]}>Terms of Service</Text>
                <Ionicons name="chevron-forward" size={18} color={colors.mutedForeground} />
              </TouchableOpacity>
            </View>
          </>
        )}

        {tab === "meds" && (
          <>
            <Text style={[styles.sectionHint, { color: colors.mutedForeground }]}>
              Tap any medication for general details. This is educational information, not dosing advice — never start, stop, or change a dose based on this guide. Always follow your prescriber.
            </Text>
            {guide.medications.map((m, i) => (
              <TouchableOpacity
                key={i}
                onPress={() => setSelectedMed(m)}
                style={[styles.medCard, { backgroundColor: colors.card, borderColor: colors.border }]}
                accessibilityRole="button"
                accessibilityLabel={`Read general information about ${m.name}`}
              >
                <View style={[styles.medIcon, { backgroundColor: accent + "20" }]}>
                  <Ionicons name="medical" size={20} color={accent} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.medName, { color: colors.foreground }]}>{m.name}</Text>
                  <Text style={[styles.medClass, { color: colors.mutedForeground }]}>{m.class}</Text>
                  <Text style={[styles.medPurpose, { color: colors.foreground }]} numberOfLines={1}>{qualifyDosing(m.purpose)}</Text>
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
                <Ionicons name="checkmark-circle" size={20} color="#047857" />
                <Text style={[styles.cardTitle, { color: colors.foreground }]}>Encourage</Text>
              </View>
              {guide.diet.encourage.map((s, i) => (
                <View key={i} style={styles.bulletRow}>
                  <View style={[styles.bullet, { backgroundColor: "#047857" }]} />
                  <Text style={[...bulletStyle, { color: colors.foreground }]}>{qualifyDosing(s)}</Text>
                </View>
              ))}
            </View>

            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.cardHeaderRow}>
                <Ionicons name="alert-circle" size={20} color="#B45309" />
                <Text style={[styles.cardTitle, { color: colors.foreground }]}>Limit</Text>
              </View>
              {guide.diet.limit.map((s, i) => (
                <View key={i} style={styles.bulletRow}>
                  <View style={[styles.bullet, { backgroundColor: "#B45309" }]} />
                  <Text style={[...bulletStyle, { color: colors.foreground }]}>{qualifyDosing(s)}</Text>
                </View>
              ))}
            </View>

            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.cardHeaderRow}>
                <Ionicons name="close-circle" size={20} color="#B91C1C" />
                <Text style={[styles.cardTitle, { color: colors.foreground }]}>Avoid</Text>
              </View>
              {guide.diet.avoid.map((s, i) => (
                <View key={i} style={styles.bulletRow}>
                  <View style={[styles.bullet, { backgroundColor: "#B91C1C" }]} />
                  <Text style={[...bulletStyle, { color: colors.foreground }]}>{qualifyDosing(s)}</Text>
                </View>
              ))}
            </View>

            <View style={[styles.tipCard, { backgroundColor: accent + "12", borderColor: accent + "30" }]}>
              <Ionicons name="bulb" size={18} color={accent} />
              <Text style={[styles.tipText, { color: colors.foreground }]}>{qualifyDosing(guide.diet.tip)}</Text>
            </View>
          </>
        )}

        {tab === "exercise" && (
          <>
            <View style={[styles.goalCard, { backgroundColor: "#0F766E" }]}>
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
                  <Text style={[...bulletStyle, { color: "#78350F" }]}>{qualifyDosing(s)}</Text>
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
                  <Text style={[...bodyStyle, { color: colors.mutedForeground, marginTop: 4 }]}>{qualifyDosing(tip.body)}</Text>
                </View>
              </View>
            ))}
          </>
        )}

        {tab === "tutorials" && (
          <>
            <Text style={[styles.sectionHint, { color: colors.mutedForeground }]}>
              Step-by-step text guides. HEEDKEA has no tutorial videos.
            </Text>
            {guide.tutorials.map((t, i) => (
              <TouchableOpacity
                key={i}
                onPress={() => setSelectedTutorial({ title: t.title, body: qualifyDosing(t.description) })}
                style={[styles.tutorialCard, { backgroundColor: colors.card, borderColor: colors.border }]}
                accessibilityRole="button"
                accessibilityLabel={`Read guide: ${t.title}`}
              >
                <View style={[styles.playIcon, { backgroundColor: "#0F766E" }]}>
                  <Ionicons name="book" size={18} color="#fff" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.medName, { color: colors.foreground }]}>{t.title}</Text>
                  <Text style={[styles.medClass, { color: colors.mutedForeground }]}>Text guide • about {t.minutes} min read</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.mutedForeground} />
              </TouchableOpacity>
            ))}
          </>
        )}
      </ScrollView>

      {/* Medication detail modal */}
      <Modal visible={!!selectedMed} animationType="slide" transparent presentationStyle="overFullScreen" onRequestClose={() => setSelectedMed(null)}>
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
                  <Text style={[...bodyStyle, { color: colors.foreground }]}>{qualifyDosing(selectedMed.purpose)}</Text>
                </View>
                {selectedMed.takenWith && (
                  <View>
                    <Text style={[styles.modalLabel, { color: colors.mutedForeground }]}>Timing (general information)</Text>
                    <Text style={[...bodyStyle, { color: colors.foreground }]}>{qualifyTiming(selectedMed.takenWith)}</Text>
                  </View>
                )}
                <View>
                  <Text style={[styles.modalLabel, { color: colors.mutedForeground }]}>Common side effects</Text>
                  {selectedMed.commonSideEffects.map((s, i) => (
                    <View key={i} style={styles.bulletRow}>
                      <View style={[styles.bullet, { backgroundColor: accent }]} />
                      <Text style={[...bulletStyle, { color: colors.foreground }]}>{qualifyDosing(s)}</Text>
                    </View>
                  ))}
                </View>
                <Text style={[styles.disclaimer, { color: colors.mutedForeground }]}>
                  Educational only. Always confirm dosing and side effects with your prescriber.
                </Text>
                <TouchableOpacity
                  style={[styles.modalCta, { backgroundColor: "#0F766E" }]}
                  onPress={() => setSelectedMed(null)}
                  accessibilityRole="button"
                  accessibilityLabel="Close medication information"
                >
                  <Text style={styles.modalCtaText}>Close</Text>
                </TouchableOpacity>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* Tutorial modal */}
      <Modal visible={!!selectedTutorial} animationType="slide" transparent presentationStyle="overFullScreen" onRequestClose={() => setSelectedTutorial(null)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalSheet, { backgroundColor: colors.card, paddingBottom: insets.bottom + 24 }]}>
            <View style={styles.modalHandle} />
            {selectedTutorial && (
              <ScrollView contentContainerStyle={{ padding: 20, gap: 14 }}>
                <Text style={[styles.modalTitle, { color: colors.foreground }]}>{selectedTutorial.title}</Text>
                <Text style={[...bodyStyle, { color: colors.mutedForeground }]}>{selectedTutorial.body}</Text>
                {guideSteps(selectedTutorial.title, selectedTutorial.body, emergencyNumber).map((step, i) => (
                  <View key={i} style={styles.stepRow}>
                    <View style={[styles.stepNum, { backgroundColor: "#0F766E" }]}>
                      <Text style={styles.stepNumText}>{i + 1}</Text>
                    </View>
                    <Text style={[...bodyStyle, { color: colors.foreground, flex: 1 }]}>{step}</Text>
                  </View>
                ))}
                <Text style={[styles.disclaimer, { color: colors.mutedForeground }]}>
                  General information only. Follow your own clinician's advice for your treatment.
                </Text>
                <TouchableOpacity
                  style={[styles.modalCta, { backgroundColor: "#0F766E" }]}
                  onPress={() => setSelectedTutorial(null)}
                  accessibilityRole="button"
                  accessibilityLabel="Close guide"
                >
                  <Text style={styles.modalCtaText}>Done</Text>
                </TouchableOpacity>
              </ScrollView>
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
    width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.25)", marginBottom: 8,
  },
  callBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 52, borderRadius: 12, backgroundColor: "#B91C1C", marginTop: 10 },
  callBtnText: { color: "#fff", fontSize: 16, fontFamily: "Inter_700Bold" },
  toolRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingVertical: 6 },
  stepRow: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  stepNum: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center", marginTop: 1 },
  stepNumText: { color: "#fff", fontSize: 14, fontFamily: "Inter_700Bold" },
  headerTitle: { color: "#fff", fontSize: 24, fontFamily: "Inter_700Bold" },
  headerSubtitle: { color: "#FFFFFF", fontSize: 13, fontFamily: "Inter_400Regular" },
  tabsRow: { paddingHorizontal: 16, paddingVertical: 12, gap: 8 },
  tabPill: {
    flexDirection: "row", alignItems: "center", gap: 6,
    paddingHorizontal: 14, minHeight: 48, justifyContent: "center", borderRadius: 24, borderWidth: 1,
  },
  tabPillText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  card: { padding: 16, borderRadius: 16, borderWidth: 1, gap: 8 },
  cardHeaderRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 4 },
  cardTitle: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  body: { fontSize: 14, fontFamily: "Inter_400Regular", lineHeight: 20 },
  sectionHint: { fontSize: 13, fontFamily: "Inter_500Medium", paddingHorizontal: 4, marginBottom: 4, lineHeight: 18 },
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
  modalCta: { minHeight: 52, justifyContent: "center", borderRadius: 12, alignItems: "center", marginTop: 4 },
  modalCtaText: { color: "#fff", fontSize: 15, fontFamily: "Inter_600SemiBold" },
  disclaimer: { fontSize: 12, fontFamily: "Inter_400Regular", fontStyle: "italic", lineHeight: 17 },
});
