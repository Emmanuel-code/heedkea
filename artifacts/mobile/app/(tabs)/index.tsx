import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { LinearGradient } from "expo-linear-gradient";
import { router, useFocusEffect } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ActivityIndicator,
  Alert,
  Linking,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AlertBanner } from "@/components/AlertBanner";
import { AIChatBubble } from "@/components/AIChatBubble";
import { TourOverlay } from "@/components/TourOverlay";
import { GradientCard } from "@/components/GradientCard";
import { RiskGauge } from "@/components/RiskGauge";
import { TrendArrow } from "@/components/TrendArrow";
import { useApp } from "@/context/AppContext";
import { useColors } from "@/hooks/useColors";
import { AIInsightCard } from "@/components/AIInsightCard";
import { PremiumModal } from "@/components/PremiumModal";
import { VoiceLogModal } from "@/components/VoiceLogModal";
import { homeDockBottom, homeScrollPaddingBottom } from "@/constants/layout";
import { VisualFoodModal } from "@/components/VisualFoodModal";
import { convertToDisplay, formatGlucose } from "@/lib/units";
import { localDateKey } from "@/lib/clinical";
import { backupStaleness } from "@/lib/backup";
import { isCriticalGlucose, GLUCOSE_CRITICAL_LOW_MGDL } from "@/lib/clinical";
import { getHydrationGlasses, hydrationKeyForDate, migrateLegacyHydrationEntries } from "@/lib/hydration";
import type { ConditionConfig } from "@/constants/conditions";
import { analyzeDawnPhenomenon, DawnPhenomenonResult } from "@/services/dawnPhenomenonService";
import { loadStreakData, StreakData } from "@/services/gamificationService";


/* Hydration: shared helper lib/hydration.ts is the one key system —
 * `hydration_YYYY-MM-DD` (local date) -> glasses, with one-time
 * migration of the old `hydrationEntries` array. Home, Log Hydration,
 * and History all read/write through it. */
async function loadTodayHydrationGlasses(): Promise<number> {
  return getHydrationGlasses();
}

async function setTodayHydrationGlasses(glasses: number): Promise<void> {
  await migrateLegacyHydrationEntries();
  await AsyncStorage.setItem(hydrationKeyForDate(), String(glasses));
}

function TimeAgo({ timestamp }: { timestamp: number }) {
  const diff = Date.now() - timestamp;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return <Text>Just now</Text>;
  if (mins < 60) return <Text>{mins}m ago</Text>;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return <Text>{hrs}h ago</Text>;
  return <Text>{Math.floor(hrs / 24)}d ago</Text>;
}

function getBPCategory(systolic: number, diastolic: number) {
  // One critical definition, matching lib/clinical bpAlertLevel:
  // >=180/120 or <80/<50 is critical for every condition.
  if (systolic >= 180 || diastolic >= 120) return { label: "Critical — Hypertensive Crisis", color: "#DC2626", emoji: "🚨" };
  if (systolic < 80 || diastolic < 50) return { label: "Critical — Very Low BP", color: "#7C3AED", emoji: "🚨" };
  if (systolic >= 140 || diastolic >= 90) return { label: "Stage 2 High", color: "#B91C1C", emoji: "⚠️" };
  if (systolic >= 130 || diastolic >= 80) return { label: "Stage 1 High", color: "#F97316", emoji: "⬆️" };
  if (systolic < 90 || diastolic < 60) return { label: "Low BP", color: "#8B5CF6", emoji: "⬇️" };
  // Elevated (120-129 systolic, diastolic under 80) is NOT Normal.
  if (systolic >= 120) return { label: "Elevated BP", color: "#B45309", emoji: "⬆️" };
  return { label: "Normal", color: "#047857", emoji: "✓" };
}

function getGlucoseCategory(value: number, low: number, high: number) {
  // The ONE critical definition (lib/clinical): <70 or >250 mg/dL,
  // regardless of the user's personal thresholds.
  if (isCriticalGlucose(value)) {
    return value < GLUCOSE_CRITICAL_LOW_MGDL
      ? { label: "Critical — Low Glucose", color: "#DC2626" }
      : { label: "Critical — High Glucose", color: "#DC2626" };
  }
  if (value < low) return { label: "Low", color: "#B91C1C" };
  if (value > high) return { label: "High", color: "#B45309" };
  return { label: "In Range (all)", color: "#047857" };
}

function DisplayGlucose({ value, unit }: { value?: number; unit: any }) {
  if (value === undefined) return <Text>--</Text>;
  return <Text>{convertToDisplay(value, unit)}</Text>;
}

/* ─── Glucose Hero (Type 1 & 2) ─── */
function GlucoseHeroCard({
  config,
  latestGlucose,
  glucoseTrend,
  inRangePct,
  avgGlucose,
  readingCount,
  pulseAnim,
  profile,
}: any) {
  const glucoseCat = latestGlucose
    ? getGlucoseCategory(latestGlucose.value, profile.lowThreshold, profile.highThreshold)
    : null;
  const heroGradient = config.gradientColors as [string, string];

  return (
    <Animated.View style={{ transform: [{ scale: pulseAnim }] }}>
      <LinearGradient
        colors={heroGradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.heroCard, { shadowColor: config.accentColor }]}
      >
        <View style={styles.heroTop}>
          <View>
            <Text style={styles.heroLabel}>
              {config.id === "type1_diabetes" ? "Latest Blood Glucose" : "Latest Glucose"}
            </Text>
            <View style={styles.heroValueRow}>
              <Text style={styles.heroValue}>
                <DisplayGlucose value={latestGlucose?.value} unit={profile.glucoseUnit} />
              </Text>
              <Text style={styles.heroUnit}>{profile.glucoseUnit || "mg/dL"}</Text>
            </View>
            {latestGlucose && glucoseCat && (
              <View style={styles.heroStatusRow}>
                <View style={[styles.statusDot, { backgroundColor: glucoseCat.color }]} />
                <Text style={styles.heroStatusBadge}>{glucoseCat.label}</Text>
                <Text style={styles.heroStatusDot}> · </Text>
                <Text style={styles.heroTime}><TimeAgo timestamp={latestGlucose.timestamp} /></Text>
              </View>
            )}
            {config.id === "type1_diabetes" && latestGlucose && (
              <Text style={styles.heroSubNote}>
                Target: {formatGlucose(profile.lowThreshold, profile.glucoseUnit)}–{formatGlucose(profile.highThreshold, profile.glucoseUnit)}
              </Text>
            )}
          </View>
          {latestGlucose && (
            <View style={styles.trendArea}>
              <TrendArrow trend={glucoseTrend} size={36} />
              <Text style={styles.trendLabel}>{glucoseTrend.replace("_", " ")}</Text>
            </View>
          )}
        </View>
        <View style={styles.heroFooter}>
          {[
            { val: `${inRangePct}%`, label: "In Range (all)" },
            { val: avgGlucose ? `${convertToDisplay(avgGlucose, profile.glucoseUnit)}` : "--", label: `Avg last 10 (${profile.glucoseUnit})` },
            { val: `${readingCount}`, label: "Readings" },
          ].map((stat, i) => (
            <React.Fragment key={stat.label}>
              {i > 0 && <View style={styles.heroStatDiv} />}
              <View style={styles.heroStat}>
                <Text style={styles.heroStatVal}>{stat.val}</Text>
                <Text style={styles.heroStatLabel}>{stat.label}</Text>
              </View>
            </React.Fragment>
          ))}
        </View>
      </LinearGradient>
    </Animated.View>
  );
}

/* ─── BP Hero (Hypertension) ─── */
function HypertensionHeroCard({ config, latestBP, bpTrend, inBPPct, avgSystolic, readingCount, pulseAnim }: any) {
  const bpCat = latestBP ? getBPCategory(latestBP.systolic, latestBP.diastolic) : null;
  const isCrisis = bpCat?.label.includes("Crisis");
  const isCriticalLow = latestBP && (latestBP.systolic < 80 || latestBP.diastolic < 50);

  return (
    <Animated.View style={{ transform: [{ scale: pulseAnim }] }}>
      <LinearGradient
        colors={config.gradientColors as [string, string]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.heroCard, { shadowColor: config.accentColor }]}
      >
        {isCrisis && (
          <View style={styles.crisisBar}>
            <Ionicons name="warning" size={14} color="#fff" />
            <Text style={styles.crisisText}>SEEK EMERGENCY CARE — BP is dangerously high</Text>
          </View>
        )}
        {isCriticalLow && (
          <View style={[styles.crisisBar, { backgroundColor: "#7C3AED" }]}>
            <Ionicons name="alert-circle" size={14} color="#fff" />
            <Text style={styles.crisisText}>BP is very low — sit or lie down immediately</Text>
          </View>
        )}
        <View style={styles.heroTop}>
          <View>
            <Text style={styles.heroLabel}>Blood Pressure</Text>
            {latestBP ? (
              <View style={styles.bpValueRow}>
                <Text style={styles.bpSystolic}>{latestBP.systolic}</Text>
                <Text style={styles.bpSlash}>/</Text>
                <Text style={styles.bpDiastolic}>{latestBP.diastolic}</Text>
                <Text style={styles.bpUnit}>mmHg</Text>
              </View>
            ) : (
              <Text style={[styles.heroValue, { fontSize: 52 }]}>--/--</Text>
            )}
            {latestBP && bpCat && (
              <View style={styles.heroStatusRow}>
                <View style={[styles.statusDot, { backgroundColor: bpCat.color }]} />
                <Text style={styles.heroStatusBadge}>{bpCat.label}</Text>
                <Text style={styles.heroStatusDot}> · </Text>
                <Text style={styles.heroTime}><TimeAgo timestamp={latestBP.timestamp} /></Text>
              </View>
            )}
            {latestBP?.pulse && (
              <Text style={styles.bpPulse}>♥ {latestBP.pulse} bpm</Text>
            )}
          </View>
          {latestBP && (
            <View style={styles.trendArea}>
              <TrendArrow trend={bpTrend} size={32} />
              <Text style={styles.trendLabel}>{bpTrend.replace("_", " ")}</Text>
            </View>
          )}
        </View>
        <View style={styles.heroFooter}>
          {[
            { val: `${inBPPct}%`, label: "In Target" },
            { val: avgSystolic ? `${avgSystolic}` : "--", label: "Avg Systolic" },
            { val: `${readingCount}`, label: "Readings" },
          ].map((stat, i) => (
            <React.Fragment key={stat.label}>
              {i > 0 && <View style={styles.heroStatDiv} />}
              <View style={styles.heroStat}>
                <Text style={styles.heroStatVal}>{stat.val}</Text>
                <Text style={styles.heroStatLabel}>{stat.label}</Text>
              </View>
            </React.Fragment>
          ))}
        </View>
      </LinearGradient>
    </Animated.View>
  );
}

