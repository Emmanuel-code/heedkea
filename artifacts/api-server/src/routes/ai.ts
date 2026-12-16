import { Router, type Response } from "express";
import { logger } from "../lib/logger.js";
import {
  asyncHandler,
  boundedString,
  fetchWithTimeout,
  rateLimit,
  requireAuth,
  requirePro,
} from "../lib/security.js";

const router = Router();

/**
 * AI proxy (audit #5/#6). Provider keys live ONLY on the server:
 * GROQ_API_KEY for chat/voice/drug/burnout, GEMINI_API_KEY for vision —
 * separate slots, never accepted from the client (any clientApiKey field
 * sent by old builds is ignored). When a key is missing the route returns
 * an honest 503 "AI unavailable — server not configured" instead of a
 * canned answer dressed up as AI. The two deterministic features (drug
 * formulary, digital-twin heuristic) still run and label themselves.
 *
 * Auth (audit P0): a Supabase JWT is REQUIRED on every route — no
 * anonymous path (that was an open proxy billed to the server keys;
 * local-mode users sign in to use AI). PRO features (chat, lab, meal
 * vision, voice transcribe/parse — matching lib/purchases.ts
 * PRO_FEATURES) additionally require a server-verified entitlement via
 * requirePro; glucometer/BP vision, drug check, digital twin and burnout
 * stay free for signed-in users. Limits are per user account.
 */

const GROQ_CHAT_MODEL = process.env.GROQ_CHAT_MODEL || "llama-3.3-70b-versatile";
const GROQ_TRANSCRIBE_MODEL = process.env.GROQ_TRANSCRIBE_MODEL || "whisper-large-v3-turbo";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-2.0-flash";

// Per-account hourly caps (auth runs first, so the limiter keys by user id).
const aiLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  maxAuthed: 60,
  message: "AI request limit reached for this hour. Please wait and try again.",
});
const visionLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  maxAuthed: 30,
  message: "Scan limit reached for this hour. Please wait and try again.",
});
const transcribeLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  maxAuthed: 30,
  message: "Voice transcription limit reached for this hour. Please wait and try again.",
});

const aiAuth = requireAuth("Sign in to use AI features. AI needs a HEEDKEA account.");

function aiNotConfigured(res: Response, provider: "Groq" | "Gemini") {
  return res.status(503).json({
    ok: false,
    success: false,
    error: "ai_not_configured",
    message: `AI unavailable — server not configured (${provider} key missing on the server).`,
  });
}

function badPayload(res: Response, message: string) {
  return res.status(400).json({ ok: false, success: false, error: "invalid_payload", message });
}

class UpstreamError extends Error {}

async function groqChat(args: {
  system: string;
  user: string;
  temperature?: number;
  maxTokens?: number;
  json?: boolean;
}): Promise<string> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) throw new UpstreamError("not_configured");
  const resp = await fetchWithTimeout(
    "https://api.groq.com/openai/v1/chat/completions",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: GROQ_CHAT_MODEL,
        messages: [
          { role: "system", content: args.system },
          { role: "user", content: args.user },
        ],
        temperature: args.temperature ?? 0.5,
        max_tokens: args.maxTokens ?? 1024,
        ...(args.json ? { response_format: { type: "json_object" } } : {}),
      }),
    },
    20_000,
  );
  if (!resp.ok) {
    logger.warn({ status: resp.status }, "Groq chat request rejected");
    throw new UpstreamError(`groq_http_${resp.status}`);
  }
  const data: unknown = await resp.json().catch(() => null);
  const text = (data as { choices?: Array<{ message?: { content?: unknown } }> })?.choices?.[0]?.message
    ?.content;
  if (typeof text !== "string" || text.trim().length === 0) {
    throw new UpstreamError("groq_empty_response");
  }
  return text;
}

