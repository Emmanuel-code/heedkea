/**
 * Utility for converting between mg/dL and mmol/L
 * Formula: mmol/L = mg/dL / 18.0182
 */

export type GlucoseUnit = "mg/dL" | "mmol/L";

export function convertToDisplay(value: number, unit: GlucoseUnit): number {
  if (unit === "mmol/L") {
    return parseFloat((value / 18.0182).toFixed(1));
  }
  return Math.round(value);
}

export function convertToStore(value: number, unit: GlucoseUnit): number {
  if (unit === "mmol/L") {
    return Math.round(value * 18.0182);
  }
  return Math.round(value);
}

export function formatGlucose(value: number, unit: GlucoseUnit): string {
  const displayVal = convertToDisplay(value, unit);
  return `${displayVal} ${unit}`;
}