/* ─── BP Hero (Hypotension) ─── */
function HypotensionHeroCard({ config, latestBP, bpTrend, readingCount, pulseAnim }: any) {
  const bpCat = latestBP ? getBPCategory(latestBP.systolic, latestBP.diastolic) : null;
  const isDangerous = latestBP && (latestBP.systolic < 80 || latestBP.diastolic < 50);
  const isCrisisHigh = latestBP && (latestBP.systolic >= 180 || latestBP.diastolic >= 120);

  return (
    <Animated.View style={{ transform: [{ scale: pulseAnim }] }}>
      <LinearGradient
        colors={config.gradientColors as [string, string]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.heroCard, { shadowColor: config.accentColor }]}
      >
        {isDangerous && (
          <View style={[styles.crisisBar, { backgroundColor: "rgba(0,0,0,0.25)" }]}>
            <Ionicons name="alert-circle" size={14} color="#fff" />
            <Text style={styles.crisisText}>BP is very low — sit or lie down immediately</Text>
          </View>
        )}
        {isCrisisHigh && (
          <View style={styles.crisisBar}>
            <Ionicons name="warning" size={14} color="#fff" />
            <Text style={styles.crisisText}>SEEK EMERGENCY CARE — BP is dangerously high</Text>
          </View>
        )}
        <View style={styles.heroTop}>
          <View>
            <Text style={styles.heroLabel}>Blood Pressure</Text>
            {latestBP ? (
              <View style={styles.bpValueRow}>
                <Text style={styles.bpSystolic}>{latestBP.systolic}</Text>
                <Text style={styles.bpSlash}>/</Text>
                <Text style={styles.bpDiastolic}>{latestBP.diastolic}</Text>
                <Text style={styles.bpUnit}>mmHg</Text>
              </View>
            ) : (
              <Text style={[styles.heroValue, { fontSize: 52 }]}>--/--</Text>
            )}
            {latestBP && bpCat && (
              <View style={styles.heroStatusRow}>
                <View style={[styles.statusDot, { backgroundColor: bpCat.color }]} />
                <Text style={styles.heroStatusBadge}>{bpCat.label}</Text>
                <Text style={styles.heroStatusDot}> · </Text>
                <Text style={styles.heroTime}><TimeAgo timestamp={latestBP.timestamp} /></Text>
              </View>
            )}
            {latestBP?.pulse && (
              <Text style={styles.bpPulse}>♥ {latestBP.pulse} bpm</Text>
            )}
          </View>
          {latestBP && (
            <View style={styles.trendArea}>
              <TrendArrow trend={bpTrend} size={32} />
              <Text style={styles.trendLabel}>{bpTrend.replace("_", " ")}</Text>
            </View>
          )}
        </View>
        <View style={styles.heroFooter}>
          {[
            { val: bpCat ? bpCat.label.replace("Critical — ", "Critical: ") : "--", label: "Status" },
            { val: `${readingCount}`, label: "Readings" },
            { val: latestBP?.pulse ? `${latestBP.pulse}` : "--", label: "Pulse" },
          ].map((stat, i) => (
            <React.Fragment key={stat.label}>
              {i > 0 && <View style={styles.heroStatDiv} />}
              <View style={styles.heroStat}>
                <Text style={styles.heroStatVal}>{stat.val}</Text>
                <Text style={styles.heroStatLabel}>{stat.label}</Text>
              </View>
            </React.Fragment>
          ))}
        </View>
      </LinearGradient>
    </Animated.View>
  );
}

/* ─── Wellness Hero (General Wellness) ─── */
function WellnessHeroCard({ config, adherence, hydrationCount, symptomCount, pulseAnim }: any) {
  // Weights sum to 100: medication adherence 40 + hydration 40 + symptoms 20.
  const hydrationPoints = Math.min(Math.round((hydrationCount / 8) * 40), 40);
  const symptomPoints = symptomCount === 0 ? 20 : symptomCount <= 1 ? 10 : 0;
  // No medications set up (adherence null) rescales the other components
  // instead of scoring 0 for one that does not apply.
  const hasData = adherence != null || hydrationCount > 0 || symptomCount > 0;
  const score = adherence == null
    ? Math.min(100, Math.round(((hydrationPoints + symptomPoints) / 60) * 100))
    : Math.min(100, Math.round(adherence * 0.4 + hydrationPoints + symptomPoints));

  return (
    <Animated.View style={{ transform: [{ scale: pulseAnim }] }}>
      <LinearGradient
        colors={config.gradientColors as [string, string]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.heroCard, { shadowColor: config.accentColor }]}
      >
        <View style={styles.heroTop}>
          <View style={{ flex: 1 }}>
            <Text style={styles.heroLabel}>Wellbeing Score</Text>
            {hasData ? (
              <>
                <View style={styles.heroValueRow}>
                  <Text style={styles.heroValue}>{Math.min(score, 100)}</Text>
                  <Text style={styles.heroUnit}>/100</Text>
                </View>
                <Text style={styles.heroStatusBadge}>
                  {score >= 80 ? "Feeling Great" : score >= 60 ? "Good" : "Steady"}
                </Text>
              </>
            ) : (
              <Text style={styles.heroStatusBadge}>No data yet today — log hydration, symptoms or meds to see your score</Text>
            )}
          </View>
          {hasData && (
            <View style={styles.wellnessRing}>
              <Text style={styles.wellnessRingVal}>{Math.min(score, 100)}%</Text>
              <Text style={styles.wellnessRingLabel}>today</Text>
            </View>
          )}
        </View>
        
        <TouchableOpacity
          style={styles.heroCheckinBtn}
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            router.push("/log-symptoms");
          }}
        >
          <Ionicons name="sparkles" size={16} color={config.accentColor} style={{ marginRight: 6 }} />
          <Text style={[styles.heroCheckinBtnText, { color: config.accentColor }]}>How are you feeling today?</Text>
        </TouchableOpacity>
      </LinearGradient>
    </Animated.View>
  );
}

/* ─── Mindfulness Card (Box Breathing) ─── */
function MindfulnessCard() {
  const colors = useColors();
  const [active, setActive] = useState(false);
  const [phase, setPhase] = useState<"idle" | "inhale" | "hold1" | "exhale" | "hold2">("idle");
  const [seconds, setSeconds] = useState(4);
  const scaleVal = useRef(new Animated.Value(1)).current;
  const intervalRef = useRef<any>(null);

  const startBreathing = () => {
    setActive(true);
    runPhase("inhale", 4);
  };

  const stopBreathing = () => {
    setActive(false);
    setPhase("idle");
    if (intervalRef.current) clearInterval(intervalRef.current);
    scaleVal.setValue(1);
  };

  const runPhase = (nextPhase: typeof phase, duration: number) => {
    setPhase(nextPhase);
    setSeconds(duration);

    if (nextPhase === "inhale") {
      Animated.timing(scaleVal, { toValue: 1.4, duration: duration * 1000, useNativeDriver: true }).start();
    } else if (nextPhase === "exhale") {
      Animated.timing(scaleVal, { toValue: 1, duration: duration * 1000, useNativeDriver: true }).start();
    }

    let remaining = duration;
    if (intervalRef.current) clearInterval(intervalRef.current);

    intervalRef.current = setInterval(() => {
      remaining -= 1;
      setSeconds(remaining);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

      if (remaining <= 0) {
        clearInterval(intervalRef.current!);
        if (nextPhase === "inhale") runPhase("hold1", 4);
        else if (nextPhase === "hold1") runPhase("exhale", 4);
        else if (nextPhase === "exhale") runPhase("hold2", 4);
        else if (nextPhase === "hold2") runPhase("inhale", 4);
      }
    }, 1000);
  };

  useEffect(() => {
    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
  }, []);

  const getInstructions = () => {
    if (phase === "inhale") return "Breathe in slowly...";
    if (phase === "hold1") return "Hold your breath...";
    if (phase === "exhale") return "Exhale completely...";
    if (phase === "hold2") return "Hold...";
    return "Relax and center yourself";
  };

  return (
    <GradientCard padding={20}>
      <View style={styles.cardHeaderRow}>
        <View style={[styles.cardIcon, { backgroundColor: "#8B5CF6" + "20" }]}>
          <Ionicons name="leaf" size={20} color="#8B5CF6" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.cardTitle, { color: colors.foreground }]}>Mindful Breathing</Text>
          <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>Guided box breathing (4-7-8)</Text>
        </View>
      </View>

      <View style={{ alignItems: "center", marginVertical: 20 }}>
        <Animated.View style={{
          width: 80,
          height: 80,
          borderRadius: 40,
          backgroundColor: "#8B5CF6" + "30",
          alignItems: "center",
          justifyContent: "center",
          transform: [{ scale: scaleVal }],
          borderWidth: 2,
          borderColor: "#8B5CF6"
        }}>
          <Text style={{ fontSize: 24, fontWeight: "bold", color: "#8B5CF6" }}>
            {phase === "idle" ? "🧘" : seconds}
          </Text>
        </Animated.View>
        <Text style={{ fontSize: 16, fontFamily: "Inter_600SemiBold", color: colors.foreground, marginTop: 24 }}>
          {getInstructions()}
        </Text>
      </View>

      <TouchableOpacity
        style={[styles.symptomSaveBtn, { backgroundColor: active ? colors.destructive : "#8B5CF6", marginTop: 10 }]}
        onPress={active ? stopBreathing : startBreathing}
      >
        <Text style={styles.symptomSaveBtnText}>{active ? "Stop Exercise" : "Start Guided Breathing"}</Text>
      </TouchableOpacity>
    </GradientCard>
  );
}

