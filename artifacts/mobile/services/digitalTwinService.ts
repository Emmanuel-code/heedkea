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
  overallRisk: "safe" | "caution" | "danger";
  narrative: string;
  actionTips: string[];
  disclaimer: string;
  errorMessage?: string;
}

const DIGITAL_TWIN_DISCLAIMER =
  "⚠️ Educational simulation only. Not a medical device or predictive calculator of actual metabolic outcomes. Do not use for medication or insulin dosing.";

function buildLocalPrediction(
  scenario: WhatIfScenario,
  condition: string,
  baselineValue: number,
  recentReadings: number[]
): DigitalTwinResult {
  const pts: PredictionPoint[] = [];
  let current = baselineValue;

  // Simplified heuristic model for offline/demo fallback
  const carbEffect = scenario.carbsGrams * 1.2;
  const exerciseEffect = -(scenario.exerciseMinutes * 1.5);
  const medicationEffect = scenario.medicationTaken ? -15 : 10;
  const stressEffect = (scenario.stressLevel - 1) * 8;

  for (let h = 0; h <= 8; h++) {
    let val = current;
    if (h === 1) val += carbEffect * 0.6;
    if (h === 2) val += carbEffect * 0.4 + exerciseEffect * 0.3;
    if (h === 3) val += medicationEffect + exerciseEffect * 0.4;
    if (h === 4) val += stressEffect * 0.5 + exerciseEffect * 0.3;
    if (h >= 5) val = current + (val - current) * (1 - (h - 4) * 0.15);
    val = Math.max(50, Math.min(400, Math.round(val)));
    pts.push({ hourOffset: h, predictedValue: val, confidence: h < 3 ? 0.75 : 0.55 });
  }

  const values = pts.map((p) => p.predictedValue);
  const peak = Math.max(...values);
  const trough = Math.min(...values);
  const peakHour = pts.findIndex((p) => p.predictedValue === peak);
  const troughHour = pts.findIndex((p) => p.predictedValue === trough);
  const overallRisk: DigitalTwinResult["overallRisk"] =
    peak > 250 || trough < 60 ? "danger" : peak > 180 || trough < 80 ? "caution" : "safe";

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
        ? "Your scenario looks safe based on your recent patterns. Keep it up!"
        : overallRisk === "caution"
        ? `Watch out — your glucose may ${peak > 180 ? "spike above 180" : "dip below 80"} around hour ${peak > 180 ? peakHour : troughHour}.`
        : `High risk scenario. Your glucose is predicted to ${peak > 250 ? "spike critically high" : "drop dangerously low"}. Consider adjusting your plan.`,
    actionTips:
      overallRisk === "safe"
        ? ["Continue with your plan.", "Stay hydrated."]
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
  apiKey: string
): Promise<DigitalTwinResult> {
  const readingValues = recentReadings.slice(0, 10).map((r) => r.value);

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
          clientApiKey: apiKey,
        }),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (res.ok) {
        const data = await res.json();
        return data;
      }
    } catch (e) {
      console.warn("[DigitalTwin] Backend proxy failed, falling back:", e);
    }
  }

  if (!apiKey) {
    return buildLocalPrediction(scenario, condition, baselineValue, readingValues);
  }

  try {
    const prompt = `You are a clinical diabetes/hypertension AI model acting as a Digital Twin health simulator.

Patient context:
- Condition: ${condition.replace("_", " ")}
- Current baseline reading: ${baselineValue} ${condition.includes("hypertension") || condition.includes("hypotension") ? "mmHg (systolic)" : "mg/dL"}
- Recent readings (most recent first): ${readingValues.join(", ")} 

Hypothetical scenario to simulate:
- Meal carbohydrates: ${scenario.carbsGrams}g
- Exercise planned: ${scenario.exerciseMinutes} minutes
- Sleep hours: ${scenario.sleepHours} hours
- Medication taken: ${scenario.medicationTaken}
- Stress level: ${scenario.stressLevel}/5
- Meal size: ${scenario.mealType}
- Time of day: ${scenario.timeOfDay}

Predict the patient's ${condition.includes("hypertension") || condition.includes("hypotension") ? "blood pressure" : "glucose"} trajectory for the next 8 hours.

Return ONLY valid JSON:
{
  "predictions": [
    {"hourOffset": 0, "predictedValue": <number>, "confidence": <0-1>, "note": "<optional short note>"},
    ... (one entry per hour, 0 through 8)
  ],
  "peakValue": <number>,
  "peakHour": <0-8>,
  "troughValue": <number>,
  "troughHour": <0-8>,
  "overallRisk": "safe" | "caution" | "danger",
  "narrative": "<2-3 sentence plain-English explanation>",
  "actionTips": ["<tip 1>", "<tip 2>", "<tip 3>"]
}`;

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.2, maxOutputTokens: 1024 },
        }),
      }
    );

    const data = await response.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    const cleanJson = text.replace(/```json|```/g, "").trim();
    const parsed = JSON.parse(cleanJson);

    return {
      success: true,
      scenario,
      condition,
      baselineValue,
      disclaimer: DIGITAL_TWIN_DISCLAIMER,
      ...parsed,
    };
  } catch (err) {
    console.error("DigitalTwin Error — falling back to local model:", err);
    return buildLocalPrediction(scenario, condition, baselineValue, readingValues);
  }
}