async function geminiVision(args: {
  prompt: string;
  base64Data: string;
  mimeType: string;
  maxTokens?: number;
}): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new UpstreamError("not_configured");
  const resp = await fetchWithTimeout(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent`,
    {
      method: "POST",
      // Key in header, not the URL query string (URLs end up in logs).
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: args.prompt },
              { inline_data: { mime_type: args.mimeType, data: args.base64Data } },
            ],
          },
        ],
        generationConfig: { temperature: 0.2, maxOutputTokens: args.maxTokens ?? 1024 },
      }),
    },
    30_000,
  );
  if (!resp.ok) {
    logger.warn({ status: resp.status }, "Gemini vision request rejected");
    throw new UpstreamError(`gemini_http_${resp.status}`);
  }
  const data: unknown = await resp.json().catch(() => null);
  const text = (
    data as { candidates?: Array<{ content?: { parts?: Array<{ text?: unknown }> } }> }
  )?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (typeof text !== "string" || text.trim().length === 0) {
    throw new UpstreamError("gemini_empty_response");
  }
  return text;
}

function parseJsonObject(text: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(text.replace(/```json|```/g, "").trim());
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function upstreamFailure(res: Response, err: unknown, what: string) {
  logger.warn({ err: err instanceof Error ? err.message : String(err) }, `${what} failed`);
  return res.status(502).json({
    ok: false,
    success: false,
    error: "ai_upstream_failed",
    message: "AI unavailable right now. Please try again in a moment.",
  });
}

// ─── Chat ────────────────────────────────────────────────────────────────────

export interface ClinicalContext {
  condition?: string | null;
  recentReadings?: Array<{ value: number; timestamp: number; type: "glucose" | "bp"; secondary?: number }>;
  adherence?: number;
  riskLevel?: number;
  userName?: string;
  age?: number;
  weight?: number;
  height?: number;
  lowThreshold?: number;
  highThreshold?: number;
  medications?: Array<{ name: string; dosage: string; frequency: string }>;
}

function num(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === "number" && Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, n));
}

/** Validate/coerce client context; name/weight/height are never forwarded. */
function sanitizeContext(raw: unknown): Required<Omit<ClinicalContext, "userName" | "weight" | "height">> {
  const ctx = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const readings = Array.isArray(ctx.recentReadings) ? ctx.recentReadings.slice(0, 10) : [];
  const medications = Array.isArray(ctx.medications) ? ctx.medications.slice(0, 30) : [];
  return {
    condition: boundedString(ctx.condition, 60),
    recentReadings: readings
      .filter((r): r is Record<string, unknown> => Boolean(r) && typeof r === "object")
      .map((r) => ({
        value: num(r.value, 0, 0, 2000),
        timestamp: num(r.timestamp, 0, 0, Number.MAX_SAFE_INTEGER),
        type: r.type === "bp" ? ("bp" as const) : ("glucose" as const),
        secondary: typeof r.secondary === "number" ? num(r.secondary, 0, 0, 500) : undefined,
      })),
    adherence: num(ctx.adherence, 100, 0, 100),
    riskLevel: num(ctx.riskLevel, 0, 0, 100),
    age: num(ctx.age, 0, 0, 130),
    lowThreshold: num(ctx.lowThreshold, 70, 20, 400),
    highThreshold: num(ctx.highThreshold, 180, 50, 600),
    medications: medications
      .filter((m): m is Record<string, unknown> => Boolean(m) && typeof m === "object")
      .map((m) => ({
        name: boundedString(m.name, 80) ?? "medication",
        dosage: boundedString(m.dosage, 40) ?? "",
        frequency: boundedString(m.frequency, 40) ?? "",
      })),
  };
}

router.post(
  "/ai/chat",
  aiAuth,
  requirePro("AI companion chat"),
  aiLimit,
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const message = boundedString(body.message, 4000);
    if (!message) return badPayload(res, "message is required.");
    if (!process.env.GROQ_API_KEY) return aiNotConfigured(res, "Groq");

    const ctx = sanitizeContext(body.context);
    const condition = (ctx.condition ?? "chronic health management").replace(/_/g, " ");
    const systemPrompt = `You are HEEDKEA, a health companion for ${condition}.
Profile: ${ctx.age ? `${Math.round(ctx.age)} years old` : "adult"}; targets low=${ctx.lowThreshold}, high=${ctx.highThreshold}; adherence ${Math.round(ctx.adherence)}%.
Medications: ${ctx.medications.map((m) => `${m.name} (${m.dosage})`).join(", ") || "none documented"}.
Recent readings: ${
      ctx.recentReadings
        .slice(0, 5)
        .map((r) => `${r.type}: ${r.value}${r.secondary ? `/${r.secondary}` : ""}`)
        .join(", ") || "none logged"
    }.

RULES:
1. Informational only. Do NOT diagnose or change medication doses.
2. If glucose is below 70 mg/dL or above 250 mg/dL, or BP above 180/120 mmHg, advise urgent clinical contact or the local emergency number (112 in Ghana).
3. Be concise, empathetic and evidence-based. Do not claim to predict future readings.`;

    try {
      const text = await groqChat({ system: systemPrompt, user: message, temperature: 0.5 });
      return res.json({
        ok: true,
        text,
        source: "cloud",
        suggestions: ["Explain my trend", "Diet advice", "Medication tips"],
      });
    } catch (err) {
      return upstreamFailure(res, err, "AI chat");
    }
  }),
);

// ─── Drug interactions ───────────────────────────────────────────────────────

const FORMULARY_INTERACTIONS = [
  { drugs: ["warfarin", "aspirin"], severity: "major", description: "Both increase bleeding risk. Combined use significantly elevates risk of serious hemorrhage.", recommendation: "Avoid combination unless prescribed by a specialist. Monitor INR closely." },
  { drugs: ["metformin", "alcohol"], severity: "moderate", description: "Alcohol combined with metformin increases risk of lactic acidosis.", recommendation: "Limit alcohol consumption significantly while taking metformin." },
  { drugs: ["lisinopril", "ibuprofen"], severity: "moderate", description: "NSAIDs can reduce antihypertensive efficacy of ACE inhibitors and precipitate renal compromise.", recommendation: "Use acetaminophen instead. Avoid chronic NSAID therapy." },
  { drugs: ["lisinopril", "potassium"], severity: "major", description: "ACE inhibitors elevate serum potassium. Co-administration with potassium risks life-threatening hyperkalemia.", recommendation: "Avoid potassium supplementation unless monitored by nephrologist." },
  { drugs: ["spironolactone", "lisinopril"], severity: "major", description: "Dual blockade of aldosterone pathway carries elevated risk of severe hyperkalemia.", recommendation: "Frequent potassium and creatinine monitoring is mandatory." },
  { drugs: ["metformin", "iodinated contrast"], severity: "major", description: "Contrast-induced nephropathy can lead to severe metformin accumulation and lactic acidosis.", recommendation: "Hold metformin 48 hours prior to contrast imaging; verify baseline renal labs before resumption." },
  { drugs: ["insulin", "alcohol"], severity: "major", description: "Alcohol blocks hepatic gluconeogenesis, producing prolonged and unpredictable hypoglycemia.", recommendation: "Do not consume alcohol on an empty stomach. Ensure carbohydrate ingestion." },
  { drugs: ["glipizide", "fluconazole"], severity: "major", description: "CYP2C9 inhibition by fluconazole markedly increases sulfonylurea levels, causing profound hypoglycemia.", recommendation: "Monitor glucose closely; dose reduction is typically required." },
  { drugs: ["empagliflozin", "furosemide"], severity: "moderate", description: "Combined osmotic and loop diuresis elevates dehydration and acute orthostatic hypotension risk.", recommendation: "Ensure adequate fluid intake and monitor daily sitting/standing BP." },
  { drugs: ["metoprolol", "insulin"], severity: "moderate", description: "Beta-blockers blunt autonomic signs of hypoglycemia (tremor, palpitations), masking acute lows.", recommendation: "Rely on scheduled fingersticks rather than symptoms." },
  { drugs: ["clopidogrel", "omeprazole"], severity: "major", description: "Omeprazole inhibits CYP2C19 activation of clopidogrel, increasing thrombotic risk.", recommendation: "Switch to pantoprazole or famotidine per physician consultation." },
  { drugs: ["amlodipine", "simvastatin"], severity: "moderate", description: "Amlodipine increases systemic simvastatin exposure, elevating myopathy risk.", recommendation: "Limit simvastatin to 20mg daily or switch to atorvastatin/rosuvastatin." },
] as const;

const DRUG_DISCLAIMER =
  "Non-diagnostic information only. This check cannot confirm a combination is safe — always consult your prescribing physician or pharmacist before starting, adjusting, or stopping medications.";

/** Whole-word/phrase match — "aspirin" must not match inside another word. */
export function mentionsDrug(text: string, drug: string): boolean {
  const escaped = drug.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${escaped}\\b`, "i").test(text);
}

