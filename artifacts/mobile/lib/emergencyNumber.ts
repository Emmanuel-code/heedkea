/**
 * Country-aware emergency number. Pure (no RN imports) so mapping,
 * derivation, and persistence parsing are unit-testable in plain Node.
 *
 * The number shown/dialled everywhere (SOS, critical-reading copy,
 * alerts, learn/privacy) comes from the user's selected country:
 * defaulted from device locale/region (then timezone), chosen
 * explicitly in profile setup and editable in Settings, persisted
 * on device. It deliberately does NOT depend on any phone number or
 * login method — the same number applies however the user signs in. Countries not
 * in the verified map fall back to 112 with an honest label — the UI
 * must say it may not be the local number rather than pretending.
 *
 * Numbers are the general/medical emergency number for each country
 * (ambulance where that is a separate well-known number). Only
 * countries whose number is well established are listed; when in
 * doubt a country is left to the fallback instead of guessed.
 */
export interface EmergencyCountry {
  /** ISO 3166-1 alpha-2, or "OTHER" for the fallback entry. */
  iso: string;
  name: string;
  /** Phone dial code without "+", e.g. "233". Empty for OTHER. */
  dialCode: string;
  /** Number to dial for emergency/medical help. */
  emergency: string;
  /** Optional honest qualifier, e.g. "112 also works". */
  note?: string;
}

export const FALLBACK_EMERGENCY_NUMBER = "112";
export const EMERGENCY_COUNTRY_STORAGE_KEY = "emergencyCountry";

