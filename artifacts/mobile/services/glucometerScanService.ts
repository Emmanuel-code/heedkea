/**
 * Feature 1 — CGM Camera Scanner
 * Uses Gemini 2.0 Flash Vision to read numeric values off legacy glucometer
 * or blood pressure monitor screens. No Bluetooth required.
 */

export type DeviceType = "glucometer" | "bp_monitor" | "unknown";

export interface GlucometerScanResult {
  success: boolean;
  deviceType: DeviceType;
  primaryValue?: number;   // glucose mg/dL or systolic mmHg
  secondaryValue?: number; // diastolic mmHg (for BP)
  unit?: string;
  confidence: "high" | "medium" | "low";
  rawText?: string;
  errorMessage?: string;
}

const SCAN_PROMPT = `You are a medical device OCR specialist. Analyze this photo of a medical device display screen.

Your tasks:
1. Identify if this is a: glucometer, blood pressure monitor, or unknown device
2. Read the EXACT numeric value(s) shown on the screen
3. For glucose meters: read the single number (e.g. 125, 98, 210)
4. For BP monitors: read systolic/diastolic (e.g. 135/85) and pulse if visible
5. Assess confidence based on image clarity

Return ONLY valid JSON (no markdown, no explanation):
{
  "deviceType": "glucometer" | "bp_monitor" | "unknown",
  "primaryValue": <number or null>,
  "secondaryValue": <number or null for BP diastolic>,
  "unit": "mg/dL" | "mmol/L" | "mmHg" | null,
  "confidence": "high" | "medium" | "low",
  "rawText": "<what you see on screen>"
}

If no readable value found, return: {"deviceType":"unknown","primaryValue":null,"secondaryValue":null,"confidence":"low","rawText":"unreadable"}`;

export async function scanGlucometerDisplay(
  base64Image: string,
  apiKey: string,
  mimeType: string = "image/jpeg"
): Promise<GlucometerScanResult> {
  if (!apiKey) {
    return {
      success: false,
      deviceType: "unknown",
      confidence: "low",
      errorMessage: "API key required. Enable Live Mode in Settings to use device scanning.",
    };
  }

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: SCAN_PROMPT },
                {
                  inlineData: {
                    mimeType,
                    data: base64Image,
                  },
                },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 256,
          },
        }),
      }
    );

    if (!response.ok) {
      throw new Error(`Gemini API error: ${response.status}`);
    }

    const data = await response.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    const cleanJson = rawText.replace(/```json|```/g, "").trim();
    const parsed = JSON.parse(cleanJson);

    if (parsed.primaryValue === null || parsed.primaryValue === undefined) {
      return {
        success: false,
        deviceType: parsed.deviceType ?? "unknown",
        confidence: parsed.confidence ?? "low",
        rawText: parsed.rawText,
        errorMessage:
          "Could not read a number from the screen. Try better lighting or a closer shot.",
      };
    }

    return {
      success: true,
      deviceType: parsed.deviceType ?? "unknown",
      primaryValue: Number(parsed.primaryValue),
      secondaryValue: parsed.secondaryValue ? Number(parsed.secondaryValue) : undefined,
      unit: parsed.unit ?? (parsed.deviceType === "glucometer" ? "mg/dL" : "mmHg"),
      confidence: parsed.confidence ?? "medium",
      rawText: parsed.rawText,
    };
  } catch (err) {
    console.error("GlucometerScanService Error:", err);
    return {
      success: false,
      deviceType: "unknown",
      confidence: "low",
      errorMessage: "Scan failed. Check your internet connection or try a clearer photo.",
    };
  }
}
