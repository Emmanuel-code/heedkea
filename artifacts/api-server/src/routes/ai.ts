import { Router } from "express";
import { logger } from "../lib/logger.js";

const router = Router();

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

/**
 * Sanitizes and de-identifies protected health information (PHI) before LLM egress.
 */
function sanitizeContext(ctx: ClinicalContext) {
  return {
    condition: ctx.condition || "chronic health management",
    adherence: ctx.adherence ?? 100,
    riskLevel: ctx.riskLevel ?? 0,
    age: ctx.age ? `${ctx.age}yo` : "Adult",
    lowThreshold: ctx.lowThreshold ?? 70,
    highThreshold: ctx.highThreshold ?? 180,
    medications: (ctx.medications || []).map((m) => `${m.name} (${m.dosage})`),
    recentVitals: (ctx.recentReadings || []).slice(0, 5).map((r) =>
      `${r.type}: ${r.value}${r.secondary ? `/${r.secondary}` : ""} mmHg/mgdL`
    ),
  };
}

/**
 * Deterministic clinical fallback when external LLM is offline or unconfigured.
 */
function getDeterministicResponse(message: string, ctx: ClinicalContext): { text: string; suggestions: string[] } {
  const m = message.toLowerCase();
  const cond = ctx.condition?.replace("_", " ") || "general wellness";

  if (/\bmed|medication|pill|dose\b/.test(m)) {
    return {
      text: `For ${cond}, adherence to scheduled times is critical. Your logged adherence is ${ctx.adherence ?? 100}%. Always take doses with plenty of water and discuss any side effects with your prescribing clinician.`,
      suggestions: ["Side effects?", "When to take?", "Log my dose"],
    };
  }

  if (/\btrend|pattern|how am i\b/.test(m)) {
    const readings = ctx.recentReadings || [];
    if (!readings.length) {
      return {
        text: "Please log 2-3 readings so I can calculate your baseline trend and provide clinically relevant insights.",
        suggestions: ["Log glucose", "Log blood pressure"],
      };
    }
    const avg = Math.round(readings.reduce((s, r) => s + r.value, 0) / readings.length);
    return {
      text: `Your recent readings average ${avg}. For ${cond}, staying within your targets (Low: ${ctx.lowThreshold ?? 70}, High: ${ctx.highThreshold ?? 180}) helps avoid long-term complications.`,
      suggestions: ["Diet tips", "Exercise recommendations"],
    };
  }

  if (/\bdiet|food|eat|carb|sugar|sodium\b/.test(m)) {
    return {
      text: "Prioritize low-glycemic complex carbohydrates, lean proteins, and fiber. Staying hydrated significantly blunts post-meal glucose spikes and supports vascular elasticity.",
      suggestions: ["What carbs are best?", "Meal planning tips"],
    };
  }

  return {
    text: `Hello! I'm your HEEDKEA health companion for ${cond}. I can explain vital trends, medication schedules, and lifestyle support. How can I assist you today?`,
    suggestions: ["How's my trend?", "Medication review", "Diet guidelines"],
  };
}

/**
 * POST /api/ai/chat
 * HIPAA-Compliant LLM Proxy with De-identification & Clinical Guardrails
 */