export function formularyCheck(newDrug: string, existingDrugs: string[]) {
  const interactions: Array<{
    drug1: string;
    drug2: string;
    severity: string;
    description: string;
    recommendation: string;
  }> = [];
  for (const known of FORMULARY_INTERACTIONS) {
    const [d1, d2] = known.drugs;
    // The pair must actually cross new ↔ existing, in either order. The old
    // substring version matched e.g. new=warfarin against existing=warfarin.
    const matchedExisting =
      (mentionsDrug(newDrug, d1) && existingDrugs.find((e) => mentionsDrug(e, d2))) ||
      (mentionsDrug(newDrug, d2) && existingDrugs.find((e) => mentionsDrug(e, d1)));
    if (matchedExisting) {
      interactions.push({
        drug1: newDrug,
        drug2: matchedExisting,
        severity: known.severity,
        description: known.description,
        recommendation: known.recommendation,
      });
    }
  }
  return interactions;
}

const LIMITED_SUMMARY =
  "This check only covers a small built-in list of well-known interactions. Finding nothing here does NOT mean the combination is safe — ask your pharmacist or prescriber before starting it.";

router.post(
  "/ai/drug-interactions",
  aiAuth,
  aiLimit,
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const newDrug = boundedString(body.newDrug, 120);
    if (!newDrug) return badPayload(res, "newDrug is required.");
    const existingDrugs = Array.isArray(body.existingDrugs)
      ? body.existingDrugs
          .map((d) => boundedString(d, 120))
          .filter((d): d is string => Boolean(d))
          .slice(0, 30)
      : [];

    const formulary = formularyCheck(newDrug, existingDrugs);
    const respond = (interactions: typeof formulary, source: string, summary: string) =>
      res.json({
        ok: true,
        success: true,
        newDrug,
        existingDrugs,
        interactions,
        hasSeriousInteractions: interactions.some(
          (i) => i.severity === "major" || i.severity === "contraindicated",
        ),
        disclaimer: DRUG_DISCLAIMER,
        summary,
        source,
      });

    if (formulary.length > 0) {
      return respond(
        formulary,
        "formulary",
        `${formulary.length} known interaction(s) detected for ${newDrug}. Review the warnings below and talk to your prescriber or pharmacist before starting it.`,
      );
    }
    if (!process.env.GROQ_API_KEY || existingDrugs.length === 0) {
      return respond([], "formulary", LIMITED_SUMMARY);
    }

    try {
      const text = await groqChat({
        system: `You are a clinical pharmacist assistant. Analyze drug-drug interactions between a new drug and current medications.
Return ONLY valid JSON: {"interactions":[{"drug1":string,"drug2":string,"severity":"minor"|"moderate"|"major"|"contraindicated","description":string,"recommendation":string}]}
Only list interactions you are confident about. An empty list means none found, not that the combination is proven safe.`,
        user: `New medication: ${newDrug}\nCurrent medications: ${existingDrugs.join(", ")}`,
        temperature: 0.1,
        json: true,
      });
      const parsed = parseJsonObject(text);
      const rawList = Array.isArray(parsed?.interactions) ? parsed.interactions : [];
      const severities = new Set(["minor", "moderate", "major", "contraindicated"]);
      const interactions = rawList
        .filter((i): i is Record<string, unknown> => Boolean(i) && typeof i === "object")
        .map((i) => ({
          drug1: boundedString(i.drug1, 120) ?? newDrug,
          drug2: boundedString(i.drug2, 120) ?? "",
          severity: severities.has(String(i.severity)) ? String(i.severity) : "moderate",
          description: boundedString(i.description, 600) ?? "",
          recommendation: boundedString(i.recommendation, 600) ?? "",
        }))
        .filter((i) => i.drug2 && i.description)
        .slice(0, 20);
      return respond(
        interactions,
        "cloud",
        interactions.length > 0
          ? `${interactions.length} possible interaction(s) found for ${newDrug}. Review below and confirm with your prescriber or pharmacist.`
          : LIMITED_SUMMARY,
      );
    } catch (err) {
      logger.warn({ err: err instanceof Error ? err.message : String(err) }, "AI drug check failed; formulary only");
      return respond([], "formulary", `The AI check is unavailable right now. ${LIMITED_SUMMARY}`);
    }
  }),
);