export const EMERGENCY_COUNTRIES: EmergencyCountry[] = [
  { iso: "GH", name: "Ghana", dialCode: "233", emergency: "112" },
  { iso: "NG", name: "Nigeria", dialCode: "234", emergency: "112" },
  { iso: "KE", name: "Kenya", dialCode: "254", emergency: "999", note: "112 also works" },
  { iso: "ZA", name: "South Africa", dialCode: "27", emergency: "10177", note: "112 from a mobile also works" },
  { iso: "EG", name: "Egypt", dialCode: "20", emergency: "123", note: "Ambulance; police 122" },
  { iso: "TZ", name: "Tanzania", dialCode: "255", emergency: "112" },
  { iso: "UG", name: "Uganda", dialCode: "256", emergency: "999", note: "112 also works" },
  { iso: "RW", name: "Rwanda", dialCode: "250", emergency: "112" },
  { iso: "US", name: "United States", dialCode: "1", emergency: "911" },
  { iso: "CA", name: "Canada", dialCode: "1", emergency: "911" },
  { iso: "MX", name: "Mexico", dialCode: "52", emergency: "911" },
  { iso: "BR", name: "Brazil", dialCode: "55", emergency: "192", note: "Ambulance (SAMU); police 190" },
  { iso: "AR", name: "Argentina", dialCode: "54", emergency: "107", note: "Ambulance; 911 also works" },
  { iso: "CO", name: "Colombia", dialCode: "57", emergency: "123" },
  { iso: "CL", name: "Chile", dialCode: "56", emergency: "131", note: "Ambulance; police 133" },
  { iso: "GB", name: "United Kingdom", dialCode: "44", emergency: "999", note: "112 also works" },
  { iso: "IE", name: "Ireland", dialCode: "353", emergency: "999", note: "112 also works" },
  // EU / EEA: 112 is the common emergency number.
  { iso: "DE", name: "Germany", dialCode: "49", emergency: "112" },
  { iso: "FR", name: "France", dialCode: "33", emergency: "112" },
  { iso: "IT", name: "Italy", dialCode: "39", emergency: "112" },
  { iso: "ES", name: "Spain", dialCode: "34", emergency: "112" },
  { iso: "PT", name: "Portugal", dialCode: "351", emergency: "112" },
  { iso: "NL", name: "Netherlands", dialCode: "31", emergency: "112" },
  { iso: "BE", name: "Belgium", dialCode: "32", emergency: "112" },
  { iso: "AT", name: "Austria", dialCode: "43", emergency: "112" },
  { iso: "PL", name: "Poland", dialCode: "48", emergency: "112" },
  { iso: "CZ", name: "Czechia", dialCode: "420", emergency: "112" },
  { iso: "SK", name: "Slovakia", dialCode: "421", emergency: "112" },
  { iso: "HU", name: "Hungary", dialCode: "36", emergency: "112" },
  { iso: "HR", name: "Croatia", dialCode: "385", emergency: "112" },
  { iso: "SI", name: "Slovenia", dialCode: "386", emergency: "112" },
  { iso: "GR", name: "Greece", dialCode: "30", emergency: "112" },
  { iso: "DK", name: "Denmark", dialCode: "45", emergency: "112" },
  { iso: "FI", name: "Finland", dialCode: "358", emergency: "112" },
  { iso: "SE", name: "Sweden", dialCode: "46", emergency: "112" },
  { iso: "EE", name: "Estonia", dialCode: "372", emergency: "112" },
  { iso: "LV", name: "Latvia", dialCode: "371", emergency: "112" },
  { iso: "LT", name: "Lithuania", dialCode: "370", emergency: "112" },
  { iso: "MT", name: "Malta", dialCode: "356", emergency: "112" },
  { iso: "CY", name: "Cyprus", dialCode: "357", emergency: "112" },
  { iso: "RO", name: "Romania", dialCode: "40", emergency: "112" },
  { iso: "BG", name: "Bulgaria", dialCode: "359", emergency: "112" },
  { iso: "LU", name: "Luxembourg", dialCode: "352", emergency: "112" },
  { iso: "NO", name: "Norway", dialCode: "47", emergency: "112", note: "Medical emergency 113" },
  { iso: "CH", name: "Switzerland", dialCode: "41", emergency: "112", note: "Ambulance 144" },
  { iso: "TR", name: "Türkiye", dialCode: "90", emergency: "112" },
  { iso: "UA", name: "Ukraine", dialCode: "380", emergency: "103", note: "Ambulance; 112 also works" },
  { iso: "RU", name: "Russia", dialCode: "7", emergency: "112" },
  { iso: "IL", name: "Israel", dialCode: "972", emergency: "101", note: "Ambulance (MDA); police 100" },
  { iso: "AE", name: "United Arab Emirates", dialCode: "971", emergency: "998", note: "Ambulance; police 999" },
  { iso: "SA", name: "Saudi Arabia", dialCode: "966", emergency: "911" },
  { iso: "QA", name: "Qatar", dialCode: "974", emergency: "999" },
  { iso: "KW", name: "Kuwait", dialCode: "965", emergency: "112" },
  { iso: "IN", name: "India", dialCode: "91", emergency: "112" },
  { iso: "BD", name: "Bangladesh", dialCode: "880", emergency: "999" },
  { iso: "LK", name: "Sri Lanka", dialCode: "94", emergency: "1990", note: "Ambulance (Suwa Seriya); police 119" },
  { iso: "JP", name: "Japan", dialCode: "81", emergency: "119", note: "Ambulance/fire; police 110" },
  { iso: "KR", name: "South Korea", dialCode: "82", emergency: "119", note: "Ambulance/fire; police 112" },
  { iso: "CN", name: "China", dialCode: "86", emergency: "120", note: "Ambulance; police 110" },
  { iso: "TW", name: "Taiwan", dialCode: "886", emergency: "119" },
  { iso: "HK", name: "Hong Kong", dialCode: "852", emergency: "999" },
  { iso: "SG", name: "Singapore", dialCode: "65", emergency: "995", note: "Ambulance/fire; police 999" },
  { iso: "MY", name: "Malaysia", dialCode: "60", emergency: "999" },
  { iso: "TH", name: "Thailand", dialCode: "66", emergency: "1669", note: "Ambulance; police 191" },
  { iso: "VN", name: "Vietnam", dialCode: "84", emergency: "115", note: "Ambulance; police 113" },
  { iso: "ID", name: "Indonesia", dialCode: "62", emergency: "112" },
  { iso: "PH", name: "Philippines", dialCode: "63", emergency: "911" },
  { iso: "AU", name: "Australia", dialCode: "61", emergency: "000" },
  { iso: "NZ", name: "New Zealand", dialCode: "64", emergency: "111" },
];

