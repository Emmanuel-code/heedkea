import React, { useEffect, useState, useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Animated,
  Modal,
  Share,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BlurView } from "expo-blur";
import * as Haptics from "expo-haptics";
import { useColors } from "@/hooks/useColors";
import { useApp } from "@/context/AppContext";
import {
  loadStreakData,
  loadBadges,
  loadOrCreateWeeklyChallenge,
  StreakData,
  Badge,
  WeeklyChallenge,
  ALL_BADGES,
} from "@/services/gamificationService";

function StreakFlame({ count }: { count: number }) {
  const scaleAnim = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.timing(scaleAnim, { toValue: 1.1, duration: 800, useNativeDriver: true }),
        Animated.timing(scaleAnim, { toValue: 1, duration: 800, useNativeDriver: true }),
      ])
    ).start();
  }, []);

  const color = count >= 30 ? "#EF4444" : count >= 7 ? "#F59E0B" : count >= 3 ? "#F97316" : "#94A3B8";

  return (
    <View style={styles.flameContainer}>
      <Animated.View style={{ transform: [{ scale: scaleAnim }] }}>
        <Ionicons name="flame" size={64} color={color} />
      </Animated.View>
      <Text style={[styles.streakCount, { color }]}>{count}</Text>
      <Text style={styles.streakDayLabel}>day streak</Text>
    </View>
  );
}

function BadgeCard({ badge, onPress }: { badge: Badge; onPress: (b: Badge) => void }) {
  const earned = !!badge.earnedAt;
  const scaleAnim = useRef(new Animated.Value(1)).current;

  const handlePress = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Animated.sequence([
      Animated.timing(scaleAnim, { toValue: 0.92, duration: 80, useNativeDriver: true }),
      Animated.timing(scaleAnim, { toValue: 1, duration: 80, useNativeDriver: true }),
    ]).start(() => onPress(badge));
  };

  return (
    <Animated.View style={{ transform: [{ scale: scaleAnim }] }}>
      <TouchableOpacity
        style={[styles.badgeCard, { opacity: earned ? 1 : 0.35 }]}
        onPress={handlePress}
        accessibilityLabel={`${badge.title}: ${badge.description}`}
      >
        <View style={[styles.badgeIcon, { backgroundColor: badge.color + "20" }]}>
          <Ionicons name={badge.icon as any} size={28} color={earned ? badge.color : "#888"} />
        </View>
        <Text style={styles.badgeTitle} numberOfLines={2}>{badge.title}</Text>
        {earned && <View style={styles.earnedDot} />}
      </TouchableOpacity>
    </Animated.View>
  );
}

function ChallengeCard({ challenge, colors }: { challenge: WeeklyChallenge; colors: any }) {
  const pct = Math.min((challenge.currentCount / challenge.targetCount) * 100, 100);
  const progressColor = challenge.completed ? "#10B981" : "#6366F1";

  return (
    <View style={[styles.challengeCard, { backgroundColor: colors.card, borderColor: challenge.completed ? "#10B981" + "40" : colors.border }]}>
      <View style={styles.challengeHeader}>
        <View style={[styles.challengeIcon, { backgroundColor: "#6366F1" + "20" }]}>
          <Ionicons name={challenge.icon as any} size={22} color="#6366F1" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.challengeTitle, { color: colors.foreground }]}>{challenge.title}</Text>
          <Text style={[styles.challengeDesc, { color: colors.mutedForeground }]}>{challenge.description}</Text>
        </View>
        {challenge.completed && (
          <View style={[styles.challengeComplete, { backgroundColor: "#10B981" + "20" }]}>
            <Ionicons name="checkmark-circle" size={24} color="#10B981" />
          </View>
        )}
      </View>
      <View style={styles.progressRow}>
        <View style={[styles.progressTrack, { backgroundColor: colors.muted }]}>
          <View style={[styles.progressFill, { width: `${pct}%` as any, backgroundColor: progressColor }]} />
        </View>
        <Text style={[styles.progressCount, { color: progressColor }]}>
          {challenge.currentCount}/{challenge.targetCount}
        </Text>
      </View>
      {!challenge.completed && (
        <Text style={[styles.challengeRemaining, { color: colors.mutedForeground }]}>
          {challenge.targetCount - challenge.currentCount} more to complete
        </Text>
      )}
    </View>
  );
}