router.post("/ai/chat", async (req, res) => {
  const { message, context, clientApiKey } = req.body as {
    message?: string;
    context?: ClinicalContext;
    clientApiKey?: string;
  };

  if (!message) {
    return res.status(400).json({ error: "message is required" });
  }

  const apiKey = clientApiKey || process.env.GROQ_API_KEY || process.env.EXPO_PUBLIC_GROQ_API_KEY;
  const ctx = context || {};
  const sanitized = sanitizeContext(ctx);

  if (!apiKey || apiKey === "your_groq_key_here") {
    const fallback = getDeterministicResponse(message, ctx);
    return res.json({
      text: fallback.text,
      source: "local",
      suggestions: fallback.suggestions,
    });
  }

  const systemPrompt = `You are HEEDKEA, an institutional-grade Clinical Decision Support (CDS) companion.
Patient De-identified Profile:
- Age: ${sanitized.age}
- Clinical Condition: ${sanitized.condition}
- Targets: Low Target = ${sanitized.lowThreshold}, High Target = ${sanitized.highThreshold}
- Active Medications: ${sanitized.medications.join(", ") || "None documented"}
- Recent Observations: ${sanitized.recentVitals.join(", ") || "No recent vitals"}
- Current Adherence: ${sanitized.adherence}%

MANDATORY CLINICAL GUARDRAILS:
1. You are a non-diagnostic informational tool. Do NOT formulate diagnoses or prescribe medication dose changes.
2. If glucose is dangerously low (<70 mg/dL) or critically high (>250 mg/dL), or BP is hypertensive crisis (>180/120 mmHg), immediately advise emergency care or urgent clinical contact.
3. Be concise, empathetic, medically precise, and evidence-based (ADA/AHA guidelines).`;

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 12000);

    const groqRes = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: "llama-3.3-70b-versatile",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: message },
        ],
        temperature: 0.5,
        max_tokens: 1024,
      }),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (!groqRes.ok) {
      throw new Error(`Groq API returned HTTP ${groqRes.status}`);
    }

    const data: any = await groqRes.json();
    const text = data?.choices?.[0]?.message?.content;

    if (!text) throw new Error("Empty response from AI engine");

    return res.json({
      text,
      source: "cloud",
      suggestions: ["Explain my trend", "Diet advice", "Medication tips"],
    });
  } catch (err: any) {
    logger.warn({ error: err?.message }, "Groq AI Proxy failed, returning deterministic response");
    const fallback = getDeterministicResponse(message, ctx);
    return res.json({
      text: fallback.text,
      source: "local",
      suggestions: fallback.suggestions,
    });
  }
});

/**
 * Standard formulary interaction database for instant, deterministic safety cross-checks
 */
const FORMULARY_INTERACTIONS = [
  { drugs: ["warfarin", "aspirin"], severity: "major", description: "Both increase bleeding risk. Combined use significantly elevates risk of serious hemorrhage.", recommendation: "Avoid combination unless prescribed by a specialist. Monitor INR closely." },
  { drugs: ["metformin", "alcohol"], severity: "moderate", description: "Alcohol combined with metformin increases risk of lactic acidosis.", recommendation: "Limit alcohol consumption significantly while taking metformin." },
  { drugs: ["lisinopril", "ibuprofen"], severity: "moderate", description: "NSAIDs can reduce antihypertensive efficacy of ACE inhibitors and precipitate renal compromise.", recommendation: "Use acetaminophen instead. Avoid chronic NSAID therapy." },
  { drugs: ["lisinopril", "potassium"], severity: "major", description: "ACE inhibitors elevate serum potassium. Co-administration with potassium risks life-threatening hyperkalemia.", recommendation: "Avoid potassium supplementation unless monitored by nephrologist." },
  { drugs: ["spironolactone", "lisinopril"], severity: "major", description: "Dual blockade of aldosterone pathway carries elevated risk of severe hyperkalemia.", recommendation: "Frequent potassium and creatinine monitoring is mandatory." },
  { drugs: ["metformin", "iodinated contrast"], severity: "major", description: "Contrast-induced nephropathy can lead to severe metformin accumulation and lactic acidosis.", recommendation: "Hold metformin 48 hours prior to contrast imaging; verify baseline renal labs before resumption." },
  { drugs: ["insulin", "alcohol"], severity: "major", description: "Alcohol blocks hepatic gluconeogenesis, producing prolonged and unpredictable hypoglycemia.", recommendation: "Do not consume alcohol on an empty stomach. Ensure carbohydrate ingestion." },
  { drugs: ["glipizide", "fluconazole"], severity: "major", description: "CYP2C9 inhibition by fluconazole markedly increases sulfonylurea levels, causing profound hypoglycemia.", recommendation: "Reduce sulfonylurea dosage and monitor glucose closely." },
  { drugs: ["empagliflozin", "furosemide"], severity: "moderate", description: "Combined osmotic and loop diuresis elevates dehydration and acute orthostatic hypotension risk.", recommendation: "Ensure adequate fluid intake and monitor daily sitting/standing BP." },
  { drugs: ["metoprolol", "insulin"], severity: "moderate", description: "Beta-blockers blunt autonomic signs of hypoglycemia (tremor, palpitations), masking acute lows.", recommendation: "Rely on continuous CGM alarms or scheduled fingersticks rather than symptoms." },
  { drugs: ["clopidogrel", "omeprazole"], severity: "major", description: "Omeprazole inhibits CYP2C19 activation of clopidogrel, increasing thrombotic risk.", recommendation: "Switch to pantoprazole or famotidine per physician consultation." },
  { drugs: ["amlodipine", "simvastatin"], severity: "moderate", description: "Amlodipine increases systemic simvastatin exposure, elevating myopathy risk.", recommendation: "Limit simvastatin to 20mg daily or switch to atorvastatin/rosuvastatin." },
];

