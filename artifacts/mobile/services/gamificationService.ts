/**
 * Feature 7 — Gamification Service
 * Tracks logging streaks, badges, and AI-generated weekly challenges.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";

export interface StreakData {
  currentStreak: number;
  longestStreak: number;
  lastLogDate: string; // YYYY-MM-DD
  totalLogDays: number;
}

export interface Badge {
  id: string;
  title: string;
  description: string;
  icon: string; // Ionicons name
  color: string;
  earnedAt?: number; // timestamp, undefined = not yet earned
  category: "streak" | "adherence" | "milestone" | "social" | "insight";
}

export interface WeeklyChallenge {
  id: string;
  title: string;
  description: string;
  icon: string;
  metric: "glucose_logs" | "bp_logs" | "medication" | "hydration" | "journaling";
  targetCount: number;
  currentCount: number;
  weekStart: string; // YYYY-MM-DD
  completed: boolean;
  reward: string; // badge id to unlock
}

export const ALL_BADGES: Badge[] = [
  { id: "first_log", title: "First Step", description: "Logged your first health reading", icon: "footsteps", color: "#10B981", category: "milestone" },
  { id: "streak_3", title: "3-Day Streak", description: "Logged 3 days in a row", icon: "flame", color: "#F59E0B", category: "streak" },
  { id: "streak_7", title: "Week Warrior", description: "7 consecutive days of logging", icon: "trophy", color: "#F59E0B", category: "streak" },
  { id: "streak_30", title: "Iron Discipline", description: "30-day logging streak", icon: "medal", color: "#EF4444", category: "streak" },
  { id: "streak_100", title: "Legend", description: "100-day logging streak", icon: "star", color: "#7C3AED", category: "streak" },
  { id: "adherence_week", title: "Med Champion", description: "100% medication adherence for 7 days", icon: "medkit", color: "#6366F1", category: "adherence" },
  { id: "adherence_month", title: "Adherence Master", description: "90%+ adherence for 30 days", icon: "ribbon", color: "#8B5CF6", category: "adherence" },
  { id: "caregiver", title: "Connected", description: "Added a caregiver to your care circle", icon: "people", color: "#0EA5E9", category: "social" },
  { id: "first_scan", title: "Tech Pioneer", description: "Used CGM Camera Scanner for the first time", icon: "camera", color: "#14B8A6", category: "milestone" },
  { id: "first_twin", title: "Future Thinker", description: "Ran your first Digital Twin simulation", icon: "analytics", color: "#F97316", category: "insight" },
  { id: "journal_week", title: "Reflective", description: "Journaled 5 days this week", icon: "journal", color: "#EC4899", category: "milestone" },
  { id: "readings_50", title: "Data Driven", description: "Logged 50 total health readings", icon: "pulse", color: "#10B981", category: "milestone" },
  { id: "readings_200", title: "Committed", description: "Logged 200 total readings", icon: "stats-chart", color: "#6366F1", category: "milestone" },
  { id: "challenge_1", title: "Challenge Accepted", description: "Completed your first weekly challenge", icon: "checkmark-circle", color: "#F59E0B", category: "milestone" },
];

export async function loadStreakData(): Promise<StreakData> {
  try {
    const raw = await AsyncStorage.getItem("streakData");
    if (raw) return JSON.parse(raw);
  } catch {}
  return { currentStreak: 0, longestStreak: 0, lastLogDate: "", totalLogDays: 0 };
}

export async function updateStreak(loggedToday: boolean = true): Promise<StreakData> {
  const data = await loadStreakData();
  const today = new Date().toISOString().split("T")[0];

  if (data.lastLogDate === today) {
    // Already updated today
    return data;
  }

  const yesterday = new Date(Date.now() - 86400000).toISOString().split("T")[0];
  const isConsecutive = data.lastLogDate === yesterday;

  const updated: StreakData = {
    currentStreak: loggedToday ? (isConsecutive ? data.currentStreak + 1 : 1) : 0,
    longestStreak: Math.max(data.longestStreak, isConsecutive ? data.currentStreak + 1 : 1),
    lastLogDate: loggedToday ? today : data.lastLogDate,
    totalLogDays: data.totalLogDays + (loggedToday ? 1 : 0),
  };

  await AsyncStorage.setItem("streakData", JSON.stringify(updated));
  return updated;
}

export async function loadBadges(): Promise<Badge[]> {
  try {
    const raw = await AsyncStorage.getItem("earnedBadges");
    const earned: Record<string, number> = raw ? JSON.parse(raw) : {};
    return ALL_BADGES.map((b) => ({ ...b, earnedAt: earned[b.id] }));
  } catch {
    return ALL_BADGES;
  }
}

export async function awardBadge(badgeId: string): Promise<{ wasNew: boolean }> {
  try {
    const raw = await AsyncStorage.getItem("earnedBadges");
    const earned: Record<string, number> = raw ? JSON.parse(raw) : {};
    if (earned[badgeId]) return { wasNew: false };
    earned[badgeId] = Date.now();
    await AsyncStorage.setItem("earnedBadges", JSON.stringify(earned));
    return { wasNew: true };
  } catch {
    return { wasNew: false };
  }
}

export async function checkAndAwardBadges(
  streak: StreakData,
  totalReadings: number,
  hasCaregiver: boolean,
  hasUsedScanner: boolean,
  hasUsedTwin: boolean
): Promise<Badge[]> {
  const newBadges: Badge[] = [];

  const checks: Array<{ id: string; condition: boolean }> = [
    { id: "first_log", condition: totalReadings >= 1 },
    { id: "streak_3", condition: streak.currentStreak >= 3 },
    { id: "streak_7", condition: streak.currentStreak >= 7 },
    { id: "streak_30", condition: streak.currentStreak >= 30 },
    { id: "streak_100", condition: streak.currentStreak >= 100 },
    { id: "caregiver", condition: hasCaregiver },
    { id: "first_scan", condition: hasUsedScanner },
    { id: "first_twin", condition: hasUsedTwin },
    { id: "readings_50", condition: totalReadings >= 50 },
    { id: "readings_200", condition: totalReadings >= 200 },
  ];

  for (const check of checks) {
    if (check.condition) {
      const result = await awardBadge(check.id);
      if (result.wasNew) {
        const badge = ALL_BADGES.find((b) => b.id === check.id);
        if (badge) newBadges.push({ ...badge, earnedAt: Date.now() });
      }
    }
  }

  return newBadges;
}

export async function loadOrCreateWeeklyChallenge(
  condition: string,
  apiKey: string
): Promise<WeeklyChallenge> {
  try {
    const raw = await AsyncStorage.getItem("weeklyChallenge");
    if (raw) {
      const stored: WeeklyChallenge = JSON.parse(raw);
      const weekStart = getWeekStart();
      if (stored.weekStart === weekStart) return stored;
    }
  } catch {}

  // Generate a new challenge for this week
  const weekStart = getWeekStart();
  const challenges: WeeklyChallenge[] = [
    {
      id: "glucose_daily",
      title: "Glucose Logging Streak",
      description: "Log your glucose at least once every day this week",
      icon: "water",
      metric: "glucose_logs",
      targetCount: 7,
      currentCount: 0,
      weekStart,
      completed: false,
      reward: "challenge_1",
    },
    {
      id: "medication_perfect",
      title: "Perfect Adherence Week",
      description: "Take all your medications on time, every day this week",
      icon: "medkit",
      metric: "medication",
      targetCount: 7,
      currentCount: 0,
      weekStart,
      completed: false,
      reward: "adherence_week",
    },
    {
      id: "journal_5",
      title: "Reflection Week",
      description: "Write in your voice journal 5 times this week",
      icon: "mic",
      metric: "journaling",
      targetCount: 5,
      currentCount: 0,
      weekStart,
      completed: false,
      reward: "journal_week",
    },
  ];

  const challenge = challenges[Math.floor(Date.now() / 1000) % challenges.length];
  await AsyncStorage.setItem("weeklyChallenge", JSON.stringify(challenge));
  return challenge;
}

export async function incrementChallengeProgress(metric: WeeklyChallenge["metric"]): Promise<WeeklyChallenge | null> {
  try {
    const raw = await AsyncStorage.getItem("weeklyChallenge");
    if (!raw) return null;
    const challenge: WeeklyChallenge = JSON.parse(raw);
    if (challenge.metric !== metric || challenge.completed) return challenge;

    const updated = {
      ...challenge,
      currentCount: Math.min(challenge.currentCount + 1, challenge.targetCount),
      completed: challenge.currentCount + 1 >= challenge.targetCount,
    };
    await AsyncStorage.setItem("weeklyChallenge", JSON.stringify(updated));
    return updated;
  } catch {
    return null;
  }
}

function getWeekStart(): string {
  const now = new Date();
  const day = now.getDay();
  const diff = now.getDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(now.setDate(diff));
  return monday.toISOString().split("T")[0];
}
