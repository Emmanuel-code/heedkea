/**
 * Client-side preparation for scan images (glucometer / meal / lab document)
 * before they are sent to the api-server AI proxy.
 *
 * expo-image-manipulator was added 2026-12-12: resizeScanImage() below
 * caps the longest edge and re-encodes JPEG (also converting HEIC).
 * prepareScanImage() remains the validation layer:
 *   1. Capture/pick with JPEG quality 0.6 (see scanPickerOptions), which
 *      re-encodes most camera photos far below full-res file size. (At
 *      1600px the right quality would be ~0.7; at full resolution 0.7
 *      typically blows the <2 MB base64 target, and scans were
 *      device-verified readable at 0.5, so 0.6 is the size/accuracy
 *      balance until resizing lands.)
 *   2. Sniff the real format from the base64 magic bytes (the picker's
 *      declared mimeType is not always what the bytes are).
 *   3. Reject HEIC/HEIF and other unsupported types with a clear
 *      "convert to JPG/PNG" message instead of a server 400.
 *   4. Reject payloads that would hit the server's 8 MB JSON ceiling
 *      (413) before uploading, with retry guidance.
 * When expo-image-manipulator is added, resize here to the max dimension
 * below (lab documents keep at least 1600px so small text stays readable)
 * and re-encode JPEG at the quality below; callers already route through
 * prepareScanImage, so no call-site changes will be needed.
 */

export type ScanImageKind = "food" | "device" | "lab";

/** Target longest edge once a manipulator is available. */
export const SCAN_MAX_DIMENSION = 1600;
/** Lab text needs more pixels: never resize a lab document below this. */
export const LAB_MAX_DIMENSION = 2000;

export const SCAN_JPEG_QUALITY = 0.6;
export const LAB_JPEG_QUALITY = 0.8;

/** Soft target: a 1600px JPEG at q0.7 is typically 200–500 KB. */
export const TARGET_BASE64_BYTES = 2 * 1024 * 1024;
/**
 * Hard cap on base64 length. The api-server rejects JSON bodies over 8 MB
 * and base64 over 9.5M chars; 6M chars (~4.5 MB decoded) stays safely
 * under both even with JSON overhead.
 */
export const MAX_BASE64_CHARS = 6_000_000;

export class ImagePrepError extends Error {
  readonly code: "heic" | "unsupported" | "too_large" | "empty";
  constructor(message: string, code: ImagePrepError["code"]) {
    super(message);
    this.name = "ImagePrepError";
    this.code = code;
  }
}

/**
 * ImagePicker options for scan captures. Quality 0.6 keeps screen digits
 * and food detail readable while shrinking a full-res photo a lot versus
 * quality 1. exif:false keeps location metadata out of the upload.
 */
export function scanPickerOptions(kind: ScanImageKind) {
  return {
    base64: true,
    quality: kind === "lab" ? LAB_JPEG_QUALITY : SCAN_JPEG_QUALITY,
    exif: false,
  } as const;
}

const ALLOWED_IMAGE_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);

/** Sniff format from base64 magic bytes; null when unrecognised. */
function sniffMime(base64: string): string | null {
  if (base64.startsWith("/9j/")) return "image/jpeg";
  if (base64.startsWith("iVBORw0KGgo")) return "image/png";
  if (base64.startsWith("UklGR")) return "image/webp"; // RIFF container
  if (base64.startsWith("JVBERi")) return "application/pdf";
  // HEIC/HEIF/AVIF: ISO-BMFF box, "ftyp" + brand (heic/heix/mif1/…)
  // at byte offset 4, which base64-encodes to a stable "Z0eXB…" prefix
  // pattern (verified against synthetic headers).
  const head = base64.slice(0, 24);
  if (/Z0eXB(oZW|taW|tc2|hdml)/.test(head)) {
    return "image/heic";
  }
  return null;
}

export interface PreparedScanImage {
  base64: string;
  mimeType: string;
  /** Approximate decoded size in bytes. */
  decodedBytes: number;
  /** True when above the 2 MB target but still under the hard cap. */
  overTarget: boolean;
}