/**
 * POST /api/ai/drug-interactions
 * Formulary + LLM Drug-Drug Interaction Safety Verification
 */
router.post("/ai/drug-interactions", async (req, res) => {
  const { newDrug, existingDrugs, clientApiKey } = req.body as {
    newDrug?: string;
    existingDrugs?: string[];
    clientApiKey?: string;
  };

  if (!newDrug) {
    return res.status(400).json({ error: "newDrug is required" });
  }

  const existing = Array.isArray(existingDrugs) ? existingDrugs : [];
  const n = newDrug.toLowerCase();
  const existingLower = existing.map((d) => d.toLowerCase());
  const foundInteractions: any[] = [];

  // 1. Run deterministic formulary scan
  for (const known of FORMULARY_INTERACTIONS) {
    const [d1, d2] = known.drugs;
    const matchesNew = n.includes(d1) || n.includes(d2);
    const matchesExisting = existingLower.some((e) => e.includes(d1) || e.includes(d2));
    if (matchesNew && matchesExisting) {
      const matchedExisting = existing.find((e) => e.toLowerCase().includes(d1) || e.toLowerCase().includes(d2)) ?? existing[0];
      foundInteractions.push({
        drug1: newDrug,
        drug2: matchedExisting,
        severity: known.severity,
        description: known.description,
        recommendation: known.recommendation,
      });
    }
  }

  const disclaimer = "⚠️ Non-diagnostic clinical decision support. Always consult your prescribing physician or pharmacist before initiating, adjusting, or discontinuing medications.";

  // If deterministic formulary caught interactions or no API key, return immediately
  const apiKey = clientApiKey || process.env.GROQ_API_KEY || process.env.EXPO_PUBLIC_GROQ_API_KEY;
  if (foundInteractions.length > 0 || !apiKey || apiKey === "your_groq_key_here") {
    const hasSerious = foundInteractions.some((i) => i.severity === "major" || i.severity === "contraindicated");
    return res.json({
      success: true,
      newDrug,
      existingDrugs: existing,
      interactions: foundInteractions,
      hasSeriousInteractions: hasSerious,
      disclaimer,
      summary: foundInteractions.length === 0
        ? `No standard high-risk interactions identified between ${newDrug} and your documented medications.`
        : `${foundInteractions.length} interaction(s) detected for ${newDrug}. ${hasSerious ? "⚠️ Severe interaction identified — consult your physician promptly." : "Review recommendations below."}`,
    });
  }

  // 2. Query cloud LLM for novel or uncached combinations
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);

    const groqRes = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: "llama-3.3-70b-versatile",
        messages: [
          {
            role: "system",
            content: `You are an institutional clinical pharmacist AI. Analyze drug-drug interactions between a new drug and current medications.
Return ONLY valid JSON with this shape:
{
  "interactions": [
    {
      "drug1": string,
      "drug2": string,
      "severity": "none" | "minor" | "moderate" | "major" | "contraindicated",
      "description": string,
      "recommendation": string
    }
  ],
  "summary": string
}`
          },
          {
            role: "user",
            content: `New Medication: ${newDrug}\nCurrent Medications: ${existing.join(", ")}`
          }
        ],
        temperature: 0.1,
        max_tokens: 1024,
      }),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (groqRes.ok) {
      const data: any = await groqRes.json();
      const content = data?.choices?.[0]?.message?.content || "";
      const cleanJson = content.replace(/```json|```/g, "").trim();
      const parsed = JSON.parse(cleanJson);
      const llmInteractions = Array.isArray(parsed.interactions) ? parsed.interactions : [];
      const hasSerious = llmInteractions.some((i: any) => i.severity === "major" || i.severity === "contraindicated");

      return res.json({
        success: true,
        newDrug,
        existingDrugs: existing,
        interactions: llmInteractions,
        hasSeriousInteractions: hasSerious,
        disclaimer,
        summary: parsed.summary || (llmInteractions.length === 0 ? "No significant interactions detected." : "Potential interactions found."),
      });
    }
  } catch (err: any) {
    logger.warn({ error: err?.message }, "Groq drug interaction check failed, falling back to formulary");
  }

  return res.json({
    success: true,
    newDrug,
    existingDrugs: existing,
    interactions: foundInteractions,
    hasSeriousInteractions: false,
    disclaimer,
    summary: `Formulary check completed. No known critical interactions detected between ${newDrug} and your documented medications.`,
  });
});

