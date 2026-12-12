/**
 * Phone normalisation mirrored from lib/phone.ts
 * (normalizePhoneForWhatsApp) instead of imported: this file must stay
 * import-free so plain-Node unit tests can load it (Node type-stripping
 * cannot resolve the extensionless imports Metro/TS use, and TS
 * rejects explicit .ts extensions here). Equivalence with phone.ts is
 * asserted in lib/__tests__/pro-gates.test.ts — keep them in sync.
 */
function normalizePhoneDigits(raw: string): string {
  let digits = String(raw).replace(/[^\d]/g, "");
  if (!digits) return "";
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (/^0\d{9}$/.test(digits)) return `233${digits.slice(1)}`;
  if (/^[25]\d{8}$/.test(digits)) return `233${digits}`;
  return digits;
}

/**
 * PRO gate arithmetic. Pure (no RN imports) so it is unit-testable in
 * plain Node, like lib/phone.ts.
 *
 * Caregivers: the free plan includes ONE caregiver in total, as sold on
 * the paywall. That one can be the legacy "primary caregiver"
 * (profile.caregiverPhone/caregiverEmail, edited in Settings) OR an
 * entry in profile.caregivers (Circle of Care) — they are the same
 * slot, not one each. The same person saved in both places (same
 * phone or same email) counts once, so nobody is double-charged for
 * duplicating their one free caregiver.
 *
 * Existing users are never broken by this: nobody is removed, and
 * safety alerts keep going to every saved contact on every plan.
 * The gate only stops a free user who already has >= 1 distinct
 * caregiver from ADDING another one.
 */
export const FREE_CAREGIVER_LIMIT = 1;

/**
 * Automatic (server-sent) alerts go to at most this many contacts per
 * alert — the server cap (see services/emergencyService.ts
 * MAX_SERVER_CONTACTS, which must stay equal to this). Disclosed on
 * the paywall and the caregivers screen; "unlimited caregivers" must
 * never be sold without this cap next to it.
 */
export const MAX_AUTOMATIC_ALERT_CONTACTS = 5;

export interface CaregiverLike {
  phone?: string | null;
  email?: string | null;
}

export interface CaregiverProfileLike {
  caregiverPhone?: string | null;
  caregiverEmail?: string | null;
  caregivers?: CaregiverLike[] | null;
}

function phoneKey(raw: string | null | undefined): string {
  const digits = normalizePhoneDigits(raw ?? "");
  return digits ? `p:${digits}` : "";
}

function emailKey(raw: string | null | undefined): string {
  const email = String(raw ?? "").trim().toLowerCase();
  return email ? `e:${email}` : "";
}

/**
 * Number of DISTINCT caregiver recipients across the legacy primary
 * caregiver and the Circle of Care list. Two entries are the same
 * recipient when they share a phone number (after Ghana/international
 * normalisation, so 0244… and +233 24… match) or an email address.
 * Entries with neither phone nor email cannot receive alerts and do
 * not count.
 */
export function distinctCaregiverCount(profile: CaregiverProfileLike): number {
  const entries: CaregiverLike[] = [
    { phone: profile.caregiverPhone, email: profile.caregiverEmail },
    ...(Array.isArray(profile.caregivers) ? profile.caregivers : []),
  ].filter((c) => phoneKey(c?.phone) || emailKey(c?.email));

  // Union-find: merge entries sharing a phone or an email.
  const parent = entries.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const seen = new Map<string, number>();
  entries.forEach((entry, i) => {
    for (const key of [phoneKey(entry.phone), emailKey(entry.email)]) {
      if (!key) continue;
      const other = seen.get(key);
      if (other === undefined) seen.set(key, i);
      else parent[find(i)] = find(other);
    }
  });
  return new Set(entries.map((_, i) => find(i))).size;
}

/** True when this user may add another caregiver right now. */
export function canAddCaregiver(isPro: boolean, profile: CaregiverProfileLike): boolean {
  return isPro || distinctCaregiverCount(profile) < FREE_CAREGIVER_LIMIT;
}
