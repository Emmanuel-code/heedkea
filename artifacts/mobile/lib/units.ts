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
 * A value under 35 cannot be a plausible mg/dL reading, so it is treated
 * as mmol/L (a meter showing 5.5) instead of manufacturing a crisis.
 */
export function normalizeGlucoseToMgDl(
  value: number,
  declaredUnit?: string | null
): { valueMgDl: number; assumedUnit: GlucoseUnit } {
  const declared = (declaredUnit ?? "").toLowerCase().replace(/\s/g, "");
  if (declared.includes("mmol") || (value > 0 && value < 35)) {
    return { valueMgDl: convertToStore(value, "mmol/L"), assumedUnit: "mmol/L" };
  }
  return { valueMgDl: Math.round(value), assumedUnit: "mg/dL" };
}
