/**
 * Local-mode JSON backup: pure (de)serialisation + validation, no RN imports.
 * A local-only user's data lives on one phone; this file is their only way
 * to survive a phone change without an account. Import MERGES by id — it
 * never wipes what is already on the device.
 */
export const BACKUP_VERSION = 2;

export interface HeedkeaBackup {
  app: "heedkea";
  version: number;
  exportedAt: number;
  condition: string | null;
  profile: Record<string, unknown> | null;
  glucoseReadings: Array<Record<string, unknown>>;
  bpReadings: Array<Record<string, unknown>>;
  symptomEntries: Array<Record<string, unknown>>;
  healthEvents: Array<Record<string, unknown>>;
  medications: Array<Record<string, unknown>>;
  alerts: Array<Record<string, unknown>>;
  /** hydration_YYYY-MM-DD -> glasses */
  hydration: Record<string, number>;
  labResults: Array<Record<string, unknown>>;
  journalEntries: Array<Record<string, unknown>>;
  emergencyCountry: string | null;
}

const arr = (v: unknown): Array<Record<string, unknown>> =>
  Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === "object") : [];

export function buildBackup(
  input: Omit<HeedkeaBackup, "app" | "version" | "exportedAt" | "labResults" | "journalEntries" | "emergencyCountry"> &
    Partial<Pick<HeedkeaBackup, "labResults" | "journalEntries" | "emergencyCountry">>,
  now = Date.now(),
): HeedkeaBackup {
  return {
    app: "heedkea", version: BACKUP_VERSION, exportedAt: now,
    labResults: [], journalEntries: [], emergencyCountry: null, ...input,
  };
}

export function parseBackup(json: string): HeedkeaBackup {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new Error("That file is not a HEEDKEA backup (it is not valid JSON).");
  }
  const b = raw as Partial<HeedkeaBackup> | null;
  if (!b || typeof b !== "object" || b.app !== "heedkea" || typeof b.version !== "number") {
    throw new Error("That file is not a HEEDKEA backup.");
  }
  if (b.version > BACKUP_VERSION) {
    throw new Error("That backup was made by a newer version of HEEDKEA. Update the app, then import again.");
  }
  const hydration: Record<string, number> = {};
  if (b.hydration && typeof b.hydration === "object") {
    for (const [k, v] of Object.entries(b.hydration)) {
      if (/^hydration_\d{4}-\d{2}-\d{2}$/.test(k) && typeof v === "number" && Number.isFinite(v)) {
        hydration[k] = v;
      }
    }
  }
  return {
    app: "heedkea",
    version: b.version,
    exportedAt: typeof b.exportedAt === "number" ? b.exportedAt : 0,
    condition: typeof b.condition === "string" ? b.condition : null,
    profile: b.profile && typeof b.profile === "object" ? (b.profile as Record<string, unknown>) : null,
    glucoseReadings: arr(b.glucoseReadings),
    bpReadings: arr(b.bpReadings),
    symptomEntries: arr(b.symptomEntries),
    healthEvents: arr(b.healthEvents),
    medications: arr(b.medications),
    alerts: arr(b.alerts),
    hydration,
    labResults: arr(b.labResults),
    journalEntries: arr(b.journalEntries),
    emergencyCountry: typeof b.emergencyCountry === "string" ? b.emergencyCountry : null,
  };
}

/** Union by id; existing device records win on conflict (import never overwrites). */
export function mergeBackupList<T extends { id: string }>(existing: T[], incoming: T[]): { merged: T[]; added: number } {
  const seen = new Set(existing.map((x) => x.id));
  const fresh = incoming.filter((x) => x && typeof x.id === "string" && !seen.has(x.id));
  return { merged: [...existing, ...fresh], added: fresh.length };
}


export const BACKUP_LAST_EXPORT_KEY = "lastBackupExportAt";
export const BACKUP_STALE_DAYS = 30;

/** Pure staleness check for the local-only backup banner. */
export function backupStaleness(lastExportAt: number | null | undefined, now = Date.now()): {
  stale: boolean; daysSince: number | null; message: string;
} {
  if (!lastExportAt || !Number.isFinite(lastExportAt) || lastExportAt <= 0) {
    return { stale: true, daysSince: null, message: "No backup exported yet. Your data lives only on this phone — export a backup file in Settings and keep it somewhere safe." };
  }
  const daysSince = Math.max(0, Math.floor((now - lastExportAt) / 86400000));
  if (daysSince >= BACKUP_STALE_DAYS) {
    return { stale: true, daysSince, message: `Your last backup was ${daysSince} days ago. Export a fresh backup in Settings so new readings survive a phone change.` };
  }
  return { stale: false, daysSince, message: `Last backup exported ${daysSince === 0 ? "today" : `${daysSince} day${daysSince === 1 ? "" : "s"} ago`}.` };
}
