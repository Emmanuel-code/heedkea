/**
 * Pure clinical helpers — single source of truth for thresholds, plausibility,
 * risk scores, A1C estimation, adherence, and PIN hashing.
 * No React Native imports: unit-testable in plain Node.
 * Canonical glucose storage unit is mg/dL everywhere in the app.
 */

export type AlertLevel = "low" | "medium" | "critical" | "normal";
export type MealContext = "before_meal" | "after_meal" | "fasting" | "bedtime";

/* ---------------- Glucose critical definition (ONE definition) ---------------- */
/** Critical low: below 70 mg/dL (hypoglycemia alert value, rule-of-15 territory). */
export const GLUCOSE_CRITICAL_LOW_MGDL = 70;
/** Critical high: above 250 mg/dL. */
export const GLUCOSE_CRITICAL_HIGH_MGDL = 250;

export function isCriticalGlucose(valueMgDl: number): boolean {
  return (
    Number.isFinite(valueMgDl) &&
    (valueMgDl < GLUCOSE_CRITICAL_LOW_MGDL || valueMgDl > GLUCOSE_CRITICAL_HIGH_MGDL)
  );
}

/* ---------------- Plausibility validation ---------------- */
/**
 * Loggable ranges. Genuine extremes (meter HI >600 / LO <20 mg/dL, systolic
 * <50) ARE real readings and must be logged + alerted, not silently
 * rejected — screens confirm "meter says HI/LO?" first (isExtreme* below).
 * 0 is never a reading; absurd values (9999, 999/999) still reject as typos.
 */
export const PLAUSIBLE = {
  glucoseMgDl: { min: 10, max: 1000 },
  systolic: { min: 30, max: 350 },
  diastolic: { min: 15, max: 250 },
  pulse: { min: 20, max: 260 },
  insulinUnits: { min: 0.1, max: 100 },
  a1cPercent: { min: 3, max: 20 },
  carbsGrams: { min: 0, max: 500 },
} as const;

const inRange = (v: number, r: { min: number; max: number }) =>
  Number.isFinite(v) && v >= r.min && v <= r.max;

export const isPlausibleGlucoseMgDl = (v: number) => inRange(v, PLAUSIBLE.glucoseMgDl);
export const isPlausibleInsulinDose = (v: number) => inRange(v, PLAUSIBLE.insulinUnits);
export const isPlausibleA1C = (v: number) => inRange(v, PLAUSIBLE.a1cPercent);
export const isPlausibleCarbs = (v: number) => inRange(v, PLAUSIBLE.carbsGrams);

/** Outside the ordinary meter range: confirm with the user, then log + alert. */
export const isExtremeGlucoseMgDl = (v: number) =>
  isPlausibleGlucoseMgDl(v) && (v > 600 || v < 20);
export const isExtremeBP = (systolic: number, diastolic: number) =>
  isPlausibleBP(systolic, diastolic) &&
  (systolic < 50 || systolic > 300 || diastolic < 30 || diastolic > 200);

export function isPlausibleBP(systolic: number, diastolic: number, pulse?: number): boolean {
  if (!inRange(systolic, PLAUSIBLE.systolic) || !inRange(diastolic, PLAUSIBLE.diastolic)) return false;
  if (systolic <= diastolic) return false;
  if (pulse !== undefined && pulse !== null && !inRange(pulse, PLAUSIBLE.pulse)) return false;
  return true;
}

/* ---------------- Threshold sanitising (editor bounds) ---------------- */
export interface GlucoseThresholds { lowThreshold: number; highThreshold: number }

export function sanitizeThresholds(low: unknown, high: unknown): GlucoseThresholds {
  let lo = typeof low === "number" && Number.isFinite(low) ? low : 70;
  let hi = typeof high === "number" && Number.isFinite(high) ? high : 180;
  lo = Math.min(120, Math.max(40, Math.round(lo)));
  hi = Math.min(400, Math.max(120, Math.round(hi)));
  if (hi - lo < 20) hi = Math.min(400, lo + 20);
  if (hi - lo < 20) lo = hi - 20;
  return { lowThreshold: lo, highThreshold: hi };
}

