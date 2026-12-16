/**
 * Feature 2 — Digital Twin "What-If" Simulator
 * Takes a hypothetical scenario and predicts the user's glucose/BP
 * trajectory for the next 8 hours using Gemini 2.0 Flash.
 */

export interface WhatIfScenario {
  carbsGrams: number;       // 0–200g
  exerciseMinutes: number;  // 0–120
  sleepHours: number;       // 0–10 (for overnight predictions)
  medicationTaken: boolean;
  stressLevel: number;      // 1–5
  mealType: "none" | "small" | "medium" | "large" | "high_glycemic";
  timeOfDay: "morning" | "afternoon" | "evening" | "night";
}

export interface PredictionPoint {
  hourOffset: number; // hours from now (0–8)
  predictedValue: number;
  confidence: number; // 0–1
  note?: string;
}

export interface DigitalTwinResult {
  success: boolean;
  scenario: WhatIfScenario;
  condition: string;
  baselineValue: number;
  predictions: PredictionPoint[];
  peakValue?: number;
  peakHour?: number;
  troughValue?: number;
  troughHour?: number;
  overallRisk: "safe" | "caution" | "danger" | "unknown";
  narrative: string;
  actionTips: string[];
  disclaimer: string;
  errorMessage?: string;
}

const DIGITAL_TWIN_DISCLAIMER =
  "⚠️ Educational simulation only. Not a medical device or predictive calculator of actual metabolic outcomes. Do not use for medication or insulin dosing.";

function unknownResult(
  scenario: WhatIfScenario,
  condition: string,
  baselineValue: number,
  message: string
): DigitalTwinResult {
  // No-data / invalid input is UNKNOWN risk — never "safe". A NaN baseline
  // previously produced NaN points whose comparisons all read as safe.
  return {
    success: false,
    scenario,
    condition,
    baselineValue: Number.isFinite(baselineValue) ? baselineValue : 0,
    predictions: [],
    overallRisk: "unknown",
    narrative: message,
    actionTips: ["Log a real reading first, then run the estimate again.", "Follow your clinician's plan in the meantime."],
    disclaimer: DIGITAL_TWIN_DISCLAIMER,
    errorMessage: message,
  };
}

function buildLocalPrediction(
  scenario: WhatIfScenario,
  condition: string,
  baselineValue: number,
  recentReadings: number[]
): DigitalTwinResult {
  const pts: PredictionPoint[] = [];
  let current = baselineValue;

  const isBP = condition.includes("hypertension") || condition.includes("hypotension");
  // Simplified heuristic model for offline/demo fallback. BP gets its own
  // systolic model — never the glucose carb model with mmHg labels.
  const carbEffect = isBP ? scenario.carbsGrams * 0.08 : scenario.carbsGrams * 1.2;
  const exerciseEffect = isBP ? -(scenario.exerciseMinutes * 0.15) : -(scenario.exerciseMinutes * 1.5);
  const medicationEffect = isBP ? (scenario.medicationTaken ? -6 : 8) : scenario.medicationTaken ? -15 : 10;
  const stressEffect = isBP ? (scenario.stressLevel - 1) * 3 : (scenario.stressLevel - 1) * 8;

  for (let h = 0; h <= 8; h++) {
    let val = current;
    if (h === 1) val += carbEffect * 0.6;
    if (h === 2) val += carbEffect * 0.4 + exerciseEffect * 0.3;
    if (h === 3) val += medicationEffect + exerciseEffect * 0.4;
    if (h === 4) val += stressEffect * 0.5 + exerciseEffect * 0.3;
    if (h >= 5) val = current + (val - current) * (1 - (h - 4) * 0.15);
    val = Math.max(isBP ? 70 : 50, Math.min(isBP ? 220 : 400, Math.round(val)));
    pts.push({ hourOffset: h, predictedValue: val, confidence: h < 3 ? 0.4 : 0.25 }); // rough estimate, not a forecast
  }

  const values = pts.map((p) => p.predictedValue);
  const peak = Math.max(...values);
  const trough = Math.min(...values);
  const peakHour = pts.findIndex((p) => p.predictedValue === peak);
  const troughHour = pts.findIndex((p) => p.predictedValue === trough);
  const overallRisk: DigitalTwinResult["overallRisk"] = isBP
    ? peak >= 180 || trough < 90 ? "danger" : peak >= 140 || trough < 100 ? "caution" : "safe"
    : peak > 250 || trough < 60 ? "danger" : peak > 180 || trough < 80 ? "caution" : "safe";

  return {
    success: true,
    scenario,
    condition,
    baselineValue,
    predictions: pts,
    peakValue: peak,
    peakHour,
    troughValue: trough,
    troughHour,
    overallRisk,
    disclaimer: DIGITAL_TWIN_DISCLAIMER,
    narrative:
      overallRisk === "safe"
        ? "This rough estimate does not show a large swing, but estimates can be wrong — keep measuring as usual."
        : overallRisk === "caution"
        ? isBP
          ? `This estimate suggests your systolic pressure might ${peak >= 140 ? "rise to 140 or above" : "dip below 100"} around hour ${peak >= 140 ? peakHour : troughHour}. It is not a prediction; confirm with real measurements.`
          : `This estimate suggests your glucose might ${peak > 180 ? "rise above 180" : "dip below 80"} around hour ${peak > 180 ? peakHour : troughHour}. It is not a prediction; confirm with real measurements.`
        : `This estimate suggests a possible ${peak > 250 ? "large rise" : "large drop"}. It is not a prediction — measure for real and follow your clinician's plan.`,
    actionTips:
      overallRisk === "safe"
        ? ["Continue with your plan.", "Stay hydrated."]
        : isBP
        ? peak >= 140
          ? ["Rest quietly and re-measure after 5 minutes.", "Reduce salt, and take prescribed medication as directed."]
          : ["Sit or lie down if you feel dizzy.", "Drink water and re-measure; seek care if symptoms continue."]
        : peak > 180
        ? ["Consider reducing carb intake.", "A 15-minute walk after the meal can lower the spike."]
        : ["Have a 15g carb snack ready.", "Monitor closely every 30 minutes."],
  };
}

