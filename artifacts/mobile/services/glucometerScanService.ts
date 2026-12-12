import { normalizeGlucoseToMgDl } from "@/lib/units";
import { aiPost, AiUnavailableError } from "@/lib/aiClient";
import { isPlausibleBP, isPlausibleGlucoseMgDl } from "@/lib/clinical";
import { prepareScanImage, ImagePrepError } from "@/lib/imagePrep";
/**
 * Feature 1 — CGM Camera Scanner
 * Uses Gemini 2.0 Flash Vision to read numeric values off legacy glucometer
 * or blood pressure monitor screens. No Bluetooth required.
 */

export type DeviceType = "glucometer" | "bp_monitor" | "unknown";

export interface GlucometerScanResult {
  success: boolean;
  deviceType: DeviceType;
  /** Value exactly as read off the screen, in `unit`. */
  primaryValue?: number;
  secondaryValue?: number; // diastolic mmHg (for BP)
  unit?: string;
  /** Glucose normalised to canonical mg/dL for storage (glucometer only). */
  valueMgDl?: number;
  confidence: "high" | "medium" | "low";
  rawText?: string;
  errorMessage?: string;
}

export async function scanGlucometerDisplay(
  base64Image: string,
  // Legacy param ignored: Gemini key lives on the api-server (audit #6).
  _legacyApiKeyIgnored?: string,
  mimeType: string = "image/jpeg"
): Promise<GlucometerScanResult> {
  try {
    // Reject HEIC/oversize locally with retry guidance instead of a
    // server 400/413; sniffed mime wins over the declared one.
    const prepared = prepareScanImage({ base64: base64Image, mimeType, kind: "device" });
    const parsed = await aiPost<Record<string, unknown>>(
      "/api/ai/vision",
      { kind: "glucometer", base64Data: prepared.base64, mimeType: prepared.mimeType },
      45_000,
    ) as { deviceType?: string; primaryValue?: number | null; secondaryValue?: number | null; unit?: string | null; confidence?: string; rawText?: string };

    if (parsed.primaryValue === null || parsed.primaryValue === undefined) {
      return {
        success: false,
        deviceType: (parsed.deviceType as DeviceType) ?? "unknown",
        confidence: "low",
        rawText: parsed.rawText,
        errorMessage:
          "Could not read a number from the screen. Try better lighting or a closer shot.",
      };
    }

    const deviceType: DeviceType = (parsed.deviceType as DeviceType) ?? "unknown";
    const primaryValue = Number(parsed.primaryValue);
    const secondaryValue = parsed.secondaryValue ? Number(parsed.secondaryValue) : undefined;
    if (!Number.isFinite(primaryValue)) {
      return { success: false, deviceType, confidence: "low", rawText: parsed.rawText,
        errorMessage: "Could not read a number from the screen. Try better lighting or a closer shot." };
    }
    if (deviceType === "bp_monitor") {
      if (!secondaryValue || !isPlausibleBP(primaryValue, secondaryValue)) {
        return { success: false, deviceType, confidence: "low", rawText: parsed.rawText,
          errorMessage: `The scanned BP (${primaryValue}/${secondaryValue ?? "?"}) does not look plausible. Check the screen and retake, or enter it manually.` };
      }
      return { success: true, deviceType, primaryValue, secondaryValue, unit: "mmHg",
        confidence: (parsed.confidence as GlucometerScanResult["confidence"]) ?? "medium", rawText: parsed.rawText };
    }
    // Glucose: convert mmol/L to canonical mg/dL. A raw 5.5 must never be
    // stored as 5.5 mg/dL (that manufactured a critical hypo alert).
    const { valueMgDl, assumedUnit } = normalizeGlucoseToMgDl(primaryValue, parsed.unit ?? null);
    if (!isPlausibleGlucoseMgDl(valueMgDl)) {
      return { success: false, deviceType, confidence: "low", rawText: parsed.rawText,
        errorMessage: `The scanned value (${primaryValue} ${assumedUnit}) does not look plausible. Check the screen and retake, or enter it manually.` };
    }
    return {
      success: true,
      deviceType,
      primaryValue,
      secondaryValue,
      unit: assumedUnit,
      valueMgDl,
      confidence: (parsed.confidence as GlucometerScanResult["confidence"]) ?? "medium",
      rawText: parsed.rawText,
    };
  } catch (err) {
    return {
      success: false,
      deviceType: "unknown",
      confidence: "low",
      errorMessage: err instanceof AiUnavailableError || err instanceof ImagePrepError ? err.message : "Scan failed. Check your internet connection or try a clearer photo.",
    };
  }
}