export function sanitizeBPTargets(sys: unknown, dia: unknown): { bpSystolicTarget: number; bpDiastolicTarget: number } {
  let s = typeof sys === "number" && Number.isFinite(sys) ? Math.round(sys) : 130;
  let d = typeof dia === "number" && Number.isFinite(dia) ? Math.round(dia) : 80;
  s = Math.min(180, Math.max(90, s));
  d = Math.min(120, Math.max(50, d));
  if (s <= d) s = d + 10;
  return { bpSystolicTarget: s, bpDiastolicTarget: d };
}

/* ---------------- Glucose classification (meal-context aware) ---------------- */
/**
 * Context-adjusted target band (mg/dL). Critical bounds are absolute and
 * never widened by context or user thresholds.
 */
export function glucoseTargetBand(
  thresholds: GlucoseThresholds,
  mealContext?: MealContext
): { low: number; high: number } {
  const { lowThreshold, highThreshold } = sanitizeThresholds(thresholds.lowThreshold, thresholds.highThreshold);
  switch (mealContext) {
    case "fasting":
    case "before_meal":
      return { low: Math.max(lowThreshold, 70), high: Math.min(highThreshold, 130) };
    case "after_meal":
      return { low: lowThreshold, high: Math.max(highThreshold, 180) };
    case "bedtime":
      return { low: Math.max(lowThreshold, 90), high: Math.min(Math.max(highThreshold, 150), 180) };
    default:
      return { low: lowThreshold, high: highThreshold };
  }
}

export function glucoseAlertLevel(
  valueMgDl: number,
  thresholds: GlucoseThresholds = { lowThreshold: 70, highThreshold: 180 },
  mealContext?: MealContext
): AlertLevel {
  if (!Number.isFinite(valueMgDl) || valueMgDl <= 0) return "normal"; // invalid data never alerts; extremes DO
  if (isCriticalGlucose(valueMgDl)) return "critical";
  const band = glucoseTargetBand(thresholds, mealContext);
  if (valueMgDl < band.low) return "low";
  if (valueMgDl > band.high + 40) return "medium";
  if (valueMgDl > band.high) return "low";
  return "normal";
}

/* ---------------- BP classification (both extremes, any condition) ---------------- */
export function bpAlertLevel(
  systolic: number,
  diastolic: number,
  targets: { bpSystolicTarget: number; bpDiastolicTarget: number } = { bpSystolicTarget: 130, bpDiastolicTarget: 80 }
): AlertLevel {
  if (!Number.isFinite(systolic) || !Number.isFinite(diastolic) || systolic <= 0 || diastolic <= 0) return "normal";
  // Crisis / severe low — regardless of the user's condition.
  if (systolic >= 180 || diastolic >= 120 || systolic < 80 || diastolic < 50) return "critical";
  if (systolic >= 160 || diastolic >= 100 || systolic < 90 || diastolic < 60) return "medium";
  const t = sanitizeBPTargets(targets.bpSystolicTarget, targets.bpDiastolicTarget);
  // Elevated (120–129 / <80) and above-target, plus mild low.
  if (systolic >= 120 || diastolic >= 80 || systolic >= t.bpSystolicTarget || diastolic >= t.bpDiastolicTarget) return "low";
  if (systolic < 100 || diastolic < 65) return "low";
  return "normal";
}

export const isCriticalBP = (systolic: number, diastolic: number) =>
  bpAlertLevel(systolic, diastolic) === "critical";

/* ---------------- Reading hygiene ---------------- */
export interface GlucoseLike { value: number; timestamp: number }
export interface BPLike { systolic: number; diastolic: number; timestamp: number }

/** Drops 0/implausible legacy readings (e.g. old insulin/meal 0 mg/dL entries). */
export function validGlucoseReadings<T extends GlucoseLike>(readings: readonly T[] | null | undefined): T[] {
  if (!Array.isArray(readings)) return [];
  return readings.filter((r) => r && isPlausibleGlucoseMgDl(r.value) && Number.isFinite(r.timestamp));
}

export function validBPReadings<T extends BPLike>(readings: readonly T[] | null | undefined): T[] {
  if (!Array.isArray(readings)) return [];
  return readings.filter((r) => r && isPlausibleBP(r.systolic, r.diastolic) && Number.isFinite(r.timestamp));
}

/** Latest by timestamp (array order is not trusted). */
export function latestReading<T extends { timestamp: number }>(readings: readonly T[]): T | null {
  if (!readings.length) return null;
  return readings.reduce((a, b) => (b.timestamp > a.timestamp ? b : a));
}

