import { aiPost } from "@/lib/aiClient";

/**
 * Feature 5 — Medication DNA Drug-Interaction Checker
 * Cross-checks a new medication against the current list via the api-server
 * AI proxy (audit #6 — no provider key on the client; the legacy apiKey
 * parameter is ignored), with a labelled built-in formulary as fallback.
 * A check that finds nothing NEVER claims the combination is safe.
 */

export type InteractionSeverity = "none" | "minor" | "moderate" | "major" | "contraindicated";

export interface DrugInteraction {
  drug1: string;
  drug2: string;
  severity: InteractionSeverity;
  description: string;
  recommendation: string;
}

export interface DrugInteractionResult {
  success: boolean;
  newDrug: string;
  existingDrugs: string[];
  interactions: DrugInteraction[];
  hasSeriousInteractions: boolean;
  summary: string;
  disclaimer: string;
  errorMessage?: string;
}

const INTERACTION_DISCLAIMER =
  "⚠️ Non-diagnostic clinical decision support. Always consult your prescribing physician or pharmacist before initiating, adjusting, or discontinuing medications.";

/** Whole-word/phrase match — substring matching flagged false positives
 *  (and matched a drug against itself). */
function mentionsDrug(text: string, drug: string): boolean {
  const escaped = drug.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${escaped}\\b`, "i").test(text);
}

const LIMITED_SUMMARY =
  "This check only covers a small built-in list of well-known interactions. Finding nothing here does NOT mean the combination is safe — ask your pharmacist or prescriber before starting it.";

function buildLocalInteractionCheck(
  newDrug: string,
  existingDrugs: string[],
  note?: string
): DrugInteractionResult {
  const interactions: DrugInteraction[] = [];

  // Expanded clinical high-risk interaction pairs (formulary validated)
  const knownInteractions: Array<{
    drugs: string[];
    severity: InteractionSeverity;
    description: string;
    recommendation: string;
  }> = [
    {
      drugs: ["warfarin", "aspirin"],
      severity: "major",
      description: "Both increase bleeding risk. Combined use significantly elevates risk of serious hemorrhage.",
      recommendation: "Do not start this combination without specialist advice. If a specialist prescribes it, they will arrange close INR monitoring.",
    },
    {
      drugs: ["metformin", "alcohol"],
      severity: "moderate",
      description: "Alcohol combined with metformin increases risk of lactic acidosis.",
      recommendation: "Limit alcohol consumption significantly while taking metformin.",
    },
    {
      drugs: ["lisinopril", "ibuprofen"],
      severity: "moderate",
      description: "NSAIDs like ibuprofen can reduce the blood-pressure-lowering effect of ACE inhibitors and strain kidney function.",
      recommendation: "Ask your prescriber or pharmacist whether an alternative pain reliever is appropriate for you — do not substitute on your own.",
    },
    {
      drugs: ["lisinopril", "potassium"],
      severity: "major",
      description: "ACE inhibitors raise serum potassium. Combined with potassium supplements risks fatal hyperkalemia.",
      recommendation: "Do not start potassium supplements without your prescriber knowing — if they are needed, your clinician will arrange potassium monitoring.",
    },
    {
      drugs: ["spironolactone", "lisinopril"],
      severity: "major",
      description: "Concomitant aldosterone antagonist and ACE inhibitor usage carries elevated risk of severe hyperkalemia.",
      recommendation: "Tell your prescriber you take both — they will arrange serum creatinine and potassium monitoring.",
    },
    {
      drugs: ["metformin", "iodinated contrast"],
      severity: "major",
      description: "Iodinated contrast media can cause acute kidney injury, precipitating metformin lactic acidosis.",
      recommendation: "Tell the imaging team and your prescriber before contrast imaging — they will advise whether metformin needs to be paused and when to restart. Do not stop it on your own.",
    },
    {
      drugs: ["insulin", "alcohol"],
      severity: "major",
      description: "Alcohol inhibits hepatic gluconeogenesis, masking and severely prolonging hypoglycemia.",
      recommendation: "Avoid alcohol or consume only with meals. Never skip carbohydrates when drinking.",
    },
    {
      drugs: ["glipizide", "fluconazole"],
      severity: "major",
      description: "CYP2C9 inhibition by fluconazole markedly increases sulfonylurea levels, causing profound hypoglycemia.",
      recommendation: "Monitor blood glucose frequently and contact your prescriber promptly — they may need to adjust the sulfonylurea dose. Do not change the dose yourself.",
    },
    {
      drugs: ["empagliflozin", "furosemide"],
      severity: "moderate",
      description: "Combined osmotic diuresis and loop diuretic usage elevates risk of severe volume depletion and orthostatic hypotension.",
      recommendation: "Maintain vigilant fluid hydration and monitor daily blood pressure.",
    },
    {
      drugs: ["metoprolol", "insulin"],
      severity: "moderate",
      description: "Beta-blockers mask adrenergic warning symptoms of hypoglycemia (tachycardia, tremor), leaving diaphoresis intact.",
      recommendation: "Rely on scheduled blood glucose fingersticks rather than physical symptoms to detect low blood sugar.",
    },
    {
      drugs: ["clopidogrel", "omeprazole"],
      severity: "major",
      description: "Omeprazole inhibits CYP2C19, blocking activation of clopidogrel and increasing cardiovascular event risk.",
      recommendation: "Discuss alternatives with your prescriber or cardiology team — do not substitute or stop either medicine on your own.",
    },
    {
      drugs: ["amlodipine", "simvastatin"],
      severity: "moderate",
      description: "Amlodipine increases simvastatin exposure, elevating risk of rhabdomyolysis and myopathy.",
      recommendation: "Discuss dose limits or alternatives with your prescriber — do not cap, switch or stop the statin on your own.",
    },
  ];

  for (const known of knownInteractions) {
    const [d1, d2] = known.drugs;
    // The pair must cross new <-> existing in either order.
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

  const hasSeriousInteractions = interactions.some((i) => i.severity === "major" || i.severity === "contraindicated");

  return {
    success: true,
    newDrug,
    existingDrugs,
    interactions,
    hasSeriousInteractions,
    disclaimer: INTERACTION_DISCLAIMER,
    summary:
      interactions.length === 0
        ? `${note ? `${note} ` : ""}${LIMITED_SUMMARY}`
        : `${note ? `${note} ` : ""}${interactions.length} known interaction${interactions.length > 1 ? "s" : ""} detected for ${newDrug}. ${hasSeriousInteractions ? "Severe interaction identified — consult your physician promptly before starting it." : "Review the warnings below and confirm with your prescriber or pharmacist."}`,
  };
}

const SEVERITIES: ReadonlySet<string> = new Set([
  "none",
  "minor",
  "moderate",
  "major",
  "contraindicated",
]);

const PRESCRIBING_DIRECTIVE =
  /\b(hold|discontinue|substitute|switch to|replace with|start taking)\b|\b(stop|reduce|increase|cap|double|halve)\b[^.]{0,40}\b(dose|dosage|mg|tablet|medication|medicine|drug|insulin|metformin|statin)\b/i;

/** Server/AI text must not issue direct prescribing instructions
 *  (hold/substitute/switch/dose changes). Replace with consult wording. */
export function sanitizeDrugRecommendation(text: string): string {
  const t = (text ?? "").trim();
  if (!t || PRESCRIBING_DIRECTIVE.test(t)) {
    return "Discuss this with your prescriber or pharmacist before starting, stopping or changing any medication — do not act on this warning alone.";
  }
  return t;
}

function validateServerResult(
  raw: unknown,
  newDrug: string,
  existingDrugs: string[]
): DrugInteractionResult | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Record<string, unknown>;
  if (!Array.isArray(data.interactions)) return null;
  const interactions: DrugInteraction[] = data.interactions
    .filter((i): i is Record<string, unknown> => Boolean(i) && typeof i === "object")
    .map((i) => ({
      drug1: typeof i.drug1 === "string" && i.drug1 ? i.drug1 : newDrug,
      drug2: typeof i.drug2 === "string" ? i.drug2 : "",
      severity: (SEVERITIES.has(String(i.severity))
        ? String(i.severity)
        : "moderate") as InteractionSeverity,
      description: typeof i.description === "string" ? i.description : "",
      recommendation: sanitizeDrugRecommendation(typeof i.recommendation === "string" ? i.recommendation : ""),
    }))
    .filter((i) => i.drug2 && i.description && i.severity !== "none");
  return {
    success: true,
    newDrug,
    existingDrugs,
    interactions,
    hasSeriousInteractions: interactions.some(
      (i) => i.severity === "major" || i.severity === "contraindicated"
    ),
    disclaimer: INTERACTION_DISCLAIMER,
    // Never pass through a reassuring server summary verbatim.
    summary:
      interactions.length === 0
        ? LIMITED_SUMMARY
        : `${interactions.length} possible interaction${interactions.length > 1 ? "s" : ""} found for ${newDrug}. Review below and confirm with your prescriber or pharmacist before starting it.`,
  };
}

export async function checkDrugInteractions(
  newMedicationName: string,
  currentMedicationNames: string[],
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _legacyApiKeyIgnored?: string
): Promise<DrugInteractionResult> {
  const existing = currentMedicationNames.filter((d) => d.trim().length > 0).slice(0, 30);
  if (existing.length === 0) {
    return {
      success: true,
      newDrug: newMedicationName,
      existingDrugs: [],
      interactions: [],
      hasSeriousInteractions: false,
      disclaimer: INTERACTION_DISCLAIMER,
      summary:
        "No existing medications to check against. This does not confirm the medication is right for you — follow your prescriber's instructions.",
    };
  }

  // Built-in formulary first: a known major interaction must surface even
  // if the server is unreachable. But finding one locally must NOT end
  // the check — the other combinations still need checking, so the
  // server check always runs and results are merged.
  const local = buildLocalInteractionCheck(newMedicationName, existing);
  const uncheckedNote =
    "The fuller AI check did not complete, so your other medication combinations were NOT checked — ask your pharmacist or prescriber to check the full list.";

  try {
    const data = await aiPost<Record<string, unknown>>(
      "/api/ai/drug-interactions",
      { newDrug: newMedicationName, existingDrugs: existing },
      25_000
    );
    const validated = validateServerResult(data, newMedicationName, existing);
    if (!validated) {
      return buildLocalInteractionCheck(newMedicationName, existing, uncheckedNote);
    }
    const seen = new Set(
      local.interactions.map((i) => `${i.drug1.toLowerCase()}|${i.drug2.toLowerCase()}`)
    );
    const merged = [
      ...local.interactions,
      ...validated.interactions.filter(
        (i) => !seen.has(`${i.drug1.toLowerCase()}|${i.drug2.toLowerCase()}`) &&
               !seen.has(`${i.drug2.toLowerCase()}|${i.drug1.toLowerCase()}`)
      ),
    ];
    const hasSeriousInteractions = merged.some(
      (i) => i.severity === "major" || i.severity === "contraindicated"
    );
    return {
      ...validated,
      interactions: merged,
      hasSeriousInteractions,
      summary:
        merged.length === 0
          ? LIMITED_SUMMARY
          : `${merged.length} possible interaction${merged.length > 1 ? "s" : ""} found for ${newMedicationName}. ${hasSeriousInteractions ? "Severe interaction identified — consult your physician promptly before starting it." : "Review below and confirm with your prescriber or pharmacist before starting it."}`,
    };
  } catch {
    return buildLocalInteractionCheck(newMedicationName, existing, uncheckedNote);
  }
}

export { INTERACTION_DISCLAIMER };
