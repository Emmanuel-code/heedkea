import { aiPost } from "@/lib/aiClient";
import { prepareScanImage } from "@/lib/imagePrep";

export interface LabMarker {
  name: string;
  value: string;
  unit: string;
  flag: "normal" | "low" | "high" | "critical";
  explanation: string;
}

export interface LabAnalysis {
  summary: string;
  markers: LabMarker[];
  physicianNote: string;
  recommendation: string;
  success: boolean;
  errorMessage?: string;
}

const FLAGS = new Set(["normal", "low", "high", "critical"]);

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
            flag: (FLAGS.has(String(m.flag)) ? String(m.flag) : "normal") as LabMarker["flag"],
            explanation: typeof m.explanation === "string" ? m.explanation : "",
          }))
          .filter((m) => m.value !== "")
      : [];
    const summary = typeof data.summary === "string" ? data.summary : "";
    if (!summary && markers.length === 0) {
      return {
        summary: "Could not analyze the document.",
        markers: [],
        physicianNote: "Please review the document manually with your doctor.",
        recommendation: "Ensure the document is clear and readable, then try again.",
        success: false,
        errorMessage: "The lab document could not be read. Try a clearer photo or PDF.",
      };
    }
    return {
      summary: summary || "Lab markers extracted below.",
      markers,
      physicianNote:
        typeof data.physicianNote === "string" && data.physicianNote
          ? data.physicianNote
          : "Review these results with your doctor.",
      recommendation:
        typeof data.recommendation === "string" && data.recommendation
          ? data.recommendation
          : "Keep this result for your next appointment.",
      success: true,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Lab analysis unavailable right now.";
    return {
      summary: "Could not analyze the document.",
      markers: [],
      physicianNote: "Please review the document manually with your doctor.",
      recommendation: "Ensure the document is clear and readable, then try again.",
      success: false,
      errorMessage: message,
    };
  }
}
