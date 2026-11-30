import { ConditionType } from "@/constants/conditions";
import { getTreatmentGuide } from "@/constants/treatmentGuides";

export type ApiMode = "demo" | "live";

export interface AIContext {
  condition: ConditionType | null;
  recentReadings: Array<{ value: number; timestamp: number; type: "glucose" | "bp"; secondary?: number }>;
  adherence: number;
  riskLevel: number;
  userName: string;
  age: number;
  weight: number;
  height: number;
  lowThreshold?: number;
  highThreshold?: number;
  medications?: Array<{ name: string; dosage: string; frequency: string }>;
}

export interface AIResponse {
  text: string;
  source: "local" | "cloud" | "error";
  suggestions?: string[];
}

const GENERIC_TIPS = [
  "Consistency in logging gives the AI more accurate insights.",
  "Small daily wins compound over weeks. Keep going.",
  "Hydration and sleep quietly drive most of your daily readings.",
  "Talk to your doctor about any reading that feels unusual for you.",
];

function classifyIntent(message: string): string {
  const m = message.toLowerCase();
  if (/\btrend|pattern|how am i|doing\b/.test(m)) return "trend";
  if (/\bmedication|meds|pill|adherence|dose\b/.test(m)) return "medication";
  if (/\brisk|forecast|spike|crash\b/.test(m)) return "risk";
  if (/\bdiet|food|eat|meal|carb|sugar|salt|sodium\b/.test(m)) return "diet";
  if (/\bexercise|workout|walk|run|gym|move|activity\b/.test(m)) return "exercise";
  if (/\bsymptom|feel|dizzy|tired|headache|pain|nausea\b/.test(m)) return "symptom";
  if (/\bemergency|911|help|urgent|severe|crisis\b/.test(m)) return "emergency";
  if (/\btip|advice|suggest|help|how do|how can\b/.test(m)) return "tip";
  if (/\bhi|hello|hey|good morning|thanks|thank you\b/.test(m)) return "greeting";
  return "general";
}

function demoRespond(message: string, ctx: AIContext): AIResponse {
  const intent = classifyIntent(message);
  const isBP = ctx.condition === "hypertension" || ctx.condition === "hypotension";
  const guide = ctx.condition ? getTreatmentGuide(ctx.condition) : null;
  const name = ctx.userName ? `${ctx.userName}, ` : "";

  switch (intent) {
    case "greeting":
      return {
        text: `Hi${ctx.userName ? " " + ctx.userName : ""}! I'm your HEEDKEA companion. I can help you understand your readings, plan meals, suggest exercise, or explain medications. What would you like to know?`,
        source: "local",
        suggestions: ["How's my trend?", "Diet tips", "Explain my meds", "Exercise ideas"],
      };

    case "trend": {
      if (!ctx.recentReadings.length) {
        return { text: `${name}log a few readings and I'll spot patterns for you within 24 hours.`, source: "local" };
      }
      const recent = ctx.recentReadings.slice(0, 5);
      const avg = Math.round(recent.reduce((s, r) => s + r.value, 0) / recent.length);
      const lowT = ctx.lowThreshold ?? 70;
      const highT = ctx.highThreshold ?? 180;
      
      if (isBP) {
        const avgDia = Math.round(recent.reduce((s, r) => s + (r.secondary ?? 0), 0) / recent.length);
        const verdict = avg > 140 ? "elevated — discuss with your doctor if it stays high." :
          avg < 90 ? "on the low side — stay hydrated and rise slowly from standing." : "in a manageable range.";
        return { text: `${name}your last 5 BP readings average ${avg}/${avgDia} mmHg. That's ${verdict}`, source: "local" };
      }
      const verdict = avg > highT ? `elevated (above your target of ${highT} mg/dL). Try logging a meal to check triggers.` :
        avg < lowT ? `on the low side (below your target of ${lowT} mg/dL). Keep fast-acting sugar nearby.` : "looking good.";
      return { text: `${name}your last 5 glucose readings average ${avg} mg/dL. That's ${verdict}`, source: "local" };
    }

    case "medication": {
      const medList = ctx.medications && ctx.medications.length > 0
        ? `Your configured medications are: ${ctx.medications.map(m => `${m.name} (${m.dosage})`).join(", ")}.`
        : "No custom medications configured in your profile yet.";
      return {
        text: `${name}your adherence today is ${ctx.adherence}%. ${ctx.adherence >= 80 ? "Great consistency!" : "Setting reminders for the same time each day helps."} ${medList} Common ${ctx.condition?.replace("_", " ")} guidelines recommend strictly sticking to scheduled times.`,
        source: "local",
        suggestions: ["Side effects?", "When to take?", "Diet tips"],
      };
    }

    case "risk": {
      const r = ctx.riskLevel;
      const tier = r < 30 ? "low" : r < 60 ? "moderate" : "elevated";
      const action = r < 30 ? "Keep up the good habits." :
        r < 60 ? "Stay hydrated, stick to your meds, and consider a short walk." :
        "Take a fresh reading, contact your doctor if symptoms appear.";
      return { text: `${name}your current risk is ${r}% (${tier}). ${action}`, source: "local" };
    }

    case "diet":
      if (!guide) return { text: `${name}focus on whole foods, lean protein, and plenty of vegetables.`, source: "local" };
      return {
        text: `For ${ctx.condition?.replace("_", " ")}, prioritize: ${guide.diet.encourage.slice(0, 3).join(", ")}. Limit: ${guide.diet.limit.slice(0, 2).join(", ")}. ${guide.diet.tip}`,
        source: "local",
        suggestions: ["Meal ideas", "What to avoid?", "Snacks"],
      };

    case "exercise":
      if (!guide) return { text: `${name}aim for 150 minutes of moderate activity per week.`, source: "local" };
      return {
        text: `${guide.exercise.weeklyGoal}. Recommended for you: ${guide.exercise.recommended.slice(0, 3).map((e) => `${e.name} (${e.durationMin} min)`).join(", ")}. ${guide.exercise.caution[0]}.`,
        source: "local",
        suggestions: ["Best time to exercise?", "Beginner workout"],
      };

    case "symptom":
      if (isBP) {
        return {
          text: `${name}log the symptom in the History tab so we can correlate with BP. Common BP-related symptoms: headache, dizziness, blurred vision. If symptoms feel severe or new, please call your doctor.`,
          source: "local",
        };
      }
      return {
        text: `${name}log the symptom along with your next glucose reading. Watch for these warning signs: shakiness (low), excessive thirst (high), confusion, or fainting — call for help immediately.`,
        source: "local",
      };

    case "emergency":
      if (!guide) return { text: "If this is a medical emergency, call your local emergency number now.", source: "local" };
      return {
        text: `Call emergency services if you experience: ${guide.whenToCall911.slice(0, 3).join("; ")}. Your emergency contact will also be notified by SMS for critical alerts.`,
        source: "local",
      };

    case "tip":
      return {
        text: GENERIC_TIPS[Math.floor(Math.random() * GENERIC_TIPS.length)],
        source: "local",
        suggestions: ["How's my trend?", "Diet tips", "Exercise ideas"],
      };

    default:
      return {
        text: `I can help with trends, medications, diet, exercise, symptoms, or emergency guidance. What would you like to explore?`,
        source: "local",
        suggestions: ["How's my trend?", "Diet tips", "Explain my meds", "Exercise ideas"],
      };
  }
}

