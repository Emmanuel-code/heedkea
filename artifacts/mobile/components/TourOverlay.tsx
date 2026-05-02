import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { LinearGradient } from "expo-linear-gradient";
import React, { useEffect, useRef, useState } from "react";
import {
  Animated,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  Dimensions,
} from "react-native";
import { useApp } from "@/context/AppContext";
import { useColors } from "@/hooks/useColors";

const { width, height } = Dimensions.get("window");

interface TourStep {
  title: string;
  body: string;
  icon: string;
  position: "top" | "center" | "bottom";
  spotlightHint?: string;
}

const STEPS: TourStep[] = [
  {
    title: "Welcome to PulseGuard",
    body: "Your personal health companion adapts to your condition and learns from your readings to spot trouble early.",
    icon: "shield-checkmark",
    position: "center",
  },
  {
    title: "Your hero card",
    body: "The big card up top shows your latest reading at a glance, with a trend arrow and risk gauge tuned to your condition.",
    icon: "pulse",
    position: "top",
    spotlightHint: "↑ At the top of your dashboard",
  },
  {
    title: "Quick log buttons",
    body: "Log readings in seconds. Big numeric pads, smart auto-advance, and instant categorization.",
    icon: "add-circle",
    position: "center",
    spotlightHint: "Look for the colorful action cards",
  },
  {
    title: "AI companion",
    body: "Tap the sparkle bubble anytime — ask about your trends, medications, diet, exercise, or what your numbers mean.",
    icon: "sparkles",
    position: "bottom",
    spotlightHint: "Bottom-right corner →",
  },
  {
    title: "You're all set!",
    body: "Explore the History tab for charts, the Meds tab for adherence, and Settings for tutorials and live coach support.",
    icon: "checkmark-circle",
    position: "center",
  },
];

export function TourOverlay() {
  const colors = useColors();
  const { tourCompleted, completeTour, getConditionConfig } = useApp();
  const condConfig = getConditionConfig();
  const accentColor = condConfig.accentColor;
  const [step, setStep] = useState(0);
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(20)).current;

  useEffect(() => {
    if (!tourCompleted) {
      Animated.parallel([
        Animated.timing(fadeAnim, { toValue: 1, duration: 400, useNativeDriver: true }),
        Animated.spring(slideAnim, { toValue: 0, tension: 100, friction: 14, useNativeDriver: true }),
      ]).start();
    }
  }, [tourCompleted]);

  const animateStep = (cb: () => void) => {
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 0, duration: 180, useNativeDriver: true }),
      Animated.timing(slideAnim, { toValue: 20, duration: 180, useNativeDriver: true }),
    ]).start(() => {
      cb();
      slideAnim.setValue(-20);
      Animated.parallel([
        Animated.timing(fadeAnim, { toValue: 1, duration: 220, useNativeDriver: true }),
        Animated.spring(slideAnim, { toValue: 0, tension: 150, friction: 12, useNativeDriver: true }),
      ]).start();
    });
  };

  const handleNext = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (step === STEPS.length - 1) {
      completeTour();
      return;
    }
    animateStep(() => setStep((s) => s + 1));
  };

  const handleSkip = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    completeTour();
  };

  if (tourCompleted) return null;

  const current = STEPS[step];
  const isLast = step === STEPS.length - 1;

  return (
    <Modal visible={!tourCompleted} transparent animationType="fade" presentationStyle="overFullScreen">
      <View style={styles.overlay}>
        <View style={styles.backdrop} />

        {/* Skip button (top-right) */}
        <TouchableOpacity style={styles.skipBtn} onPress={handleSkip} activeOpacity={0.7}>
          <Text style={styles.skipText}>Skip tour</Text>
        </TouchableOpacity>

        {/* Spotlight hint */}
        {current.spotlightHint && (
          <Animated.View
            style={[
              styles.hintWrap,
              current.position === "top" && { top: 80 },
              current.position === "bottom" && { bottom: 220 },
              current.position === "center" && { top: height / 2 - 80 },
              { opacity: fadeAnim },
            ]}
          >
            <View style={styles.hintPill}>
              <Text style={styles.hintText}>{current.spotlightHint}</Text>
            </View>
          </Animated.View>
        )}

        {/* Card */}
        <Animated.View
          style={[
            styles.card,
            current.position === "top" && { top: height / 2 + 40 },
            current.position === "bottom" && { top: height / 2 - 200 },
            current.position === "center" && { top: height / 2 - 140 },
            {
              opacity: fadeAnim,
              transform: [{ translateY: slideAnim }],
              backgroundColor: colors.card,
              borderColor: colors.border,
            },
          ]}
        >
          <LinearGradient
            colors={[accentColor + "20", accentColor + "08"]}
            style={styles.cardGradient}
          >
            <View style={[styles.iconWrap, { backgroundColor: accentColor }]}>
              <Ionicons name={current.icon as any} size={26} color="#fff" />
            </View>
          </LinearGradient>

          <View style={styles.cardBody}>
            <Text style={[styles.cardTitle, { color: colors.foreground }]}>{current.title}</Text>
            <Text style={[styles.cardText, { color: colors.mutedForeground }]}>{current.body}</Text>

            {/* Progress dots */}
            <View style={styles.dots}>
              {STEPS.map((_, i) => (
                <View
                  key={i}
                  style={[
                    styles.dot,
                    {
                      backgroundColor: i === step ? accentColor : colors.border,
                      width: i === step ? 22 : 6,
                    },
                  ]}
                />
              ))}
            </View>

            <TouchableOpacity
              style={[styles.cta, { backgroundColor: accentColor }]}
              onPress={handleNext}
              activeOpacity={0.85}
            >
              <Text style={styles.ctaText}>{isLast ? "Got it!" : "Next"}</Text>
              <Ionicons name={isLast ? "checkmark" : "arrow-forward"} size={18} color="#fff" />
            </TouchableOpacity>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1 },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(8,12,24,0.78)" },
  skipBtn: {
    position: "absolute",
    top: 60,
    right: 20,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    backgroundColor: "rgba(255,255,255,0.15)",
    zIndex: 10,
  },
  skipText: { color: "#fff", fontSize: 13, fontFamily: "Inter_600SemiBold" },
  hintWrap: { position: "absolute", left: 0, right: 0, alignItems: "center", zIndex: 5 },
  hintPill: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 22,
    backgroundColor: "rgba(255,255,255,0.92)",
  },
  hintText: { color: "#1F2937", fontSize: 13, fontFamily: "Inter_600SemiBold" },
  card: {
    position: "absolute",
    left: 20,
    right: 20,
    borderRadius: 24,
    borderWidth: 1,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.4,
    shadowRadius: 24,
    elevation: 16,
  },
  cardGradient: {
    paddingVertical: 28,
    alignItems: "center",
    justifyContent: "center",
  },
  iconWrap: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: "center",
    justifyContent: "center",
  },
  cardBody: { padding: 24, gap: 14 },
  cardTitle: { fontSize: 22, fontFamily: "Inter_700Bold", textAlign: "center" },
  cardText: { fontSize: 15, fontFamily: "Inter_400Regular", lineHeight: 22, textAlign: "center" },
  dots: { flexDirection: "row", gap: 6, justifyContent: "center", marginVertical: 8 },
  dot: { height: 6, borderRadius: 3 },
  cta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 16,
    borderRadius: 14,
    marginTop: 6,
  },
  ctaText: { color: "#fff", fontSize: 16, fontFamily: "Inter_600SemiBold" },
});
