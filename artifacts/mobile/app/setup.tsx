import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import React, { useRef, useState } from "react";
import {
  Animated,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";
import { useApp } from "@/context/AppContext";
import { getConditionConfig, SetupQuestion } from "@/constants/conditions";

const YEAR_NOW = new Date().getFullYear();
const YEARS = Array.from({ length: 60 }, (_, i) => YEAR_NOW - i);

const PERSONAL_QUESTIONS: SetupQuestion[] = [
  {
    id: "name",
    question: "What should we call you?",
    subtitle: "Used in alerts, reports, and your profile",
    type: "text_input",
    key: "name",
    placeholder: "Your first name",
    required: true,
  },
  {
    id: "age",
    question: "How old are you?",
    subtitle: "Helps calibrate risk predictions for your age group",
    type: "number_input",
    key: "age",
    unit: "years",
    min: 1,
    max: 120,
    placeholder: "45",
    required: true,
  },
  {
    id: "height",
    question: "What's your height?",
    type: "number_input",
    key: "height",
    unit: "cm",
    min: 50,
    max: 250,
    placeholder: "170",
  },
  {
    id: "caregiver_name",
    question: "Who should we contact in an emergency?",
    subtitle: "A trusted person we can notify on your behalf",
    type: "text_input",
    key: "caregiverName",
    placeholder: "Their name (optional)",
  },
  {
    id: "caregiver_phone",
    question: "Their phone number",
    subtitle: "Critical alerts will reach them. Optional but recommended.",
    type: "text_input",
    key: "caregiverPhone",
    placeholder: "+1 555 000 0000",
  },
  {
    id: "doctor_name",
    question: "What is your doctor's name?",
    subtitle: "Your physician's name for your profile",
    type: "text_input",
    key: "doctorName",
    placeholder: "Dr. Smith (optional)",
  },
  {
    id: "doctor_phone",
    question: "What is your doctor's phone number?",
    subtitle: "Used to call them quickly from the dashboard",
    type: "text_input",
    key: "doctorPhone",
    placeholder: "+1 555 000 0000 (optional)",
  },
  {
    id: "caregiver_method",
    question: "How should we contact them?",
    subtitle: "Choose what feels right for your loved one",
    type: "single_choice",
    key: "caregiverContactMethod",
    options: [
      { value: "sms", label: "Text message (SMS)", subtitle: "Most reliable for quick alerts", icon: "chatbox" },
      { value: "call", label: "Phone call", subtitle: "Auto-dial for critical alerts", icon: "call" },
      { value: "both", label: "Both — text & call", subtitle: "Maximum coverage", icon: "alert-circle" },
      { value: "in_app", label: "In-app only", subtitle: "Don't notify externally", icon: "phone-portrait" },
    ],
  },
];

export default function SetupScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { condition, updateProfile } = useApp();
  const config = getConditionConfig(condition ?? "type2_diabetes");

  const allQuestions = [...PERSONAL_QUESTIONS, ...config.setupQuestions];
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string | string[]>>({});
  const [textVal, setTextVal] = useState("");
  const [numberVal, setNumberVal] = useState("");
  const [selectedYear, setSelectedYear] = useState(YEAR_NOW - 5);
  const [multiSel, setMultiSel] = useState<string[]>([]);

  const slideAnim = useRef(new Animated.Value(0)).current;
  const opacityAnim = useRef(new Animated.Value(1)).current;

  const current = allQuestions[currentIndex];
  const isLast = currentIndex === allQuestions.length - 1;
  const progress = (currentIndex + 1) / allQuestions.length;
  const accentColor = config.accentColor;

  const animateOut = (cb: () => void) => {
    Animated.parallel([
      Animated.timing(opacityAnim, { toValue: 0, duration: 150, useNativeDriver: true }),
      Animated.timing(slideAnim, { toValue: -40, duration: 150, useNativeDriver: true }),
    ]).start(() => {
      cb();
      slideAnim.setValue(40);
      Animated.parallel([
        Animated.timing(opacityAnim, { toValue: 1, duration: 200, useNativeDriver: true }),
        Animated.spring(slideAnim, { toValue: 0, tension: 300, friction: 20, useNativeDriver: true }),
      ]).start();
    });
  };

  const canProceed = () => {
    if (!current.required) return true;
    if (current.type === "text_input") return textVal.trim().length > 0;
    if (current.type === "number_input") return numberVal.length > 0;
    if (current.type === "single_choice") return !!answers[current.key];
    if (current.type === "multiple_choice") return multiSel.length > 0;
    return true;
  };

  const collectAnswer = (): string | string[] => {
    if (current.type === "text_input") return textVal.trim();
    if (current.type === "number_input") return numberVal;
    if (current.type === "year_picker") return selectedYear.toString();
    if (current.type === "single_choice") return (answers[current.key] as string) ?? "";
    if (current.type === "multiple_choice") return multiSel;
    return "";
  };

  const prefillNext = (nextQ: SetupQuestion, savedAnswers: Record<string, string | string[]>) => {
    const v = savedAnswers[nextQ.key];
    if (nextQ.type === "text_input") setTextVal((v as string) ?? "");
    else if (nextQ.type === "number_input") setNumberVal((v as string) ?? "");
    else if (nextQ.type === "multiple_choice") setMultiSel((v as string[]) ?? []);
    else if (nextQ.type === "year_picker") setSelectedYear(v ? parseInt(v as string) : YEAR_NOW - 5);
    else { setTextVal(""); setNumberVal(""); setMultiSel([]); }
  };

  const handleNext = (overrideVal?: string) => {
    const val = overrideVal !== undefined ? overrideVal : collectAnswer();
    if (!val && current.required && current.type !== "single_choice") {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return;
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const newAnswers = { ...answers, [current.key]: val };

    if (isLast) { finishSetup(newAnswers); return; }

    animateOut(() => {
      setAnswers(newAnswers);
      const next = allQuestions[currentIndex + 1];
      prefillNext(next, newAnswers);
      setCurrentIndex(currentIndex + 1);
    });
  };

  const handleBack = () => {
    if (currentIndex === 0) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    animateOut(() => {
      const prev = allQuestions[currentIndex - 1];
      prefillNext(prev, answers);
      setCurrentIndex(currentIndex - 1);
    });
  };

  const handleSingleChoice = (value: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const newAnswers = { ...answers, [current.key]: value };
    setAnswers(newAnswers);
    if (isLast) { setTimeout(() => finishSetup(newAnswers), 350); return; }
    setTimeout(() => {
      animateOut(() => {
        const next = allQuestions[currentIndex + 1];
        prefillNext(next, newAnswers);
        setCurrentIndex(currentIndex + 1);
      });
    }, 350);
  };

  const toggleMulti = (value: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setMultiSel((prev) =>
      value === "none"
        ? ["none"]
        : prev.includes(value)
        ? prev.filter((v) => v !== value && v !== "none")
        : [...prev.filter((v) => v !== "none"), value]
    );
  };

  const finishSetup = (finalAnswers: Record<string, string | string[]>) => {
    const u: any = { conditionAnswers: finalAnswers };
    if (finalAnswers.name) u.name = finalAnswers.name as string;
    if (finalAnswers.age) u.age = parseInt(finalAnswers.age as string);
    if (finalAnswers.height) u.height = parseInt(finalAnswers.height as string);
    if (finalAnswers.weight) u.weight = parseInt(finalAnswers.weight as string);
    if (finalAnswers.caregiverPhone) u.caregiverPhone = finalAnswers.caregiverPhone as string;
    if (finalAnswers.caregiverName) u.caregiverName = finalAnswers.caregiverName as string;
    if (finalAnswers.doctorPhone) u.doctorPhone = finalAnswers.doctorPhone as string;
    if (finalAnswers.doctorName) u.doctorName = finalAnswers.doctorName as string;
    if (finalAnswers.caregiverContactMethod) u.caregiverContactMethod = finalAnswers.caregiverContactMethod as string;
    if (finalAnswers.diagnosisYear) u.diagnosisYear = parseInt(finalAnswers.diagnosisYear as string);
    if (finalAnswers.bpTarget === "130_80") { u.bpSystolicTarget = 130; u.bpDiastolicTarget = 80; }
    else if (finalAnswers.bpTarget === "140_90") { u.bpSystolicTarget = 140; u.bpDiastolicTarget = 90; }
    updateProfile(u);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    router.replace("/(tabs)");
  };

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: colors.background }]}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      <LinearGradient colors={[accentColor + "12", colors.background]} style={StyleSheet.absoluteFill} />

      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <View style={styles.headerRow}>
          <TouchableOpacity
            style={[styles.backBtn, { opacity: currentIndex > 0 ? 1 : 0 }]}
            onPress={handleBack}
            disabled={currentIndex === 0}
          >
            <Ionicons name="arrow-back" size={22} color={colors.foreground} />
          </TouchableOpacity>

          <View style={[styles.stepPill, { backgroundColor: accentColor + "20" }]}>
            <Text style={[styles.stepPillText, { color: accentColor }]}>
              {currentIndex + 1} / {allQuestions.length}
            </Text>
          </View>

          <TouchableOpacity
            style={styles.skipBtn}
            onPress={() => handleNext("")}
            disabled={!!current.required}
          >
            {!current.required && (
              <Text style={[styles.skipText, { color: colors.mutedForeground }]}>Skip</Text>
            )}
          </TouchableOpacity>
        </View>

        <View style={[styles.progressTrack, { backgroundColor: colors.border }]}>
          <View style={[styles.progressFill, { width: `${progress * 100}%`, backgroundColor: accentColor }]} />
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 120 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Animated.View style={[styles.slide, { opacity: opacityAnim, transform: [{ translateX: slideAnim }] }]}>
          <View style={[styles.conditionBadge, { backgroundColor: accentColor + "15" }]}>
            <Ionicons name={config.icon as any} size={13} color={accentColor} />
            <Text style={[styles.conditionBadgeText, { color: accentColor }]}>{config.shortLabel}</Text>
          </View>

          <Text style={[styles.question, { color: colors.foreground }]}>{current.question}</Text>
          {current.subtitle && (
            <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>{current.subtitle}</Text>
          )}

          {/* Single choice */}
          {current.type === "single_choice" && (
            <View style={styles.options}>
              {current.options?.map((opt) => {
                const sel = answers[current.key] === opt.value;
                return (
                  <TouchableOpacity
                    key={opt.value}
                    style={[styles.optCard, {
                      backgroundColor: sel ? accentColor + "14" : colors.card,
                      borderColor: sel ? accentColor : colors.border,
                      borderWidth: sel ? 2 : 1,
                    }]}
                    onPress={() => handleSingleChoice(opt.value)}
                    activeOpacity={0.8}
                  >
                    {opt.icon && (
                      <View style={[styles.optIcon, { backgroundColor: sel ? accentColor + "20" : colors.muted }]}>
                        <Ionicons name={opt.icon as any} size={18} color={sel ? accentColor : colors.mutedForeground} />
                      </View>
                    )}
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.optLabel, { color: sel ? accentColor : colors.foreground }]}>{opt.label}</Text>
                      {opt.subtitle && <Text style={[styles.optSub, { color: colors.mutedForeground }]}>{opt.subtitle}</Text>}
                    </View>
                    {sel && (
                      <View style={[styles.checkCircle, { backgroundColor: accentColor }]}>
                        <Ionicons name="checkmark" size={12} color="#fff" />
                      </View>
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          {/* Multiple choice */}
          {current.type === "multiple_choice" && (
            <View style={styles.options}>
              {current.options?.map((opt) => {
                const sel = multiSel.includes(opt.value);
                return (
                  <TouchableOpacity
                    key={opt.value}
                    style={[styles.optCard, {
                      backgroundColor: sel ? accentColor + "14" : colors.card,
                      borderColor: sel ? accentColor : colors.border,
                      borderWidth: sel ? 2 : 1,
                    }]}
                    onPress={() => toggleMulti(opt.value)}
                    activeOpacity={0.8}
                  >
                    {opt.icon && (
                      <View style={[styles.optIcon, { backgroundColor: sel ? accentColor + "20" : colors.muted }]}>
                        <Ionicons name={opt.icon as any} size={18} color={sel ? accentColor : colors.mutedForeground} />
                      </View>
                    )}
                    <Text style={[styles.optLabel, { color: sel ? accentColor : colors.foreground, flex: 1 }]}>{opt.label}</Text>
                    <View style={[styles.checkbox, { borderColor: sel ? accentColor : colors.border, backgroundColor: sel ? accentColor : "transparent" }]}>
                      {sel && <Ionicons name="checkmark" size={12} color="#fff" />}
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          {/* Text input */}
          {current.type === "text_input" && (
            <View style={[styles.inputWrap, { borderColor: accentColor, backgroundColor: colors.card }]}>
              <TextInput
                style={[styles.textInput, { color: colors.foreground }]}
                value={textVal}
                onChangeText={setTextVal}
                placeholder={current.placeholder}
                placeholderTextColor={colors.mutedForeground}
                returnKeyType="done"
                onSubmitEditing={() => handleNext()}
                autoCapitalize="words"
              />
            </View>
          )}

          {/* Number input */}
          {current.type === "number_input" && (
            <View style={styles.numberRow}>
              <View style={[styles.numberWrap, { borderColor: accentColor, backgroundColor: colors.card }]}>
                <TextInput
                  style={[styles.numberInput, { color: colors.foreground }]}
                  value={numberVal}
                  onChangeText={setNumberVal}
                  placeholder={current.placeholder}
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="numeric"
                  returnKeyType="done"
                  onSubmitEditing={() => handleNext()}
                  maxLength={5}
                />
              </View>
              {current.unit && (
                <View style={[styles.unitBadge, { backgroundColor: accentColor + "18" }]}>
                  <Text style={[styles.unitText, { color: accentColor }]}>{current.unit}</Text>
                </View>
              )}
            </View>
          )}

          {/* Year picker */}
          {current.type === "year_picker" && (
            <View style={styles.yearPicker}>
              <Text style={[styles.yearBig, { color: accentColor }]}>{selectedYear}</Text>
              <Text style={[styles.yearSub, { color: colors.mutedForeground }]}>
                {YEAR_NOW - selectedYear === 0 ? "This year" : `${YEAR_NOW - selectedYear} year${YEAR_NOW - selectedYear === 1 ? "" : "s"} ago`}
              </Text>
              <View style={styles.yearRow}>
                <TouchableOpacity style={[styles.yearBtn, { backgroundColor: colors.card, borderColor: colors.border }]} onPress={() => setSelectedYear((y) => Math.max(YEAR_NOW - 60, y - 1))}>
                  <Ionicons name="remove" size={20} color={colors.foreground} />
                </TouchableOpacity>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                  {YEARS.slice(0, 20).map((y) => (
                    <TouchableOpacity
                      key={y}
                      style={[styles.yearChip, { backgroundColor: y === selectedYear ? accentColor : colors.card, borderColor: y === selectedYear ? accentColor : colors.border }]}
                      onPress={() => setSelectedYear(y)}
                    >
                      <Text style={[styles.yearChipText, { color: y === selectedYear ? "#fff" : colors.foreground }]}>{y}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
                <TouchableOpacity style={[styles.yearBtn, { backgroundColor: colors.card, borderColor: colors.border }]} onPress={() => setSelectedYear((y) => Math.min(YEAR_NOW, y + 1))}>
                  <Ionicons name="add" size={20} color={colors.foreground} />
                </TouchableOpacity>
              </View>
            </View>
          )}
        </Animated.View>
      </ScrollView>

      {/* Footer CTA — hidden for single choice (auto-advances) */}
      {current.type !== "single_choice" && (
        <View style={[styles.footer, { backgroundColor: colors.background, borderTopColor: colors.border, paddingBottom: insets.bottom + 16 }]}>
          <TouchableOpacity
            style={[styles.nextBtn, { backgroundColor: canProceed() ? accentColor : colors.muted }]}
            onPress={() => handleNext()}
            activeOpacity={0.85}
          >
            <Text style={[styles.nextBtnText, { color: canProceed() ? "#fff" : colors.mutedForeground }]}>
              {isLast ? "Get started" : "Continue"}
            </Text>
            <Ionicons name={isLast ? "checkmark" : "arrow-forward"} size={20} color={canProceed() ? "#fff" : colors.mutedForeground} />
          </TouchableOpacity>
          {current.type === "multiple_choice" && multiSel.length > 0 && (
            <Text style={[styles.multiCount, { color: colors.mutedForeground }]}>
              {multiSel.length} selected — tap Continue when done
            </Text>
          )}
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { paddingHorizontal: 16, gap: 12, paddingBottom: 8 },
  headerRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  backBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  stepPill: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 20 },
  stepPillText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  skipBtn: { width: 44, alignItems: "flex-end", justifyContent: "center" },
  skipText: { fontSize: 14, fontFamily: "Inter_400Regular" },
  progressTrack: { height: 4, borderRadius: 2, overflow: "hidden" },
  progressFill: { height: "100%", borderRadius: 2 },
  content: { paddingHorizontal: 20, paddingTop: 24 },
  slide: { gap: 20 },
  conditionBadge: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20 },
  conditionBadgeText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  question: { fontSize: 28, fontFamily: "Inter_700Bold", lineHeight: 36 },
  subtitle: { fontSize: 15, fontFamily: "Inter_400Regular", lineHeight: 22, marginTop: -8 },
  options: { gap: 10 },
  optCard: { flexDirection: "row", alignItems: "center", gap: 14, padding: 16, borderRadius: 14 },
  optIcon: { width: 38, height: 38, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  optLabel: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  optSub: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
  checkCircle: { width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  checkbox: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  inputWrap: { borderWidth: 2, borderRadius: 14, paddingHorizontal: 18, paddingVertical: 16 },
  textInput: { fontSize: 20, fontFamily: "Inter_400Regular" },
  numberRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  numberWrap: { flex: 1, borderWidth: 2, borderRadius: 14 },
  numberInput: { fontSize: 40, fontFamily: "Inter_700Bold", textAlign: "center", paddingVertical: 24 },
  unitBadge: { paddingHorizontal: 18, paddingVertical: 14, borderRadius: 12 },
  unitText: { fontSize: 18, fontFamily: "Inter_700Bold" },
  yearPicker: { alignItems: "center", gap: 8 },
  yearBig: { fontSize: 72, fontFamily: "Inter_700Bold" },
  yearSub: { fontSize: 15, fontFamily: "Inter_400Regular" },
  yearRow: { flexDirection: "row", alignItems: "center", gap: 8, width: "100%" },
  yearBtn: { width: 44, height: 44, borderRadius: 12, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  yearChip: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10, borderWidth: 1 },
  yearChipText: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  footer: { position: "absolute", bottom: 0, left: 0, right: 0, paddingHorizontal: 20, paddingTop: 16, borderTopWidth: 1, gap: 8 },
  nextBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, paddingVertical: 18, borderRadius: 16 },
  nextBtnText: { fontSize: 17, fontFamily: "Inter_600SemiBold" },
  multiCount: { fontSize: 13, fontFamily: "Inter_400Regular", textAlign: "center" },
});
