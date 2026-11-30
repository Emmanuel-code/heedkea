/**
 * Feature 4 — Burnout Detection Voice Journal
 * Groq Llama 3 analyzes emotional sentiment in voice journal entries
 * and tracks a burnout score over time.
 */

export interface BurnoutEntry {
  id: string;
  timestamp: number;
  transcript: string;
  burnoutScore: number;    // 1–10 (10 = severe burnout)
  sentiment: "positive" | "neutral" | "negative" | "distressed";
  themes: string[];        // e.g. ["fatigue", "frustration", "hopeful"]
  insight: string;         // brief AI response / reflection
}

export interface BurnoutAnalysis {
  entry: BurnoutEntry;
  trendDirection: "improving" | "stable" | "worsening";
  weeklyAverage: number;
  needsIntervention: boolean;
  interventionMessage?: string;
}

function localBurnoutAnalysis(transcript: string): Omit<BurnoutEntry, "id" | "timestamp" | "transcript"> {
  const text = transcript.toLowerCase();

  const negativeWords = ["tired", "exhausted", "frustrated", "hopeless", "pointless", "give up", "can't", "hate", "sick of", "why bother", "depressed", "overwhelmed"];
  const positiveWords = ["good", "great", "happy", "better", "improving", "proud", "managed", "success", "feel well", "motivated"];
  const distressWords = ["emergency", "crisis", "can't cope", "breaking down", "don't care anymore", "what's the point"];

  const negCount = negativeWords.filter((w) => text.includes(w)).length;
  const posCount = positiveWords.filter((w) => text.includes(w)).length;
  const distressCount = distressWords.filter((w) => text.includes(w)).length;

  let score = 4;
  if (distressCount >= 2) score = 9;
  else if (negCount > posCount + 2) score = Math.min(8, 5 + negCount - posCount);
  else if (posCount > negCount) score = Math.max(2, 4 - (posCount - negCount));

  const sentiment: BurnoutEntry["sentiment"] =
    distressCount >= 2 ? "distressed" : negCount > posCount ? "negative" : posCount > negCount ? "positive" : "neutral";

  const themes: string[] = [];
  if (text.includes("tired") || text.includes("exhausted")) themes.push("fatigue");
  if (text.includes("frustrat")) themes.push("frustration");
  if (text.includes("worried") || text.includes("anxious")) themes.push("anxiety");
  if (text.includes("happy") || text.includes("great")) themes.push("positivity");
  if (text.includes("sugar") || text.includes("glucose") || text.includes("insulin")) themes.push("glucose_management");
  if (text.includes("eat") || text.includes("food") || text.includes("diet")) themes.push("diet");
  if (themes.length === 0) themes.push("general");

  const insights: Record<BurnoutEntry["sentiment"], string> = {
    positive: "You sound like you're in a good headspace today. That positive momentum matters.",
    neutral: "Thanks for checking in. Consistency in journaling builds resilience over time.",
    negative: "I hear that things are tough right now. Managing a chronic condition is genuinely hard. You're not alone.",
    distressed: "It sounds like you're really struggling. Please consider reaching out to a loved one, your doctor, or a mental health professional today.",
  };

  return { burnoutScore: score, sentiment, themes, insight: insights[sentiment] };
}

export async function analyzeBurnout(
  transcript: string,
  pastEntries: BurnoutEntry[],
  apiKey: string
): Promise<BurnoutAnalysis> {
  const id = Date.now().toString() + Math.random().toString(36).substr(2, 6);
  const timestamp = Date.now();

  let analysis: Omit<BurnoutEntry, "id" | "timestamp" | "transcript">;

  if (!apiKey || transcript.length < 10) {
    analysis = localBurnoutAnalysis(transcript);
  } else {
    try {
      const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "llama3-70b-8192",
          temperature: 0.3,
          max_tokens: 512,
          messages: [
            {
              role: "system",
              content: `You are a compassionate medical psychology AI. Analyze the emotional state of a chronic disease patient's voice journal entry. 
              
Assess diabetes/health management burnout. Burnout score: 1 (thriving) to 10 (severe burnout/crisis).

Return ONLY valid JSON:
{
  "burnoutScore": <1-10>,
  "sentiment": "positive" | "neutral" | "negative" | "distressed",
  "themes": ["<theme1>", "<theme2>"],
  "insight": "<1-2 warm, empathetic sentences as a response>"
}`,
            },
            {
              role: "user",
              content: `Patient journal entry: "${transcript}"`,
            },
          ],
        }),
      });

      const data = await response.json();
      const text = data?.choices?.[0]?.message?.content ?? "";
      const clean = text.replace(/```json|```/g, "").trim();
      analysis = JSON.parse(clean);
    } catch {
      analysis = localBurnoutAnalysis(transcript);
    }
  }

  const entry: BurnoutEntry = { id, timestamp, transcript, ...analysis };

  // Trend analysis
  const recent = pastEntries.slice(0, 7);
  const avgScore =
    recent.length > 0
      ? recent.reduce((s, e) => s + e.burnoutScore, 0) / recent.length
      : entry.burnoutScore;

  const prevWeekAvg =
    pastEntries.length >= 7
      ? pastEntries.slice(7, 14).reduce((s, e) => s + e.burnoutScore, 0) / 7
      : avgScore;

  const trendDirection: BurnoutAnalysis["trendDirection"] =
    avgScore < prevWeekAvg - 0.5 ? "improving" : avgScore > prevWeekAvg + 0.5 ? "worsening" : "stable";

  const needsIntervention = entry.burnoutScore >= 8 || (trendDirection === "worsening" && avgScore >= 6);

  const interventionMessage = needsIntervention
    ? entry.sentiment === "distressed"
      ? "Your recent journal entries suggest you may be in crisis. Please talk to your doctor or a mental health professional. You deserve support."
      : "Your burnout score has been consistently high this week. It may help to talk to your healthcare team about how you're feeling. You're not alone in this."
    : undefined;

  return { entry, trendDirection, weeklyAverage: Math.round(avgScore * 10) / 10, needsIntervention, interventionMessage };
}