/* ─── Insulin Reminder Card (Type 1 only) ─── */
function InsulinReminderCard({ accentColor }: { accentColor: string }) {
  const colors = useColors();
  const { medications, toggleMedicationTaken } = useApp();
  const insulinMed = medications.find((m) =>
    m.name.toLowerCase().includes("insulin") || m.type?.toLowerCase().includes("insulin")
  );
  const todayDate = localDateKey();
  const doseCount = insulinMed?.times?.length || 1;
  const takenToday = insulinMed?.taken?.[todayDate] ?? [];
  const nextDoseIndex = insulinMed
    ? Array.from({ length: doseCount }, (_, i) => i).find((i) => !takenToday[i])
    : undefined;
  const allDosed = !!insulinMed && nextDoseIndex === undefined;

  const handleLogDose = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    if (!insulinMed) {
      router.push("/(tabs)/medication");
      return;
    }
    if (nextDoseIndex !== undefined) {
      toggleMedicationTaken(insulinMed.id, todayDate, nextDoseIndex);
    }
  };

  return (
    <GradientCard padding={20}>
      <View style={styles.cardHeaderRow}>
        <View style={[styles.cardIcon, { backgroundColor: "#6366F1" + "20" }]}>
          <Ionicons name="medical" size={20} color="#6366F1" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.cardTitle, { color: colors.foreground }]}>Insulin</Text>
          <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>
            {!insulinMed
              ? "No insulin medication set up yet"
              : allDosed
              ? `All ${doseCount} scheduled dose${doseCount === 1 ? "" : "s"} marked taken today`
              : `Dose ${(nextDoseIndex ?? 0) + 1} of ${doseCount} not yet marked taken`}
          </Text>
        </View>
        <TouchableOpacity
          style={[styles.insulinBtn, { backgroundColor: allDosed ? "#047857" + "20" : "#6366F1" + "20", borderColor: allDosed ? "#047857" : "#6366F1", minHeight: 48 }]}
          onPress={handleLogDose}
          disabled={allDosed}
          accessibilityRole="button"
          accessibilityLabel={!insulinMed ? "Add insulin in Medications" : allDosed ? "All insulin doses marked taken" : "Mark next insulin dose taken"}
        >
          <Ionicons name={allDosed ? "checkmark-circle" : "add-circle"} size={20} color={allDosed ? "#047857" : "#6366F1"} />
          <Text style={[styles.insulinBtnText, { color: allDosed ? "#047857" : "#6366F1" }]}>
            {!insulinMed ? "Set Up" : allDosed ? "Done" : "Mark Taken"}
          </Text>
        </TouchableOpacity>
      </View>
      <View style={[styles.insulinTips, { backgroundColor: colors.muted }]}>
        {[
          { icon: "time", text: "Rapid-acting insulin typically peaks in 1–3 hours" },
          { icon: "restaurant", text: "Follow the dosing plan agreed with your clinician" },
        ].map((tip) => (
          <View key={tip.text} style={styles.insulinTipRow}>
            <Ionicons name={tip.icon as any} size={13} color={accentColor} />
            <Text style={[styles.insulinTipText, { color: colors.mutedForeground }]}>{tip.text}</Text>
          </View>
        ))}
      </View>
    </GradientCard>
  );
}

/* ─── Symptom Log Card (General Wellness / Hypertension / Hypotension) ─── */
function SymptomLogCard({ condition, accentColor }: { condition: string; accentColor: string }) {
  const colors = useColors();
  const { addSymptomEntry, profile } = useApp();

  const hypoSymptoms = ["Dizziness", "Fainting", "Blurred vision", "Nausea", "Cold sweat"];
  const hypertensionSymptoms = ["Headache", "Neck pain", "Palpitations", "Shortness of breath", "Blurred vision"];
  const wellnessSymptoms = ["Fatigue", "Brain fog", "Insomnia", "Joint pain", "Anxiety", "Bloating", "Headache"];
  const symptoms = condition === "hypotension" ? hypoSymptoms : condition === "hypertension" ? hypertensionSymptoms : wellnessSymptoms;

  const [logged, setLogged] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const getAINursingPlan = (selected: string[]) => {
    const plans: Record<string, string> = {
      "Dizziness": "Sit/lie down. Sip water. Avoid sudden movements.",
      "Fainting": "Lie flat, elevate legs, stay cool. Contact doctor if new.",
      "Blurred vision": "Rest eyes. Avoid reading/screens. Check your vitals.",
      "Nausea": "Sip warm ginger tea/water. Avoid tight waistbands.",
      "Cold sweat": "Rest quietly, monitor body temperature & heart rate.",
      "Headache": "Rest in a quiet, dark room. Apply a cool compress.",
      "Neck pain": "Practice gentle stretching and apply mild heat.",
      "Palpitations": "Sit down. Breathe deep & slow. Relax your chest.",
      "Shortness of breath": "Sit upright, breathe control, seek help if severe.",
      "Fatigue": "Take short breaks, prioritize rest, check hydration.",
      "Brain fog": "Minimize clutter, focus on one task, take fresh air.",
      "Insomnia": "Keep room cool & dark, relax 30m before bedtime.",
      "Joint pain": "Apply warmth to joints, try low-impact movements.",
      "Anxiety": "Try 4-7-8 breathing. Ground your feet on the floor.",
      "Bloating": "Take a short walk, drink warm peppermint tea."
    };
    
    const tips = selected.map(s => plans[s]).filter(Boolean);
    if (tips.length === 0) return "Select symptoms to see general self-care tips.";
    return tips.join(" ");
  };

  return (
    <GradientCard padding={20}>
      <View style={styles.cardHeaderRow}>
        <View style={[styles.cardIcon, { backgroundColor: accentColor + "20" }]}>
          <Ionicons name="body" size={20} color={accentColor} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.cardTitle, { color: colors.foreground }]}>Symptom Check</Text>
          <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>
            {condition === "other" ? "How are you feeling today?" : "Tap symptoms you feel now"}
          </Text>
        </View>
      </View>
      <View style={styles.symptomChips}>
        {symptoms.map((s) => {
          const active = logged.includes(s);
          return (
            <TouchableOpacity
              key={s}
              style={[
                styles.symptomChip,
                { backgroundColor: active ? accentColor + "20" : colors.muted, borderColor: active ? accentColor : colors.border },
              ]}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                setLogged((p) => active ? p.filter((x) => x !== s) : [...p, s]);
              }}
              accessibilityLabel={`Symptom: ${s}${active ? " (selected)" : ""}`}
              accessibilityRole="checkbox"
            >
              <Text style={[styles.symptomChipText, { color: active ? accentColor : colors.foreground }]}>{s}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      
      {logged.length > 0 && (
        <View style={[styles.nursingPlanBox, { backgroundColor: colors.muted, borderColor: colors.border }]}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 6 }}>
            <Ionicons name="medical-outline" size={16} color={accentColor} />
            <Text style={{ fontSize: 13, fontFamily: "Inter_700Bold", color: colors.foreground }}>General Self-Care Tips</Text>
          </View>
          <Text style={{ fontSize: 13, color: colors.mutedForeground, lineHeight: 18 }}>
            {getAINursingPlan(logged)} These are general tips, not medical advice. Seek care if symptoms are severe or new.
          </Text>
        </View>
      )}

      {logged.length > 0 && (
        <View style={{ flexDirection: "row", gap: 10, marginTop: 12 }}>
          <TouchableOpacity
            style={[styles.symptomSaveBtn, { backgroundColor: saving ? colors.muted : accentColor, flex: 1, marginTop: 0 }]}
            onPress={async () => {
              if (saving) return;
              setSaving(true);
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              await addSymptomEntry(logged, 2, "");
              setLogged([]);
              setSaving(false);
            }}
          >
            <Text style={styles.symptomSaveBtnText}>{saving ? "Saving..." : "Save Log"}</Text>
          </TouchableOpacity>
          
          <TouchableOpacity
            style={[styles.doctorCallBtn, { borderColor: accentColor, flex: 1 }]}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
              if (profile.doctorPhone) {
                Linking.openURL(`tel:${profile.doctorPhone}`);
              } else {
                Alert.alert(
                  "Doctor Contact Missing",
                  "Configure your doctor's phone number in Settings to call directly.",
                  [
                    { text: "Cancel", style: "cancel" },
                    { text: "Settings", onPress: () => router.push("/(tabs)/settings") }
                  ]
                );
              }
            }}
          >
            <Ionicons name="call" size={16} color={accentColor} style={{ marginRight: 6 }} />
            <Text style={[styles.doctorCallBtnText, { color: accentColor }]}>Reach Doctor</Text>
          </TouchableOpacity>
        </View>
      )}
    </GradientCard>
  );
}