export function sortedDesc<T extends { timestamp: number }>(readings: readonly T[]): T[] {
  return [...readings].sort((a, b) => b.timestamp - a.timestamp);
}

/* ---------------- Risk scores (count lows as well as highs) ---------------- */
export function glucoseRiskLevel(
  readings: readonly GlucoseLike[],
  thresholds: GlucoseThresholds = { lowThreshold: 70, highThreshold: 180 }
): number {
  const valid = sortedDesc(validGlucoseReadings(readings)).slice(0, 5);
  if (!valid.length) return 0;
  const avg = valid.reduce((s, r) => s + r.value, 0) / valid.length;
  const { lowThreshold, highThreshold } = sanitizeThresholds(thresholds.lowThreshold, thresholds.highThreshold);
  let risk = 0;
  // High side
  if (avg > highThreshold) risk += 40;
  else if (avg > highThreshold * 0.9) risk += 20;
  // Low side — chronic hypoglycemia must never read as 0% risk.
  if (avg < GLUCOSE_CRITICAL_LOW_MGDL) risk += 60;
  else if (avg < lowThreshold + 10) risk += 35;
  const hypoCount = valid.filter((r) => r.value < GLUCOSE_CRITICAL_LOW_MGDL).length;
  risk += hypoCount * 15;
  if (valid.some((r) => r.value > GLUCOSE_CRITICAL_HIGH_MGDL)) risk += 20;
  // Trend (latest vs previous)
  if (valid.length >= 2) {
    const d = valid[0].value - valid[1].value;
    if (d > 20) risk += 20;
    else if (d < -20) risk += 25;
  }
  const variance = valid.reduce((s, r) => s + Math.abs(r.value - avg), 0) / valid.length;
  if (variance > 30) risk += 15;
  else if (variance > 15) risk += 8;
  return Math.min(100, Math.round(risk));
}

export function bpRiskLevel(
  readings: readonly BPLike[],
  targets: { bpSystolicTarget: number; bpDiastolicTarget: number } = { bpSystolicTarget: 130, bpDiastolicTarget: 80 }
): number {
  const valid = sortedDesc(validBPReadings(readings)).slice(0, 5);
  if (!valid.length) return 0;
  const avgSys = valid.reduce((s, r) => s + r.systolic, 0) / valid.length;
  const avgDia = valid.reduce((s, r) => s + r.diastolic, 0) / valid.length;
  const t = sanitizeBPTargets(targets.bpSystolicTarget, targets.bpDiastolicTarget);
  let risk = 0;
  // High side
  if (avgSys >= 180 || avgDia >= 120) risk += 70;
  else if (avgSys > t.bpSystolicTarget + 20 || avgDia > t.bpDiastolicTarget + 15) risk += 50;
  else if (avgSys > t.bpSystolicTarget || avgDia > t.bpDiastolicTarget) risk += 25;
  // Low side — fainting risk for hypotension must never read as 0%.
  if (avgSys < 80 || avgDia < 50) risk += 70;
  else if (avgSys < 90 || avgDia < 60) risk += 50;
  else if (avgSys < 100 || avgDia < 65) risk += 25;
  if (valid.some((r) => isCriticalBP(r.systolic, r.diastolic))) risk += 20;
  if (valid.length >= 2) {
    const d = valid[0].systolic - valid[1].systolic;
    if (d > 15) risk += 15;
    else if (d < -15) risk += 15;
  }
  return Math.min(100, Math.round(risk));
}

/* ---------------- Estimated A1C (honest window + caveat) ---------------- */
export interface A1CEstimate {
  /** Estimated A1C % or null when there is not enough data. Never "N/A%". */
  value: number | null;
  readingCount: number;
  windowDays: number;
  /** True only with enough readings spread over the window to be meaningful. */
  sufficient: boolean;
  caveat: string;
}

export const A1C_MIN_READINGS = 10;