export function prepareScanImage(input: {
  base64: string;
  mimeType?: string | null;
  kind: ScanImageKind;
  allowPdf?: boolean;
}): PreparedScanImage {
  let base64 = (input.base64 ?? "").trim();
  let declared = (input.mimeType ?? "").trim().toLowerCase();
  if (declared === "image/jpg") declared = "image/jpeg";

  // Strip a data: URI prefix if a caller handed us one.
  const dataUri = /^data:([^;,]+)?(;base64)?,/.exec(base64);
  if (dataUri) {
    if (!declared && dataUri[1]) declared = dataUri[1].toLowerCase();
    base64 = base64.slice(dataUri[0].length);
  }
  base64 = base64.replace(/\s+/g, "");

  if (!base64) {
    throw new ImagePrepError("No image was captured. Please take or choose a photo and try again.", "empty");
  }

  // Trust the bytes over the declared type: pickers sometimes report
  // HEIC for data they already re-encoded as JPEG (and vice versa).
  const mimeType = sniffMime(base64) ?? declared ?? "";

  if (mimeType === "image/heic" || mimeType === "image/heif" || declared === "image/heic" || declared === "image/heif") {
    // Only reach here when the bytes really are HEIC/HEIF (sniff wins
    // above when the picker already converted to JPEG).
    if (mimeType === "image/heic" || mimeType === "image/heif" || !ALLOWED_IMAGE_MIMES.has(mimeType)) {
      throw new ImagePrepError(
        "This photo is in HEIC format, which the scanner cannot read. Please convert it to JPG or PNG (for example, share/export it as JPG, or take a screenshot of it) and try again.",
        "heic",
      );
    }
  }

  const isPdf = mimeType === "application/pdf";
  if (isPdf && !input.allowPdf) {
    throw new ImagePrepError("PDFs can only be used for lab results. Please choose a JPG or PNG photo for this scan.", "unsupported");
  }
  if (!isPdf && !ALLOWED_IMAGE_MIMES.has(mimeType)) {
    throw new ImagePrepError(
      "That file type cannot be scanned. Please choose a JPG or PNG photo" +
        (input.allowPdf ? " or a PDF" : "") +
        " and try again. HEIC photos need converting to JPG/PNG first.",
      "unsupported",
    );
  }

  if (base64.length > MAX_BASE64_CHARS) {
    throw new ImagePrepError(
      input.kind === "lab"
        ? "That document is too large to send. Try a smaller PDF, or a clear photo/screenshot of just the results page (JPG or PNG), then try again."
        : "That photo is too large to send. Retake it a little closer so the subject fills the frame, or choose a smaller JPG/PNG photo, then try again.",
      "too_large",
    );
  }

  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  const decodedBytes = Math.floor((base64.length * 3) / 4) - padding;
  return {
    base64,
    mimeType,
    decodedBytes,
    overTarget: base64.length > TARGET_BASE64_BYTES,
  };
}

/** Pre-read check for document-picker assets, before loading MBs into memory. */
export function assertDocumentSizeOk(sizeBytes: number | null | undefined): void {
  // base64 inflates by ~4/3; MAX_BASE64_CHARS corresponds to ~4.5 MB raw.
  if (typeof sizeBytes === "number" && sizeBytes > (MAX_BASE64_CHARS * 3) / 4) {
    throw new ImagePrepError(
      "That document is too large to send. Try a smaller PDF, or a clear photo/screenshot of just the results page (JPG or PNG), then try again.",
      "too_large",
    );
  }
}

/**
 * Resize + re-encode a picked/captured photo before upload, using
 * expo-image-manipulator (added 2026-12-12). Longest edge capped at
 * SCAN_MAX_DIMENSION (lab: LAB_MAX_DIMENSION so small text stays
 * readable), JPEG at q0.7 (lab q0.8). This also converts HEIC to JPEG
 * on-device. Returns null when manipulation is unavailable/fails —
 * callers fall back to the original base64 + prepareScanImage checks,
 * so a manipulator failure never breaks a scan that worked before.
 */
export async function resizeScanImage(
  uri: string,
  kind: ScanImageKind,
  width?: number | null,
  height?: number | null,
): Promise<{ base64: string; mimeType: string } | null> {
  try {
    const ImageManipulator = await import("expo-image-manipulator");
    const maxDim = kind === "lab" ? LAB_MAX_DIMENSION : SCAN_MAX_DIMENSION;
    const actions: { resize: { width?: number; height?: number } }[] = [];
    if (width && height) {
      if (Math.max(width, height) > maxDim) {
        actions.push(
          width >= height ? { resize: { width: maxDim } } : { resize: { height: maxDim } },
        );
      }
    } else {
      // Unknown dimensions: cap width; manipulator preserves aspect.
      actions.push({ resize: { width: maxDim } });
    }
    const result = await ImageManipulator.manipulateAsync(uri, actions, {
      compress: kind === "lab" ? LAB_JPEG_QUALITY : 0.7,
      format: ImageManipulator.SaveFormat.JPEG,
      base64: true,
    });
    if (!result.base64) return null;
    return { base64: result.base64, mimeType: "image/jpeg" };
  } catch {
    return null;
  }
}


/** Plain advice for a scan confidence level. Pure — unit-tested. */
export function scanConfidenceAdvice(confidence: string | null | undefined): {
  level: "high" | "medium" | "low"; retakeRecommended: boolean; message: string;
} {
  const c = String(confidence ?? "").toLowerCase();
  if (c === "high") return { level: "high", retakeRecommended: false, message: "Clear reading. Still check the number matches your device before logging." };
  if (c === "medium") return { level: "medium", retakeRecommended: true, message: "Medium confidence — check every digit against your device. If anything looks off, retake closer with no glare." };
  return { level: "low", retakeRecommended: true, message: "Low confidence — retake recommended: fill the frame with the screen, avoid glare, hold steady. Do not log a number you cannot verify." };
}
