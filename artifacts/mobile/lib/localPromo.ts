/**
 * Local (on-phone) promo code — works with no internet, no account,
 * no Supabase setup.
 *
 * How it works: the phone owner creates the code once in
 * Settings → Promo Code. Only a salted, iterated hash is stored on the
 * phone (never the code itself, nothing in the app bundle to extract).
 * Entering that code later unlocks PRO on this phone.
 *
 * Honest limits: this is a per-phone code. It does not travel to other
 * phones — each phone's owner sets their own. That is the trade-off of
 * "local": no server means no shared code. For a code you share with
 * other people, use the server promo (lib/promoCode.ts).
 */
import { hashPin, sha256Hex } from "./clinical.ts";
import { normalizePromoCode } from "./promoCode.ts";

export const LOCAL_PROMO_HASH_KEY = "localPromoCodeHash";
export const LOCAL_PROMO_PRO_KEY = "localPromoPro";
export const LOCAL_PROMO_ATTEMPTS_KEY = "localPromoAttempts";
export const LOCAL_PROMO_MAX_ATTEMPTS = 5;
export const LOCAL_PROMO_LOCK_MS = 15 * 60 * 1000;

export interface LocalPromoAttempts {
  fails: number;
  lockedUntil: number;
}

export function hashLocalPromoCode(code: string): string | null {
  const normalized = normalizePromoCode(code);
  if (!normalized) return null;
  return hashPin(normalized);
}

export function verifyLocalPromoCode(code: string, storedHash: string | null): boolean {
  const normalized = normalizePromoCode(code);
  if (!normalized || !storedHash) return false;
  // Same v3 format as hashPin, verified here because verifyPin is
  // PIN-only (6 digits) and promo codes are longer.
  const parts = storedHash.split("$");
  if (parts.length !== 4 || parts[0] !== "v3") return false;
  const iterations = Number(parts[1]);
  const salt = parts[2];
  if (!salt || !Number.isInteger(iterations) || iterations < 1 || iterations > 1000000) return false;
  let hash = sha256Hex(`${salt}:${normalized}`);
  for (let i = 1; i < iterations; i++) hash = sha256Hex(`${salt}:${hash}`);
  if (hash.length !== parts[3].length) return false;
  let diff = 0;
  for (let i = 0; i < hash.length; i++) diff |= hash.charCodeAt(i) ^ parts[3].charCodeAt(i);
  return diff === 0;
}

/** Pure lockout state machine: 5 wrong tries locks for 15 minutes. */
export function nextAttempts(
  prev: LocalPromoAttempts | null,
  success: boolean,
  now: number
): LocalPromoAttempts {
  if (success) return { fails: 0, lockedUntil: 0 };
  const fails = (prev && prev.lockedUntil <= now ? prev.fails : 0) + 1;
  return {
    fails,
    lockedUntil: fails >= LOCAL_PROMO_MAX_ATTEMPTS ? now + LOCAL_PROMO_LOCK_MS : 0,
  };
}

export function isLocked(attempts: LocalPromoAttempts | null, now: number): boolean {
  return Boolean(attempts && attempts.lockedUntil > now);
}
