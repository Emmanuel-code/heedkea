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
import { countryByIso, EMERGENCY_COUNTRIES, OTHER_COUNTRY } from "@/lib/emergencyNumber";

const YEAR_NOW = new Date().getFullYear();
const YEARS = Array.from({ length: 60 }, (_, i) => YEAR_NOW - i);

// Only ask what the app actually uses. Height/doctor details live in
// Settings; unused condition questions (complications, exercise, family
// history...) are not collected here.
const PERSONAL_QUESTIONS: SetupQuestion[] = [
  {
    id: "name",
    question: "What should we call you?",
    subtitle: "We will use this name in the app",
    type: "text_input",
    key: "name",
    placeholder: "Your first name",
    required: true,
  },
  {
    id: "age",
    question: "How old are you?",
    subtitle: "HEEDKEA is for adults aged 18 and over",
    type: "number_input",
    key: "age",
    unit: "years",
    min: 18,
    max: 120,
    placeholder: "45",
    required: true,
  },
  {
    id: "caregiver_name",
    question: "Who can we call if you need help?",
    subtitle: "You can skip this. Add family or a friend who agreed.",
    type: "text_input",
    key: "caregiverName",
    placeholder: "Their name (optional)",
  },
  {
    id: "caregiver_phone",
    question: "Their phone number",
    subtitle: "You can skip this. We may send them your reading if it is dangerous.",
    type: "text_input",
    key: "caregiverPhone",
    placeholder: "+233 24 000 0000 (optional)",
  },
];

const COUNTRY_QUESTION: SetupQuestion = {
  id: "country",
  question: "Which country are you in?",
  subtitle: "SOS and emergency messages use this country's emergency number. We guessed from your device region — change it if it is wrong. You can change it later in Settings.",
  type: "country_picker",
  key: "emergencyCountry",
  required: true,
};

const GLUCOSE_UNIT_QUESTION: SetupQuestion = {
  id: "glucose_unit",
  question: "Which unit does your meter or lab use?",
  subtitle: "Ghana labs usually report mmol/L. You can change this later in Settings.",
  type: "single_choice",
  key: "glucoseUnit",
  options: [
    { value: "mmol/L", label: "mmol/L — like 5.5", subtitle: "Common in Ghana", icon: "water" },
    { value: "mg/dL", label: "mg/dL — like 99", subtitle: "Some machines use this", icon: "water-outline" },
  ],
};


// Plain-word select questions (elderly-first: tap, don't type).
const SYMPTOMS_QUESTION: SetupQuestion = {
  id: "symptoms", question: "How do you feel these days?",
  subtitle: "Tap all that happen to you. You can skip.",
  type: "multiple_choice", key: "symptoms",
  options: [
    { value: "headache", label: "Headache", icon: "sad-outline" },
    { value: "dizzy", label: "Dizzy", icon: "refresh-circle-outline" },
    { value: "very_thirsty", label: "Very thirsty", icon: "water-outline" },
    { value: "urine_often", label: "Passing urine often", icon: "moon-outline" },
    { value: "tired", label: "Tired a lot", icon: "bed-outline" },
    { value: "blurred_sight", label: "Sight not clear", icon: "eye-outline" },
    { value: "chest_pain", label: "Chest pain", icon: "heart-outline" },
    { value: "none", label: "None of these", icon: "checkmark-circle-outline" },
  ],
};
const MEDICINE_QUESTION: SetupQuestion = {
  id: "medicine", question: "Do you take medicine every day?",
  subtitle: "Tap one. You can skip.",
  type: "single_choice", key: "takes_medicine",
  options: [
    { value: "yes", label: "Yes, every day", icon: "medkit-outline" },
    { value: "sometimes", label: "Sometimes", icon: "time-outline" },
    { value: "no", label: "No medicine", icon: "close-circle-outline" },
    { value: "not_sure", label: "I am not sure", icon: "help-circle-outline" },
  ],
};
const INSULIN_QUESTION: SetupQuestion = {
  id: "insulin", question: "Do you use insulin?",
  subtitle: "Insulin is the injection for sugar. Tap one.",
  type: "single_choice", key: "uses_insulin",
  options: [
    { value: "yes", label: "Yes, I use insulin", icon: "medical-outline" },
    { value: "no", label: "No insulin", icon: "close-circle-outline" },
    { value: "not_sure", label: "I am not sure", icon: "help-circle-outline" },
  ],
};

