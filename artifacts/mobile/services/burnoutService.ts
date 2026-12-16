import { aiPost } from "@/lib/aiClient";

/**
 * Feature 4 — Burnout Detection Voice Journal
 * Sentiment analysis runs on the api-server AI proxy (audit #6 — no provider
 * key on the client; the legacy apiKey parameter is ignored). A labelled
 * on-device keyword analysis is the fallback when the server is unreachable.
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

export const SELF_HARM_CRISIS_MESSAGE =
  "I'm really glad you said this out loud. You deserve support right now, not later. " +
  "If you might act on thoughts of harming yourself, call your local emergency number now " +
  "or go to the nearest hospital, and tell a trusted person or your caregiver today. " +
  "Please don't stay alone with this — stay with someone you trust and let them help you reach care.";

const SELF_HARM_PATTERNS: RegExp[] = [
  /\bkill (myself|me)\b/, /\bend (my life|it all)\b/, /\btake my (own )?life\b/,
  /\bwant(s|ed)? to die\b/, /\bwish i (was|were) dead\b/, /\bbetter off dead\b/,
  /\bsuicid(e|al)\b/, /\bself[- ]?harm/, /\b(harm|hurt|injure) myself\b/,
  /\bdon'?t want to (live|be alive|exist)\b/, /\bno reason to live\b/,
  /\bno point (in )?living\b/, /\bending my life\b/, /\boverdose on purpose\b/,
];

/** Self-harm language must never score as neutral/positive, whatever any
 *  sentiment model says. Checked before (and overrides) AI + local scoring. */
export function detectSelfHarmRisk(transcript: string): boolean {
  const text = (transcript ?? "").toLowerCase().replace(/[\u2018\u2019]/g, "'");
  return SELF_HARM_PATTERNS.some((re) => re.test(text));
}

function localBurnoutAnalysis(transcript: string): Omit<BurnoutEntry, "id" | "timestamp" | "transcript"> {
  const text = transcript.toLowerCase();
  if (detectSelfHarmRisk(transcript)) {
    return {
      burnoutScore: 10,
      sentiment: "distressed",
      themes: ["self_harm_risk"],
      insight: SELF_HARM_CRISIS_MESSAGE,
    };
  }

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

const SENTIMENTS: ReadonlySet<string> = new Set(["positive", "neutral", "negative", "distressed"]);

/** Validate an AI payload before it can reach the UI (audit: unvalidated
 *  sentiment crashed rendering). Returns null on anything malformed. */
function validateAnalysis(
  raw: unknown
): Omit<BurnoutEntry, "id" | "timestamp" | "transcript"> | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Record<string, unknown>;
  const score = typeof data.burnoutScore === "number" ? data.burnoutScore : NaN;
  if (!Number.isFinite(score)) return null;
  const sentiment = typeof data.sentiment === "string" && SENTIMENTS.has(data.sentiment)
    ? (data.sentiment as BurnoutEntry["sentiment"])
    : null;
  if (!sentiment) return null;
  const themes = Array.isArray(data.themes)
    ? data.themes.filter((t): t is string => typeof t === "string" && t.length > 0).slice(0, 6)
    : [];
  const insight = typeof data.insight === "string" && data.insight.trim() ? data.insight : null;
  if (!insight) return null;
  return {
    burnoutScore: Math.min(10, Math.max(1, Math.round(score))),
    sentiment,
    themes: themes.length > 0 ? themes : ["general"],
    insight,
  };
}

export async function analyzeBurnout(
  transcript: string,
  pastEntries: BurnoutEntry[],
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _legacyApiKeyIgnored?: string
): Promise<BurnoutAnalysis> {
  const id = Date.now().toString() + Math.random().toString(36).slice(2, 8);
  const timestamp = Date.now();

  const selfHarmRisk = detectSelfHarmRisk(transcript);
  let analysis: Omit<BurnoutEntry, "id" | "timestamp" | "transcript"> | null = null;
  // Self-harm: crisis response immediately — no AI round-trip, and no
  // model output may soften it to neutral/positive.
  if (selfHarmRisk) {
    analysis = {
      burnoutScore: 10,
      sentiment: "distressed",
      themes: ["self_harm_risk"],
      insight: SELF_HARM_CRISIS_MESSAGE,
    };
  } else if (transcript.trim().length >= 10) {
    try {
      const data = await aiPost<Record<string, unknown>>(
        "/api/ai/burnout",
        { transcript },
        25_000
      );
      analysis = validateAnalysis(data);
    } catch {
      analysis = null; // fall through to the labelled local analysis
    }
  }
  if (!analysis) analysis = localBurnoutAnalysis(transcript);

  const entry: BurnoutEntry = { id, timestamp, transcript, ...analysis };

  // Trend: only claim a direction when there is a real prior week to compare
  // against. With a handful of entries, "stable" is the honest answer.
  const recent = pastEntries.slice(0, 7);
  const weeklyAverageRaw =
    recent.length > 0
      ? recent.reduce((sum, e) => sum + e.burnoutScore, 0) / recent.length
      : entry.burnoutScore;
  const priorWeek = pastEntries.slice(7, 14);
  const trendDirection: BurnoutAnalysis["trendDirection"] =
    priorWeek.length >= 3
      ? weeklyAverageRaw < priorWeek.reduce((sum, e) => sum + e.burnoutScore, 0) / priorWeek.length - 0.5
        ? "improving"
        : weeklyAverageRaw > priorWeek.reduce((sum, e) => sum + e.burnoutScore, 0) / priorWeek.length + 0.5
          ? "worsening"
          : "stable"
      : "stable";

  const needsIntervention =
    selfHarmRisk ||
    entry.burnoutScore >= 8 || (trendDirection === "worsening" && weeklyAverageRaw >= 6);
  const interventionMessage = needsIntervention
    ? selfHarmRisk
      ? SELF_HARM_CRISIS_MESSAGE
      : entry.sentiment === "distressed"
      ? "Your recent journal entries suggest you may be in crisis. Please talk to your doctor or a mental health professional. You deserve support."
      : "Your burnout score has been consistently high this week. It may help to talk to your healthcare team about how you're feeling. You're not alone in this."
    : undefined;

  return {
    entry,
    trendDirection,
    weeklyAverage: Math.round(weeklyAverageRaw * 10) / 10,
    needsIntervention,
    interventionMessage,
  };
}