// ─── Digital twin (deterministic heuristic — labelled as such) ──────────────

router.post(
  "/ai/digital-twin",
  aiAuth,
  aiLimit,
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const scenarioRaw =
      body.scenario && typeof body.scenario === "object" ? (body.scenario as Record<string, unknown>) : {};
    const scenario = {
      carbsGrams: num(scenarioRaw.carbsGrams, 45, 0, 300),
      exerciseMinutes: num(scenarioRaw.exerciseMinutes, 20, 0, 300),
      sleepHours: num(scenarioRaw.sleepHours, 7, 0, 16),
      medicationTaken: scenarioRaw.medicationTaken !== false,
      stressLevel: num(scenarioRaw.stressLevel, 2, 1, 5),
      mealType: boundedString(scenarioRaw.mealType, 30) ?? "medium",
      timeOfDay: boundedString(scenarioRaw.timeOfDay, 30) ?? "afternoon",
    };
    const condition = boundedString(body.condition, 60) ?? "type_2_diabetes";
    const baseline = num(body.baselineValue, 120, 30, 600);

    const disclaimer =
      "Educational simulation only — a simple heuristic, not a prediction of your actual readings. Do not use for medication or insulin dosing.";
    const carbEffect = scenario.carbsGrams * 1.2;
    const exerciseEffect = -(scenario.exerciseMinutes * 1.5);
    const medicationEffect = scenario.medicationTaken ? -15 : 10;
    const stressEffect = (scenario.stressLevel - 1) * 8;

    const predictions: Array<{ hourOffset: number; predictedValue: number; confidence: number }> = [];
    let peakOffset = 0;
    for (let h = 0; h <= 8; h++) {
      let offset = 0;
      if (h === 1) offset = carbEffect * 0.6;
      else if (h === 2) offset = carbEffect * 0.4 + exerciseEffect * 0.3;
      else if (h === 3) offset = medicationEffect + exerciseEffect * 0.4 + carbEffect * 0.2;
      else if (h === 4) offset = stressEffect * 0.5 + exerciseEffect * 0.3;
      else if (h >= 5) offset = peakOffset * (1 - (h - 4) * 0.2);
      if (h <= 4) peakOffset = offset;
      const val = Math.max(50, Math.min(400, Math.round(baseline + offset)));
      predictions.push({ hourOffset: h, predictedValue: val, confidence: h < 3 ? 0.6 : 0.4 });
    }
    const values = predictions.map((p) => p.predictedValue);
    const peak = Math.max(...values);
    const trough = Math.min(...values);
    const peakHour = predictions.findIndex((p) => p.predictedValue === peak);
    const troughHour = predictions.findIndex((p) => p.predictedValue === trough);
    const overallRisk: "safe" | "caution" | "danger" =
      peak > 250 || trough < 60 ? "danger" : peak > 180 || trough < 80 ? "caution" : "safe";

    return res.json({
      ok: true,
      success: true,
      source: "local-heuristic",
      scenario,
      condition,
      baselineValue: baseline,
      predictions,
      peakValue: peak,
      peakHour,
      troughValue: trough,
      troughHour,
      overallRisk,
      disclaimer,
      narrative:
        overallRisk === "safe"
          ? "This rough simulation stays in a stable range. It is not a prediction — keep checking with your meter."
          : overallRisk === "caution"
            ? `This rough simulation ${peak > 180 ? "rises above 180" : "dips below 80"} around hour ${peak > 180 ? peakHour : troughHour}. Check with your meter rather than trusting the simulation.`
            : `This rough simulation reaches extreme values (${peak > 250 ? "high spike" : "low crash"}). Treat it as a prompt to check your real reading and talk to your clinician.`,
      actionTips:
        overallRisk === "safe"
          ? ["Continue your daily routine.", "Maintain adequate hydration."]
          : peak > 180
            ? ["Consider smaller carb portions or higher fiber.", "A 15-minute post-meal walk can help."]
            : ["Keep fast-acting carbohydrates on hand.", "Re-check glucose with a meter."],
    });
  }),
);