async function liveRespond(message: string, ctx: AIContext, apiKey: string): Promise<AIResponse> {
  // ── Step 1: Query HIPAA-compliant backend AI Proxy ──────────────────────────
  const serverUrl = process.env.EXPO_PUBLIC_API_URL;
  if (serverUrl) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 12000);
      const res = await fetch(`${serverUrl}/api/ai/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message,
          context: ctx,
          clientApiKey: apiKey,
        }),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (res.ok) {
        const data = await res.json();
        return {
          text: data.text,
          source: data.source || "cloud",
          suggestions: data.suggestions || ["Explain my trend", "Diet tips", "Next steps"],
        };
      }
    } catch (e) {
      console.warn("[AIService] Backend AI proxy unreachable, trying direct fallback:", e);
    }
  }

  // ── Step 2: Direct Client Fallback (if server proxy unreachable) ───────────
  try {
    const isBP = ctx.condition === "hypertension" || ctx.condition === "hypotension";
    const conditionName = ctx.condition?.replace("_", " ") || "general health";
    
    // System prompt tailored to the user's specific condition
    const systemPrompt = `You are HEEDKEA, a clinical health companion.
Condition: ${conditionName}. Adherence: ${ctx.adherence}%.
Targets: Low = ${ctx.lowThreshold ?? 70}, High = ${ctx.highThreshold ?? 180}.
Medications: ${ctx.medications && ctx.medications.length > 0 ? ctx.medications.map(m => `${m.name} (${m.dosage})`).join(', ') : 'None'}.
Recent Readings: ${ctx.recentReadings.slice(0, 5).map(r => `${r.type}: ${r.value}${r.secondary ? '/' + r.secondary : ''}`).join(', ')}.

MANDATORY RULES:
- You are an informational decision support tool, NOT a doctor.
- If readings indicate emergency (Glucose > 250 or < 70, or BP > 160/100), strongly recommend clinical evaluation.
- Be concise, empathetic, and evidence-based.`;

    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: "llama-3.3-70b-versatile",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: message }
        ],
        temperature: 0.6,
        max_tokens: 1024,
      }),
    });

    const data = await response.json();
    
    if (data.choices && data.choices[0]) {
      return { 
        text: data.choices[0].message.content, 
        source: "cloud",
        suggestions: ["Explain my trend", "Diet tips", "Next steps"]
      };
    }
    
    throw new Error("Invalid API response");
  } catch (err) {
    console.error("Groq AI Error:", err);
    return { ...demoRespond(message, ctx), source: "error" };
  }
}

export async function askAI(
  message: string,
  ctx: AIContext,
  mode: ApiMode,
  apiKey?: string
): Promise<AIResponse> {
  if (mode === "live" && apiKey) {
    const res = await liveRespond(message, ctx, apiKey);
    return { ...res, source: "cloud" };
  }
  // Simulate slight thinking delay for natural feel
  await new Promise((r) => setTimeout(r, 350 + Math.random() * 350));
  return { ...demoRespond(message, ctx), source: "local" };
}

export async function transcribeAudio(uri: string, apiKey: string): Promise<string> {
  try {
    const formData = new FormData();
    // @ts-ignore - FormData expects a Blob or File, but RN works with this object
    formData.append("file", {
      uri,
      type: "audio/m4a",
      name: "recording.m4a",
    });
    formData.append("model", "distil-whisper-large-v3-en");
    formData.append("response_format", "text");

    const response = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
      },
      body: formData,
    });

    if (!response.ok) {
      const err = await response.text();
      console.error("Transcription API Error:", err);
      throw new Error("Failed to transcribe audio");
    }

    return await response.text();
  } catch (err) {
    console.error("Transcription Error:", err);
    throw err;
  }
}

export interface ParsedLog {
  glucose?: number;
  systolic?: number;
  diastolic?: number;
  food?: string;
  notes?: string;
  success: boolean;
}

export async function parseVoiceLog(transcript: string, apiKey: string): Promise<ParsedLog> {
  try {
    const systemPrompt = `You are a medical data extractor. 
Extract values from the text: glucose (mg/dL), blood pressure (systolic/diastolic), and food/notes.
Respond ONLY in JSON format: {"glucose": 120, "systolic": 120, "diastolic": 80, "food": "apple", "notes": "snack"}.
If a value is missing, use null.`;

    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: "llama-3.3-70b-versatile",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: transcript }
        ],
        temperature: 0,
        response_format: { type: "json_object" }
      }),
    });

    const data = await response.json();
    if (!data.choices || !data.choices[0]) throw new Error("No choices in response");
    
    const content = JSON.parse(data.choices[0].message.content);
    return { ...content, success: true };
  } catch (err) {
    console.warn("AI Voice parsing failed, falling back to local heuristic:", err);
    // Local fallback heuristic
    const m = transcript.toLowerCase();
    const glucoseMatch = m.match(/(\d+)\s*(mg\/dl|mg dl|mmol\/l|mmol l)?/);
    return { 
      glucose: glucoseMatch ? parseInt(glucoseMatch[1]) : undefined,
      success: !!glucoseMatch 
    };
  }
}

export interface FoodAnalysis {
  food: string;
  calories: number;
  carbsGrams: number;
  sodiumMg: number;
  portionSize: string;
  success: boolean;
}

export async function analyzeFoodImage(base64Image: string, apiKey: string): Promise<FoodAnalysis> {
  try {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        contents: [{
          parts: [
            { text: "You are a professional nutritionist. Analyze this meal image. Estimate the food items, total calories, total carbohydrates in grams, total sodium in milligrams, and a brief portion size description. Respond ONLY in JSON format: {\"food\": \"string\", \"calories\": number, \"carbsGrams\": number, \"sodiumMg\": number, \"portionSize\": \"string\"}. Be accurate but conservative with estimates." },
            { inline_data: { mime_type: "image/jpeg", data: base64Image } }
          ]
        }]
      }),
    });

    const data = await response.json();
    if (!data.candidates || !data.candidates[0]) throw new Error("No analysis from Gemini");
    
    const text = data.candidates[0].content.parts[0].text;
    // Clean potential markdown code blocks
    const cleanJson = text.replace(/```json|```/g, "").trim();
    const content = JSON.parse(cleanJson);
    return { ...content, success: true };
  } catch (err) {
    console.error("Gemini Vision Error:", err);
    return { food: "Unknown meal", calories: 0, carbsGrams: 0, sodiumMg: 0, portionSize: "Unknown", success: false };
  }
}

export const SUGGESTED_PROMPTS = [
  "How's my trend?",
  "Explain my meds",
  "Diet tips",
  "Exercise ideas",
  "What's my risk?",
  "Any tips?",
];
