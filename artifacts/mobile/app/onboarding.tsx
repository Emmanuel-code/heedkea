import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import React, { useRef, useState } from "react";
import {
  AccessibilityInfo,
  FlatList,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  Image,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";
import { useApp } from "@/context/AppContext";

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
  const { width, height } = useWindowDimensions();
  // 360x740 (and anything shorter/narrower) gets the compact layout so the
  // final slide, consent box, error and Get Started all fit at once.
  const compact = width < 380 || height < 800;
  const isFinal = currentIndex === SLIDES.length - 1;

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
      if (currentIndex === SLIDES.length - 1) {
        setConsentError(true);
        AccessibilityInfo.announceForAccessibility(
          "Please tick the consent box to continue."
        );
      }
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
        style={styles.list}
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
        renderItem={({ item, index }) => {
          const slideIsFinal = index === SLIDES.length - 1;
          const iconSize = slideIsFinal ? (compact ? 76 : 96) : compact ? 96 : 128;
          return (
            <ScrollView
              style={{ width }}
              contentContainerStyle={[
                styles.slide,
                compact && styles.slideCompact,
                { minHeight: "100%" },
              ]}
              showsVerticalScrollIndicator={false}
              bounces={false}
            >
              {item.image ? (
                <Image
                  source={item.image}
                  style={[
                    styles.heroImage,
                    {
                      width: Math.min(width - (compact ? 48 : 64), 420),
                      height: compact ? 190 : 270,
                    },
                  ]}
                  resizeMode="cover"
                  accessible={false}
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                />
              ) : (
                <View
                  style={[
                    styles.iconContainer,
                    {
                      width: iconSize,
                      height: iconSize,
                      borderRadius: iconSize / 2,
                      backgroundColor: item.accent + "20",
                    },
                  ]}
                  accessible={false}
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                >
                  <Ionicons
                    name={item.icon as any}
                    size={Math.round(iconSize * 0.52)}
                    color={item.accent}
                  />
                </View>
              )}
              <Text
                style={[
                  styles.slideTitle,
                  compact && styles.slideTitleCompact,
                  { color: colors.foreground },
                ]}
                accessibilityRole="header"
              >
                {item.title}
              </Text>
              <Text
                style={[
                  styles.slideDescription,
                  compact && styles.slideDescriptionCompact,
                  { color: colors.mutedForeground },
                ]}
              >
                {item.description.replace("{emergencyNumber}", emergencyNumber)}
              </Text>
            </ScrollView>
          );
        }}
        keyExtractor={(item) => item.id}
        getItemLayout={(_, index) => ({ length: width, offset: width * index, index })}
      />

      <View style={[styles.footer, compact && styles.footerCompact]}>
        {isFinal && (
          <View
            style={[
              styles.consentBox,
              consentError && {
                borderColor: colors.destructive,
                backgroundColor: colors.destructive + "14",
              },
            ]}
          >
            <TouchableOpacity
              style={styles.consentRow}
              onPress={() => { setConsented((v) => !v); setConsentError(false); }}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: consented }}
              accessibilityLabel="I am 18 or older and I agree to the Privacy Policy and Terms of Service"
              accessibilityHint="Tick this box to enable Get Started"
            >
              <View style={[styles.checkbox, { borderColor: consentError && !consented ? colors.destructive : currentSlide.accent, borderWidth: consentError && !consented ? 3 : 2, backgroundColor: consented ? currentSlide.accent : "transparent" }]}>
                {consented && <Ionicons name="checkmark" size={14} color="#fff" />}
              </View>
              <Text style={[styles.consentText, { color: colors.foreground }]}>
                I am 18 or older and I agree to the Privacy Policy and Terms of Service.
              </Text>
            </TouchableOpacity>
            {/* Reserved slot: the error appearing never pushes the
                consent box or Get Started button off screen. */}
            <View style={styles.consentErrorSlot}>
              {consentError && (
                <Text
                  style={[styles.consentError, { color: colors.destructive }]}
                  accessibilityRole="alert"
                  accessibilityLiveRegion="assertive"
                >
                  Please tick the box above to continue.
                </Text>
              )}
            </View>
            <View style={styles.consentLinks}>
              <TouchableOpacity
                style={styles.consentLinkBtn}
                onPress={() => router.push("/privacy" as any)}
                accessibilityRole="link"
                accessibilityLabel="Read Privacy Policy"
              >
                <Text style={[styles.consentLink, { color: colors.primary }]}>Read Privacy Policy</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.consentLinkBtn}
                onPress={() => router.push("/terms" as any)}
                accessibilityRole="link"
                accessibilityLabel="Read Terms of Service"
              >
                <Text style={[styles.consentLink, { color: colors.primary }]}>Read Terms</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
        <View
          style={styles.dotsContainer}
          accessible
          accessibilityLabel={`Step ${currentIndex + 1} of ${SLIDES.length}`}
        >
          {SLIDES.map((slide, i) => (
            <OnboardingDot key={slide.id} isActive={i === currentIndex} color={currentSlide.accent} />
          ))}
        </View>

        <TouchableOpacity
          // Never dimmed or disabled: tapping Get Started without consent
          // highlights the consent box and announces the error instead.
          style={[styles.nextBtn, compact && styles.nextBtnCompact, { backgroundColor: currentSlide.accent }]}
          onPress={handleNext}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={isFinal ? "Get Started" : "Continue"}
          accessibilityHint={
            isFinal && !consented
              ? "Tick the consent box above first"
              : isFinal
                ? "Finish onboarding"
                : "Go to the next step"
          }
        >
          <Text style={styles.nextText}>{isFinal ? "Get Started" : "Continue"}</Text>
          <Ionicons
            name={isFinal ? "checkmark" : "arrow-forward"}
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
    justifyContent: "center",
    paddingHorizontal: 24,
    // Fixed height: the final slide (no Skip) does not shift the layout.
    height: 52,
  },
  list: { flex: 1 },
  skipBtn: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    minHeight: 48,
    justifyContent: "center",
  },
  consentBox: {
    width: "100%",
    gap: 6,
    borderWidth: 2,
    borderColor: "transparent",
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  consentErrorSlot: { minHeight: 20, justifyContent: "center" },
  consentError: { fontSize: 14, fontFamily: "Inter_600SemiBold", lineHeight: 20 },
  consentRow: { flexDirection: "row", alignItems: "flex-start", gap: 12, minHeight: 48 },
  checkbox: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, alignItems: "center", justifyContent: "center", marginTop: 1 },
  consentText: { flex: 1, fontSize: 14, fontFamily: "Inter_400Regular", lineHeight: 20 },
  consentLinks: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: 24,
    rowGap: 4,
    paddingLeft: 36,
  },
  consentLinkBtn: { minHeight: 48, justifyContent: "center", flexShrink: 1 },
  consentLink: { fontSize: 14, fontFamily: "Inter_600SemiBold", flexShrink: 1 },
  skipText: {
    fontSize: 15,
    fontFamily: "Inter_500Medium",
  },
  slide: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
    paddingVertical: 16,
    gap: 20,
  },
  slideCompact: { paddingHorizontal: 24, paddingVertical: 8, gap: 12 },
  heroImage: { borderRadius: 28 },
  iconContainer: { alignItems: "center", justifyContent: "center" },
  slideTitle: {
    fontSize: 28,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
    lineHeight: 34,
    flexShrink: 1,
  },
  slideTitleCompact: { fontSize: 24, lineHeight: 30 },
  slideDescription: {
    fontSize: 16,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    lineHeight: 24,
    flexShrink: 1,
  },
  slideDescriptionCompact: { fontSize: 15, lineHeight: 22 },
  footer: {
    paddingHorizontal: 28,
    paddingTop: 8,
    paddingBottom: 24,
    gap: 16,
    alignItems: "center",
  },
  footerCompact: { paddingHorizontal: 20, paddingBottom: 16, gap: 10 },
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
    minHeight: 56,
    paddingVertical: 16,
    borderRadius: 16,
  },
  nextBtnCompact: { minHeight: 52, paddingVertical: 13 },
  nextText: {
    color: "#fff",
    fontSize: 17,
    fontFamily: "Inter_600SemiBold",
  },
});
