/**
 * Utility for converting between mg/dL and mmol/L
 * Formula: mmol/L = mg/dL / 18.0182
 * Canonical storage is always mg/dL. Ghana labs/meters commonly report
 * mmol/L, so that is the default display unit for new profiles.
 */
export type GlucoseUnit = "mg/dL" | "mmol/L";
export const DEFAULT_GLUCOSE_UNIT: GlucoseUnit = "mmol/L";
export const MGDL_PER_MMOLL = 18.0182;

export function convertToDisplay(value: number, unit: GlucoseUnit): number {
  if (unit === "mmol/L") return parseFloat((value / MGDL_PER_MMOLL).toFixed(1));
  return Math.round(value);
}
export function convertToStore(value: number, unit: GlucoseUnit): number {
  if (unit === "mmol/L") return Math.round(value * MGDL_PER_MMOLL);
  return Math.round(value);
}
export function formatGlucose(valueMgDl: number, unit: GlucoseUnit): string {
  return `${convertToDisplay(valueMgDl, unit)} ${unit}`;
}
/**
 * Normalise a glucose value from scan/voice/manual sources into mg/dL.
 * A DECLARED unit is always honoured: "30 mg/dL" is a severe low and must
 * stay 30 — converting it as mmol/L (30 -> 541) would invert a hypo crisis
 * into a hyperglycaemia reading. The under-35 mmol/L inference applies
 * ONLY when no unit was declared (a meter showing a bare 5.5).
 */
export function normalizeGlucoseToMgDl(
  value: number,
  declaredUnit?: string | null
): { valueMgDl: number; assumedUnit: GlucoseUnit } {
  const declared = (declaredUnit ?? "").toLowerCase().replace(/[\s_-]/g, "");
  const declaredMmol =
    declared.includes("mmol") || declared.includes("millimole");
  const declaredMgDl =
    declared.includes("mg/dl") || declared.includes("mgdl") ||
    declared.includes("milligram") || declared === "mg";
  if (declaredMmol && !declaredMgDl) {
    return { valueMgDl: convertToStore(value, "mmol/L"), assumedUnit: "mmol/L" };
  }
  if (declaredMgDl) {
    return { valueMgDl: Math.round(value), assumedUnit: "mg/dL" };
  }
  // Unit unknown: only now may a small value be inferred as mmol/L.
  if (value > 0 && value < 35) {
    return { valueMgDl: convertToStore(value, "mmol/L"), assumedUnit: "mmol/L" };
  }
  return { valueMgDl: Math.round(value), assumedUnit: "mg/dL" };
}

export interface VoiceReadingFallback {
  glucoseMgDl?: number;
  systolic?: number;
  diastolic?: number;
  /** Outside the AI parser's narrower ranges (glucose 20-600 mg/dL,
   *  BP 60-260/30-160): the server/local AI path would drop this reading. */
  crisisRange: boolean;
  /** Spoken unit variant the AI parser may not recognise
   *  (e.g. "millimoles per litre", "milligrams per decilitre"). */
  unitVariant: boolean;
}

/**
 * Local voice-log fallback for readings the AI parser rejects: genuine
 * crisis values (glucose 650 or 15 mg/dL, BP 280/170) are real readings
 * and must be logged + alerted, not dropped as "implausible". Accepts the
 * full loggable ranges (glucose 10-1000 mg/dL, BP 30-350/15-250) and
 * spoken unit variants. Only clearly labelled numbers are taken; a bare
 * decimal with no unit stays ambiguous and is refused.
 */
export function parseVoiceReadingFallback(transcript: string): VoiceReadingFallback {
  const m = (transcript ?? "").toLowerCase().replace(/,/g, " ");
  const out: VoiceReadingFallback = { crisisRange: false, unitVariant: false };

  const bp = m.match(/\b(?:bp|blood pressure)\D{0,20}?(\d{2,3})\s*(?:\/|over)\s*(\d{2,3})\b/);
  if (bp) {
    const systolic = parseInt(bp[1], 10);
    const diastolic = parseInt(bp[2], 10);
    if (systolic >= 30 && systolic <= 350 && diastolic >= 15 && diastolic <= 250 && systolic > diastolic) {
      out.systolic = systolic;
      out.diastolic = diastolic;
      if (systolic > 260 || diastolic > 160 || systolic < 60 || diastolic < 30) out.crisisRange = true;
    }
  }

  const unitPattern =
    "(mmol\s*\/\s*l|mmol per lit(?:re|er)|millimoles? per lit(?:re|er)|millimoles?|mmol|mg\s*\/\s*dl|mg per decilit(?:re|er)|milligrams? per decilit(?:re|er)|milligrams?|mgdl|mg)?";
  const requiredUnit = unitPattern.replace(/\?$/, "");
  const glucose =
    m.match(new RegExp(`\\b(?:glucose|sugar|reading)\\D{0,20}?(\\d+(?:\\.\\d+)?)\\s*${unitPattern}\\b`)) ??
    // Unlabelled numbers only count with an explicit unit — otherwise a
    // BP value ("280 over 170") would also be logged as glucose.
    m.match(new RegExp(`\\b(\\d+(?:\\.\\d+)?)\\s*${requiredUnit}\\b`));
  if (glucose) {
    const raw = parseFloat(glucose[1]);
    const unit = (glucose[2] ?? "").replace(/\s/g, "");
    const isMmol = unit.startsWith("mmol") || unit.startsWith("millimole");
    const isMg = unit.startsWith("mg") || unit.startsWith("milligram");
    if (unit && unit !== "mmol/l" && unit !== "mg/dl") out.unitVariant = true;
    let mgDl: number | null = null;
    if (isMmol) mgDl = Math.round(raw * MGDL_PER_MMOLL);
    else if (isMg || Number.isInteger(raw)) mgDl = Math.round(raw);
    // else: bare decimal, no unit — ambiguous, refuse to guess.
    if (mgDl !== null && mgDl >= 10 && mgDl <= 1000) {
      out.glucoseMgDl = mgDl;
      if (mgDl < 20 || mgDl > 600) out.crisisRange = true;
    }
  }
  return out;
}

/**
 * Voice-log contract: parseVoiceLog (services/aiService) already returns
 * glucose in canonical mg/dL — it converts a spoken "6.5 mmol/L" to 117.
 * The caller must NOT convert again based on the transcript mentioning
 * mmol/L (that produced 117 -> 2108 -> rejected as implausible).
 */
export function voiceGlucoseToMgDl(parsedGlucoseMgDl: number): number {
  return Math.round(parsedGlucoseMgDl);
}

/**
 * Legacy profile migration: profiles saved before glucoseUnit existed were
 * mg/dL. Defaulting them to mmol/L re-labelled their whole history.
 * Only brand-new profiles get the mmol/L default.
 */
export function migrateGlucoseUnit(
  storedUnit: unknown,
  profileExisted: boolean
): GlucoseUnit {
  if (storedUnit === "mg/dL" || storedUnit === "mmol/L") return storedUnit;
  return profileExisted ? "mg/dL" : DEFAULT_GLUCOSE_UNIT;
}