// Condition questions whose answers the app actually reads.
const USED_CONDITION_KEYS = new Set(["diagnosisYear", "weight", "bpTarget"]);

export default function SetupScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { condition, updateProfile, emergencyCountry, setEmergencyCountry, profile } = useApp();
  const config = getConditionConfig(condition ?? "type2_diabetes");

  const isDiabetes = condition === "type1_diabetes" || condition === "type2_diabetes";
  const allQuestions = [
    ...PERSONAL_QUESTIONS.slice(0, 2),
    COUNTRY_QUESTION,
    ...(isDiabetes ? [GLUCOSE_UNIT_QUESTION, INSULIN_QUESTION] : []),
    SYMPTOMS_QUESTION,
    MEDICINE_QUESTION,
    ...config.setupQuestions.filter((q) => USED_CONDITION_KEYS.has(q.key)),
    ...PERSONAL_QUESTIONS.slice(2),
  ];
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string | string[]>>({
    glucoseUnit: profile.glucoseUnit || "mmol/L", emergencyCountry,
    name: profile.name || "", age: profile.age ? String(profile.age) : "",
    caregiverName: profile.caregiverName || "", caregiverPhone: profile.caregiverPhone || "",
    caregiverEmail: profile.caregiverEmail || "",
    weight: profile.weight ? String(profile.weight) : "",
  });
  const [countrySearch, setCountrySearch] = useState("");
  const [error, setError] = useState("");
  const [textVal, setTextVal] = useState(profile.name || "");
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
    if (current.type === "number_input") {
      const n = parseInt(numberVal, 10);
      if (current.key === "age") return n >= 18 && n <= 120;
      return numberVal.length > 0 && (current.min == null || n >= current.min) && (current.max == null || n <= current.max);
    }
    if (current.type === "single_choice") return !!answers[current.key];
    if (current.type === "country_picker") return !!answers[current.key];
    if (current.type === "multiple_choice") return multiSel.length > 0;
    return true;
  };

  const collectAnswer = (): string | string[] => {
    if (current.type === "text_input") return textVal.trim();
    if (current.type === "number_input") return numberVal;
    if (current.type === "year_picker") return selectedYear.toString();
    if (current.type === "single_choice") return (answers[current.key] as string) ?? "";
    if (current.type === "country_picker") return (answers[current.key] as string) ?? emergencyCountry;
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
    if (current.key === "age" && overrideVal === undefined) {
      const n = parseInt(numberVal, 10);
      if (!(n >= 18 && n <= 120)) {
        setError("HEEDKEA is for adults aged 18 and over. Please check the age you entered.");
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        return;
      }
    }
    setError("");
    const val = overrideVal !== undefined ? overrideVal : collectAnswer();
    if (!val && current.required && current.type !== "single_choice") {
      setError(current.key === "name" ? "Please enter your name so alerts and reports can identify you." : "Please answer this question to continue.");
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return;
    }
    if (current.key === "caregiverPhone" && typeof val === "string" && val.trim()) {
      const digits = val.replace(/\D/g, "");
      if (digits.length < 7 || digits.length > 15) {
        setError("That phone number doesn't look complete. Check it, or skip this step.");
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        return;
      }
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
    if (finalAnswers.caregiverEmail) u.caregiverEmail = (finalAnswers.caregiverEmail as string).trim().toLowerCase();
    if (finalAnswers.doctorPhone) u.doctorPhone = finalAnswers.doctorPhone as string;
    if (finalAnswers.doctorName) u.doctorName = finalAnswers.doctorName as string;
    if (finalAnswers.glucoseUnit) u.glucoseUnit = finalAnswers.glucoseUnit as string;
    if (finalAnswers.diagnosisYear) u.diagnosisYear = parseInt(finalAnswers.diagnosisYear as string);
    if (finalAnswers.bpTarget === "130_80") { u.bpSystolicTarget = 130; u.bpDiastolicTarget = 80; }
    else if (finalAnswers.bpTarget === "140_90") { u.bpSystolicTarget = 140; u.bpDiastolicTarget = 90; }
    if (finalAnswers.emergencyCountry) setEmergencyCountry(finalAnswers.emergencyCountry as string);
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
          {error ? (
            <Text style={{ fontSize: 14, fontFamily: "Inter_500Medium", color: colors.destructive }} accessibilityLiveRegion="polite">
              {error}
            </Text>
          ) : null}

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

          {/* Country picker (emergency number) */}
          {current.type === "country_picker" && (
            <View style={styles.options}>
              <View style={[styles.inputWrap, { borderColor: colors.border, backgroundColor: colors.card, paddingVertical: 10 }]}>
                <TextInput
                  style={{ fontSize: 16, fontFamily: "Inter_400Regular", color: colors.foreground }}
                  value={countrySearch}
                  onChangeText={setCountrySearch}
                  placeholder="Search country"
                  placeholderTextColor={colors.mutedForeground}
                  autoCapitalize="none"
                  accessibilityLabel="Search country"
                />
              </View>
              <Text style={{ fontSize: 14, fontFamily: "Inter_500Medium", color: colors.mutedForeground }}>
                Selected: {countryByIso((answers.emergencyCountry as string) || emergencyCountry).name} · emergency {countryByIso((answers.emergencyCountry as string) || emergencyCountry).emergency}
                {((answers.emergencyCountry as string) || emergencyCountry) === "OTHER" ? " (112 fallback — may not be your local number)" : ""}
              </Text>
              {[...EMERGENCY_COUNTRIES, OTHER_COUNTRY]
                .filter((c) => c.name.toLowerCase().includes(countrySearch.trim().toLowerCase()))
                .map((c) => {
                  const sel = ((answers.emergencyCountry as string) || emergencyCountry) === c.iso;
                  return (
                    <TouchableOpacity
                      key={c.iso}
                      style={[styles.optCard, {
                        backgroundColor: sel ? accentColor + "14" : colors.card,
                        borderColor: sel ? accentColor : colors.border,
                        borderWidth: sel ? 2 : 1,
                        minHeight: 52,
                      }]}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: sel }}
                      accessibilityLabel={`${c.name}, emergency number ${c.emergency}`}
                      onPress={() => {
                        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                        setAnswers((prev) => ({ ...prev, emergencyCountry: c.iso }));
                        setEmergencyCountry(c.iso);
                      }}
                      activeOpacity={0.8}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.optLabel, { color: sel ? accentColor : colors.foreground }]}>{c.name}</Text>
                        <Text style={[styles.optSub, { color: colors.mutedForeground }]}>
                          Emergency: {c.emergency}{c.note ? ` · ${c.note}` : ""}
                        </Text>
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
                autoCapitalize={current.key === "caregiverPhone" ? "none" : "words"}
                keyboardType={current.key === "caregiverPhone" ? "phone-pad" : "default"}
                autoComplete={current.key === "caregiverPhone" ? "tel" : current.key === "name" ? "name" : "off"}
                accessibilityLabel={current.question}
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
              {isLast ? "Finish" : "Next"}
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
  skipText: { fontSize: 17, fontFamily: "Inter_400Regular" },
  progressTrack: { height: 4, borderRadius: 2, overflow: "hidden" },
  progressFill: { height: "100%", borderRadius: 2 },
  content: { paddingHorizontal: 20, paddingTop: 24 },
  slide: { gap: 20 },
  conditionBadge: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20 },
  conditionBadgeText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  question: { fontSize: 30, fontFamily: "Inter_700Bold", lineHeight: 36 },
  subtitle: { fontSize: 17, fontFamily: "Inter_400Regular", lineHeight: 22, marginTop: -8 },
  options: { gap: 10 },
  optCard: { flexDirection: "row", alignItems: "center", gap: 14, padding: 18, borderRadius: 14, minHeight: 68 },
  optIcon: { width: 38, height: 38, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  optLabel: { fontSize: 18, fontFamily: "Inter_600SemiBold" },
  optSub: { fontSize: 14, fontFamily: "Inter_400Regular", marginTop: 2 },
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
  nextBtnText: { fontSize: 19, fontFamily: "Inter_600SemiBold" },
  multiCount: { fontSize: 13, fontFamily: "Inter_400Regular", textAlign: "center" },
});