/* ─── Hydration Card ─── */
function HydrationCard({ accentColor }: { accentColor: string }) {
  const colors = useColors();
  const [glasses, setGlasses] = useState(0);
  const goal = 8;

  useFocusEffect(
    React.useCallback(() => {
      loadTodayHydrationGlasses().then(setGlasses).catch(() => setGlasses(0));
    }, [])
  );

  const handleGlassPress = (i: number) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const next = i < glasses ? i : i + 1;
    setGlasses(next);
    setTodayHydrationGlasses(next).catch(() => {
      Alert.alert("Not saved", "Your hydration could not be saved on this device. Please try again.");
      loadTodayHydrationGlasses().then(setGlasses).catch(() => {});
    });
  };

  return (
    <GradientCard padding={20}>
      <View style={styles.cardHeaderRow}>
        <View style={[styles.cardIcon, { backgroundColor: "#06B6D4" + "20" }]}>
          <Ionicons name="water" size={20} color="#06B6D4" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.cardTitle, { color: colors.foreground }]}>Hydration Tracker</Text>
          <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>
            Staying hydrated prevents BP dips
          </Text>
        </View>
        <Text style={[styles.hydrationCount, { color: "#06B6D4" }]}>{glasses}/{goal}</Text>
      </View>
      <View style={styles.hydrationGlasses}>
        {Array.from({ length: goal }).map((_, i) => (
          <TouchableOpacity
            key={i}
            onPress={() => handleGlassPress(i)}
            accessibilityLabel={`Glass ${i + 1} of ${goal}${i < glasses ? " (filled)" : ""}`}
            accessibilityRole="button"
          >
            <Ionicons
              name={i < glasses ? "water" : "water-outline"}
              size={28}
              color={i < glasses ? "#06B6D4" : colors.border}
            />
          </TouchableOpacity>
        ))}
      </View>
      {glasses >= goal && (
        <View style={[styles.hydrationBadge, { backgroundColor: "#06B6D4" + "15" }]}>
          <Ionicons name="checkmark-circle" size={14} color="#06B6D4" />
          <Text style={[styles.hydrationBadgeText, { color: "#06B6D4" }]}>Daily goal reached!</Text>
        </View>
      )}
    </GradientCard>
  );
}

/* ─── A1C Tracker Card (Diabetes) ─── */
function A1CTrackerCard({ condition, accentColor }: { condition: string; accentColor: string }) {
  const colors = useColors();
  const target = condition === "type1_diabetes" ? "< 7%" : "< 7.5%";
  const [a1c, setA1c] = useState<{ value: number; timestamp: number } | null>(null);

  useFocusEffect(
    React.useCallback(() => {
      AsyncStorage.getItem("latestA1C").then((data) => {
        if (!data) { setA1c(null); return; }
        try { setA1c(JSON.parse(data)); } catch { setA1c(null); }
      }).catch(() => setA1c(null));
    }, [])
  );

  return (
    <GradientCard padding={20}>
      <View style={styles.cardHeaderRow}>
        <View style={[styles.cardIcon, { backgroundColor: accentColor + "20" }]}>
          <Ionicons name="stats-chart" size={20} color={accentColor} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.cardTitle, { color: colors.foreground }]}>A1C Tracker</Text>
          <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>Target: {target}</Text>
        </View>
        <TouchableOpacity onPress={() => router.push("/learn" as any)} accessible={true} accessibilityRole="button" accessibilityLabel="Learn more about A1C">
          <Text style={[styles.viewAll, { color: accentColor }]}>Learn more</Text>
        </TouchableOpacity>
      </View>
      <View style={[styles.a1cBox, { backgroundColor: colors.muted }]}>
        {a1c ? (
          <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "center", gap: 8, paddingVertical: 8 }}>
            <Text style={{ fontSize: 32, fontFamily: "Inter_800ExtraBold", color: colors.foreground }}>{a1c.value}%</Text>
            <Text style={{ fontSize: 13, color: colors.mutedForeground }}>recorded <TimeAgo timestamp={a1c.timestamp} /></Text>
          </View>
        ) : (
          <Text style={[styles.a1cPlaceholder, { color: colors.mutedForeground }]}>
            No A1C recorded yet. Your doctor typically tests this every 3 months.
          </Text>
        )}
        <TouchableOpacity 
          style={[styles.a1cAddBtn, { borderColor: accentColor, marginTop: 8 }]}
          onPress={() => router.push("/log-a1c" as any)}
          accessible={true}
          accessibilityRole="button"
          accessibilityLabel="Add A1C Result"
        >
          <Ionicons name="add" size={14} color={accentColor} />
          <Text style={[styles.a1cAddText, { color: accentColor }]}>{a1c ? "Update A1C Result" : "Add A1C Result"}</Text>
        </TouchableOpacity>
      </View>
    </GradientCard>
  );
}

/* ─── Risk Card ─── */
function RiskCard({ condition, riskLevel, accentColor }: { condition: string; riskLevel: number; accentColor: string }) {
  const colors = useColors();

  const riskLabels: Record<string, { title: string; subtitle: string }> = {
    type1_diabetes: { title: "Low-Glucose Pattern", subtitle: "Based on readings you logged — not a prediction" },
    type2_diabetes: { title: "High-Glucose Pattern", subtitle: "Based on readings you logged — not a prediction" },
    hypertension: { title: "High-BP Pattern", subtitle: "Based on readings you logged — discuss with your doctor" },
    hypotension: { title: "Low-BP Pattern", subtitle: "Based on readings you logged — not a prediction" },
    other: { title: "Logged Vitals Summary", subtitle: "Based on readings you logged" },
  };
  const info = riskLabels[condition] ?? riskLabels.other;

  return (
    <GradientCard padding={20}>
      <View style={styles.riskHeader}>
        <View>
          <Text style={[styles.cardTitle, { color: colors.foreground }]}>{info.title}</Text>
          <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>{info.subtitle}</Text>
        </View>
        <View style={[styles.riskBadge, { backgroundColor: accentColor + "18" }]}>
          <Ionicons name="analytics" size={18} color={accentColor} />
        </View>
      </View>
      <RiskGauge riskLevel={riskLevel} accentColor={accentColor} metric={condition.includes("tension") ? "bp" : condition === "other" ? "wellness" : "glucose"} />
    </GradientCard>
  );
}

/* ─── Medication Adherence ─── */
function MedicationCard({ adherence, accentColor }: { adherence: number | null; accentColor: string }) {
  const colors = useColors();

  return (
    <GradientCard padding={20}>
      <View style={styles.adherenceHeader}>
        <View>
          <Text style={[styles.cardTitle, { color: colors.foreground }]}>Today's Medications</Text>
          <Text style={[styles.cardSub, { color: colors.mutedForeground }]}>Doses marked taken today</Text>
        </View>
        <TouchableOpacity onPress={() => router.push("/(tabs)/medication")}>
          <Text style={[styles.viewAll, { color: accentColor }]}>View All</Text>
        </TouchableOpacity>
      </View>
      {adherence == null ? (
        <Text style={{ fontSize: 14, fontFamily: "Inter_400Regular", color: colors.mutedForeground }}>
          No medications set up yet. Add them in the Meds tab to track doses.
        </Text>
      ) : (
        <>
          <View style={[styles.adherenceBar, { backgroundColor: colors.border }]}>
            <View
              style={[
                styles.adherenceFill,
                {
                  width: `${adherence}%` as any,
                  backgroundColor: adherence >= 80 ? "#047857" : adherence >= 50 ? "#B45309" : "#B91C1C",
                },
              ]}
            />
          </View>
          <Text style={[styles.adherencePct, { color: colors.foreground }]}>
            {adherence}%{" "}
            <Text style={{ color: colors.mutedForeground, fontSize: 13, fontFamily: "Inter_400Regular" }}>
              {adherence >= 80 ? "— on track" : adherence >= 50 ? "— needs attention" : "— missed doses"}
            </Text>
          </Text>
        </>
      )}
    </GradientCard>
  );
}

/* ─── Daily Stats Grid ─── */
function DailyStatsCard({
  condition,
  accentColor,
  inRangePct,
  avgGlucose,
  inBPPct,
  avgSystolic,
  adherence,
  glucoseReadings,
  bpReadings,
}: any) {
  const colors = useColors();
  const { profile, getConditionConfig } = useApp();
  const config = getConditionConfig();

  const stats = [];

  if (config.features.glucoseTracking) {
    stats.push({ label: "Avg Glucose", value: avgGlucose ? `${convertToDisplay(avgGlucose, profile.glucoseUnit)} ${profile.glucoseUnit}` : "--", icon: "water", color: accentColor });
    stats.push({ label: "Time in Range", value: `${inRangePct}%`, icon: "checkmark-circle", color: "#047857" });
    stats.push({ label: "Glucose Logs", value: `${glucoseReadings.length}`, icon: "list", color: "#6366F1" });
  }

  if (config.features.bpTracking) {
    stats.push({ label: "In BP Target", value: `${inBPPct}%`, icon: "shield-checkmark", color: "#047857" });
    stats.push({ label: "Avg Systolic", value: avgSystolic ? `${avgSystolic} mmHg` : "--", icon: "heart", color: accentColor });
    stats.push({ label: "BP Logs", value: `${bpReadings.length}`, icon: "list", color: "#6366F1" });
  }

  stats.push({ label: "Medication", value: adherence == null ? "—" : `${adherence}%`, icon: "medkit", color: "#0F766E" });

  if (!config.features.glucoseTracking && !config.features.bpTracking) {
    stats.push({ label: "Vitals Logged", value: `${glucoseReadings.length + bpReadings.length}`, icon: "analytics", color: accentColor });
  }

  // Cap to 4 items for a 2x2 grid
  const displayStats = stats.slice(0, 4);

  return (
    <GradientCard padding={20}>
      <Text style={[styles.cardTitle, { color: colors.foreground, marginBottom: 12 }]}>Daily Summary</Text>
      <View style={styles.statsGrid}>
        {displayStats.map((stat) => (
          <View key={stat.label} style={[styles.statBox, { backgroundColor: colors.muted }]}>
            <Ionicons name={stat.icon as any} size={20} color={stat.color} />
            <Text style={[styles.statVal, { color: colors.foreground }]}>{stat.value}</Text>
            <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>{stat.label}</Text>
          </View>
        ))}
      </View>
    </GradientCard>
  );
}

