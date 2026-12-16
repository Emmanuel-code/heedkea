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
  highThreshold: number = 180,
  now: number = Date.now()
): VelocityAnalysis | null {
  readings = validGlucoseReadings(readings);
  if (readings.length < 2) return null;
  const sorted = [...readings].sort((a, b) => b.timestamp - a.timestamp);
  const latest = sorted[0];
  const prev = sorted[1];

  // Stale (or future-dated) readings are not a current trend: a crash
  // "predicted" from yesterday's pair would alarm — or reassure — wrongly.
  const ageMinutes = (now - latest.timestamp) / 60000;
  if (!Number.isFinite(ageMinutes) || ageMinutes > 240 || ageMinutes < -60) return null;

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
  systolicTarget: number = 130,
  now: number = Date.now()
): VelocityAnalysis | null {
  readings = validBPReadings(readings);
  if (readings.length < 1) return null;
  const sorted = [...readings].sort((a, b) => b.timestamp - a.timestamp);
  const latest = sorted[0];

  // Stale readings are not a current surge.
  const ageHours = (now - latest.timestamp) / 3600000;
  if (!Number.isFinite(ageHours) || ageHours > 24 || ageHours < -1) return null;

  // Hypertensive crisis is critical on EITHER number — 150/125 and
  // 190/55 are crises even with no systolic jump to compare against.
  if (latest.systolic >= 180 || latest.diastolic >= 120) {
    return {
      type: "bp",
      rateOfChange: 0,
      direction: "rising_rapidly",
      predictedCrash: false,
      urgency: "critical",
      title: "Hypertensive Crisis Range Detected",
      recommendation: `Latest reading ${latest.systolic}/${latest.diastolic} mmHg is in the hypertensive crisis range. Rest quietly seated for 5 minutes and re-test. If you have chest pain, shortness of breath, vision changes, weakness or difficulty speaking, seek emergency care immediately.`,
      disclaimer: "Based on your latest logged reading — confirm with a calibrated blood pressure cuff. This is not medical advice.",
    };
  }
  if (readings.length < 2) return null;
  const prev = sorted[1];

  const diffHours = Math.max((latest.timestamp - prev.timestamp) / 3600000, 0.1);
  if (diffHours > 48) return null; // Too far apart

  const systolicDelta = latest.systolic - prev.systolic;
  const diastolicDelta = latest.diastolic - prev.diastolic;

  // Acute diastolic jump is a surge too, even if systolic barely moved.
  if (diastolicDelta >= 15 && latest.diastolic >= 100) {
    return {
      type: "bp",
      rateOfChange: Math.round((diastolicDelta / diffHours) * 10) / 10,
      direction: "rising_rapidly",
      predictedCrash: false,
      urgency: "critical",
      title: "Acute Diastolic Blood Pressure Spike Detected",
      recommendation: `Diastolic jumped +${diastolicDelta} mmHg to ${latest.diastolic} mmHg. Rest quietly in a seated position for 5 minutes, avoid caffeine, and re-test. If headache, chest pain or breathlessness occurs, seek immediate care.`,
      disclaimer: "Estimate from logged readings only — not a prediction or medical advice. Confirm with a calibrated blood pressure cuff.",
    };
  }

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