export const OTHER_COUNTRY: EmergencyCountry = {
  iso: "OTHER",
  name: "Other country",
  dialCode: "",
  emergency: FALLBACK_EMERGENCY_NUMBER,
  note: "112 is used in many countries, but it may not be your local emergency number — check and save your country in Settings",
};

const BY_ISO = new Map(EMERGENCY_COUNTRIES.map((c) => [c.iso, c]));

export function countryByIso(iso: string | null | undefined): EmergencyCountry {
  if (!iso) return OTHER_COUNTRY;
  return BY_ISO.get(String(iso).trim().toUpperCase()) ?? OTHER_COUNTRY;
}

/** Emergency number for an ISO country code; 112 fallback. */
export function emergencyNumberForCountry(iso: string | null | undefined): string {
  return countryByIso(iso).emergency;
}

/**
 * ISO country for a phone dial code ("+233" / "233" -> "GH").
 * Shared codes (+1 US/CA, +7 RU/KZ) resolve to the first listed
 * country; the user can correct it in Settings. Null when unknown.
 */
export function countryIsoForDialCode(dialCode: string | null | undefined): string | null {
  const digits = String(dialCode ?? "").replace(/[^\d]/g, "");
  if (!digits) return null;
  return EMERGENCY_COUNTRIES.find((c) => c.dialCode === digits)?.iso ?? null;
}

/**
 * ISO country from a full international phone number ("+23324…" ->
 * "GH") by longest dial-code prefix match. Null when unknown/local.
 */
export function countryIsoForPhoneNumber(phone: string | null | undefined): string | null {
  const raw = String(phone ?? "").trim();
  if (!raw.startsWith("+") && !raw.startsWith("00")) return null;
  const digits = raw.replace(/[^\d]/g, "").replace(/^00/, "");
  let best: EmergencyCountry | null = null;
  for (const c of EMERGENCY_COUNTRIES) {
    if (digits.startsWith(c.dialCode) && (!best || c.dialCode.length > best.dialCode.length)) {
      best = c;
    }
  }
  return best?.iso ?? null;
}

/** ISO country from a BCP-47 locale ("en-GH" -> "GH"). Null if none. */
export function countryIsoForLocale(locale: string | null | undefined): string | null {
  const match = String(locale ?? "").match(/[-_]([A-Za-z]{2})(?:[-_]|$)/);
  if (!match) return null;
  const iso = match[1].toUpperCase();
  return BY_ISO.has(iso) ? iso : null;
}