export default function StreaksScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { condition, apiKey, glucoseReadings, bpReadings } = useApp();

  const [streak, setStreak] = useState<StreakData>({ currentStreak: 0, longestStreak: 0, lastLogDate: "", totalLogDays: 0 });
  const [badges, setBadges] = useState<Badge[]>([]);
  const [challenge, setChallenge] = useState<WeeklyChallenge | null>(null);
  const [selectedBadge, setSelectedBadge] = useState<Badge | null>(null);

  const totalReadings = glucoseReadings.length + bpReadings.length;

  useEffect(() => {
    async function load() {
      const [streakData, badgeData, challengeData] = await Promise.all([
        loadStreakData(),
        loadBadges(),
        loadOrCreateWeeklyChallenge(condition ?? "type2_diabetes", apiKey),
      ]);
      setStreak(streakData);
      setBadges(badgeData);
      setChallenge(challengeData);
    }
    load();
  }, []);

  const earnedBadges = badges.filter((b) => b.earnedAt);
  const unearnedBadges = badges.filter((b) => !b.earnedAt);

  const streakColor =
    streak.currentStreak >= 30 ? "#EF4444" : streak.currentStreak >= 7 ? "#F59E0B" : streak.currentStreak >= 3 ? "#F97316" : colors.primary;

  const handleShareStreak = async () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    try {
      await Share.share({
        title: "My HEEDKEA Health Streak",
        message: `🔥 I'm on a ${streak.currentStreak}-day health streak on HEEDKEA!\n\nConsistent daily monitoring, real-time vitals tracking, and AI guidance.\n\nTake control of your health with me: https://play.google.com/store/apps/details?id=com.heedkea.app`,
      });
    } catch (e) {
      console.error(e);
    }
  };

  const handleShareBadge = async (badge: Badge) => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    try {
      await Share.share({
        title: `I unlocked the "${badge.title}" Badge on HEEDKEA!`,
        message: `🏆 I just earned the "${badge.title}" badge on HEEDKEA for ${badge.description.toLowerCase()}!\n\nEvery day counts when managing chronic health.\n\nJoin my health journey on HEEDKEA: https://play.google.com/store/apps/details?id=com.heedkea.app`,
      });
    } catch (e) {
      console.error(e);
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 100 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Header */}
        <View style={styles.pageHeader}>
          <Text style={[styles.pageTitle, { color: colors.foreground }]}>Streaks & Badges</Text>
          <Text style={[styles.pageSub, { color: colors.mutedForeground }]}>Your health journey, gamified</Text>
        </View>

        {/* Streak Hero */}
        <LinearGradient
          colors={streak.currentStreak >= 7 ? ["#F59E0B", "#EF4444"] : streak.currentStreak >= 3 ? ["#F97316", "#F59E0B"] : ["#6366F1", "#8B5CF6"]}
          style={styles.streakHero}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
        >
          <StreakFlame count={streak.currentStreak} />
          <View style={styles.streakStats}>
            <View style={styles.streakStat}>
              <Text style={styles.streakStatVal}>{streak.longestStreak}</Text>
              <Text style={styles.streakStatLabel}>Best</Text>
            </View>
            <View style={styles.streakStatDiv} />
            <View style={styles.streakStat}>
              <Text style={styles.streakStatVal}>{streak.totalLogDays}</Text>
              <Text style={styles.streakStatLabel}>Total Days</Text>
            </View>
            <View style={styles.streakStatDiv} />
            <View style={styles.streakStat}>
              <Text style={styles.streakStatVal}>{totalReadings}</Text>
              <Text style={styles.streakStatLabel}>Readings</Text>
            </View>
          </View>

          <TouchableOpacity
            style={styles.shareStreakBtn}
            onPress={handleShareStreak}
            accessibilityLabel="Share streak achievement"
          >
            <Ionicons name="share-social" size={18} color="#fff" />
            <Text style={styles.shareStreakText}>Share Streak Achievement</Text>
          </TouchableOpacity>
        </LinearGradient>

        {/* Weekly Challenge */}
        {challenge && (
          <View style={{ gap: 8 }}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>🎯 This Week's Challenge</Text>
            <ChallengeCard challenge={challenge} colors={colors} />
          </View>
        )}

        {/* Earned Badges */}
        {earnedBadges.length > 0 && (
          <View style={{ gap: 12 }}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
              🏅 Earned Badges ({earnedBadges.length})
            </Text>
            <View style={styles.badgeGrid}>
              {earnedBadges.map((b) => (
                <BadgeCard key={b.id} badge={b} onPress={setSelectedBadge} />
              ))}
            </View>
          </View>
        )}

        {/* Locked Badges */}
        <View style={{ gap: 12 }}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
            🔒 Locked Badges ({unearnedBadges.length})
          </Text>
          <View style={styles.badgeGrid}>
            {unearnedBadges.map((b) => (
              <BadgeCard key={b.id} badge={b} onPress={setSelectedBadge} />
            ))}
          </View>
        </View>

        {/* Motivational Footer */}
        <View style={[styles.motivationCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Ionicons name="heart" size={20} color="#EC4899" />
          <Text style={[styles.motivationText, { color: colors.mutedForeground }]}>
            {streak.currentStreak === 0
              ? "Start logging today to begin your streak. Every champion starts with a single step."
              : streak.currentStreak < 7
                ? `${7 - streak.currentStreak} more days to unlock the Week Warrior badge! You've got this.`
                : `${streak.currentStreak} days strong 🔥 You're building real, lasting health habits.`}
          </Text>
        </View>
      </ScrollView>

      {/* Badge Detail Modal */}
      <Modal visible={!!selectedBadge} transparent animationType="fade">
        <BlurView intensity={50} style={StyleSheet.absoluteFill} tint="dark" />
        <View style={styles.badgeModalOverlay}>
          {selectedBadge && (
            <View style={[styles.badgeModalCard, { backgroundColor: colors.background }]}>
              <View style={[styles.badgeModalIcon, { backgroundColor: selectedBadge.color + "20" }]}>
                <Ionicons name={selectedBadge.icon as any} size={52} color={selectedBadge.earnedAt ? selectedBadge.color : "#888"} />
              </View>
              <Text style={[styles.badgeModalTitle, { color: colors.foreground }]}>{selectedBadge.title}</Text>
              <Text style={[styles.badgeModalDesc, { color: colors.mutedForeground }]}>{selectedBadge.description}</Text>
              {selectedBadge.earnedAt ? (
                <Text style={[styles.badgeModalDate, { color: selectedBadge.color }]}>
                  🎉 Earned on {new Date(selectedBadge.earnedAt).toLocaleDateString()}
                </Text>
              ) : (
                <Text style={[styles.badgeModalDate, { color: colors.mutedForeground }]}>Not yet earned</Text>
              )}

              <View style={{ flexDirection: "row", gap: 12, width: "100%", marginTop: 8 }}>
                {selectedBadge.earnedAt && (
                  <TouchableOpacity
                    style={[styles.badgeModalShareBtn, { backgroundColor: selectedBadge.color }]}
                    onPress={() => handleShareBadge(selectedBadge)}
                  >
                    <Ionicons name="share-social" size={18} color="#fff" />
                    <Text style={styles.badgeModalShareText}>Share Badge</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  style={[styles.badgeModalClose, { backgroundColor: colors.card, flex: selectedBadge.earnedAt ? 1 : 2 }]}
                  onPress={() => setSelectedBadge(null)}
                >
                  <Text style={[styles.badgeModalCloseText, { color: colors.foreground }]}>Close</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingHorizontal: 16, gap: 20 },
  pageHeader: { gap: 2 },
  pageTitle: { fontSize: 28, fontFamily: "Inter_800ExtraBold" },
  pageSub: { fontSize: 14, fontFamily: "Inter_400Regular" },
  streakHero: { borderRadius: 24, padding: 24, alignItems: "center", gap: 20 },
  flameContainer: { alignItems: "center", gap: 4 },
  streakCount: { fontSize: 64, fontFamily: "Inter_800ExtraBold", lineHeight: 72 },
  streakDayLabel: { color: "rgba(255,255,255,0.7)", fontSize: 14, fontFamily: "Inter_500Medium" },
  streakStats: { flexDirection: "row", alignItems: "center", gap: 0 },
  streakStat: { flex: 1, alignItems: "center", gap: 2 },
  streakStatVal: { color: "#fff", fontSize: 24, fontFamily: "Inter_800ExtraBold" },
  streakStatLabel: { color: "rgba(255,255,255,0.7)", fontSize: 12, fontFamily: "Inter_400Regular" },
  streakStatDiv: { width: 1, height: 40, backgroundColor: "rgba(255,255,255,0.2)" },
  sectionTitle: { fontSize: 18, fontFamily: "Inter_700Bold" },
  challengeCard: { borderRadius: 16, padding: 16, borderWidth: 1, gap: 12 },
  challengeHeader: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  challengeIcon: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  challengeTitle: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  challengeDesc: { fontSize: 13, fontFamily: "Inter_400Regular", lineHeight: 18, marginTop: 2 },
  challengeComplete: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  progressRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  progressTrack: { flex: 1, height: 8, borderRadius: 4, overflow: "hidden" },
  progressFill: { height: "100%", borderRadius: 4 },
  progressCount: { fontSize: 13, fontFamily: "Inter_700Bold" },
  challengeRemaining: { fontSize: 12, fontFamily: "Inter_400Regular" },
  badgeGrid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  badgeCard: { width: 90, alignItems: "center", gap: 6, position: "relative" },
  badgeIcon: { width: 60, height: 60, borderRadius: 30, alignItems: "center", justifyContent: "center" },
  badgeTitle: { fontSize: 11, fontFamily: "Inter_500Medium", textAlign: "center", color: "#888" },
  earnedDot: { position: "absolute", top: 0, right: 0, width: 14, height: 14, borderRadius: 7, backgroundColor: "#10B981" },
  motivationCard: { flexDirection: "row", alignItems: "flex-start", gap: 12, padding: 16, borderRadius: 16, borderWidth: 1 },
  motivationText: { flex: 1, fontSize: 14, fontFamily: "Inter_400Regular", lineHeight: 21 },
  badgeModalOverlay: { flex: 1, justifyContent: "center", alignItems: "center", padding: 32 },
  badgeModalCard: { borderRadius: 28, padding: 32, alignItems: "center", gap: 16, width: "100%" },
  badgeModalIcon: { width: 100, height: 100, borderRadius: 50, alignItems: "center", justifyContent: "center" },
  badgeModalTitle: { fontSize: 22, fontFamily: "Inter_700Bold" },
  badgeModalDesc: { fontSize: 15, fontFamily: "Inter_400Regular", textAlign: "center", lineHeight: 22 },
  badgeModalDate: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  badgeModalClose: { paddingHorizontal: 20, paddingVertical: 12, borderRadius: 14, marginTop: 8, alignItems: "center", justifyContent: "center" },
  badgeModalCloseText: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  shareStreakBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(255,255,255,0.2)",
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 20,
    marginTop: 4,
  },
  shareStreakText: {
    color: "#fff",
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  badgeModalShareBtn: {
    flex: 2,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 12,
    borderRadius: 14,
    marginTop: 8,
  },
  badgeModalShareText: {
    color: "#fff",
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
});
