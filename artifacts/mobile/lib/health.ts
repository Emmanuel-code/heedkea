import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";

/**
 * Health-data bridge.
 *
 * iOS: Apple HealthKit via react-native-health, loaded lazily and only on
 * iOS. The native module must never be imported at module scope: it does not
 * exist on Android and dereferencing it at load time can crash startup.
 *
 * Android: health sync is NOT available. Google Fit was shut down by Google
 * in 2025 and there is no Health Connect integration yet, so every method
 * honestly reports unavailable instead of pretending to sync.
 */

export interface HealthData {
  value: number;
  timestamp: number;
  type: "glucose" | "bp";
  secondary?: number;
  /** Stable id of the source sample, used to dedupe re-imports. */
  sourceId: string;
}

type AppleHealthKitModule = any;

let cachedHealthKit: AppleHealthKitModule | null | undefined;

function loadHealthKit(): AppleHealthKitModule | null {
  if (Platform.OS !== "ios") return null;
  if (cachedHealthKit !== undefined) return cachedHealthKit;
  try {
    // Dynamic require keeps the iOS-only native module out of the Android
    // bundle path entirely.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("react-native-health");
    cachedHealthKit = mod?.default ?? mod ?? null;
  } catch {
    cachedHealthKit = null;
  }
  return cachedHealthKit;
}

const IMPORTED_KEY = "healthkitImportedSampleIds";
const MAX_REMEMBERED_IDS = 2000;

async function loadImportedIds(): Promise<Set<string>> {
  try {
    const raw = await AsyncStorage.getItem(IMPORTED_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return new Set(Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

async function rememberImportedIds(ids: Set<string>): Promise<void> {
  try {
    const list = [...ids].slice(-MAX_REMEMBERED_IDS);
    await AsyncStorage.setItem(IMPORTED_KEY, JSON.stringify(list));
  } catch {
    // If persisting fails, the next fetch may re-offer samples; the caller
    // also dedupes by timestamp, so this is not fatal.
  }
}

function sampleId(type: string, timestamp: number, value: number, secondary?: number, nativeId?: string): string {
  if (nativeId) return `${type}:${nativeId}`;
  return `${type}:${timestamp}:${value}:${secondary ?? ""}`;
}

export class HealthBridge {
  /** True only where health sync can actually work (iOS with HealthKit). */
  static async isAvailable(): Promise<boolean> {
    const hk = loadHealthKit();
    if (!hk) return false;
    return new Promise((resolve) => {
      try {
        hk.isAvailable((err: unknown, available: boolean) => resolve(!!available && !err));
      } catch {
        resolve(false);
      }
    });
  }

  static async authorize(): Promise<boolean> {
    const hk = loadHealthKit();
    if (!hk) return false; // Android/web: no health sync available.
    const permissions = {
      permissions: {
        read: [
          hk.Constants.Permissions.BloodGlucose,
          hk.Constants.Permissions.BloodPressureSystolic,
          hk.Constants.Permissions.BloodPressureDiastolic,
        ],
        write: [],
      },
    };
    return new Promise((resolve) => {
      try {
        hk.initHealthKit(permissions, (err: unknown) => resolve(!err));
      } catch {
        resolve(false);
      }
    });
  }

  /**
   * Fetch recent samples that have NOT been imported before.
   *
   * Imported sample ids are persisted (by the caller, after import), so
   * re-running sync never re-adds the same samples. Samples carry their
   * real timestamps; imported readings never fire caregiver alerts.
   */
  static async fetchRecentData(days: number = 7): Promise<HealthData[]> {
    const hk = loadHealthKit();
    if (!hk) return []; // Android/web: honestly unavailable, nothing to import.

    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);
    const options = { startDate: startDate.toISOString() };

    const glucose = await new Promise<HealthData[]>((resolve) => {
      try {
        hk.getBloodGlucoseSamples(options, (err: unknown, samples: any[]) => {
          if (err || !samples) return resolve([]);
          resolve(
            samples
              .filter((s) => Number.isFinite(s?.value))
              .map((s) => {
                const timestamp = new Date(s.startDate).getTime();
                return {
                  value: s.value,
                  timestamp,
                  type: "glucose" as const,
                  sourceId: sampleId("glucose", timestamp, s.value, undefined, s.id),
                };
              })
              .filter((s) => Number.isFinite(s.timestamp))
          );
        });
      } catch {
        resolve([]);
      }
    });

    const bp = await new Promise<HealthData[]>((resolve) => {
      try {
        hk.getBloodPressureSamples(options, (err: unknown, samples: any[]) => {
          if (err || !samples) return resolve([]);
          resolve(
            samples
              .filter(
                (s) =>
                  Number.isFinite(s?.bloodPressureSystolicValue) &&
                  Number.isFinite(s?.bloodPressureDiastolicValue)
              )
              .map((s) => {
                const timestamp = new Date(s.startDate).getTime();
                return {
                  value: s.bloodPressureSystolicValue,
                  secondary: s.bloodPressureDiastolicValue,
                  timestamp,
                  type: "bp" as const,
                  sourceId: sampleId(
                    "bp",
                    timestamp,
                    s.bloodPressureSystolicValue,
                    s.bloodPressureDiastolicValue,
                    s.id
                  ),
                };
              })
              .filter((s) => Number.isFinite(s.timestamp))
          );
        });
      } catch {
        resolve([]);
      }
    });

    const imported = await loadImportedIds();
    // NOTE: ids are NOT marked here. The caller marks only samples it
    // actually imported (markImported) — marking on fetch lost every
    // sample the caller's stale-state loop dropped, permanently.
    return [...glucose, ...bp]
      .filter((s) => !imported.has(s.sourceId))
      .sort((a, b) => b.timestamp - a.timestamp);
  }

  /** Persist ids of samples the caller actually imported (or already had). */
  static async markImported(sourceIds: string[]): Promise<void> {
    if (!sourceIds.length) return;
    const imported = await loadImportedIds();
    sourceIds.forEach((id) => imported.add(id));
    await rememberImportedIds(imported);
  }
}