const TIMEZONE_COUNTRY: Record<string, string> = {
  "Africa/Accra": "GH",
  "Africa/Lagos": "NG",
  "Africa/Nairobi": "KE",
  "Africa/Johannesburg": "ZA",
  "Africa/Cairo": "EG",
  "Africa/Dar_es_Salaam": "TZ",
  "Africa/Kampala": "UG",
  "Africa/Kigali": "RW",
  "Europe/London": "GB",
  "Europe/Dublin": "IE",
  "Europe/Berlin": "DE",
  "Europe/Paris": "FR",
  "Europe/Rome": "IT",
  "Europe/Madrid": "ES",
  "Europe/Lisbon": "PT",
  "Europe/Amsterdam": "NL",
  "Europe/Brussels": "BE",
  "Europe/Vienna": "AT",
  "Europe/Warsaw": "PL",
  "Europe/Prague": "CZ",
  "Europe/Bratislava": "SK",
  "Europe/Budapest": "HU",
  "Europe/Zagreb": "HR",
  "Europe/Ljubljana": "SI",
  "Europe/Athens": "GR",
  "Europe/Copenhagen": "DK",
  "Europe/Helsinki": "FI",
  "Europe/Stockholm": "SE",
  "Europe/Tallinn": "EE",
  "Europe/Riga": "LV",
  "Europe/Vilnius": "LT",
  "Europe/Malta": "MT",
  "Asia/Nicosia": "CY",
  "Europe/Bucharest": "RO",
  "Europe/Sofia": "BG",
  "Europe/Luxembourg": "LU",
  "Europe/Oslo": "NO",
  "Europe/Zurich": "CH",
  "Europe/Istanbul": "TR",
  "Europe/Kyiv": "UA",
  "Europe/Kiev": "UA",
  "Europe/Moscow": "RU",
  "Asia/Jerusalem": "IL",
  "Asia/Dubai": "AE",
  "Asia/Riyadh": "SA",
  "Asia/Qatar": "QA",
  "Asia/Kuwait": "KW",
  "Asia/Kolkata": "IN",
  "Asia/Calcutta": "IN",
  "Asia/Dhaka": "BD",
  "Asia/Colombo": "LK",
  "Asia/Tokyo": "JP",
  "Asia/Seoul": "KR",
  "Asia/Shanghai": "CN",
  "Asia/Taipei": "TW",
  "Asia/Hong_Kong": "HK",
  "Asia/Singapore": "SG",
  "Asia/Kuala_Lumpur": "MY",
  "Asia/Bangkok": "TH",
  "Asia/Ho_Chi_Minh": "VN",
  "Asia/Jakarta": "ID",
  "Asia/Manila": "PH",
  "Australia/Sydney": "AU",
  "Australia/Melbourne": "AU",
  "Australia/Brisbane": "AU",
  "Australia/Perth": "AU",
  "Australia/Adelaide": "AU",
  "Pacific/Auckland": "NZ",
  "America/Mexico_City": "MX",
  "America/Sao_Paulo": "BR",
  "America/Argentina/Buenos_Aires": "AR",
  "America/Bogota": "CO",
  "America/Santiago": "CL",
  "America/Toronto": "CA",
  "America/Vancouver": "CA",
};

/** ISO country from an IANA timezone. Null when unmapped. */
export function countryIsoForTimezone(timezone: string | null | undefined): string | null {
  return TIMEZONE_COUNTRY[String(timezone ?? "")] ?? null;
}

/**
 * Best default country before the user chooses: device locale/region
 * first, then timezone. Never a phone number or login credential.
 * Null when nothing is known (caller uses the 112 fallback label).
 */
export function deriveDefaultCountryIso(input: {
  locale?: string | null;
  timezone?: string | null;
}): string | null {
  return countryIsoForLocale(input.locale) ?? countryIsoForTimezone(input.timezone);
}

/** Serialise the user's chosen country for AsyncStorage. */
export function serializeEmergencyCountry(iso: string): string {
  return JSON.stringify({ iso: countryByIso(iso).iso });
}

/**
 * Parse a persisted country. Accepts the JSON form and a bare ISO
 * string; returns null for anything unrecognised so the caller can
 * fall back to derivation instead of trusting corrupt storage.
 */
export function parseStoredEmergencyCountry(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    const iso = typeof parsed === "string" ? parsed : parsed?.iso;
    if (typeof iso === "string" && (BY_ISO.has(iso.toUpperCase()) || iso.toUpperCase() === "OTHER")) {
      return iso.toUpperCase();
    }
    return null;
  } catch {
    const iso = String(raw).trim().toUpperCase();
    return BY_ISO.has(iso) || iso === "OTHER" ? iso : null;
  }
}