// ─── Vision: meal scan / lab analysis / glucometer OCR ──────────────────────

const VISION_PROMPTS: Record<string, { prompt: string; maxTokens: number }> = {
  food: {
    prompt:
      'You are a nutritionist. Analyze this meal image. Estimate the food items, total calories, total carbohydrates in grams, total sodium in milligrams, and a brief portion size. Respond ONLY in JSON: {"food":"string","calories":number,"carbsGrams":number,"sodiumMg":number,"portionSize":"string"}. Be conservative with estimates.',
    maxTokens: 512,
  },
  lab: {
    prompt: `You are an expert laboratory technician. Analyze this lab result document.
Extract the key biomarkers (like HbA1c, Cholesterol, Glucose, Creatinine, etc.).
For each marker, provide the name, value, unit, and a flag (normal/low/high/critical) based on typical reference ranges, with a simple explanation.
Respond ONLY in JSON: {"summary":"string","markers":[{"name":"string","value":"string","unit":"string","flag":"normal|low|high|critical","explanation":"string"}],"physicianNote":"string (what to ask their doctor)","recommendation":"string"}`,
    maxTokens: 2048,
  },
  glucometer: {
    prompt: `You are a medical device OCR specialist. Analyze this photo of a medical device display.
Identify the device (glucometer, bp_monitor, or unknown), read the exact numeric value(s) shown, and report the unit printed on screen (mg/dL, mmol/L, or mmHg; null if not visible). For BP monitors read systolic/diastolic.
Respond ONLY in JSON: {"deviceType":"glucometer|bp_monitor|unknown","primaryValue":number|null,"secondaryValue":number|null,"unit":"mg/dL|mmol/L|mmHg"|null,"confidence":"high|medium|low","rawText":"string"}`,
    maxTokens: 512,
  },
};

