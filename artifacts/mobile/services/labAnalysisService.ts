export interface LabMarker {
  name: string;
  value: string;
  unit: string;
  flag: 'normal' | 'low' | 'high' | 'critical';
  explanation: string;
}

export interface LabAnalysis {
  summary: string;
  markers: LabMarker[];
  physicianNote: string;
  recommendation: string;
  success: boolean;
}

export async function analyzeLabResult(
  base64Data: string,
  mimeType: string,
  apiKey: string
): Promise<LabAnalysis> {
  try {
    const prompt = `You are an expert laboratory technician. Analyze this lab result document.
Extract the key biomarkers (like HbA1c, Cholesterol, Glucose, Creatinine, etc.).
For each marker, provide the name, value, unit, and a flag (normal/low/high/critical) based on typical reference ranges.
Also provide a simple explanation for each and a general summary for the user.
Respond ONLY in JSON format: {
  "summary": "string",
  "markers": [{"name": "string", "value": "string", "unit": "string", "flag": "normal|low|high|critical", "explanation": "string"}],
  "physicianNote": "string (what to ask their doctor)",
  "recommendation": "string"
}`;

    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{
          parts: [
            { text: prompt },
            { inline_data: { mime_type: mimeType, data: base64Data } }
          ]
        }]
      }),
    });

    const data = await response.json();
    const text = data.candidates[0].content.parts[0].text;
    const cleanJson = text.replace(/```json|```/g, "").trim();
    const content = JSON.parse(cleanJson);
    return { ...content, success: true };
  } catch (err) {
    console.error("Lab Analysis Error:", err);
    return {
      summary: "Could not analyze the document.",
      markers: [],
      physicianNote: "Please review the document manually with your doctor.",
      recommendation: "Ensure the document is clear and readable.",
      success: false
    };
  }
}