/* ─── Recent Readings ─── */
function RecentReadingsCard({ condition, bpReadings, glucoseReadings, profile, accentColor }: any) {
  const colors = useColors();
  const { getConditionConfig } = useApp();
  const config = getConditionConfig();
  
  const showBP = config.features.bpTracking;
  const showGlucose = config.features.glucoseTracking;

  const hasData = (showGlucose && glucoseReadings.length > 0) || (showBP && bpReadings.length > 0);

  if (!hasData) {
    return (
      <GradientCard padding={24}>
        <View style={{ alignItems: 'center', justifyContent: 'center', paddingVertical: 12 }}>
          <Ionicons name="folder-open-outline" size={48} color={colors.mutedForeground} style={{ opacity: 0.5, marginBottom: 12 }} />
          <Text style={[styles.cardTitle, { color: colors.foreground, textAlign: 'center', marginBottom: 6 }]}>No Readings Yet</Text>
          <Text style={{ color: colors.mutedForeground, textAlign: 'center', fontSize: 14, fontFamily: 'Inter_400Regular', marginBottom: 16 }}>
            Start tracking your vitals to see trends and A.I. insights here.
          </Text>
          <TouchableOpacity 
            style={{ backgroundColor: accentColor, paddingHorizontal: 20, paddingVertical: 10, borderRadius: 20 }}
            onPress={() => router.push(showGlucose ? "/log-glucose" : "/log-bp")}
          >
            <Text style={{ color: '#fff', fontFamily: 'Inter_600SemiBold', fontSize: 14 }}>Log First Reading</Text>
          </TouchableOpacity>
        </View>
      </GradientCard>
    );
  }

  return (
    <GradientCard padding={16}>
      <View style={styles.recentHeader}>
        <Text style={[styles.cardTitle, { color: colors.foreground }]}>Recent Readings</Text>
        <TouchableOpacity onPress={() => router.push("/(tabs)/history")}>
          <Text style={[styles.viewAll, { color: accentColor }]}>View All</Text>
        </TouchableOpacity>
      </View>

      {showBP && bpReadings.slice(0, showGlucose ? 2 : 4).map((r: any) => {
        const cat = getBPCategory(r.systolic, r.diastolic);
        return (
          <View key={r.id} style={[styles.readingRow, { borderBottomColor: colors.border }]}>
            <View style={[styles.readingDot, { backgroundColor: cat.color }]} />
            <Ionicons name="heart" size={13} color={colors.mutedForeground} style={{ marginRight: 2 }} />
            <Text style={[styles.readingPrimary, { color: colors.foreground }]}>
              {r.systolic}/{r.diastolic}{" "}
              <Text style={{ color: colors.mutedForeground, fontSize: 12 }}>mmHg</Text>
            </Text>
            {r.pulse && (
              <Text style={[styles.readingSecondary, { color: colors.mutedForeground }]}>♥ {r.pulse}</Text>
            )}
            <Text style={[styles.readingTime, { color: colors.mutedForeground }]}>
              <TimeAgo timestamp={r.timestamp} />
            </Text>
          </View>
        );
      })}

      {showGlucose && glucoseReadings.slice(0, showBP ? 2 : 4).map((r: any) => {
        const cat = getGlucoseCategory(r.value, profile.lowThreshold, profile.highThreshold);
        return (
          <View key={r.id} style={[styles.readingRow, { borderBottomColor: colors.border }]}>
            <View style={[styles.readingDot, { backgroundColor: cat.color }]} />
            <Ionicons name="water" size={13} color={colors.mutedForeground} style={{ marginRight: 2 }} />
            <Text style={[styles.readingPrimary, { color: colors.foreground }]}>
              {convertToDisplay(r.value, profile.glucoseUnit)}{" "}
              <Text style={{ color: colors.mutedForeground, fontSize: 12 }}>{profile.glucoseUnit}</Text>
            </Text>
            <Text style={[styles.readingSecondary, { color: colors.mutedForeground }]}>
              {r.mealContext?.replace("_", " ") ?? ""}
            </Text>
            <Text style={[styles.readingTime, { color: colors.mutedForeground }]}>
              <TimeAgo timestamp={r.timestamp} />
            </Text>
          </View>
        );
      })}
    </GradientCard>
  );
}

/* ═══════════════════════════════════════════════════
   SKELETON LOADER
═══════════════════════════════════════════════════ */
function SkeletonDashboard() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const pulseAnim = useRef(new Animated.Value(0.4)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1, duration: 1000, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 0.4, duration: 1000, useNativeDriver: true })
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulseAnim]);

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { paddingTop: insets.top + 8, marginBottom: 20 }]}>
        <View>
          <Animated.View style={{ width: 100, height: 16, backgroundColor: colors.border, borderRadius: 8, opacity: pulseAnim, marginBottom: 8 }} />
          <Animated.View style={{ width: 160, height: 28, backgroundColor: colors.border, borderRadius: 8, opacity: pulseAnim }} />
        </View>
        <Animated.View style={{ width: 40, height: 40, backgroundColor: colors.border, borderRadius: 20, opacity: pulseAnim }} />
      </View>
      <View style={{ paddingHorizontal: 20, gap: 16 }}>
        <Animated.View style={{ width: '100%', height: 180, backgroundColor: colors.border, borderRadius: 24, opacity: pulseAnim }} />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Animated.View style={{ width: '31%', height: 90, backgroundColor: colors.border, borderRadius: 16, opacity: pulseAnim }} />
          <Animated.View style={{ width: '31%', height: 90, backgroundColor: colors.border, borderRadius: 16, opacity: pulseAnim }} />
          <Animated.View style={{ width: '31%', height: 90, backgroundColor: colors.border, borderRadius: 16, opacity: pulseAnim }} />
        </View>
        <Animated.View style={{ width: '100%', height: 150, backgroundColor: colors.border, borderRadius: 24, opacity: pulseAnim }} />
      </View>
    </View>
  );
}

