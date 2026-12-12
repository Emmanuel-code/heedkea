import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import React, { useRef, useState } from "react";
import {
  Dimensions,
  FlatList,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  Image,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";
import { useApp } from "@/context/AppContext";

const { width } = Dimensions.get("window");

const SLIDES = [
  {
    id: "1",
    image: require("../assets/images/onboarding_elderly.png"),
    title: "Track. Notice. Stay Prepared.",
    description:
      "HEEDKEA helps you track your readings and notice patterns over time, so you can discuss them with your healthcare provider. It does not predict or diagnose health events.",
    accent: "#0369A1",
  },
  {
    id: "2",
    image: require("../assets/images/onboarding_young.png"),
    title: "Log in Seconds",
    description:
      "Log the readings you take with your own meter or cuff. HEEDKEA shows your history and patterns — it does not monitor you in real time.",
    accent: "#0F766E",
  },
  {
    id: "3",
    icon: "people" as const,
    title: "Stay Connected",
    description:
      "If a reading you log is in a critical range, HEEDKEA can help you alert a caregiver you choose. Delivery depends on your network and messaging apps.",
    accent: "#6366F1",
  },
  {
    id: "4",
    icon: "wifi-outline" as const,
    title: "Works Offline",
    description:
      "Core tracking works offline and your readings stay on this device unless you turn on cloud sync or use AI features — the app tells you before anything is sent.",
    accent: "#047857",
  },
  {
    id: "5",
    icon: "medical" as const,
    title: "Before You Start",
    description:
      "HEEDKEA is a tracking tool, NOT a doctor. It does not diagnose or predict health events. Always consult a medical professional for treatment. In an emergency, call {emergencyNumber}.",
    accent: "#B91C1C",
  },
];

function OnboardingDot({ isActive, color }: { isActive: boolean; color: string }) {
  return (
    <View
      style={[
        styles.dot,
        { backgroundColor: isActive ? color : "rgba(100,116,139,0.45)" },
        isActive && { width: 24 },
      ]}
    />
  );
}

export default function OnboardingScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { setOnboarded, emergencyNumber } = useApp();
  const [currentIndex, setCurrentIndex] = useState(0);
  const [consented, setConsented] = useState(false);
  const [consentError, setConsentError] = useState(false);
  const flatListRef = useRef<FlatList>(null);

  const handleNext = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (currentIndex < SLIDES.length - 1) {
      flatListRef.current?.scrollToIndex({ index: currentIndex + 1 });
      setCurrentIndex(currentIndex + 1);
    } else {
      handleComplete();
    }
  };

  const handleComplete = () => {
    if (!consented) {
      // Consent is a real gate: jump to the final slide to review and agree.
      flatListRef.current?.scrollToOffset({ offset: width * (SLIDES.length - 1), animated: false });
      setCurrentIndex(SLIDES.length - 1);
      if (currentIndex === SLIDES.length - 1) setConsentError(true);
      return;
    }
    setOnboarded(true);
    router.replace("/auth");
  };

  const currentSlide = SLIDES[currentIndex];

  return (
    <LinearGradient
      colors={[currentSlide.accent + "22", colors.background]}
      style={[styles.container, { paddingTop: insets.top, paddingBottom: insets.bottom }]}
    >
      <View style={styles.skipContainer}>
        {currentIndex < SLIDES.length - 1 && (
          <TouchableOpacity onPress={handleComplete} style={styles.skipBtn} accessibilityRole="button" accessibilityLabel="Skip to the final step">
            <Text style={[styles.skipText, { color: colors.mutedForeground }]}>Skip</Text>
          </TouchableOpacity>
        )}
      </View>

      <FlatList
        ref={flatListRef}
        data={SLIDES}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        scrollEnabled={true}
        onMomentumScrollEnd={(e) => {
          const idx = Math.round(e.nativeEvent.contentOffset.x / width);
          setCurrentIndex(idx);
        }}
        renderItem={({ item }) => (
          <View style={[styles.slide, { width }]}>
            {item.image ? (
              <Image source={item.image} style={styles.heroImage} resizeMode="cover" />
            ) : (
              <View style={[styles.iconContainer, { backgroundColor: item.accent + "20" }]}>
                <Ionicons name={item.icon as any} size={72} color={item.accent} />
              </View>
            )}
            <Text style={[styles.slideTitle, { color: colors.foreground }]}>{item.title}</Text>
            <Text style={[styles.slideDescription, { color: colors.mutedForeground }]}>
              {item.description.replace("{emergencyNumber}", emergencyNumber)}
            </Text>
          </View>
        )}
        keyExtractor={(item) => item.id}
        getItemLayout={(_, index) => ({ length: width, offset: width * index, index })}
      />

      <View style={styles.footer}>
        {currentIndex === SLIDES.length - 1 && (
          <View style={styles.consentBox}>
            <TouchableOpacity
              style={styles.consentRow}
              onPress={() => { setConsented((v) => !v); setConsentError(false); }}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: consented }}
              accessibilityLabel="I am 18 or older and I agree to the Privacy Policy and Terms of Service"
            >
              <View style={[styles.checkbox, { borderColor: currentSlide.accent, backgroundColor: consented ? currentSlide.accent : "transparent" }]}>
                {consented && <Ionicons name="checkmark" size={14} color="#fff" />}
              </View>
              <Text style={[styles.consentText, { color: colors.foreground }]}>
                I am 18 or older and I agree to the Privacy Policy and Terms of Service.
              </Text>
            </TouchableOpacity>
            {consentError && (
              <Text style={{ color: colors.destructive, fontSize: 14, fontFamily: "Inter_600SemiBold" }}>
                Please tick the box above to continue.
              </Text>
            )}
            <View style={styles.consentLinks}>
              <TouchableOpacity onPress={() => router.push("/privacy" as any)} accessibilityRole="link">
                <Text style={[styles.consentLink, { color: colors.primary }]}>Read Privacy Policy</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => router.push("/terms" as any)} accessibilityRole="link">
                <Text style={[styles.consentLink, { color: colors.primary }]}>Read Terms</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
        <View style={styles.dotsContainer}>
          {SLIDES.map((slide, i) => (
            <OnboardingDot key={slide.id} isActive={i === currentIndex} color={currentSlide.accent} />
          ))}
        </View>

        <TouchableOpacity
          style={[styles.nextBtn, { backgroundColor: currentSlide.accent, opacity: currentIndex === SLIDES.length - 1 && !consented ? 0.45 : 1 }]}
          onPress={handleNext}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityState={{ disabled: currentIndex === SLIDES.length - 1 && !consented }}
        >
          <Text style={styles.nextText}>
            {currentIndex === SLIDES.length - 1 ? "Get Started" : "Continue"}
          </Text>
          <Ionicons
            name={currentIndex === SLIDES.length - 1 ? "checkmark" : "arrow-forward"}
            size={20}
            color="#fff"
          />
        </TouchableOpacity>
      </View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  skipContainer: {
    alignItems: "flex-end",
    paddingHorizontal: 24,
    paddingTop: 16,
  },
  skipBtn: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    minHeight: 48,
    justifyContent: "center",
  },
  consentBox: { width: "100%", gap: 10 },
  consentRow: { flexDirection: "row", alignItems: "flex-start", gap: 12, minHeight: 48 },
  checkbox: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, alignItems: "center", justifyContent: "center", marginTop: 1 },
  consentText: { flex: 1, fontSize: 14, fontFamily: "Inter_400Regular", lineHeight: 20 },
  consentLinks: { flexDirection: "row", gap: 24, paddingLeft: 36 },
  consentLink: { fontSize: 14, fontFamily: "Inter_600SemiBold", paddingVertical: 14 },
  skipText: {
    fontSize: 15,
    fontFamily: "Inter_500Medium",
  },
  slide: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 40,
    gap: 28,
  },
  heroImage: {
    width: width - 40,
    height: 300,
    borderRadius: 32,
    marginBottom: 20,
  },
  iconContainer: {
    width: 140,
    height: 140,
    borderRadius: 70,
    alignItems: "center",
    justifyContent: "center",
  },
  slideTitle: {
    fontSize: 28,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
    lineHeight: 36,
  },
  slideDescription: {
    fontSize: 16,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    lineHeight: 26,
  },
  footer: {
    paddingHorizontal: 32,
    paddingBottom: 32,
    gap: 28,
    alignItems: "center",
  },
  dotsContainer: {
    flexDirection: "row",
    gap: 6,
    alignItems: "center",
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  nextBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    width: "100%",
    paddingVertical: 18,
    borderRadius: 16,
  },
  nextText: {
    color: "#fff",
    fontSize: 17,
    fontFamily: "Inter_600SemiBold",
  },
});