export async function runWhatIfSimulation(
  scenario: WhatIfScenario,
  condition: string,
  baselineValue: number,
  recentReadings: { value: number; timestamp: number }[],
  _legacyApiKeyIgnored?: string
): Promise<DigitalTwinResult> {
  scenario = {
    ...scenario,
    carbsGrams: Math.min(500, Math.max(0, scenario.carbsGrams || 0)),
    exerciseMinutes: Math.min(600, Math.max(0, scenario.exerciseMinutes || 0)),
    sleepHours: Math.min(24, Math.max(0, scenario.sleepHours || 0)),
    stressLevel: Math.min(5, Math.max(1, scenario.stressLevel || 1)),
  };
  const isBP = condition.includes("hypertension") || condition.includes("hypotension");
  const readingValues = (recentReadings ?? [])
    .filter((r) => r && Number.isFinite(r.value) && r.value >= 10 && r.value <= (isBP ? 350 : 1000))
    .slice(0, 10).map((r) => r.value);
  const baselinePlausible =
    Number.isFinite(baselineValue) &&
    baselineValue >= (isBP ? 30 : 10) &&
    baselineValue <= (isBP ? 350 : 1000);
  if (!baselinePlausible) {
    return unknownResult(scenario, condition, baselineValue,
      "No usable current reading, so risk cannot be assessed — this is not a safe result. Log a real reading first.");
  }

  // ── Step 1: Query backend Digital Twin Proxy ──────────────────────────
  const serverUrl = process.env.EXPO_PUBLIC_API_URL;
  if (serverUrl) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10000);
      const res = await fetch(`${serverUrl}/api/ai/digital-twin`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scenario,
          condition,
          baselineValue,
          recentReadings: readingValues,
        }),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (res.ok) {
        const data = await res.json();
        // Never trust a server payload blindly: NaN points or an
        // unrecognised risk must not render as "safe".
        const points = Array.isArray(data?.predictions)
          ? data.predictions.filter((pt: any) => pt && Number.isFinite(pt.predictedValue))
          : [];
        if (points.length === 0) {
          return unknownResult(scenario, condition, baselineValue,
            "The estimate came back unreadable, so risk cannot be assessed — this is not a safe result.");
        }
        let risk = ["safe", "caution", "danger"].includes(data.overallRisk) ? data.overallRisk : "unknown";
        if (readingValues.length === 0 && risk === "safe") risk = "unknown";
        return { ...data, predictions: points, overallRisk: risk, disclaimer: DIGITAL_TWIN_DISCLAIMER };
      }
    } catch (e) {
      console.warn("[DigitalTwin] Backend proxy failed, falling back:", e);
    }
  }

  // No client AI key (audit #6): server heuristic above, else local heuristic.
  const local = buildLocalPrediction(scenario, condition, baselineValue, readingValues);
  if (readingValues.length === 0 && local.overallRisk === "safe") {
    // Estimate from a baseline alone, with no logged readings behind it,
    // must not be presented as safe.
    return {
      ...local,
      overallRisk: "unknown",
      narrative:
        "No recent logged readings behind this estimate, so risk cannot be assessed as safe. " + local.narrative,
    };
  }
  return local;
}