export function estimateA1C(
  readings: readonly GlucoseLike[],
  now: number = Date.now(),
  windowDays: number = 30
): A1CEstimate {
  const cutoff = now - windowDays * 24 * 60 * 60 * 1000;
  const inWindow = validGlucoseReadings(readings).filter((r) => r.timestamp >= cutoff && r.timestamp <= now);
  const count = inWindow.length;
  if (count === 0) {
    return { value: null, readingCount: 0, windowDays, sufficient: false, caveat: `No glucose readings in the last ${windowDays} days — estimated A1C unavailable.` };
  }
  const avg = inWindow.reduce((s, r) => s + r.value, 0) / count;
  const value = Math.round(((avg + 46.7) / 28.7) * 10) / 10;
  const sufficient = count >= A1C_MIN_READINGS;
  return {
    value,
    readingCount: count,
    windowDays,
    sufficient,
    caveat: sufficient
      ? `Estimate from ${count} readings in the last ${windowDays} days. Not a laboratory A1C.`
      : `Based on only ${count} reading${count === 1 ? "" : "s"} in the last ${windowDays} days — too few for a reliable estimate (aim for ${A1C_MIN_READINGS}+). Not a laboratory A1C.`,
  };
}

/* ---------------- Medication adherence ---------------- */
export interface MedicationLike {
  times: string[];
  taken: { [date: string]: boolean[] };
}