// HEIC/HEIF accepted and passed to Gemini (it supports them); rejecting
// iPhone photos with an opaque 400 was a scan-breaker.
const VISION_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "application/pdf",
]);
const MAX_BASE64_CHARS = 6_000_000; // ~4.5 MB decoded; matches client imagePrep cap, 7 MB AI JSON cap is the outer bound

async function handleVision(kind: string, reqBody: unknown, res: Response) {
  const spec = VISION_PROMPTS[kind];
  if (!spec) return badPayload(res, "kind must be one of: food, lab, glucometer.");
  const body = (reqBody ?? {}) as Record<string, unknown>;
  const base64Data = typeof body.base64Data === "string" ? body.base64Data : "";
  const mimeType = (boundedString(body.mimeType, 60) ?? "image/jpeg").toLowerCase().split(";")[0].trim();
  if (!base64Data) return badPayload(res, "base64Data is required.");
  if (base64Data.length > MAX_BASE64_CHARS) {
    return res.status(413).json({
      ok: false,
      success: false,
      error: "payload_too_large",
      message: "Image is too large (scans accept up to about 4.5 MB). Try a smaller or compressed photo.",
    });
  }
  if (!/^[A-Za-z0-9+/=\s]+$/.test(base64Data.slice(0, 4096))) {
    return badPayload(res, "base64Data is not valid base64.");
  }
  if (!VISION_MIME_TYPES.has(mimeType)) {
    return res.status(415).json({
      ok: false,
      success: false,
      error: "unsupported_media_type",
      message: `Unsupported file type "${mimeType}". Use a JPEG, PNG, WebP or HEIC photo${kind === "lab" ? ", or a PDF" : ""}.`,
    });
  }
  if (mimeType === "application/pdf" && kind !== "lab") {
    return res.status(415).json({
      ok: false,
      success: false,
      error: "unsupported_media_type",
      message: "PDF documents are only supported for lab analysis. Use a JPEG, PNG, WebP or HEIC photo.",
    });
  }
  if (!process.env.GEMINI_API_KEY) return aiNotConfigured(res, "Gemini");

  try {
    const text = await geminiVision({
      prompt: spec.prompt,
      base64Data,
      mimeType,
      maxTokens: spec.maxTokens,
    });
    const parsed = parseJsonObject(text);
    if (!parsed) return upstreamFailure(res, new Error("vision_unparseable"), "AI vision");
    return res.json({ ok: true, success: true, source: "cloud", ...parsed });
  } catch (err) {
    return upstreamFailure(res, err, "AI vision");
  }
}

