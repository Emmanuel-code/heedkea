import { ConditionType } from "@/constants/conditions";
import { getTreatmentGuide } from "@/constants/treatmentGuides";

export type ApiMode = "demo" | "live";

export interface AIContext {
  condition: ConditionType | null;
  recentReadings: Array<{ value: number; timestamp: number; type: "glucose" | "bp"; secondary?: number }>;
  adherence: number;
  riskLevel: number;
  userName: string;
}

export interface AIResponse {
  text: string;
  source: "demo" | "live" | "error";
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
        text: `Hi${ctx.userName ? " " + ctx.userName : ""}! I'm your PulseGuard companion. I can help you understand your readings, plan meals, suggest exercise, or explain medications. What would you like to know?`,
        source: "demo",
        suggestions: ["How's my trend?", "Diet tips", "Explain my meds", "Exercise ideas"],
      };

    case "trend": {
      if (!ctx.recentReadings.length) {
        return { text: `${name}log a few readings and I'll spot patterns for you within 24 hours.`, source: "demo" };
      }
      const recent = ctx.recentReadings.slice(0, 5);
      const avg = Math.round(recent.reduce((s, r) => s + r.value, 0) / recent.length);
      if (isBP) {
        const avgDia = Math.round(recent.reduce((s, r) => s + (r.secondary ?? 0), 0) / recent.length);
        const verdict = avg > 140 ? "elevated — discuss with your doctor if it stays high." :
          avg < 90 ? "on the low side — stay hydrated and rise slowly from sitting." : "in a manageable range.";
        return { text: `${name}your last 5 BP readings average ${avg}/${avgDia} mmHg. That's ${verdict}`, source: "demo" };
      }
      const verdict = avg > 180 ? "elevated. Try logging a meal and we can find the trigger together." :
        avg < 70 ? "on the low side — keep fast-acting carbs nearby." : "looking good.";
      return { text: `${name}your last 5 glucose readings average ${avg} mg/dL. That's ${verdict}`, source: "demo" };
    }

    case "medication":
      if (!guide) return { text: `${name}your adherence today is ${ctx.adherence}%.`, source: "demo" };
      return {
        text: `${name}your adherence today is ${ctx.adherence}%. ${ctx.adherence >= 80 ? "Great consistency!" : "Setting reminders for the same time each day helps."} Common ${ctx.condition?.replace("_", " ")} medications include ${guide.medications.slice(0, 3).map((m) => m.name).join(", ")}. Tap a name in the Learn tab for details.`,
        source: "demo",
        suggestions: ["Side effects?", "When to take?", "Diet tips"],
      };

    case "risk": {
      const r = ctx.riskLevel;
      const tier = r < 30 ? "low" : r < 60 ? "moderate" : "elevated";
      const action = r < 30 ? "Keep up the good habits." :
        r < 60 ? "Stay hydrated, stick to your meds, and consider a short walk." :
        "Take a fresh reading, contact your doctor if symptoms appear.";
      return { text: `${name}your current risk is ${r}% (${tier}). ${action}`, source: "demo" };
    }

    case "diet":
      if (!guide) return { text: `${name}focus on whole foods, lean protein, and plenty of vegetables.`, source: "demo" };
      return {
        text: `For ${ctx.condition?.replace("_", " ")}, prioritize: ${guide.diet.encourage.slice(0, 3).join(", ")}. Limit: ${guide.diet.limit.slice(0, 2).join(", ")}. ${guide.diet.tip}`,
        source: "demo",
        suggestions: ["Meal ideas", "What to avoid?", "Snacks"],
      };

    case "exercise":
      if (!guide) return { text: `${name}aim for 150 minutes of moderate activity per week.`, source: "demo" };
      return {
        text: `${guide.exercise.weeklyGoal}. Recommended for you: ${guide.exercise.recommended.slice(0, 3).map((e) => `${e.name} (${e.durationMin} min)`).join(", ")}. ${guide.exercise.caution[0]}.`,
        source: "demo",
        suggestions: ["Best time to exercise?", "Beginner workout"],
      };

    case "symptom":
      if (isBP) {
        return {
          text: `${name}log the symptom in the History tab so we can correlate with BP. Common BP-related symptoms: headache, dizziness, blurred vision. If symptoms feel severe or new, please call your doctor.`,
          source: "demo",
        };
      }
      return {
        text: `${name}log the symptom along with your next glucose reading. Watch for these warning signs: shakiness (low), excessive thirst (high), confusion, or fainting — call for help immediately.`,
        source: "demo",
      };

    case "emergency":
      if (!guide) return { text: "If this is a medical emergency, call your local emergency number now.", source: "demo" };
      return {
        text: `Call emergency services if you experience: ${guide.whenToCall911.slice(0, 3).join("; ")}. Your emergency contact will also be notified by SMS for critical alerts.`,
        source: "demo",
      };

    case "tip":
      return {
        text: GENERIC_TIPS[Math.floor(Math.random() * GENERIC_TIPS.length)],
        source: "demo",
        suggestions: ["How's my trend?", "Diet tips", "Exercise ideas"],
      };

    default:
      return {
        text: `I can help with trends, medications, diet, exercise, symptoms, or emergency guidance. What would you like to explore?`,
        source: "demo",
        suggestions: ["How's my trend?", "Diet tips", "Explain my meds", "Exercise ideas"],
      };
  }
}

async function liveRespond(message: string, ctx: AIContext, apiKey: string): Promise<AIResponse> {
  // Placeholder for live API call (OpenAI/Anthropic/etc.).
  // When the user adds their API key via env var, replace this block with a real fetch.
  // For now, we fall back to demo responses to keep the app fully functional.
  try {
    // Example wiring (commented out — uncomment when API key is added):
    // const res = await fetch("https://api.openai.com/v1/chat/completions", {
    //   method: "POST",
    //   headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    //   body: JSON.stringify({ model: "gpt-4o-mini", messages: [...] }),
    // });
    // const data = await res.json();
    // return { text: data.choices[0].message.content, source: "live" };
    return { ...demoRespond(message, ctx), source: "demo" };
  } catch {
    return { text: "Couldn't reach the AI service. Falling back to local insights.", source: "error" };
  }
}

export async function askAI(
  message: string,
  ctx: AIContext,
  mode: ApiMode,
  apiKey?: string
): Promise<AIResponse> {
  if (mode === "live" && apiKey) {
    return liveRespond(message, ctx, apiKey);
  }
  // Simulate slight thinking delay for natural feel
  await new Promise((r) => setTimeout(r, 350 + Math.random() * 350));
  return demoRespond(message, ctx);
}

export const SUGGESTED_PROMPTS = [
  "How's my trend?",
  "Explain my meds",
  "Diet tips",
  "Exercise ideas",
  "What's my risk?",
  "Any tips?",
];
