import AsyncStorage from "@react-native-async-storage/async-storage";
import { localDateKey } from "./clinical";

/**
 * ONE hydration key system: `hydration_YYYY-MM-DD` (local date) -> glasses
 * count for that day. This is the key Home already reads/writes, so Home
 * needs no change (Ghana is UTC+0, so its UTC date key matches the local
 * date key; outside UTC±0 Home should switch to localDateKey()).
 *
 * The old log screen wrote a separate `hydrationEntries` array that no
 * reader ever read. Those entries are migrated once (summed into the
 * per-day keys — they were never counted there, so nothing double-counts)
 * and the legacy key is removed.
 */
export const hydrationKeyForDate = (d: Date = new Date()) => `hydration_${localDateKey(d)}`;
const LEGACY_ENTRIES_KEY = "hydrationEntries";
const MIGRATED_KEY = "hydrationEntriesMigratedV1";

interface LegacyEntry { timestamp: number; glasses?: number; ml?: number }

export async function migrateLegacyHydrationEntries(): Promise<void> {
  try {
    if (await AsyncStorage.getItem(MIGRATED_KEY)) return;
    const raw = await AsyncStorage.getItem(LEGACY_ENTRIES_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      const entries: LegacyEntry[] = Array.isArray(parsed) ? parsed : [];
      const byDay = new Map<string, number>();
      for (const e of entries) {
        if (!e || !Number.isFinite(e.timestamp)) continue;
        const glasses = Number.isFinite(e.glasses)
          ? Number(e.glasses)
          : Math.round((Number(e.ml) || 0) / 250);
        if (glasses <= 0) continue;
        const key = hydrationKeyForDate(new Date(e.timestamp));
        byDay.set(key, (byDay.get(key) ?? 0) + glasses);
      }
      for (const [key, glasses] of byDay) {
        const existing = parseInt((await AsyncStorage.getItem(key)) ?? "0", 10) || 0;
        await AsyncStorage.setItem(key, String(existing + glasses));
      }
      await AsyncStorage.removeItem(LEGACY_ENTRIES_KEY);
    }
    await AsyncStorage.setItem(MIGRATED_KEY, "1");
  } catch {
    // Migration is best-effort; readers still work with per-day keys.
  }
}

export async function getHydrationGlasses(date: Date = new Date()): Promise<number> {
  await migrateLegacyHydrationEntries();
  const v = await AsyncStorage.getItem(hydrationKeyForDate(date)).catch(() => null);
  return v ? parseInt(v, 10) || 0 : 0;
}

/** Add glasses to today; returns the new today total. Throws on write failure. */
export async function addHydrationGlasses(glasses: number): Promise<number> {
  await migrateLegacyHydrationEntries();
  const key = hydrationKeyForDate();
  const current = parseInt((await AsyncStorage.getItem(key)) ?? "0", 10) || 0;
  const next = current + glasses;
  await AsyncStorage.setItem(key, String(next));
  return next;
}

export interface HydrationDay { dateKey: string; timestamp: number; glasses: number }

/** Last `days` local days (oldest first), or every recorded day when days=null. */
export async function getHydrationHistory(days: number | null): Promise<HydrationDay[]> {
  await migrateLegacyHydrationEntries();
  if (days === null) {
    const allKeys = await AsyncStorage.getAllKeys().catch(() => [] as string[]);
    const keys = allKeys.filter((k) => /^hydration_\d{4}-\d{2}-\d{2}$/.test(k)).sort();
    const pairs = await AsyncStorage.multiGet(keys).catch(() => []);
    return pairs.map(([key, v]) => {
      const dateKey = key.slice("hydration_".length);
      const [y, m, d] = dateKey.split("-").map(Number);
      return { dateKey, timestamp: new Date(y, m - 1, d).getTime(), glasses: v ? parseInt(v, 10) || 0 : 0 };
    });
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const dates = Array.from({ length: days }, (_, i) => new Date(today.getTime() - (days - 1 - i) * 86400000));
  const pairs = await AsyncStorage.multiGet(dates.map((d) => hydrationKeyForDate(d))).catch(() => []);
  return dates.map((d, i) => ({
    dateKey: localDateKey(d),
    timestamp: d.getTime(),
    glasses: pairs[i]?.[1] ? parseInt(pairs[i][1] as string, 10) || 0 : 0,
  }));
}
