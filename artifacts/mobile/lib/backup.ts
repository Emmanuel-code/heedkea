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

const MAX_BACKUP_RECORDS = 20000;
const arr = (v: unknown): Array<Record<string, unknown>> =>
  Array.isArray(v)
    ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === "object").slice(0, MAX_BACKUP_RECORDS)
    : [];
/** Mergeable lists: only records with a string id can merge safely. */
const arrWithId = (v: unknown): Array<Record<string, unknown>> =>
  arr(v).filter((x) => typeof x.id === "string" && x.id.length > 0);

/**
 * A backup file is untrusted input (anyone can hand the user a file):
 * trust-bearing profile fields never import — a crafted backup must not
 * grant PRO, enable a PIN lock this phone has no PIN for, or carry a PIN.
 */
function sanitizeBackupProfile(profile: Record<string, unknown> | null): Record<string, unknown> | null {
  if (!profile) return null;
  const {
    pinEnabled: _pin, pin: _pinValue, subscriptionType: _sub,
    subscriptionExpiry: _exp, isPro: _pro, ...rest
  } = profile;
  return rest;
}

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
  if (!Number.isInteger(b.version) || b.version < 1) {
    throw new Error("That file is not a HEEDKEA backup.");
  }
  if (b.version > BACKUP_VERSION) {
    throw new Error("That backup was made by a newer version of HEEDKEA. Update the app, then import again.");
  }
  const hydration: Record<string, number> = {};
  if (b.hydration && typeof b.hydration === "object") {
    for (const [k, v] of Object.entries(b.hydration)) {
      if (/^hydration_\d{4}-\d{2}-\d{2}$/.test(k) && typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 50) {
        hydration[k] = v;
      }
    }
  }
  return {
    app: "heedkea",
    version: b.version,
    exportedAt: typeof b.exportedAt === "number" && Number.isFinite(b.exportedAt) && b.exportedAt > 0 ? b.exportedAt : 0,
    condition: typeof b.condition === "string" && b.condition.length <= 64 ? b.condition : null,
    profile: sanitizeBackupProfile(
      b.profile && typeof b.profile === "object" && !Array.isArray(b.profile)
        ? (b.profile as Record<string, unknown>) : null,
    ),
    glucoseReadings: arrWithId(b.glucoseReadings),
    bpReadings: arrWithId(b.bpReadings),
    symptomEntries: arrWithId(b.symptomEntries),
    healthEvents: arrWithId(b.healthEvents),
    medications: arrWithId(b.medications),
    alerts: arrWithId(b.alerts),
    hydration,
    labResults: arr(b.labResults),
    journalEntries: arr(b.journalEntries),
    emergencyCountry:
      typeof b.emergencyCountry === "string" && (/^[A-Z]{2}$/.test(b.emergencyCountry) || b.emergencyCountry === "OTHER")
        ? b.emergencyCountry : null,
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
