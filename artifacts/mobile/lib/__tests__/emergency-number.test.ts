// @ts-nocheck — node:test types are not in the mobile tsconfig.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  countryByIso,
  countryIsoForDialCode,
  countryIsoForLocale,
  countryIsoForPhoneNumber,
  countryIsoForTimezone,
  deriveDefaultCountryIso,
  emergencyNumberForCountry,
  parseStoredEmergencyCountry,
  serializeEmergencyCountry,
  EMERGENCY_COUNTRIES,
} from "../emergencyNumber.ts";

test("emergency mapping: required countries", () => {
  assert.equal(emergencyNumberForCountry("GH"), "112");
  assert.equal(emergencyNumberForCountry("US"), "911");
  assert.equal(emergencyNumberForCountry("CA"), "911");
  assert.equal(emergencyNumberForCountry("GB"), "999");
  assert.equal(emergencyNumberForCountry("IE"), "999");
  // EU sample
  for (const iso of ["DE", "FR", "IT", "ES", "NL", "SE", "PL"]) {
    assert.equal(emergencyNumberForCountry(iso), "112", iso);
  }
  assert.equal(emergencyNumberForCountry("NG"), "112");
  assert.equal(emergencyNumberForCountry("KE"), "999");
  assert.match(countryByIso("KE").note, /112 also/);
  assert.equal(emergencyNumberForCountry("ZA"), "10177");
  assert.match(countryByIso("ZA").note, /112 from a mobile/);
  assert.equal(emergencyNumberForCountry("IN"), "112");
  assert.equal(emergencyNumberForCountry("AU"), "000");
  assert.equal(emergencyNumberForCountry("NZ"), "111");
  assert.equal(emergencyNumberForCountry("JP"), "119");
});

test("emergency mapping: unknown country falls back to 112, honestly labelled", () => {
  assert.equal(emergencyNumberForCountry("XX"), "112");
  assert.equal(emergencyNumberForCountry(null), "112");
  assert.equal(emergencyNumberForCountry("OTHER"), "112");
  assert.match(countryByIso("XX").note, /may not be your local emergency number/);
  // Case-insensitive ISO.
  assert.equal(emergencyNumberForCountry("gh"), "112");
  assert.equal(emergencyNumberForCountry("us"), "911");
});

test("emergency mapping: no duplicate ISO, every entry dialable", () => {
  const isos = EMERGENCY_COUNTRIES.map((c) => c.iso);
  assert.equal(new Set(isos).size, isos.length);
  for (const c of EMERGENCY_COUNTRIES) {
    assert.match(c.emergency, /^\d{3,5}$/, c.iso);
    assert.match(c.dialCode, /^\d+$/, c.iso);
  }
});

test("dial-code helpers (not used for emergency default)", () => {
  assert.equal(countryIsoForDialCode("+233"), "GH");
  assert.equal(countryIsoForDialCode("44"), "GB");
  assert.equal(countryIsoForDialCode("+999"), null);
  assert.equal(countryIsoForPhoneNumber("+233244123456"), "GH");
  assert.equal(countryIsoForPhoneNumber("+442071234567"), "GB");
  assert.equal(countryIsoForPhoneNumber("002542071234567"), "KE");
  assert.equal(countryIsoForPhoneNumber("0244123456"), null); // local format: unknown
  // Derivation must NOT depend on a phone number / login method:
  // locale wins, and a phone-shaped input is simply not accepted.
  assert.equal(
    deriveDefaultCountryIso({ locale: "en-US", timezone: "Europe/London" }),
    "US"
  );
});

test("derivation: locale then timezone", () => {
  assert.equal(countryIsoForLocale("en-GH"), "GH");
  assert.equal(countryIsoForLocale("en_US"), "US");
  assert.equal(countryIsoForLocale("en"), null);
  assert.equal(countryIsoForTimezone("Africa/Accra"), "GH");
  assert.equal(countryIsoForTimezone("Australia/Sydney"), "AU");
  assert.equal(countryIsoForTimezone("Mars/Olympus"), null);
  assert.equal(deriveDefaultCountryIso({ locale: "fr-FR", timezone: "Africa/Accra" }), "FR");
  assert.equal(deriveDefaultCountryIso({ timezone: "Africa/Nairobi" }), "KE");
  assert.equal(deriveDefaultCountryIso({}), null);
});

test("persistence: round-trip and corrupt storage rejected", () => {
  assert.equal(parseStoredEmergencyCountry(serializeEmergencyCountry("KE")), "KE");
  assert.equal(parseStoredEmergencyCountry(serializeEmergencyCountry("OTHER")), "OTHER");
  assert.equal(parseStoredEmergencyCountry('"GH"'), "GH");
  assert.equal(parseStoredEmergencyCountry("GH"), "GH");
  assert.equal(parseStoredEmergencyCountry("gh"), "GH");
  assert.equal(parseStoredEmergencyCountry(null), null);
  assert.equal(parseStoredEmergencyCountry(""), null);
  assert.equal(parseStoredEmergencyCountry("{not json"), null);
  assert.equal(parseStoredEmergencyCountry('{"iso":"XX"}'), null);
  // Unknown ISO serialises as the honest OTHER fallback, never a guess.
  assert.equal(parseStoredEmergencyCountry(serializeEmergencyCountry("XX")), "OTHER");
});
