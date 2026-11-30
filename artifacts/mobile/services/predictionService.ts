import { ConditionType } from "@/constants/conditions";

export interface Prediction {
  forecast: string;
  riskLevel: 'low' | 'moderate' | 'elevated' | 'critical';
  confidence: number;
  patternFound?: string;
  actionTip: string;
}

export async function generatePrediction(
  condition: ConditionType,
  readings: any[],
  apiKey: string
): Promise<Prediction> {
  if (readings.length < 5) {
    return {
      forecast: "Insufficient data to predict. Keep logging!",
      riskLevel: 'low',
      confidence: 0,
      actionTip: "Log at least 5 readings to unlock AI forecasting."
    };
  }

  try {
    const prompt = `You are a medical predictive analyst. Analyze these recent readings for a ${condition.replace('_', ' ')} patient:
${JSON.stringify(readings.slice(0, 20))}

Predict the most likely challenge for the next 24 hours. 
Consider time of day patterns and value stability.
Respond ONLY in JSON: {"forecast": "string", "riskLevel": "low|moderate|elevated|critical", "confidence": 0-1, "patternFound": "string", "actionTip": "string"}`;

    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }]
      }),
    });

    const data = await response.json();
    const text = data.candidates[0].content.parts[0].text;
    const cleanJson = text.replace(/```json|```/g, "").trim();
    return JSON.parse(cleanJson);
  } catch (err) {
    console.error("Prediction Error:", err);
    return {
      forecast: "AI forecasting is temporarily unavailable.",
      riskLevel: 'low',
      confidence: 0,
      actionTip: "Check your internet connection or API key."
    };
  }
}
