import { ConditionType } from "@/constants/conditions";
import { aiPost } from "@/lib/aiClient";

export interface Prediction {
  forecast: string;
  riskLevel: 'low' | 'moderate' | 'elevated' | 'critical' | 'unknown';
  confidence: number;
  patternFound?: string;
  actionTip: string;
  disclaimer: string;
}

export const PREDICTION_DISCLAIMER =
  "This is an estimate based on your logged readings, not a prediction or medical advice. It can be wrong. Always confirm with a real measurement and follow your clinician's plan.";

export async function generatePrediction(
  condition: ConditionType,
  readings: any[],
  _legacyApiKeyIgnored?: string
): Promise<Prediction> {
  readings = (readings ?? []).filter((r: any) => r && Number.isFinite(r.value) && r.value > 0);
  if (readings.length < 5) {
    return {
      forecast: "Not enough data for an estimate yet — risk cannot be assessed from this. That is not the same as low risk. Keep logging!",
      riskLevel: 'unknown',
      confidence: 0,
      actionTip: "Log at least 5 readings to see pattern estimates.",
      disclaimer: PREDICTION_DISCLAIMER
    };
  }

  try {
    const prompt = `You summarise patterns in self-logged readings. You are not a medical device and must not present estimates as facts or give dosing advice. Analyze these recent readings for a ${condition.replace('_', ' ')} patient:
${JSON.stringify(readings.slice(0, 20))}

Describe patterns that might be worth watching over the next 24 hours, phrased as possibilities (e.g. 'you may notice...'), never as certainties or percentages of risk. 
Consider time of day patterns and value stability.
Respond ONLY in JSON: {"forecast": "string", "riskLevel": "low|moderate|elevated|critical", "confidence": 0-1, "patternFound": "string", "actionTip": "string"}`;

    const data = await aiPost<{ text?: string }>("/api/ai/chat", { message: prompt.slice(0, 3900), context: { condition } }, 30_000);
    const text = data.text ?? "";
    const cleanJson = text.replace(/```json|```/g, "").trim();
    const parsed = JSON.parse(cleanJson);
    return {
      forecast: typeof parsed.forecast === 'string' ? parsed.forecast : 'No clear pattern in recent readings.',
      // An unrecognised/missing risk level is unknown, never "low".
      riskLevel: ['low','moderate','elevated','critical'].includes(parsed.riskLevel) ? parsed.riskLevel : 'unknown',
      confidence: typeof parsed.confidence === 'number' && Number.isFinite(parsed.confidence) ? Math.min(0.8, Math.max(0, parsed.confidence)) : 0,
      patternFound: typeof parsed.patternFound === 'string' ? parsed.patternFound : undefined,
      actionTip: typeof parsed.actionTip === 'string' ? parsed.actionTip : 'Keep logging and confirm with real measurements.',
      disclaimer: PREDICTION_DISCLAIMER,
    };
  } catch (err) {
    console.error("Prediction Error:", err);
    return {
      forecast: "Pattern estimates are temporarily unavailable — risk cannot be assessed right now. That is not the same as low risk.",
      riskLevel: 'unknown',
      confidence: 0,
      actionTip: "Check your internet connection, or try again later.",
      disclaimer: PREDICTION_DISCLAIMER
    };
  }
}
