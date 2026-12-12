import { GlucoseReading, BPReading } from "@/context/AppContext";
import { validGlucoseReadings, validBPReadings } from "@/lib/clinical";

export interface VelocityAnalysis {
  type: "glucose" | "bp";
  rateOfChange: number; // mg/dL per minute (for glucose) or mmHg per hour (for BP)
  direction: "falling_rapidly" | "falling" | "stable" | "rising" | "rising_rapidly";
  predictedCrash: boolean;
  predictedCrashTimeMinutes?: number;
  projectedValue?: number;
  urgency: "safe" | "caution" | "critical";
  title: string;
  recommendation: string;
  disclaimer: string;
}

/**
 * Computes the rate-of-change velocity between consecutive readings
 * and provides Clinical Decision Support (CDS) trend notifications.
 */
export function analyzeGlucoseVelocity(
  readings: GlucoseReading[],
  lowThreshold: number = 70,
  highThreshold: number = 180
): VelocityAnalysis | null {
  readings = validGlucoseReadings(readings);
  if (readings.length < 2) return null;
  const sorted = [...readings].sort((a, b) => b.timestamp - a.timestamp);
  const latest = sorted[0];
  const prev = sorted[1];

  const diffMs = latest.timestamp - prev.timestamp;
  const diffMinutes = Math.max(diffMs / 60000, 1);

  // If readings are more than 4 hours apart, velocity is less clinically meaningful
  if (diffMinutes > 240) return null;

  const valueDelta = latest.value - prev.value;
  const ratePerMinute = valueDelta / diffMinutes; // mg/dL per minute

  // Clinical velocity thresholds:
  // Drop > 1.5 mg/dL/min is rapid (~45 mg/dL drop in 30 mins)
  // Drop > 2.5 mg/dL/min is severe crash territory
  const isDroppingFast = ratePerMinute < -1.5;
  const isRisingFast = ratePerMinute > 1.8;

  // Predict value in 30 minutes for informational alert
  const projected30Min = Math.round(latest.value + ratePerMinute * 30);

  if (ratePerMinute < -1.0 && projected30Min <= lowThreshold) {
    const minutesToLow = Math.max(Math.round((latest.value - lowThreshold) / Math.abs(ratePerMinute)), 5);
    return {
      type: "glucose",
      rateOfChange: Math.round(ratePerMinute * 10) / 10,
      direction: isDroppingFast ? "falling_rapidly" : "falling",
      predictedCrash: true,
      predictedCrashTimeMinutes: minutesToLow,
      projectedValue: Math.max(projected30Min, 40),
      urgency: "critical",
      title: "Rapid Downward Trend (estimate): Approaching Target Low",
      recommendation: `Based on your last two readings, glucose appears to be dropping at about ${Math.abs(ratePerMinute).toFixed(1)} mg/dL/min (estimate). Follow your personalized hypoglycemia protocol: confirm with a fresh blood glucose test, keep rapid-acting carbohydrates nearby, and contact your clinician if symptoms arise.`,
      disclaimer: "Estimate from two logged readings — it can be wrong and is not a prediction. Always confirm with an approved meter before administering treatment.",
    };
  }

  if (ratePerMinute > 1.8 && projected30Min >= highThreshold) {
    return {
      type: "glucose",
      rateOfChange: Math.round(ratePerMinute * 10) / 10,
      direction: "rising_rapidly",
      predictedCrash: false,
      projectedValue: projected30Min,
      urgency: "caution",
      title: "Rapid Upward Trend Detected",
      recommendation: `Glucose is rising quickly (+${ratePerMinute.toFixed(1)} mg/dL/min). Review recent carbohydrate intake, hydrate well with water, and consider a gentle 15-minute walk if approved by your doctor.`,
      disclaimer: "Estimate from logged readings only — not a prediction or medical advice. Confirm with a real measurement.",
    };
  }

  if (isDroppingFast) {
    return {
      type: "glucose",
      rateOfChange: Math.round(ratePerMinute * 10) / 10,
      direction: "falling_rapidly",
      predictedCrash: false,
      urgency: "caution",
      title: "Downward Trend Alert",
      recommendation: "Glucose is dropping faster than your typical baseline. Keep rapid carbohydrates accessible and re-check in 20 minutes.",
      disclaimer: "Estimate from logged readings only — not a prediction or medical advice. Confirm with a real measurement.",
    };
  }

  return null;
}

/**
 * Analyzes BP trajectory and identifies acute pressure surges
 */
export function analyzeBPVelocity(
  readings: BPReading[],
  systolicTarget: number = 130
): VelocityAnalysis | null {
  readings = validBPReadings(readings);
  if (readings.length < 2) return null;
  const sorted = [...readings].sort((a, b) => b.timestamp - a.timestamp);
  const latest = sorted[0];
  const prev = sorted[1];

  const diffHours = Math.max((latest.timestamp - prev.timestamp) / 3600000, 0.1);
  if (diffHours > 48) return null; // Too far apart

  const systolicDelta = latest.systolic - prev.systolic;

  // Acute jump of 25+ mmHg in short window
  if (systolicDelta >= 25 && latest.systolic >= 150) {
    return {
      type: "bp",
      rateOfChange: Math.round((systolicDelta / diffHours) * 10) / 10,
      direction: "rising_rapidly",
      predictedCrash: false,
      urgency: "critical",
      title: "Acute Blood Pressure Spike Detected",
      recommendation: `Systolic jumped +${systolicDelta} mmHg. Rest quietly in a seated position for 5 minutes, avoid caffeine, and re-test. If headache or chest pain occurs, seek immediate care.`,
      disclaimer: "Estimate from logged readings only — not a prediction or medical advice. Confirm with a calibrated blood pressure cuff.",
    };
  }

  return null;
}