router.post(
  "/ai/vision",
  aiAuth,
  visionLimit,
  asyncHandler(async (req, res, next) => {
    const kind = boundedString((req.body as Record<string, unknown>)?.kind, 30) ?? "";
    // Meal scan is PRO; glucometer/BP screen scan stays free (signed-in).
    // Lab via this route is PRO too, same as the /ai/lab alias.
    if (kind === "food" || kind === "lab") {
      return requirePro(kind === "food" ? "AI meal scan" : "Lab result AI analysis")(
        req, res, () => handleVision(kind, req.body, res).catch(next),
      );
    }
    return handleVision(kind, req.body, res);
  }),
);

// Lab alias — same handler, kind fixed server-side.
router.post(
  "/ai/lab",
  aiAuth,
  requirePro("Lab result AI analysis"),
  visionLimit,
  asyncHandler(async (req, res) => handleVision("lab", req.body, res)),
);

// ─── Voice: transcription, voice-log parsing, burnout journal ───────────────

const AUDIO_MIME_TYPES = new Set([
  "audio/m4a",
  "audio/mp4",
  "audio/x-m4a",
  "audio/mpeg",
  "audio/wav",
  "audio/x-wav",
  "audio/webm",
  "audio/ogg",
]);

router.post(
  "/ai/transcribe",
  aiAuth,
  requirePro("Voice logging"),
  transcribeLimit,
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const audioBase64 = typeof body.audioBase64 === "string" ? body.audioBase64 : "";
    const mimeType = (boundedString(body.mimeType, 60) ?? "audio/m4a").toLowerCase().split(";")[0].trim();
    if (!audioBase64) return badPayload(res, "audioBase64 is required.");
    if (audioBase64.length > MAX_BASE64_CHARS) {
      return res.status(413).json({
        ok: false,
        success: false,
        error: "payload_too_large",
        message: "Recording is too large. Try a shorter recording.",
      });
    }
    if (!AUDIO_MIME_TYPES.has(mimeType)) {
      return res.status(415).json({
        ok: false,
        success: false,
        error: "unsupported_media_type",
        message: `Unsupported audio type "${mimeType}". Use m4a, mp3, wav, webm or ogg.`,
      });
    }
    if (!process.env.GROQ_API_KEY) return aiNotConfigured(res, "Groq");

    let bytes: Buffer;
    try {
      bytes = Buffer.from(audioBase64, "base64");
    } catch {
      return badPayload(res, "audioBase64 is not valid base64.");
    }
    if (bytes.length === 0) return badPayload(res, "Recording is empty.");

    const extension = mimeType.includes("wav")
      ? "wav"
      : mimeType.includes("mpeg")
        ? "mp3"
        : mimeType.includes("webm")
          ? "webm"
          : mimeType.includes("ogg")
            ? "ogg"
            : "m4a";
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(bytes)], { type: mimeType }), `recording.${extension}`);
    form.append("model", GROQ_TRANSCRIBE_MODEL);
    form.append("response_format", "json");

    try {
      const resp = await fetchWithTimeout(
        "https://api.groq.com/openai/v1/audio/transcriptions",
        {
          method: "POST",
          headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
          body: form,
        },
        30_000,
      );
      if (!resp.ok) {
        logger.warn({ status: resp.status }, "Groq transcription rejected");
        return upstreamFailure(res, new Error(`groq_http_${resp.status}`), "Transcription");
      }
      const data: unknown = await resp.json().catch(() => null);
      const text = (data as { text?: unknown })?.text;
      if (typeof text !== "string") return upstreamFailure(res, new Error("empty_transcript"), "Transcription");
      return res.json({ ok: true, success: true, text });
    } catch (err) {
      return upstreamFailure(res, err, "Transcription");
    }
  }),
);

