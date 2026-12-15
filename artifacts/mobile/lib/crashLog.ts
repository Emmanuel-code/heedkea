/**
 * Local-only crash log: pure helpers, no RN imports, no network.
 * Entries stay on the device until the user exports/shares them.
 */
export const CRASH_LOG_KEY = "heedkeaCrashLog";
export const CRASH_LOG_MAX = 20;

export interface CrashLogEntry { at: number; message: string; stack?: string; }

export function parseCrashLog(raw: string | null | undefined): CrashLogEntry[] {
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.filter((e): e is CrashLogEntry =>
      !!e && typeof e === "object" && typeof e.at === "number" && typeof e.message === "string")
      .slice(-CRASH_LOG_MAX);
  } catch { return []; }
}

export function appendCrashLog(existing: CrashLogEntry[], entry: CrashLogEntry): CrashLogEntry[] {
  const clean: CrashLogEntry = {
    at: entry.at,
    message: String(entry.message || "Unknown error").slice(0, 500),
    ...(entry.stack ? { stack: String(entry.stack).slice(0, 2000) } : {}),
  };
  return [...existing, clean].slice(-CRASH_LOG_MAX);
}

export function formatCrashLog(entries: CrashLogEntry[]): string {
  if (!entries.length) return "HEEDKEA crash log: no crashes recorded on this device.";
  return ["HEEDKEA crash log (stored only on this device)", "",
    ...entries.map((e) => `${new Date(e.at).toISOString()}  ${e.message}${e.stack ? `\n${e.stack}` : ""}`),
  ].join("\n");
}
