/**
 * Promo-code PRO unlock (developer-shared codes).
 *
 * The code itself never ships in the app and is never stored on device:
 * Settings sends it once to the api-server, which hashes it and checks
 * the hash against promo_codes in Supabase (see supabase_schema.sql and
 * artifacts/api-server/src/routes/promo.ts). Only the resulting
 * entitlement ("this account redeemed a promo") is kept, tied to the
 * signed-in account id so signing into a different account on the same
 * phone does not inherit it.
 *
 * Effective PRO = store subscription (RevenueCat) OR promo. RevenueCat
 * revalidation must never strip a promo unlock, and a promo must never
 * mask a store expiry for billing copy — hence two separate flags.
 */
export const PROMO_PRO_STORAGE_KEY = "promoProAccountId";

export function normalizePromoCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const code = raw.trim().toUpperCase().replace(/\s+/g, "");
  if (code.length < 8 || code.length > 64) return null;
  if (!/^[A-Z0-9-]+$/.test(code)) return null;
  return code;
}

export function effectiveIsPro(storePro: boolean, promoPro: boolean): boolean {
  return storePro === true || promoPro === true;
}

/** Stored promo belongs to exactly one account; no account = no promo. */
export function promoAppliesTo(storedAccountId: string | null, accountId: string | null): boolean {
  return Boolean(storedAccountId && accountId && storedAccountId === accountId);
}

export type PromoRedeemOutcome =
  | { ok: true; alreadyRedeemed: boolean }
  | { ok: false; code: string; message: string };

export function promoErrorMessage(status: number, serverMessage?: unknown): string {
  if (typeof serverMessage === "string" && serverMessage.trim()) return serverMessage;
  if (status === 401) return "Sign in first, then enter your promo code. Promo PRO is tied to your HEEDKEA account.";
  if (status === 429) return "Too many promo attempts. Please wait a while and try again.";
  if (status === 404 || status === 400) return "That promo code is not valid. Check it and try again.";
  return "Promo code could not be checked right now. Check your connection and try again.";
}
