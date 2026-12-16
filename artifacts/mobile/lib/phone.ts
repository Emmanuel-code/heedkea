/**
 * Phone-number normalisation for WhatsApp/SMS deep links.
 * Pure (no RN imports) so it is unit-testable in plain Node.
 *
 * WhatsApp requires full international format without '+' or leading zero,
 * e.g. Ghana 0244123456 -> 233244123456. A local-format number passed raw
 * silently opens WhatsApp to nobody — in an emergency that is a lost alert.
 *
 * Only Ghana local numbers are rewritten to +233: a trunk-0 number whose
 * second digit is 2 or 5 (Ghana mobile ranges 02x/05x) or a bare 9-digit
 * 2x/5x number. Other countries' local numbers (e.g. Kenyan 0712…, South
 * African 082…) are NOT forced to Ghana — without a country code we cannot
 * know their country, so they are returned as dialled (SMS still works
 * locally) rather than silently alerting a stranger in Ghana. Numbers that
 * already carry a country code (+… or 00…) are always respected as-is.
 */
const GHANA_LOCAL = /^0[25]\d{8}$/;
const GHANA_BARE = /^[25]\d{8}$/;

export function normalizePhoneForWhatsApp(raw: string | null | undefined): string {
  if (!raw) return "";
  const trimmed = String(raw).trim();
  let digits = trimmed.replace(/[^\d]/g, "");
  if (!digits) return "";
  // Explicit international format: +<country>… or 00<country>… — respect it.
  if (trimmed.startsWith("+")) return digits;
  if (digits.startsWith("00")) return digits.slice(2);
  // Ghana local format: 0 + 9 digits in a Ghana mobile range.
  if (GHANA_LOCAL.test(digits)) return `233${digits.slice(1)}`;
  // Ghana without trunk zero and without country code: 9 digits starting 2/5.
  if (GHANA_BARE.test(digits)) return `233${digits}`;
  // Already international (233… or any other country code), or another
  // country's local number we must not guess at: keep as-is.
  return digits;
}

/** tel:/sms: target — keep a leading + when the stored number had one. */
export function normalizePhoneForSms(raw: string | null | undefined): string {
  if (!raw) return "";
  const trimmed = String(raw).trim();
  const digits = trimmed.replace(/[^\d]/g, "");
  if (!digits) return "";
  if (trimmed.startsWith("+")) return `+${digits}`;
  if (digits.startsWith("00")) return `+${digits.slice(2)}`;
  if (GHANA_LOCAL.test(digits) || GHANA_BARE.test(digits)) {
    return `+${normalizePhoneForWhatsApp(trimmed)}`;
  }
  // Another country's local number: dial exactly as stored, no invented +233.
  return digits;
}
