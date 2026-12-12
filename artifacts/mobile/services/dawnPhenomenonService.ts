/**
 * Feature 8 — Dawn Phenomenon Detector
 * Analyzes glucose readings in the 4am–8am window across multiple days
 * to detect the dawn phenomenon pattern and provide clinical context.
 */

export interface DawnPhenomenonResult {
  detected: boolean;
  confidence: "none" | "possible" | "likely";
  avgRiseAmount?: number; // mg/dL rise from 4am baseline to 8am
  daysAnalyzed: number;
  daysWithPattern: number;
  explanation: string;
  actionTips: string[];
  clinicalContext: string;
}

interface ReadingWithTime {
  value: number;
  timestamp: number;
  hour: number; // 0-23
}

export function analyzeDawnPhenomenon(
  glucoseReadings: { value: number; timestamp: number }[]
): DawnPhenomenonResult {
  glucoseReadings = (glucoseReadings ?? []).filter((r) => r && Number.isFinite(r.value) && r.value >= 20 && r.value <= 600);
  if (glucoseReadings.length < 5) {
    return {
      detected: false,
      confidence: "none",
      daysAnalyzed: 0,
      daysWithPattern: 0,
      explanation: "Not enough data. Log glucose readings in the early morning over several days to enable Dawn Phenomenon analysis.",
      actionTips: [],
      clinicalContext: "",
    };
  }

  // Group readings by date and filter to 3am–9am window
  const readingsByDate = new Map<string, ReadingWithTime[]>();

  for (const r of glucoseReadings) {
    const date = new Date(r.timestamp);
    const hour = date.getHours();

    // Focus on 3am to 9am
    if (hour >= 3 && hour <= 9) {
      const dateKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`; // local date
      if (!readingsByDate.has(dateKey)) readingsByDate.set(dateKey, []);
      readingsByDate.get(dateKey)!.push({ value: r.value, timestamp: r.timestamp, hour });
    }
  }

  const daysAnalyzed = readingsByDate.size;

  if (daysAnalyzed < 2) {
    return {
      detected: false,
      confidence: "none",
      daysAnalyzed,
      daysWithPattern: 0,
      explanation: "Early morning readings detected but need data from more days. Try logging at 5am and 7am for 3+ days.",
      actionTips: ["Log glucose between 5–7am for the next few days to enable analysis."],
      clinicalContext: "",
    };
  }

  // For each day with multiple early readings, detect if there's a rising pattern
  let daysWithPattern = 0;
  const riseAmounts: number[] = [];

  for (const [, readings] of readingsByDate) {
    if (readings.length < 2) continue;
    readings.sort((a, b) => a.timestamp - b.timestamp);

    const early = readings.filter((r) => r.hour >= 3 && r.hour <= 5);
    const late = readings.filter((r) => r.hour >= 6 && r.hour <= 9);

    if (early.length > 0 && late.length > 0) {
      const earlyAvg = early.reduce((s, r) => s + r.value, 0) / early.length;
      const lateAvg = late.reduce((s, r) => s + r.value, 0) / late.length;
      const rise = lateAvg - earlyAvg;

      if (rise >= 20) {
        daysWithPattern++;
        riseAmounts.push(rise);
      }
    }
  }

  const patternRatio = daysAnalyzed > 0 ? daysWithPattern / daysAnalyzed : 0;
  const avgRise = riseAmounts.length > 0 ? riseAmounts.reduce((s, v) => s + v, 0) / riseAmounts.length : 0;

  // Logged readings can suggest a pattern; they can never "confirm" a diagnosis.
  let confidence: DawnPhenomenonResult["confidence"] = "none";
  if (patternRatio >= 0.5 && daysWithPattern >= 2) confidence = "likely";
  else if (patternRatio >= 0.3) confidence = "possible";

  const detected = confidence === "likely";

  const explanationMap: Record<typeof confidence, string> = {
    none: "No consistent dawn glucose rise detected in your data.",
    possible: "A slight glucose rise was spotted on some early mornings — may be early Dawn Phenomenon.",
    likely: `Your logged glucose tends to rise about ${Math.round(avgRise)} mg/dL in the early morning on ${daysWithPattern} of ${daysAnalyzed} days analyzed. This pattern can be consistent with the dawn phenomenon — discuss it with your clinician; this app cannot diagnose it.`,
  };

  const actionTips =
    detected
      ? [
          "Discuss adjusting your bedtime insulin or medication timing with your doctor.",
          "Avoid high-carb snacks before bed — they can amplify the dawn rise.",
          "A short 10-minute walk before bed can sometimes blunt the morning spike.",
          "Keep a log of your bedtime and morning readings to share with your care team.",
        ]
      : ["Continue logging early morning readings for more accurate analysis."];

  const clinicalContext = detected
    ? `The Dawn Phenomenon occurs naturally due to cortisol and growth hormone surges between 2am–8am. These hormones signal the liver to release glucose, raising blood sugar. It is NOT a sign you did anything wrong — it is a normal physiological process that is more pronounced in people with diabetes. Management typically involves adjusting medication timing or basal insulin dose.`
    : "";

  return {
    detected,
    confidence,
    avgRiseAmount: avgRise > 0 ? Math.round(avgRise) : undefined,
    daysAnalyzed,
    daysWithPattern,
    explanation: explanationMap[confidence],
    actionTips,
    clinicalContext,
  };
}
