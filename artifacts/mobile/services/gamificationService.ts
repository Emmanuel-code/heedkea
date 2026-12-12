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
  { id: "caregiver", title: "Connected", description: "Added a caregiver to your care circle", icon: "people", color: "#0EA5E9", category: "social" },
  { id: "readings_50", title: "Data Driven", description: "Logged 50 total health readings", icon: "pulse", color: "#10B981", category: "milestone" },
  { id: "readings_200", title: "Committed", description: "Logged 200 total readings", icon: "stats-chart", color: "#6366F1", category: "milestone" },
  { id: "challenge_1", title: "Full Week Logger", description: "Logged on 7 days in one week (Mon-Sun)", icon: "checkmark-circle", color: "#F59E0B", category: "milestone" },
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
  const today = localDayKey(Date.now());

  if (data.lastLogDate === today) {
    // Already updated today
    return data;
  }

  const yesterday = dayKeyOffset(1);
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

  const challenge = challenges[0]; // deterministic; progress is computed in syncGamificationFromReadings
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
  const monday = new Date(now.getFullYear(), now.getMonth(), diff);
  return localDayKey(monday.getTime());
}

// ---------------------------------------------------------------------------
// Computation from real readings (audit 2026-12-11: gamification was dead —
// mutators had zero callers and the streak stayed 0 forever). The streaks
// screen calls syncGamificationFromReadings() with the timestamps already
// in AppContext, so no log-screen wiring is required for correct numbers.
// Dates are LOCAL calendar days (the old code used UTC via toISOString,
// which breaks streaks for evening/morning logs in Ghana, UTC+0 aside,
// and anywhere else the app is used).
// ---------------------------------------------------------------------------

export function localDayKey(ts: number): string {
  const d = new Date(ts);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

function dayKeyOffset(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return localDayKey(d.getTime());
}

export function computeStreakFromTimestamps(timestamps: number[]): StreakData {
  const days = new Set(timestamps.filter((t) => Number.isFinite(t) && t > 0).map(localDayKey));
  if (days.size === 0) return { currentStreak: 0, longestStreak: 0, lastLogDate: "", totalLogDays: 0 };

  // Current streak: consecutive days ending today, or ending yesterday
  // (today not logged yet does not break the streak until tomorrow).
  let currentStreak = 0;
  const startOffset = days.has(dayKeyOffset(0)) ? 0 : days.has(dayKeyOffset(1)) ? 1 : -1;
  if (startOffset >= 0) {
    for (let i = startOffset; days.has(dayKeyOffset(i)); i++) currentStreak++;
  }

  // Longest run anywhere in history.
  const sorted = [...days].sort();
  let longestStreak = 1;
  let run = 1;
  for (let i = 1; i < sorted.length; i++) {
    const prev = new Date(sorted[i - 1] + "T12:00:00").getTime();
    const cur = new Date(sorted[i] + "T12:00:00").getTime();
    run = Math.round((cur - prev) / 86400000) === 1 ? run + 1 : 1;
    longestStreak = Math.max(longestStreak, run);
  }

  return {
    currentStreak,
    longestStreak,
    lastLogDate: sorted[sorted.length - 1],
    totalLogDays: days.size,
  };
}

/** Distinct local days logged in the current Mon-Sun week. */
export function countLogDaysThisWeek(timestamps: number[]): number {
  const monday = new Date(getWeekStart() + "T00:00:00").getTime();
  const sundayEnd = monday + 7 * 86400000;
  const days = new Set(
    timestamps.filter((t) => t >= monday && t < sundayEnd).map(localDayKey)
  );
  return days.size;
}

export interface GamificationSyncInput {
  glucoseTimestamps: number[];
  bpTimestamps: number[];
  hasCaregiver: boolean;
  /** Which metric the weekly challenge tracks; defaults to glucose. */
  challengeMetric?: "glucose_logs" | "bp_logs";
}

export interface GamificationState {
  streak: StreakData;
  badges: Badge[];
  challenge: WeeklyChallenge;
  totalReadings: number;
}

/**
 * Recompute streak, badges and weekly-challenge progress from the user's
 * actual readings and persist them. Badge earnedAt is stamped only the
 * first time a badge qualifies; already-earned badges keep their date.
 */
export async function syncGamificationFromReadings(
  input: GamificationSyncInput
): Promise<GamificationState> {
  const all = [...input.glucoseTimestamps, ...input.bpTimestamps];
  const streak = computeStreakFromTimestamps(all);
  const totalReadings = all.length;
  const metric = input.challengeMetric ?? "glucose_logs";
  const metricTimestamps = metric === "bp_logs" ? input.bpTimestamps : input.glucoseTimestamps;
  const weekDays = countLogDaysThisWeek(metricTimestamps);

  const challenge: WeeklyChallenge = {
    id: metric === "bp_logs" ? "bp_daily" : "glucose_daily",
    title: metric === "bp_logs" ? "Blood Pressure Logging Week" : "Glucose Logging Week",
    description:
      metric === "bp_logs"
        ? "Log your blood pressure on 7 days this week (Mon-Sun)"
        : "Log your glucose on 7 days this week (Mon-Sun)",
    icon: metric === "bp_logs" ? "heart" : "water",
    metric,
    targetCount: 7,
    currentCount: Math.min(weekDays, 7),
    weekStart: getWeekStart(),
    completed: weekDays >= 7,
    reward: "challenge_1",
  };

  const qualifies: Record<string, boolean> = {
    first_log: totalReadings >= 1,
    streak_3: streak.longestStreak >= 3,
    streak_7: streak.longestStreak >= 7,
    streak_30: streak.longestStreak >= 30,
    streak_100: streak.longestStreak >= 100,
    caregiver: input.hasCaregiver,
    readings_50: totalReadings >= 50,
    readings_200: totalReadings >= 200,
    challenge_1: challenge.completed,
  };

  let earned: Record<string, number> = {};
  try {
    const raw = await AsyncStorage.getItem("earnedBadges");
    if (raw) earned = JSON.parse(raw);
  } catch {}
  let changed = false;
  for (const badge of ALL_BADGES) {
    if (qualifies[badge.id] && !earned[badge.id]) {
      earned[badge.id] = Date.now();
      changed = true;
    }
  }

  try {
    await AsyncStorage.setItem("streakData", JSON.stringify(streak));
    await AsyncStorage.setItem("weeklyChallenge", JSON.stringify(challenge));
    if (changed) await AsyncStorage.setItem("earnedBadges", JSON.stringify(earned));
  } catch {}

  return {
    streak,
    badges: ALL_BADGES.map((b) => ({ ...b, earnedAt: earned[b.id] })),
    challenge,
    totalReadings,
  };
}