/** Local (not UTC) date key YYYY-MM-DD. */
export function localDateKey(d: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Parse "HH:MM" strictly; returns null for invalid times like 99:99. */
export function parseValidTime(time: unknown): { hour: number; minute: number } | null {
  if (typeof time !== "string") return null;
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(time.trim());
  if (!m) return null;
  return { hour: Number(m[1]), minute: Number(m[2]) };
}

/**
 * Adherence for doses due so far today (local time). Future doses are not
 * "missed". Returns null when there are no medications or no doses due yet —
 * never a fabricated 100%.
 */
export function medicationAdherence(meds: readonly MedicationLike[], now: Date = new Date()): number | null {
  if (!meds.length) return null;
  const today = localDateKey(now);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  let due = 0;
  let taken = 0;
  for (const med of meds) {
    med.times.forEach((time, i) => {
      const parsed = parseValidTime(time);
      if (!parsed) return;
      if (parsed.hour * 60 + parsed.minute > nowMinutes) return; // not due yet
      due += 1;
      if (med.taken?.[today]?.[i]) taken += 1;
    });
  }
  if (due === 0) return null;
  return Math.round((taken / due) * 100);
}

/* ---------------- IDs ---------------- */
let idCounter = 0;
export function generateId(): string {
  idCounter = (idCounter + 1) % 0xffffff;
  const c: any = (globalThis as any).crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  return `${Date.now().toString(36)}-${idCounter.toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/* ---------------- PIN hashing (pure SHA-256, no native dep) ---------------- */
const SHA256_K = [
  0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
  0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
  0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
  0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
  0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
  0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
  0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
  0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2,
];

export function sha256Hex(input: string): string {
  const bytes: number[] = [];
  for (let i = 0; i < input.length; i++) {
    let code = input.charCodeAt(i);
    if (code < 0x80) bytes.push(code);
    else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    else bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
  }
  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  // 64-bit length (high word 0 for our short inputs)
  bytes.push(0, 0, 0, 0, (bitLen >>> 24) & 0xff, (bitLen >>> 16) & 0xff, (bitLen >>> 8) & 0xff, bitLen & 0xff);

  let h = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  const w = new Array<number>(64);
  for (let block = 0; block < bytes.length; block += 64) {
    for (let t = 0; t < 16; t++) {
      w[t] = (bytes[block + t * 4] << 24) | (bytes[block + t * 4 + 1] << 16) | (bytes[block + t * 4 + 2] << 8) | bytes[block + t * 4 + 3];
    }
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
      const s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let t = 0; t < 64; t++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + S1 + ch + SHA256_K[t] + w[t]) | 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) | 0;
      hh = g; g = f; f = e; e = (d + temp1) | 0; d = c; c = b; b = a; a = (temp1 + temp2) | 0;
    }
    h = [(h[0] + a) | 0, (h[1] + b) | 0, (h[2] + c) | 0, (h[3] + d) | 0, (h[4] + e) | 0, (h[5] + f) | 0, (h[6] + g) | 0, (h[7] + hh) | 0];
  }
  return h.map((x) => (x >>> 0).toString(16).padStart(8, "0")).join("");
}

export function isWeakPin(pin: string): boolean {
  if (!/^\d{6}$/.test(pin)) return true;
  if (/^(\d)\1{5}$/.test(pin)) return true; // 111111 etc.
  const digits = pin.split("").map(Number);
  const ascending = digits.every((d, i) => i === 0 || d === digits[i - 1] + 1);
  const descending = digits.every((d, i) => i === 0 || d === digits[i - 1] - 1);
  if (ascending || descending) return true; // sequential PINs
  if (["123123", "112233", "121212", "111222", "000000", "123321"].includes(pin)) return true;
  return false;
}

/**
 * Stored format v3: v3$<iterations>$<salt>$<iterated sha256(salt:pin)>.
 * The PIN itself is never stored, and no code path stores it as a fallback
 * (lib/pinStorage refuses non-hash values). expo-crypto is not a dependency
 * of this app, so the salt uses the platform CSPRNG when one is exposed
 * (globalThis.crypto.getRandomValues) and only falls back to Math.random
 * for salt uniqueness — a salt is not a secret. Iterating the hash makes
 * offline guessing of a 6-digit PIN from a leaked hash far more expensive
 * than the old single-round v2.
 */
export const PIN_HASH_ITERATIONS = 10000;

function randomSalt(): string {
  const c: any = (globalThis as any).crypto;
  if (c && typeof c.getRandomValues === "function") {
    const bytes = new Uint8Array(16);
    c.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  let s = "";
  while (s.length < 32) s += Math.random().toString(36).slice(2);
  return (s + Date.now().toString(36)).slice(0, 40);
}

function iteratedPinHash(pin: string, salt: string, iterations: number): string {
  let hash = sha256Hex(`${salt}:${pin}`);
  for (let i = 1; i < iterations; i++) hash = sha256Hex(`${salt}:${hash}`);
  return hash;
}

export function hashPin(pin: string, salt?: string): string {
  const s = salt ?? randomSalt();
  return `v3$${PIN_HASH_ITERATIONS}$${s}$${iteratedPinHash(pin, s, PIN_HASH_ITERATIONS)}`;
}

export function isHashedPin(stored: string | null | undefined): boolean {
  return !!stored && (stored.startsWith("v3$") || stored.startsWith("v2$"));
}

/** True only for the current iterated format; v2/plaintext must be upgraded. */
export function isCurrentPinHash(stored: string | null | undefined): boolean {
  return !!stored && stored.startsWith("v3$");
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Verify against a stored PIN (salted hash, or legacy plaintext).
 * A correct-but-weak legacy PIN (e.g. 123456 set before weak-PIN rules)
 * DOES verify here — rejecting it locked legit users out forever with only
 * wipe-all-data as escape. Callers MUST check isWeakPin(entered) /
 * !isHashedPin(stored) on success and force a set-new-PIN flow.
 */
export function verifyPin(entered: string, stored: string | null | undefined): boolean {
  if (!stored || !/^\d{6}$/.test(entered)) return false;
  if (stored.startsWith("v3$")) {
    const [, iterRaw, salt, hash] = stored.split("$");
    const iterations = Number(iterRaw);
    if (!salt || !hash || !Number.isInteger(iterations) || iterations < 1 || iterations > 1000000) return false;
    return timingSafeEqual(iteratedPinHash(entered, salt, iterations), hash);
  }
  if (stored.startsWith("v2$")) {
    const [, salt, hash] = stored.split("$");
    return !!salt && !!hash && timingSafeEqual(sha256Hex(`${salt}:${entered}`), hash);
  }
  // Legacy plaintext (pre-hash builds): accepted ONLY so the caller can
  // force-set a new PIN before entry (verifyPinDetailed -> ok_must_reset).
  // It is never written back; storage refuses non-hash values.
  return timingSafeEqual(entered, stored);
}

export type PinVerifyResult = "ok" | "ok_must_reset" | "wrong";
export function verifyPinDetailed(entered: string, stored: string | null | undefined): PinVerifyResult {
  if (!verifyPin(entered, stored)) return "wrong";
  return isWeakPin(entered) || !isCurrentPinHash(stored) ? "ok_must_reset" : "ok";
}

/** Escalating lockout: 30s, 60s, 120s … capped at 30 minutes. */
export function lockoutSecondsForAttempt(attempts: number): number {
  if (attempts < 3) return 0;
  return Math.min(1800, 30 * Math.pow(2, attempts - 3));
}