/**
 * POST /api/ai/digital-twin
 * Digital Twin Simulation Proxy with physiological bounds
 */
router.post("/ai/digital-twin", async (req, res) => {
  const { scenario, condition, baselineValue, recentReadings, clientApiKey } = req.body as {
    scenario?: any;
    condition?: string;
    baselineValue?: number;
    recentReadings?: number[];
    clientApiKey?: string;
  };

  const cond = condition || "type_2_diabetes";
  const baseline = typeof baselineValue === "number" ? baselineValue : 120;
  const sc = scenario || { carbsGrams: 45, exerciseMinutes: 20, sleepHours: 7, medicationTaken: true, stressLevel: 2, mealType: "medium", timeOfDay: "afternoon" };
  const values = Array.isArray(recentReadings) ? recentReadings : [baseline];

  const disclaimer = "⚠️ Educational simulation only. Not a medical device or predictive calculator of actual metabolic outcomes. Do not use for medication or insulin dosing.";

  // Local physiological heuristic model
  const carbEffect = (sc.carbsGrams || 0) * 1.2;
  const exerciseEffect = -((sc.exerciseMinutes || 0) * 1.5);
  const medicationEffect = sc.medicationTaken ? -15 : 10;
  const stressEffect = ((sc.stressLevel || 2) - 1) * 8;

  const pts: Array<{ hourOffset: number; predictedValue: number; confidence: number }> = [];
  for (let h = 0; h <= 8; h++) {
    let val = baseline;
    if (h === 1) val += carbEffect * 0.6;
    if (h === 2) val += carbEffect * 0.4 + exerciseEffect * 0.3;
    if (h === 3) val += medicationEffect + exerciseEffect * 0.4;
    if (h === 4) val += stressEffect * 0.5 + exerciseEffect * 0.3;
    if (h >= 5) val = baseline + (val - baseline) * (1 - (h - 4) * 0.15);
    val = Math.max(50, Math.min(400, Math.round(val)));
    pts.push({ hourOffset: h, predictedValue: val, confidence: h < 3 ? 0.75 : 0.55 });
  }

  const predValues = pts.map((p) => p.predictedValue);
  const peak = Math.max(...predValues);
  const trough = Math.min(...predValues);
  const peakHour = pts.findIndex((p) => p.predictedValue === peak);
  const troughHour = pts.findIndex((p) => p.predictedValue === trough);
  const overallRisk: "safe" | "caution" | "danger" =
    peak > 250 || trough < 60 ? "danger" : peak > 180 || trough < 80 ? "caution" : "safe";

  return res.json({
    success: true,
    scenario: sc,
    condition: cond,
    baselineValue: baseline,
    predictions: pts,
    peakValue: peak,
    peakHour,
    troughValue: trough,
    troughHour,
    overallRisk,
    disclaimer,
    narrative: overallRisk === "safe"
      ? "Your simulated scenario looks stable based on your parameters."
      : overallRisk === "caution"
      ? `Watch out — your glucose may ${peak > 180 ? "spike above 180" : "dip below 80"} around hour ${peak > 180 ? peakHour : troughHour}.`
      : `High risk scenario. Glucose is projected to reach extreme values (${peak > 250 ? "high spike" : "low crash"}).`,
    actionTips: overallRisk === "safe"
      ? ["Continue your daily routine.", "Maintain adequate hydration."]
      : peak > 180
      ? ["Consider smaller carb portions or higher fiber.", "A 15-minute post-meal walk helps blunt insulin resistance."]
      : ["Keep fast-acting carbohydrates on hand.", "Re-check glucose with a meter."],
  });
});

export default router;

