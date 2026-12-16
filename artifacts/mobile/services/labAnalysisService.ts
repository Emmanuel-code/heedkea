import { aiPost } from "@/lib/aiClient";
import { prepareScanImage } from "@/lib/imagePrep";

export interface LabMarker {
  name: string;
  value: string;
  unit: string;
  flag: "normal" | "low" | "high" | "critical" | "unknown";
  explanation: string;
}

export interface LabAnalysis {
  summary: string;
  markers: LabMarker[];
  physicianNote: string;
  recommendation: string;
  success: boolean;
  errorMessage?: string;
  disclaimer: string;
}

export const LAB_DISCLAIMER =
  "AI-extracted from your document — it can misread values and flags. " +
  "A marker with no flag is shown as unknown, never as normal. " +
  "This is not a diagnosis; review the original report with your clinician.";

/** An absent/unrecognised flag is UNKNOWN — defaulting it to "normal"
 *  would falsely reassure on a result nobody actually assessed. */
export function normalizeLabFlag(raw: unknown): LabMarker["flag"] {
  const f = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  return f === "normal" || f === "low" || f === "high" || f === "critical" ? f : "unknown";
}


/**
 * Lab analysis via the api-server Gemini proxy (audit #6) — no provider key
 * on the client. The legacy apiKey parameter is ignored. Failures are
 * honest errors; no markers are ever invented.
 */
export async function analyzeLabResult(
  base64Data: string,
  mimeType: string,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _legacyApiKeyIgnored?: string
): Promise<LabAnalysis> {
  try {
    // HEIC/oversize documents fail here with convert/retry guidance,
    // before any upload; PDFs are allowed for lab only.
    const prepared = prepareScanImage({ base64: base64Data, mimeType, kind: "lab", allowPdf: true });
    const data = await aiPost<Record<string, unknown>>(
      "/api/ai/lab",
      { base64Data: prepared.base64, mimeType: prepared.mimeType },
      60_000,
    );
    const markers: LabMarker[] = Array.isArray(data.markers)
      ? data.markers
          .filter((m): m is Record<string, unknown> => Boolean(m) && typeof m === "object")
          .map((m) => ({
            name: typeof m.name === "string" ? m.name : "Marker",
            value: typeof m.value === "string" || typeof m.value === "number" ? String(m.value) : "",
            unit: typeof m.unit === "string" ? m.unit : "",
            flag: normalizeLabFlag(m.flag),
            explanation:
              typeof m.explanation === "string" && m.explanation
                ? m.explanation
                : normalizeLabFlag(m.flag) === "unknown"
                  ? "No flag was provided for this marker — treat it as unknown/abnormal until your clinician reviews it, not as normal."
                  : "",
          }))
          .filter((m) => m.value !== "")
      : [];
    const summary = typeof data.summary === "string" ? data.summary : "";
    if (!summary && markers.length === 0) {
      return {
        summary: "Could not analyze the document.",
        markers: [],
        physicianNote: `Please review the document manually with your doctor. ${LAB_DISCLAIMER}`,
        recommendation: "Ensure the document is clear and readable, then try again.",
        success: false,
        disclaimer: LAB_DISCLAIMER,
        errorMessage: "The lab document could not be read. Try a clearer photo or PDF.",
      };
    }
    return {
      summary: summary || "Lab markers extracted below.",
      markers,
      physicianNote: `${
        typeof data.physicianNote === "string" && data.physicianNote
          ? data.physicianNote
          : "Review these results with your doctor."
      } ${LAB_DISCLAIMER}`,
      recommendation:
        typeof data.recommendation === "string" && data.recommendation
          ? data.recommendation
          : "Keep this result for your next appointment.",
      success: true,
      disclaimer: LAB_DISCLAIMER,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Lab analysis unavailable right now.";
    return {
      summary: "Could not analyze the document.",
      markers: [],
      physicianNote: `Please review the document manually with your doctor. ${LAB_DISCLAIMER}`,
      recommendation: "Ensure the document is clear and readable, then try again.",
      success: false,
      disclaimer: LAB_DISCLAIMER,
      errorMessage: message,
    };
  }
}
