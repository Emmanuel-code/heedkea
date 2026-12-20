/**
 * Smart Connect: My Helper + Doctor share (plain words, elderly-first).
 *
 * Consent model: the patient chooses what a helper may see
 * ("Only danger alerts" / "See my readings" / "Help with medicines"),
 * the helper must accept, and the patient can remove the helper any
 * time. Doctor share is a view-only link that stops working after
 * 7 days; the doctor needs no account and cannot change anything.
 */
export type HelperPermission = "danger_only" | "see_readings" | "help_medicines";

export const HELPER_PERMISSIONS: Array<{
  value: HelperPermission;
  label: string;
  help: string;
}> = [
  { value: "danger_only", label: "Only danger alerts", help: "They hear only when a reading is dangerous or you press SOS." },
  { value: "see_readings", label: "See my readings", help: "They can also see your sugar and blood pressure readings." },
  { value: "help_medicines", label: "Help with medicines", help: "They can also see your medicines and remind you." },
];

export const DOCTOR_SHARE_DAYS = 7;
export const HELPER_CODE_DAYS = 7;

/** 6-digit helper code. Random source injected for tests. */
export function makeHelperCode(rand: () => number = Math.random): string {
  return String(Math.floor(rand() * 1_000_000)).padStart(6, "0");
}

export function isHelperCode(raw: unknown): boolean {
  return typeof raw === "string" && /^\d{6}$/.test(raw.trim());
}

export function expiryFrom(now: number, days: number): number {
  return now + days * 24 * 60 * 60 * 1000;
}

export function isExpired(expiresAt: number, now: number): boolean {
  return now >= expiresAt;
}

export interface DoctorSummary {
  name: string;
  days: number;
  sugar: { count: number; low: number; high: number; average: number | null; dangerDays: number };
  bp: { count: number; averageTop: number | null; averageBottom: number | null; dangerDays: number };
  medicines: string[];
  insulinDoses: number;
  dangerDays: number;
}

const dayKey = (ts: number) => new Date(ts).toISOString().slice(0, 10);

/** One-page summary for the doctor link. Pure; readings in mg/dL. */
export function buildDoctorSummary(args: {
  name: string;
  now: number;
  glucose: Array<{ value: number; timestamp: number }>;
  bp: Array<{ systolic: number; diastolic: number; timestamp: number }>;
  medicines: string[];
  insulinDoses: number;
}): DoctorSummary {
  const since = args.now - DOCTOR_SHARE_DAYS * 24 * 60 * 60 * 1000;
  const g = args.glucose.filter((r) => r.timestamp >= since);
  const b = args.bp.filter((r) => r.timestamp >= since);
  const gDanger = new Set(g.filter((r) => r.value < 70 || r.value > 250).map((r) => dayKey(r.timestamp)));
  const bDanger = new Set(
    b.filter((r) => r.systolic >= 180 || r.diastolic >= 120 || r.systolic < 90).map((r) => dayKey(r.timestamp))
  );
  const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, x) => a + x, 0) / xs.length) : null);
  return {
    name: args.name,
    days: DOCTOR_SHARE_DAYS,
    sugar: {
      count: g.length,
      low: g.filter((r) => r.value < 70).length,
      high: g.filter((r) => r.value > 250).length,
      average: avg(g.map((r) => r.value)),
      dangerDays: gDanger.size,
    },
    bp: {
      count: b.length,
      averageTop: avg(b.map((r) => r.systolic)),
      averageBottom: avg(b.map((r) => r.diastolic)),
      dangerDays: bDanger.size,
    },
    medicines: args.medicines,
    insulinDoses: args.insulinDoses,
    dangerDays: new Set([...gDanger, ...bDanger]).size,
  };
}

export function doctorSummaryText(s: DoctorSummary): string {
  return [
    `HEEDKEA summary for ${s.name} — last ${s.days} days`,
    `Sugar readings: ${s.sugar.count} (average ${s.sugar.average ?? "—"} mg/dL, low ${s.sugar.low}, very high ${s.sugar.high})`,
    `Blood pressure: ${s.bp.count} readings (average ${s.bp.averageTop ?? "—"}/${s.bp.averageBottom ?? "—"})`,
    `Medicines: ${s.medicines.length ? s.medicines.join(", ") : "none listed"}`,
    `Insulin doses logged: ${s.insulinDoses}`,
    `Danger days: ${s.dangerDays}`,
    `View only. This link stops working after ${DOCTOR_SHARE_DAYS} days.`,
  ].join("\n");
}

/**
 * Alert ladder: danger reading → ask patient "Are you okay?" first.
 * Escalate to helper only if no reply in time, danger repeats, or SOS.
 */
export type LadderStep = "ask_patient" | "tell_helper" | "sos";
export function ladderStep(args: {
  sos: boolean;
  dangerCount: number;
  patientRepliedOk: boolean;
  minutesSinceAsk: number;
}): LadderStep {
  if (args.sos) return "sos";
  if (args.patientRepliedOk && args.dangerCount < 2) return "ask_patient";
  if (args.dangerCount >= 2) return "tell_helper";
  if (args.minutesSinceAsk >= 10 && !args.patientRepliedOk) return "tell_helper";
  return "ask_patient";
}

/** Weekly helper summary goes on Sunday. */
export function isWeeklySummaryDay(now: Date): boolean {
  return now.getDay() === 0;
}

export function weeklySummaryText(name: string, s: DoctorSummary): string {
  return `Sunday summary for ${name}: ${s.sugar.count} sugar readings, ${s.bp.count} blood pressure readings, ${s.dangerDays} danger day(s) this week.`;
}

export const PENDING_HELPER_CODE_KEY = "pendingHelperCode";

/** Parse heedkea://my-helper?code=123456 or https landing links. */
export function parseHelperCodeFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = /[?&]code=(\d{6})(?:&|$)/.exec(url);
  return m ? m[1] : null;
}

/** Play install referrer carries helper_code=123456 (deferred deep link). */
export function parseHelperCodeFromReferrer(referrer: string | null | undefined): string | null {
  if (!referrer) return null;
  const m = /helper_code=(\d{6})/.exec(decodeURIComponent(referrer));
  return m ? m[1] : null;
}
