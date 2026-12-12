/**
 * Phone-number normalisation for WhatsApp/SMS deep links.
 * Pure (no RN imports) so it is unit-testable in plain Node.
 *
 * WhatsApp requires full international format without '+' or leading zero,
 * e.g. Ghana 0244123456 -> 233244123456. A local-format number passed raw
 * silently opens WhatsApp to nobody — in an emergency that is a lost alert.
 */
export function normalizePhoneForWhatsApp(raw: string | null | undefined): string {
  if (!raw) return "";
  let digits = String(raw).replace(/[^\d]/g, "");
  if (!digits) return "";
  // International dialling prefix 00 -> country code follows.
  if (digits.startsWith("00")) digits = digits.slice(2);
  // Ghana local format: 0 + 9 digits.
  if (/^0\d{9}$/.test(digits)) return `233${digits.slice(1)}`;
  // Ghana without trunk zero and without country code: 9 digits starting 2/5.
  if (/^[25]\d{8}$/.test(digits)) return `233${digits}`;
  // Already international (233… or any other country code): keep as-is.
  return digits;
}

/** tel:/sms: target — keep a leading + when the stored number had one. */
export function normalizePhoneForSms(raw: string | null | undefined): string {
  if (!raw) return "";
  const trimmed = String(raw).trim();
  const intl = normalizePhoneForWhatsApp(trimmed);
  if (!intl) return "";
  return trimmed.startsWith("+") || /^0\d{9}$/.test(trimmed.replace(/[^\d]/g, ""))
    ? `+${intl}`
    : intl;
}