/* ═══════════════════════════════════════════════════
   MAIN DASHBOARD
═══════════════════════════════════════════════════ */
export default function DashboardScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const {
    profile,
    alerts,
    markAlertRead,
    condition,
    getConditionConfig,
    glucoseReadings,
    bpReadings,
    symptomEntries,
    getLatestGlucose,
    getLatestBP,
    getGlucoseTrend,
    getBPTrend,
    getPrimaryRiskLevel,
    getMedicationAdherence,
    isOffline,
    isPro,
    envMode,
    authMode,
    lastBackupExportAt,
    medications,
  } = useApp();

  const condConfig = getConditionConfig();

  // All hooks run unconditionally, before any early return below.
  const [showPremium, setShowPremium] = useState(false);
  const [showVoiceLog, setShowVoiceLog] = useState(false);
  const [showLogSheet, setShowLogSheet] = useState(false);
  const [showVisualFood, setShowVisualFood] = useState(false);
  const [streakData, setStreakData] = useState<StreakData | null>(null);
  const [dawnResult, setDawnResult] = useState<DawnPhenomenonResult | null>(null);
  const [hydrationCount, setHydrationCount] = useState(0);
  const [focusTick, setFocusTick] = useState(0);
  const [pendingInvites, setPendingInvites] = useState(0);
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const dawnKeyRef = useRef<string>("");

  const latestGlucose = getLatestGlucose();
  const latestBP = getLatestBP();
  const glucoseTrend = getGlucoseTrend();
  const bpTrend = getBPTrend();
  const riskLevel = getPrimaryRiskLevel();
  const adherence = getMedicationAdherence();

  const unreadAlerts = useMemo(() => alerts.filter((a) => !a.read), [alerts]);

  // Symptom count for today, derived (not stale state set on focus).
  const symptomCount = useMemo(() => {
    const todayStart = new Date().setHours(0, 0, 0, 0);
    let n = 0;
    for (const entry of symptomEntries) {
      if (entry.timestamp >= todayStart) n += entry.symptoms.length;
    }
    return n;
  }, [symptomEntries, focusTick]);

  // Derived stats in one memoized pass; no full-array scans per render.
  const stats = useMemo(() => {
    let inRangeCount = 0;
    for (const r of glucoseReadings) {
      if (r.value >= profile.lowThreshold && r.value <= profile.highThreshold) inRangeCount++;
    }
    const inRangePct = glucoseReadings.length > 0
      ? Math.round((inRangeCount / glucoseReadings.length) * 100)
      : 0;
    const recentGlucose = glucoseReadings.slice(0, 10);
    const avgGlucose = recentGlucose.length > 0
      ? Math.round(recentGlucose.reduce((sum, r) => sum + r.value, 0) / recentGlucose.length)
      : 0;
    const recentBPs = bpReadings.slice(0, 10);
    const avgSystolic = recentBPs.length > 0
      ? Math.round(recentBPs.reduce((sum, r) => sum + r.systolic, 0) / recentBPs.length)
      : 0;
    const avgDiastolic = recentBPs.length > 0
      ? Math.round(recentBPs.reduce((sum, r) => sum + r.diastolic, 0) / recentBPs.length)
      : 0;
    let inBPTarget = 0;
    for (const r of recentBPs) {
      if (r.systolic < profile.bpSystolicTarget && r.diastolic < profile.bpDiastolicTarget) inBPTarget++;
    }
    const inBPPct = recentBPs.length > 0 ? Math.round((inBPTarget / recentBPs.length) * 100) : 0;
    return { inRangePct, avgGlucose, avgSystolic, avgDiastolic, inBPPct };
  }, [glucoseReadings, bpReadings, profile.lowThreshold, profile.highThreshold, profile.bpSystolicTarget, profile.bpDiastolicTarget]);
  const { inRangePct, avgGlucose, avgSystolic, avgDiastolic, inBPPct } = stats;

  useFocusEffect(
    React.useCallback(() => {
      setFocusTick((t) => t + 1); // refresh greeting/date/symptom window
      if (authMode === "account") {
        import("@/lib/caregiverLinks")
          .then((m) => m.fetchPendingInvitesForMe())
          .then((invites) => setPendingInvites(invites.length))
          .catch(() => setPendingInvites(0));
      } else setPendingInvites(0);
      loadStreakData().then(setStreakData).catch(() => {});
      loadTodayHydrationGlasses()
        .then(setHydrationCount)
        .catch(() => setHydrationCount(0));
      if (condConfig?.features.glucoseTracking && glucoseReadings.length > 0) {
        // Only re-run the dawn scan when the data actually changed.
        const key = `${glucoseReadings.length}:${glucoseReadings[0]?.id ?? ""}`;
        if (key !== dawnKeyRef.current) {
          dawnKeyRef.current = key;
          setDawnResult(analyzeDawnPhenomenon(glucoseReadings));
        }
      } else {
        setDawnResult(null);
      }
    }, [glucoseReadings, condConfig?.features.glucoseTracking, authMode])
  );

  const isAbnormal =
    condition === "hypertension"
      ? !!latestBP && latestBP.systolic >= 140
      : condition === "hypotension"
      ? !!latestBP && latestBP.systolic < 90
      : !!latestGlucose &&
        (latestGlucose.value < profile.lowThreshold || latestGlucose.value > profile.highThreshold);

  useEffect(() => {
    if (!isAbnormal) {
      pulseAnim.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1.03, duration: 700, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 1, duration: 700, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [isAbnormal, pulseAnim]);

  if (!condConfig) {
    return <SkeletonDashboard />;
  }

  const accentColor = condConfig.accentColor;
  // focusTick dependency keeps greeting/date fresh when returning to Home.
  void focusTick;
  const now = new Date();
  const today = now.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" });
  const hour = now.getHours();
  const greeting = hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";

  const cards = condConfig.dashboardCards.filter(card => {
    if (card === "insulin_reminder" || card === "glucose_hero") return condConfig.features.insulinTracking || condConfig.features.glucoseTracking;
    if (card === "bp_hero") return condConfig.features.bpTracking;
    if (card === "hydration") return condConfig.features.bpTracking;
    return true;
  });

  const activeQuickActions = condConfig.quickActions.filter(action => {
    if (!action.featureKey) return true;
    const featureEnabled = condConfig.features[action.featureKey];
    if (!featureEnabled) return false;
    if (action.featureKey === "insulinTracking") {
      const usesInsulin = profile.conditionAnswers?.["uses_insulin"] !== "no";
      return usesInsulin;
    }
    return true;
  });

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {isOffline && (
        <View style={[styles.offlineBanner, { backgroundColor: colors.warning }]}>
          <Ionicons name="cloud-offline" size={14} color="#fff" />
          <Text style={styles.offlineText}>Offline — data saved locally</Text>
        </View>
      )}

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scroll,
          { paddingBottom: homeScrollPaddingBottom(insets.bottom), paddingTop: Platform.OS === "web" ? 67 : 0 },
        ]}
      >
        {pendingInvites > 0 && (
          <TouchableOpacity
            onPress={() => router.push("/caregivers" as any)}
            accessibilityRole="button"
            accessibilityLabel={`You have ${pendingInvites} caregiver invite${pendingInvites > 1 ? "s" : ""}. Tap to accept or decline.`}
            style={{ marginHorizontal: 16, marginTop: insets.top + 8, padding: 14, minHeight: 56, borderRadius: 14, backgroundColor: colors.accent + "18", borderWidth: 1, borderColor: colors.accent, flexDirection: "row", alignItems: "center", gap: 10 }}
          >
            <Ionicons name="mail-unread" size={22} color={colors.accent} />
            <Text style={{ flex: 1, fontSize: 14, fontFamily: "Inter_600SemiBold", color: colors.foreground }}>
              Someone invited you as their caregiver — tap to accept or decline
            </Text>
            <Ionicons name="chevron-forward" size={18} color={colors.accent} />
          </TouchableOpacity>
        )}
        {authMode !== "account" && envMode !== "demo" &&
          (glucoseReadings.length + bpReadings.length + medications.length > 0) &&
          backupStaleness(lastBackupExportAt).stale && (
          <TouchableOpacity
            onPress={() => router.push("/(tabs)/settings" as any)}
            accessibilityRole="button"
            accessibilityLabel="Backup overdue. Open Settings to export a backup file."
            style={{ marginHorizontal: 16, marginTop: 8, padding: 14, minHeight: 56, borderRadius: 14, backgroundColor: colors.warning + "22", borderWidth: 1, borderColor: colors.warning, flexDirection: "row", alignItems: "center", gap: 10 }}
          >
            <Ionicons name="archive" size={22} color={colors.warning} />
            <Text style={{ flex: 1, fontSize: profile.largeText ? 16 : 14, lineHeight: profile.largeText ? 23 : 20, fontFamily: "Inter_600SemiBold", color: colors.foreground }}>
              {backupStaleness(lastBackupExportAt).message}
            </Text>
            <Ionicons name="chevron-forward" size={18} color={colors.warning} />
          </TouchableOpacity>
        )}
        {envMode === "demo" && (
          <View style={[styles.demoBanner, { backgroundColor: "#B45309" }]}>
            <Ionicons name="flask" size={14} color="#fff" />
            <Text style={styles.demoBannerText}>RUNNING IN DEMO MODE (SIMULATED DATA)</Text>
          </View>
        )}
        {/* Header */}
        <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
          <View>
            <Text style={[styles.greeting, { color: colors.mutedForeground }]}>Good {greeting},</Text>
            <Text style={[styles.name, { color: colors.foreground }]}>{profile.name || "there"}</Text>
          </View>
          <View style={styles.headerRight}>
            {streakData && (
              <TouchableOpacity
                style={[
                  styles.streakHeaderPill,
                  {
                    backgroundColor:
                      streakData.currentStreak >= 3 ? "#B4530918" : colors.primary + "15",
                    borderColor:
                      streakData.currentStreak >= 3 ? "#B4530940" : colors.primary + "30",
                  },
                ]}
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  router.push("/(tabs)/streaks" as any);
                }}
                accessibilityLabel={`${streakData.currentStreak} day streak. Tap to view streaks and badges.`}
              >
                <Ionicons
                  name="flame"
                  size={14}
                  color={streakData.currentStreak >= 3 ? "#B45309" : colors.primary}
                />
                <Text
                  style={[
                    styles.streakHeaderPillText,
                    {
                      color:
                        streakData.currentStreak >= 3 ? "#B45309" : colors.primary,
                    },
                  ]}
                >
                  {streakData.currentStreak}
                </Text>
              </TouchableOpacity>
            )}
            <View style={[styles.conditionPill, { backgroundColor: accentColor + "18" }]}>
              <Ionicons name={condConfig.icon as any} size={13} color={accentColor} />
              <Text style={[styles.conditionPillText, { color: accentColor }]}>{condConfig.shortLabel}</Text>
            </View>
            <View style={[styles.conditionPill, { backgroundColor: colors.muted }]}>
              <Ionicons name={authMode === "account" ? "cloud-done" : "phone-portrait"} size={13} color={colors.mutedForeground} />
              <Text style={[styles.conditionPillText, { color: colors.mutedForeground }]}>
                {authMode === "account" ? "Account" : "Private"}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => router.push("/(tabs)/alerts")}
              accessibilityRole="button"
              accessibilityLabel={
                unreadAlerts.length > 0
                  ? `Alerts, ${unreadAlerts.length} unread`
                  : "Alerts, no unread alerts"
              }
              style={[styles.bellBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
            >
              <Ionicons
                name="notifications"
                size={20}
                color={unreadAlerts.length > 0 ? colors.critical : colors.mutedForeground}
              />
              {unreadAlerts.length > 0 && (
                <View style={[styles.bellBadge, { backgroundColor: colors.critical }]}>
                  <Text style={styles.bellBadgeText}>{unreadAlerts.length > 99 ? "99+" : unreadAlerts.length}</Text>
                </View>
              )}
            </TouchableOpacity>
          </View>
        </View>

        <Text style={[styles.dateText, { color: colors.mutedForeground }]}>{today}</Text>

        {/* Home trend summary is local/free for everyone (no AI call);
            AI companion chat is the PRO surface. */}
        <View style={{ marginTop: 8 }}>
          <AIInsightCard />
        </View>

        {unreadAlerts.slice(0, 1).map((alert) => (
          <AlertBanner
            key={alert.id}
            alert={alert}
            onDismiss={() => markAlertRead(alert.id)}
            onPress={() => router.push("/(tabs)/alerts")}
          />
        ))}

        {/* ── Hero Card (condition-specific) ── */}
        {cards.includes("glucose_hero") && (
          <GlucoseHeroCard
            config={condConfig}
            latestGlucose={latestGlucose}
            glucoseTrend={glucoseTrend}
            inRangePct={inRangePct}
            avgGlucose={avgGlucose}
            readingCount={glucoseReadings.length}
            pulseAnim={pulseAnim}
            profile={profile}
          />
        )}
        {cards.includes("bp_hero") && condition === "hypertension" && (
          <HypertensionHeroCard
            config={condConfig}
            latestBP={latestBP}
            bpTrend={bpTrend}
            inBPPct={inBPPct}
            avgSystolic={avgSystolic}
            readingCount={bpReadings.length}
            pulseAnim={pulseAnim}
          />
        )}
        {cards.includes("bp_hero") && condition === "hypotension" && (
          <HypotensionHeroCard
            config={condConfig}
            latestBP={latestBP}
            bpTrend={bpTrend}
            readingCount={bpReadings.length}
            pulseAnim={pulseAnim}
          />
        )}
        {cards.includes("wellness_hero") && (
          <WellnessHeroCard
            config={condConfig}
            adherence={adherence}
            hydrationCount={hydrationCount}
            symptomCount={symptomCount}
            pulseAnim={pulseAnim}
          />
        )}

        {/* ── Quick Actions ── */}
        <View style={styles.quickGrid}>
          {activeQuickActions.map((action) => (
            <TouchableOpacity
              key={action.label}
              style={[styles.quickCard, { backgroundColor: colors.card, borderColor: colors.border }]}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                if (action.route === 'vision') {
                  if (isPro) {
                    setShowVisualFood(true);
                  } else {
                    Alert.alert(
                      "AI Vision",
                      "Scanning a meal photo for carbs and calories is a HEEDKEA PRO feature. Scanning your glucometer or BP-monitor screen is free.",
                      [
                        { text: "Cancel", style: "cancel" },
                        { text: "Scan device screen (free)", onPress: () => setShowVisualFood(true) },
                        { text: "View PRO plans", onPress: () => setShowPremium(true) },
                      ]
                    );
                  }
                } else {
                  router.push(action.route as any);
                }
              }}
            >
              <View style={[styles.quickIcon, { backgroundColor: action.color + "15" }]}>
                <Ionicons name={action.icon as any} size={20} color={action.color} />
              </View>
              <Text style={[styles.quickLabel, { color: colors.foreground }]}>{action.label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* ── Condition-specific cards stacked vertically for responsiveness ── */}
        <View style={{ gap: 16 }}>
          {cards.includes("risk_prediction") && (
            <RiskCard condition={condition ?? "other"} riskLevel={riskLevel} accentColor={accentColor} />
          )}
          {cards.includes("insulin_reminder") && (
            <InsulinReminderCard accentColor={accentColor} />
          )}
          {cards.includes("medication_adherence") && (
            <MedicationCard adherence={adherence} accentColor={accentColor} />
          )}
          {cards.includes("symptom_log") && (
            <SymptomLogCard condition={condition ?? "other"} accentColor={accentColor} />
          )}
          {cards.includes("hydration") && (
            <HydrationCard accentColor={accentColor} />
          )}
          {cards.includes("mindfulness") && (
            <MindfulnessCard />
          )}
          {cards.includes("a1c_tracker") && (
            <A1CTrackerCard condition={condition ?? "other"} accentColor={accentColor} />
          )}
          {cards.includes("daily_stats") && (
            <DailyStatsCard
              condition={condition ?? "other"}
              accentColor={accentColor}
              inRangePct={inRangePct}
              avgGlucose={avgGlucose}
              inBPPct={inBPPct}
              avgSystolic={avgSystolic}
              avgDiastolic={avgDiastolic}
              adherence={adherence}
              glucoseReadings={glucoseReadings}
              bpReadings={bpReadings}
            />
          )}
        </View>

        {/* ── Feature Widgets ── */}
        {streakData && (
          <TouchableOpacity onPress={() => router.push("/(tabs)/streaks" as any)} style={{ marginTop: 8 }}>
            <GradientCard padding={16}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
                <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: streakData.currentStreak >= 3 ? "#B4530920" : colors.primary + "20", alignItems: "center", justifyContent: "center" }}>
                  <Ionicons name="flame" size={24} color={streakData.currentStreak >= 3 ? "#B45309" : colors.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 16, fontFamily: "Inter_700Bold", color: colors.foreground }}>
                    {streakData.currentStreak} Day Streak
                  </Text>
                  <Text style={{ fontSize: 13, fontFamily: "Inter_400Regular", color: colors.mutedForeground }}>
                    Total days logged: {streakData.totalLogDays}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={20} color={colors.mutedForeground} />
              </View>
            </GradientCard>
          </TouchableOpacity>
        )}

        {dawnResult?.detected && (
          <View style={{ marginTop: 8 }}>
            <GradientCard padding={16} style={{ borderColor: "#B4530940", borderWidth: 1 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 8 }}>
                <Ionicons name="partly-sunny" size={22} color="#B45309" />
                <Text style={{ fontSize: 16, fontFamily: "Inter_700Bold", color: colors.foreground }}>Dawn Phenomenon</Text>
              </View>
              <Text style={{ fontSize: 14, fontFamily: "Inter_400Regular", color: colors.foreground, marginBottom: 8 }}>
                {dawnResult.explanation}
              </Text>
              <View style={{ backgroundColor: "#B4530915", padding: 12, borderRadius: 10 }}>
                <Text style={{ fontSize: 13, fontFamily: "Inter_500Medium", color: "#B45309", marginBottom: 4 }}>Recommendation:</Text>
                <Text style={{ fontSize: 13, fontFamily: "Inter_400Regular", color: colors.foreground, lineHeight: 18 }}>
                  {dawnResult.actionTips[0]}
                </Text>
              </View>
            </GradientCard>
          </View>
        )}

        {cards.includes("recent_readings") && (
          <RecentReadingsCard
            condition={condition ?? "other"}
            bpReadings={bpReadings}
            glucoseReadings={glucoseReadings}
            profile={profile}
            accentColor={accentColor}
          />
        )}
      </ScrollView>

      <PremiumModal visible={showPremium} onClose={() => setShowPremium(false)} />
      <VoiceLogModal visible={showVoiceLog} onClose={() => setShowVoiceLog(false)} />
      <VisualFoodModal visible={showVisualFood} onClose={() => setShowVisualFood(false)} />

      {/* Log dock + SOS sit ABOVE the tab bar, side by side — never
          floating over tappable cards. */}
      <View style={{ position: "absolute", left: 16, right: 16, bottom: homeDockBottom(insets.bottom), flexDirection: "row", gap: 10, zIndex: 100 }}>
        <TouchableOpacity
          style={[styles.logDock, { backgroundColor: colors.primary, flex: 1, position: "relative", left: 0, right: 0 }]}
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            setShowLogSheet(true);
          }}
          accessibilityRole="button"
          accessibilityLabel="Log data — choose what to log"
        >
          <Ionicons name="add" size={24} color="#fff" />
          <Text style={styles.logDockText}>Log Data</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.sosFloatBtn, { position: "relative", right: 0, width: 96, borderRadius: 28, flexDirection: "row", gap: 6 }]}
          onPress={() => router.push("/sos" as any)}
          accessibilityRole="button"
          accessibilityLabel="Emergency SOS Mode"
        >
          <Ionicons name="alert-circle" size={24} color="#fff" />
          <Text style={{ color: "#fff", fontSize: 16, fontFamily: "Inter_700Bold" }}>SOS</Text>
        </TouchableOpacity>
      </View>

      {showLogSheet && (
        <View style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end", zIndex: 200 }}>
          <View style={{ backgroundColor: colors.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: insets.bottom + 20, gap: 4 }}>
            <Text style={{ fontSize: 18, fontFamily: "Inter_700Bold", color: colors.foreground, marginBottom: 8 }}>What do you want to log?</Text>
            {[
              { label: "Glucose reading", icon: "water", route: "/log-glucose" },
              { label: "Blood pressure", icon: "heart", route: "/log-bp" },
              { label: "Meal (manual, free)", icon: "restaurant", route: "/log-meal" },
              { label: "Insulin dose", icon: "medical", route: "/log-insulin" },
              { label: "HbA1c result", icon: "flask", route: "/log-a1c" },
              { label: "Hydration", icon: "cafe", route: "/log-hydration" },
              { label: "Symptoms", icon: "pulse", route: "/log-symptoms" },
            ].map((item) => (
              <TouchableOpacity
                key={item.route}
                style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52 }}
                accessibilityRole="button"
                accessibilityLabel={`Log ${item.label}`}
                onPress={() => { setShowLogSheet(false); router.push(item.route as any); }}
              >
                <Ionicons name={item.icon as any} size={22} color={colors.primary} />
                <Text style={{ fontSize: 16, fontFamily: "Inter_500Medium", color: colors.foreground }}>{item.label}</Text>
              </TouchableOpacity>
            ))}
            <TouchableOpacity
              style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52 }}
              accessibilityRole="button"
              accessibilityLabel={isPro ? "Voice logging" : "Voice logging is a PRO feature"}
              onPress={() => { setShowLogSheet(false); if (isPro) setShowVoiceLog(true); else setShowPremium(true); }}
            >
              <Ionicons name="mic" size={22} color={colors.primary} />
              <Text style={{ fontSize: 16, fontFamily: "Inter_500Medium", color: colors.foreground }}>
                Voice logging{isPro ? "" : " · PRO"}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={{ minHeight: 52, alignItems: "center", justifyContent: "center", marginTop: 4 }}
              accessibilityRole="button" accessibilityLabel="Close log menu"
              onPress={() => setShowLogSheet(false)}
            >
              <Text style={{ fontSize: 16, fontFamily: "Inter_600SemiBold", color: colors.mutedForeground }}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      <AIChatBubble />
      
      {(glucoseReadings.length > 0 || bpReadings.length > 0 || symptomEntries.length > 0) && <TourOverlay />}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  offlineBanner: {
    flexDirection: "row", alignItems: "center", gap: 6,
    paddingHorizontal: 16, paddingVertical: 8, zIndex: 10,
  },
  offlineText: { fontSize: 12, fontFamily: "Inter_500Medium", color: "#fff" },
  scroll: { paddingHorizontal: 16, gap: 16 },
  header: { flexDirection: "column", alignItems: "flex-start", gap: 10 },
  greeting: { fontSize: 14, fontFamily: "Inter_400Regular" },
  name: { fontSize: 26, fontFamily: "Inter_700Bold" },
  proBadge: {
    paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, marginLeft: 8,
    alignSelf: "center", marginTop: 4,
  },
  proText: { fontSize: 10, fontFamily: "Inter_700Bold", color: "#fff" },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap", maxWidth: "100%" },
  streakHeaderPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
  },
  streakHeaderPillText: {
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  conditionPill: {
    flexDirection: "row", alignItems: "center", gap: 5,
    paddingHorizontal: 10, paddingVertical: 6, borderRadius: 20,
  },
  conditionPillText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  bellBtn: { width: 48, height: 48, borderRadius: 22, alignItems: "center", justifyContent: "center", borderWidth: 1 },
  bellBadge: { position: "absolute", top: -2, right: -2, minWidth: 18, height: 18, paddingHorizontal: 4, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  bellBadgeText: { color: "#fff", fontSize: 10, fontFamily: "Inter_700Bold" },
  dateText: { fontSize: 13, fontFamily: "Inter_400Regular", marginTop: -8 },

  heroCard: { padding: 24, borderRadius: 24, gap: 20, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.3, shadowRadius: 20, elevation: 10 },
  crisisBar: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: "rgba(0,0,0,0.2)", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, marginBottom: -8 },
  crisisText: { color: "#fff", fontSize: 12, fontFamily: "Inter_700Bold", flex: 1 },
  heroTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" },
  heroLabel: { color: "rgba(255,255,255,0.85)", fontSize: 13, fontFamily: "Inter_500Medium" },
  heroValueRow: { flexDirection: "row", alignItems: "flex-end", gap: 6, marginTop: 4 },
  heroValue: { color: "#fff", fontSize: 72, fontFamily: "Inter_700Bold", lineHeight: 80 },
  heroUnit: { color: "rgba(255,255,255,0.9)", fontSize: 18, fontFamily: "Inter_400Regular", marginBottom: 12 },
  heroStatusRow: { flexDirection: "row", alignItems: "center", marginTop: 4, gap: 5 },
  statusDot: { width: 7, height: 7, borderRadius: 4 },
  heroStatusBadge: { color: "#fff", fontSize: 13, fontFamily: "Inter_600SemiBold" },
  heroStatusDot: { color: "rgba(255,255,255,0.8)" },
  heroTime: { color: "rgba(255,255,255,0.85)", fontSize: 13, fontFamily: "Inter_400Regular" },
  heroSubNote: { color: "rgba(255,255,255,0.85)", fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
  bpValueRow: { flexDirection: "row", alignItems: "flex-end", gap: 4, marginTop: 4 },
  bpSystolic: { color: "#fff", fontSize: 60, fontFamily: "Inter_700Bold", lineHeight: 68 },
  bpSlash: { color: "rgba(255,255,255,0.85)", fontSize: 40, fontFamily: "Inter_300Light", marginBottom: 4 },
  bpDiastolic: { color: "rgba(255,255,255,0.9)", fontSize: 44, fontFamily: "Inter_600SemiBold", lineHeight: 68 },
  bpUnit: { color: "rgba(255,255,255,0.85)", fontSize: 14, fontFamily: "Inter_400Regular", marginBottom: 8 },
  bpPulse: { color: "rgba(255,255,255,0.85)", fontSize: 13, fontFamily: "Inter_500Medium", marginTop: 4 },
  trendArea: { alignItems: "center", gap: 4 },
  trendLabel: { color: "rgba(255,255,255,0.9)", fontSize: 11, fontFamily: "Inter_500Medium", textTransform: "capitalize" },
  heroFooter: { flexDirection: "row", justifyContent: "space-between", borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.2)", paddingTop: 16 },
  heroStat: { flex: 1, alignItems: "center", gap: 2 },
  heroStatVal: { color: "#fff", fontSize: 20, fontFamily: "Inter_700Bold" },
  heroStatLabel: { color: "rgba(255,255,255,0.85)", fontSize: 11, fontFamily: "Inter_400Regular" },
  heroStatDiv: { width: 1, backgroundColor: "rgba(255,255,255,0.3)" },

  wellnessRing: { width: 70, height: 70, borderRadius: 35, borderWidth: 3, borderColor: "rgba(255,255,255,0.5)", alignItems: "center", justifyContent: "center" },
  wellnessRingVal: { color: "#fff", fontSize: 18, fontFamily: "Inter_700Bold" },
  wellnessRingLabel: { color: "rgba(255,255,255,0.85)", fontSize: 10, fontFamily: "Inter_400Regular" },

  quickGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginBottom: 20 },
  quickCard: { flex: 1, minWidth: "30%", alignItems: "center", paddingVertical: 14, borderRadius: 16, borderWidth: 1.5, gap: 8 },
  quickIcon: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  quickLabel: { fontSize: 11, fontFamily: "Inter_600SemiBold", textAlign: "center" },

  cardHeaderRow: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 12 },
  cardIcon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  cardTitle: { fontSize: 16, fontFamily: "Inter_600SemiBold" },
  cardSub: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 1 },
  viewAll: { fontSize: 13, fontFamily: "Inter_600SemiBold" },

  riskHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 12 },
  riskBadge: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },

  adherenceHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 12 },
  adherenceBar: { height: 8, borderRadius: 4, overflow: "hidden" },
  adherenceFill: { height: "100%", borderRadius: 4 },
  adherencePct: { fontSize: 18, fontFamily: "Inter_700Bold", marginTop: 8 },

  insulinBtn: { flexDirection: "row", alignItems: "center", gap: 5, borderWidth: 1.5, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 6 },
  insulinBtnText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  insulinTips: { borderRadius: 12, padding: 12, gap: 8 },
  insulinTipRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  insulinTipText: { fontSize: 12, fontFamily: "Inter_400Regular", flex: 1 },

  symptomChips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 12 },
  symptomChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 20, borderWidth: 1.5 },
  symptomChipText: { fontSize: 13, fontFamily: "Inter_500Medium" },
  symptomSaveBtn: { borderRadius: 12, paddingVertical: 12, alignItems: "center" },
  symptomSaveBtnText: { color: "#fff", fontSize: 14, fontFamily: "Inter_600SemiBold" },

  hydrationGlasses: { flexDirection: "row", justifyContent: "space-between", marginVertical: 10 },
  hydrationCount: { fontSize: 22, fontFamily: "Inter_700Bold" },
  hydrationBadge: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 10, padding: 10 },
  hydrationBadgeText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },

  a1cBox: { borderRadius: 12, padding: 14, gap: 10 },
  a1cPlaceholder: { fontSize: 13, fontFamily: "Inter_400Regular", lineHeight: 18 },
  a1cAddBtn: { flexDirection: "row", alignItems: "center", gap: 5, borderWidth: 1.5, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, alignSelf: "flex-start" },
  a1cAddText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },

  statsGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  statBox: { width: "47%", borderRadius: 14, padding: 14, gap: 6, alignItems: "flex-start" },
  statVal: { fontSize: 18, fontFamily: "Inter_700Bold" },
  statLabel: { fontSize: 11, fontFamily: "Inter_400Regular" },

  recentHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 },
  readingRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 10, borderBottomWidth: 1 },
  readingDot: { width: 8, height: 8, borderRadius: 4 },
  readingPrimary: { fontSize: 15, fontFamily: "Inter_600SemiBold", flex: 1 },
  readingSecondary: { fontSize: 12, fontFamily: "Inter_400Regular" },
  readingTime: { fontSize: 12, fontFamily: "Inter_400Regular" },
  logDock: {
    position: "absolute",
    right: 24,
    left: 24,
    height: 56,
    borderRadius: 28,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.3,
    shadowRadius: 16,
    elevation: 8,
    zIndex: 100,
  },
  logDockText: {
    color: "#fff",
    fontSize: 16,
    fontFamily: "Inter_700Bold",
  },
  demoBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 10,
    gap: 8,
  },
  demoBannerText: {
    color: "#fff",
    fontSize: 10,
    fontFamily: "Inter_800ExtraBold",
    letterSpacing: 0.5,
  },
  sosFloatBtn: {
    position: "absolute",
    right: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "#B91C1C",
    alignItems: "center",
    justifyContent: "center",
    elevation: 8,
    shadowColor: "#B91C1C",
    shadowOpacity: 0.4,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 }
  },
  heroCheckinBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#fff",
    borderRadius: 12,
    paddingVertical: 12,
    marginTop: 16,
    width: "100%",
  },
  heroCheckinBtnText: {
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  nursingPlanBox: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    marginTop: 12,
  },
  doctorCallBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    borderRadius: 12,
    paddingVertical: 12,
    marginTop: 0,
  },
  doctorCallBtnText: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
});