router.post(
  "/ai/parse-voice",
  aiAuth,
  requirePro("Voice logging"),
  aiLimit,
  asyncHandler(async (req, res) => {
    const transcript = boundedString((req.body as Record<string, unknown>)?.transcript, 2000);
    if (!transcript) return badPayload(res, "transcript is required.");
    if (!process.env.GROQ_API_KEY) return aiNotConfigured(res, "Groq");
    try {
      const text = await groqChat({
        system: `You extract health-log values from spoken text.
Return ONLY JSON: {"glucose":number|null,"glucoseUnit":"mg/dL"|"mmol/L"|null,"systolic":number|null,"diastolic":number|null,"food":string|null,"notes":string|null}
Glucose: report the number exactly as spoken and its unit if stated; do not convert. Blood pressure is systolic/diastolic. Use null for anything not clearly stated — never guess a number from unrelated context.`,
        user: transcript,
        temperature: 0,
        maxTokens: 256,
        json: true,
      });
      const parsed = parseJsonObject(text);
      if (!parsed) return upstreamFailure(res, new Error("parse_unparseable"), "Voice parsing");
      return res.json({ ok: true, success: true, ...parsed });
    } catch (err) {
      return upstreamFailure(res, err, "Voice parsing");
    }
  }),
);

const SENTIMENTS = new Set(["positive", "neutral", "negative", "distressed"]);

router.post(
  "/ai/burnout",
  aiAuth,
  aiLimit,
  asyncHandler(async (req, res) => {
    const transcript = boundedString((req.body as Record<string, unknown>)?.transcript, 4000);
    if (!transcript) return badPayload(res, "transcript is required.");
    if (!process.env.GROQ_API_KEY) return aiNotConfigured(res, "Groq");
    try {
      const text = await groqChat({
        system: `You analyze the emotional state in a chronic-disease patient's voice journal entry.
Burnout score: 1 (thriving) to 10 (severe burnout/crisis).
Return ONLY JSON: {"burnoutScore":number,"sentiment":"positive"|"neutral"|"negative"|"distressed","themes":[string],"insight":"1-2 warm, empathetic sentences"}`,
        user: `Journal entry: "${transcript}"`,
        temperature: 0.3,
        maxTokens: 512,
        json: true,
      });
      const parsed = parseJsonObject(text);
      if (!parsed) return upstreamFailure(res, new Error("burnout_unparseable"), "Burnout analysis");
      // Validate every field — an unvalidated sentiment crashed the client.
      const burnoutScore = Math.round(num(parsed.burnoutScore, 4, 1, 10));
      const sentiment = SENTIMENTS.has(String(parsed.sentiment)) ? String(parsed.sentiment) : "neutral";
      const themes = Array.isArray(parsed.themes)
        ? parsed.themes
            .map((t) => boundedString(t, 40))
            .filter((t): t is string => Boolean(t))
            .slice(0, 6)
        : [];
      const insight =
        boundedString(parsed.insight, 600) ??
        "Thanks for checking in. Consistency in journaling builds resilience over time.";
      return res.json({
        ok: true,
        success: true,
        burnoutScore,
        sentiment,
        themes: themes.length > 0 ? themes : ["general"],
        insight,
      });
    } catch (err) {
      return upstreamFailure(res, err, "Burnout analysis");
    }
  }),
);

export default router;
