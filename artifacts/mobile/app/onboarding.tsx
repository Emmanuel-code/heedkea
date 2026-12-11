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
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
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
    accent: "#0EA5E9",
  },
  {
    id: "2",
    image: require("../assets/images/onboarding_young.png"),
    title: "Real-Time Monitoring",
    description:
      "Track your vitals with clinical precision. Easy logging, instant risk assessment, and smart trends.",
    accent: "#14B8A6",
  },
  {
    id: "3",
    icon: "people" as const,
    title: "Stay Connected",
    description:
      "Alert caregivers instantly during critical readings. You're never managing your health alone.",
    accent: "#6366F1",
  },
  {
    id: "4",
    icon: "wifi-outline" as const,
    title: "Works Offline",
    description:
      "Your data stays on your device. HEEDKEA works in remote areas and during network outages.",
    accent: "#10B981",
  },
  {
    id: "5",
    icon: "medical" as const,
    title: "Medical Disclaimer",
    description:
      "HEEDKEA is an assistant, NOT a doctor. Always verify logs and consult a medical professional for treatment.",
    accent: "#EF4444",
  },
];

function OnboardingDot({ isActive, color }: { isActive: boolean; color: string }) {
  return (
    <View
      style={[
        styles.dot,
        { backgroundColor: isActive ? color : "rgba(255,255,255,0.4)" },
        isActive && { width: 24 },
      ]}
    />
  );
}

export default function OnboardingScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { setOnboarded } = useApp();
  const [currentIndex, setCurrentIndex] = useState(0);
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
        <TouchableOpacity onPress={handleComplete} style={styles.skipBtn}>
          <Text style={[styles.skipText, { color: colors.mutedForeground }]}>Skip</Text>
        </TouchableOpacity>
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
              {item.description}
            </Text>
          </View>
        )}
        keyExtractor={(item) => item.id}
      />

      <View style={styles.footer}>
        <View style={styles.dotsContainer}>
          {SLIDES.map((slide, i) => (
            <OnboardingDot key={slide.id} isActive={i === currentIndex} color={currentSlide.accent} />
          ))}
        </View>

        <TouchableOpacity
          style={[styles.nextBtn, { backgroundColor: currentSlide.accent }]}
          onPress={handleNext}
          activeOpacity={0.85}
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
    paddingVertical: 8,
  },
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
