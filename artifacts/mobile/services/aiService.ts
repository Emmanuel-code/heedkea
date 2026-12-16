import { ConditionType } from "@/constants/conditions";
import { getTreatmentGuide } from "@/constants/treatmentGuides";
import { aiPost, AiUnavailableError } from "@/lib/aiClient";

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

/**
 * AI runs ONLY through the api-server proxy (audit #6): no provider key is
 * read or sent by the client. The legacy `apiKey` parameters below are kept
 * so existing callers compile, and are deliberately ignored.
 */

const GENERIC_TIPS = [
  "Consistency in logging gives the AI more accurate insights.",
  "Small daily wins compound over weeks. Keep going.",
  "Hydration and sleep quietly drive most of your daily readings.",
  "Talk to your doctor about any reading that feels unusual for you.",
];

function classifyIntent(message: string): string {
  const m = message.toLowerCase();
  // Emergency first, but only on genuinely urgent wording — plain "help"
  // is a tip request, not a crisis.
  if (/\b(emergency|urgent|severe|crisis|fainting|fainted|collapsed|chest pain|can'?t breathe)\b/.test(m)) return "emergency";
  if (/\b(trend|pattern|average|readings?)\b|how am i\b|how (is|are) my\b/.test(m)) return "trend";
  if (/\b(medication|medications|meds|pill|pills|adherence|dose|dosage)\b/.test(m)) return "medication";
  if (/\b(risk|forecast|spike|crash)\b/.test(m)) return "risk";
  if (/\b(diet|food|eat|eating|meal|meals|carb|carbs|sugar|salt|sodium)\b/.test(m)) return "diet";
  if (/\b(exercise|workout|walk|walking|run|running|gym|activity)\b/.test(m)) return "exercise";
  if (/\b(symptom|symptoms|feel|feeling|dizzy|tired|headache|pain|nausea)\b/.test(m)) return "symptom";
  if (/\b(tip|tips|advice|suggest|help)\b|how (do|can) i\b/.test(m)) return "tip";
  if (/\b(hi|hello|hey|thanks|thank you)\b|good (morning|afternoon|evening)\b/.test(m)) return "greeting";
  return "general";
}

function localRespond(message: string, ctx: AIContext): AIResponse {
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
      const readings = ctx.recentReadings;
      if (!readings.length) {
        return { text: `${name}log a few readings first — with no readings logged I cannot describe a trend.`, source: "local" };
      }
      if (readings.length === 1) {
        const only = readings[0];
        const shown = isBP && only.secondary ? `${only.value}/${only.secondary} mmHg` : `${only.value} mg/dL`;
        return {
          text: `${name}you have only one recent reading logged (${shown}), so there is no trend to describe yet. Log a few more over the coming days and patterns will become visible.`,
          source: "local",
        };
      }
      const recent = readings.slice(0, 5);
      const avg = Math.round(recent.reduce((sum, r) => sum + r.value, 0) / recent.length);
      const lowT = ctx.lowThreshold ?? 70;
      const highT = ctx.highThreshold ?? 180;
      const countLabel = recent.length === 2 ? "last 2" : `last ${recent.length}`;

      if (isBP) {
        const withDia = recent.filter((r) => typeof r.secondary === "number");
        const avgDia = withDia.length
          ? Math.round(withDia.reduce((sum, r) => sum + (r.secondary ?? 0), 0) / withDia.length)
          : null;
        const verdict = avg > 140 ? "elevated — discuss with your doctor if it stays high." :
          avg < 90 ? "on the low side — stay hydrated and rise slowly from standing." : "in a manageable range.";
        return { text: `${name}your ${countLabel} BP readings average ${avg}${avgDia !== null ? `/${avgDia}` : ""} mmHg. That's ${verdict}`, source: "local" };
      }
      const verdict = avg > highT ? `elevated (above your target of ${highT} mg/dL). Try logging a meal to check triggers.` :
        avg < lowT ? `on the low side (below your target of ${lowT} mg/dL). Keep fast-acting sugar nearby.` : "within your target range.";
      return { text: `${name}your ${countLabel} glucose readings average ${avg} mg/dL. That's ${verdict}`, source: "local" };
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
        text: `Call emergency services if you experience: ${guide.whenToCallEmergency.slice(0, 3).join("; ")}. Please also alert your emergency contact directly for critical readings.`,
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

async function liveRespond(message: string, ctx: AIContext): Promise<AIResponse> {
  try {
    // Name/weight/height stay on the device; the server re-sanitizes too.
    const { userName: _userName, weight: _weight, height: _height, ...safeContext } = ctx;
    const data = await aiPost<{ text?: unknown; suggestions?: unknown }>(
      "/api/ai/chat",
      { message, context: safeContext },
      25_000,
    );
    if (typeof data.text !== "string" || !data.text.trim()) {
      throw new AiUnavailableError("AI returned an empty response. Please try again.", "ai_bad_response");
    }
    return {
      text: data.text,
      source: "cloud",
      suggestions: Array.isArray(data.suggestions)
        ? data.suggestions.filter((s): s is string => typeof s === "string").slice(0, 4)
        : ["Explain my trend", "Diet tips", "Next steps"],
    };
  } catch (err) {
    // Honest error — never dress canned local text up as an AI answer.
    return {
      text: err instanceof Error ? err.message : "AI unavailable right now. Please try again.",
      source: "error",
    };
  }
}

export async function askAI(
  message: string,
  ctx: AIContext,
  mode: ApiMode,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _legacyApiKeyIgnored?: string
): Promise<AIResponse> {
  if (mode === "demo") return localRespond(message, ctx);
  return liveRespond(message, ctx);
}

export async function transcribeAudio(
  uri: string,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _legacyApiKeyIgnored?: string
): Promise<string> {
  // Read the recording and send it to the server proxy; the Groq key never
  // touches the client.
  const FileSystem = await import("expo-file-system");
  const audioBase64 = await FileSystem.readAsStringAsync(uri, {
    encoding: FileSystem.EncodingType.Base64,
  });
  if (!audioBase64) throw new AiUnavailableError("Recording is empty. Please try again.", "empty_recording");
  const lower = uri.toLowerCase();
  const mimeType = lower.endsWith(".wav")
    ? "audio/wav"
    : lower.endsWith(".mp3")
      ? "audio/mpeg"
      : lower.endsWith(".webm")
        ? "audio/webm"
        : lower.endsWith(".ogg")
          ? "audio/ogg"
          : "audio/m4a";
  const data = await aiPost<{ text?: unknown }>("/api/ai/transcribe", { audioBase64, mimeType }, 45_000);
  if (typeof data.text !== "string") {
    throw new AiUnavailableError("Transcription returned no text. Please try again.", "ai_bad_response");
  }
  return data.text;
}

export interface ParsedLog {
  glucose?: number;
  systolic?: number;
  diastolic?: number;
  food?: string;
  notes?: string;
  success: boolean;
  errorMessage?: string;
}

const MMOL_TO_MGDL = 18.0182;

function plausibleGlucoseMgDl(value: number): boolean {
  return Number.isFinite(value) && value >= 10 && value <= 1000;
}

/**
 * Local fallback parser: only accepts numbers that are clearly labelled as
 * glucose/BP (the old version took the first number in the sentence, so
 * "I ate 2 apples" logged glucose 2). mmol/L is converted to mg/dL.
 */
function parseVoiceLogLocally(transcript: string): ParsedLog {
  const m = transcript.toLowerCase();
  const result: ParsedLog = { success: false };

  const bp = m.match(/\b(?:bp|blood pressure)\D{0,20}?(\d{2,3})\s*(?:\/|over)\s*(\d{2,3})\b/);
  if (bp) {
    const systolic = parseInt(bp[1], 10);
    const diastolic = parseInt(bp[2], 10);
    if (systolic >= 30 && systolic <= 350 && diastolic >= 15 && diastolic <= 250 && systolic > diastolic) {
      result.systolic = systolic;
      result.diastolic = diastolic;
      result.success = true;
    }
  }

  const glucose =
    m.match(/\b(?:glucose|sugar|reading)\D{0,20}?(\d+(?:\.\d+)?)\s*(mmol\/l|mmol|mg\/dl|mg)?\b/) ??
    m.match(/\b(\d+(?:\.\d+)?)\s*(mmol\/l|mg\/dl)\b/);
  if (glucose) {
    const raw = parseFloat(glucose[1]);
    const unit = glucose[2] ?? "";
    // A bare small decimal with no unit is ambiguous — refuse to guess.
    if (unit.startsWith("mmol")) {
      const converted = Math.round(raw * MMOL_TO_MGDL);
      if (plausibleGlucoseMgDl(converted)) {
        result.glucose = converted;
        result.success = true;
      }
    } else if (unit.startsWith("mg") || Number.isInteger(raw)) {
      if (plausibleGlucoseMgDl(raw)) {
        result.glucose = Math.round(raw);
        result.success = true;
      }
    }
  }
  return result;
}

export async function parseVoiceLog(
  transcript: string,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _legacyApiKeyIgnored?: string
): Promise<ParsedLog> {
  try {
    const data = await aiPost<Record<string, unknown>>("/api/ai/parse-voice", { transcript }, 20_000);
    const result: ParsedLog = { success: false };
    const glucose = typeof data.glucose === "number" ? data.glucose : null;
    const unit = typeof data.glucoseUnit === "string" ? data.glucoseUnit : null;
    if (glucose !== null) {
      const mgDl = unit === "mmol/L" ? Math.round(glucose * MMOL_TO_MGDL) : Math.round(glucose);
      if (plausibleGlucoseMgDl(mgDl)) {
        result.glucose = mgDl;
        result.success = true;
      }
    }
    const systolic = typeof data.systolic === "number" ? Math.round(data.systolic) : null;
    const diastolic = typeof data.diastolic === "number" ? Math.round(data.diastolic) : null;
    if (
      systolic !== null &&
      diastolic !== null &&
      systolic >= 30 && systolic <= 350 &&
      diastolic >= 15 && diastolic <= 250 &&
      systolic > diastolic
    ) {
      result.systolic = systolic;
      result.diastolic = diastolic;
      result.success = true;
    }
    if (typeof data.food === "string" && data.food) result.food = data.food;
    if (typeof data.notes === "string" && data.notes) result.notes = data.notes;
    return result;
  } catch {
    // Server unavailable: labelled local parsing only, no invented values.
    return parseVoiceLogLocally(transcript);
  }
}

export interface FoodAnalysis {
  food: string;
  calories: number;
  carbsGrams: number;
  sodiumMg: number;
  portionSize: string;
  success: boolean;
  errorMessage?: string;
}

export async function analyzeFoodImage(
  base64Image: string,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _legacyApiKeyIgnored?: string,
  mimeType?: string
): Promise<FoodAnalysis> {
  try {
    const data = await aiPost<Record<string, unknown>>(
      "/api/ai/vision",
      { kind: "food", base64Data: base64Image, mimeType: mimeType || "image/jpeg" },
      40_000,
    );
    const food = typeof data.food === "string" && data.food ? data.food : null;
    const calories = typeof data.calories === "number" ? data.calories : NaN;
    const carbsGrams = typeof data.carbsGrams === "number" ? data.carbsGrams : NaN;
    const sodiumMg = typeof data.sodiumMg === "number" ? data.sodiumMg : NaN;
    if (!food || !Number.isFinite(calories) || !Number.isFinite(carbsGrams)) {
      return {
        food: "Unknown meal",
        calories: 0,
        carbsGrams: 0,
        sodiumMg: 0,
        portionSize: "Unknown",
        success: false,
        errorMessage: "Could not read the meal from that photo. Try a clearer shot or enter it manually.",
      };
    }
    return {
      food,
      calories: Math.max(0, Math.round(calories)),
      carbsGrams: Math.max(0, Math.round(carbsGrams)),
      sodiumMg: Number.isFinite(sodiumMg) ? Math.max(0, Math.round(sodiumMg)) : 0,
      portionSize: typeof data.portionSize === "string" && data.portionSize ? data.portionSize : "1 portion",
      success: true,
    };
  } catch (err) {
    return {
      food: "Unknown meal",
      calories: 0,
      carbsGrams: 0,
      sodiumMg: 0,
      portionSize: "Unknown",
      success: false,
      errorMessage: err instanceof Error ? err.message : "Meal scan unavailable right now.",
    };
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
