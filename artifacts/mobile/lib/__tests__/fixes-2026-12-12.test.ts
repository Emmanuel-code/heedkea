// @ts-nocheck — node:test types are not in the mobile tsconfig.
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizePhoneForWhatsApp, normalizePhoneForSms } from "../phone.ts";
import { voiceGlucoseToMgDl, migrateGlucoseUnit, normalizeGlucoseToMgDl } from "../units.ts";
import {
  isPlausibleGlucoseMgDl, isExtremeGlucoseMgDl, isPlausibleBP, isExtremeBP,
  glucoseAlertLevel, bpAlertLevel, verifyPinDetailed, hashPin, isWeakPin,
} from "../clinical.ts";
import { buildBackup, parseBackup, mergeBackupList } from "../backup.ts";

test("voice: '6.5 mmol/L' logs ~117 mg/dL, single conversion", () => {
  // parseVoiceLog converts spoken mmol/L once: 6.5 -> 117 mg/dL.
  const parsedMgDl = normalizeGlucoseToMgDl(6.5, "mmol/L").valueMgDl;
  assert.equal(parsedMgDl, 117);
  // AppContext must not convert again (117 -> 2108 was the bug).
  assert.equal(voiceGlucoseToMgDl(parsedMgDl), 117);
  assert.equal(isPlausibleGlucoseMgDl(voiceGlucoseToMgDl(parsedMgDl)), true);
});

test("phone: Ghana numbers normalize to 233… for WhatsApp", () => {
  assert.equal(normalizePhoneForWhatsApp("0244123456"), "233244123456");
  assert.equal(normalizePhoneForWhatsApp("+233 24 412 3456"), "233244123456");
  assert.equal(normalizePhoneForWhatsApp("233244123456"), "233244123456");
  assert.equal(normalizePhoneForWhatsApp("00233244123456"), "233244123456");
  assert.equal(normalizePhoneForWhatsApp("+1 (555) 000-0000"), "15550000000");
  assert.equal(normalizePhoneForSms("0244123456"), "+233244123456");
});

test("extremes: meter HI/LO and systolic <50 are loggable + critical", () => {
  assert.equal(isPlausibleGlucoseMgDl(650), true);
  assert.equal(isExtremeGlucoseMgDl(650), true);
  assert.equal(glucoseAlertLevel(650), "critical");
  assert.equal(isPlausibleGlucoseMgDl(15), true);
  assert.equal(isExtremeGlucoseMgDl(15), true);
  assert.equal(glucoseAlertLevel(15), "critical");
  assert.equal(isPlausibleGlucoseMgDl(0), false);
  assert.equal(isPlausibleGlucoseMgDl(9999), false);
  assert.equal(isPlausibleBP(45, 30), true);
  assert.equal(isExtremeBP(45, 30), true);
  assert.equal(bpAlertLevel(45, 30), "critical");
  assert.equal(bpAlertLevel(210, 130), "critical");
});

test("legacy weak PIN verifies but must reset; wrong PIN still wrong", () => {
  assert.equal(verifyPinDetailed("123456", "123456"), "ok_must_reset");
  assert.equal(verifyPinDetailed("123123", "123123"), "ok_must_reset");
  assert.equal(verifyPinDetailed("654321", "123456"), "wrong");
  const hashed = hashPin("482916", "testsalt");
  assert.equal(verifyPinDetailed("482916", hashed), "ok");
  assert.equal(verifyPinDetailed("482917", hashed), "wrong");
  // Weak rules are the same everywhere (auth previously allowed 123123).
  assert.equal(isWeakPin("123123"), true);
});

test("legacy profile without glucoseUnit stays mg/dL; new profile mmol/L", () => {
  assert.equal(migrateGlucoseUnit(undefined, true), "mg/dL");
  assert.equal(migrateGlucoseUnit(null, true), "mg/dL");
  assert.equal(migrateGlucoseUnit(undefined, false), "mmol/L");
  assert.equal(migrateGlucoseUnit("mmol/L", true), "mmol/L");
});

test("backup: round-trip, validation, merge never overwrites", () => {
  const backup = buildBackup({
    condition: "type2_diabetes", profile: { name: "Ama" },
    glucoseReadings: [{ id: "g1", value: 117, timestamp: 1 }],
    bpReadings: [], symptomEntries: [], healthEvents: [{ id: "e1", kind: "insulin", timestamp: 2 }],
    medications: [], alerts: [], hydration: { "hydration_2026-12-12": 6, bogus: 3 },
  }, 123);
  const parsed = parseBackup(JSON.stringify(backup));
  assert.equal(parsed.glucoseReadings.length, 1);
  assert.deepEqual(parsed.hydration, { "hydration_2026-12-12": 6 });
  assert.throws(() => parseBackup("{}"), /not a HEEDKEA backup/);
  assert.throws(() => parseBackup("nope"), /not a HEEDKEA backup/);
  const { merged, added } = mergeBackupList([{ id: "g1", value: 999 }], [{ id: "g1", value: 117 }, { id: "g2", value: 120 }]);
  assert.equal(added, 1);
  assert.equal(merged.find((x) => x.id === "g1").value, 999);
});

test("backup v2: lab results, journal, emergency country round-trip; v1 still parses", () => {
  const backup = buildBackup({
    condition: "hypertension", profile: { name: "Kojo" },
    glucoseReadings: [], bpReadings: [], symptomEntries: [], healthEvents: [],
    medications: [], alerts: [], hydration: {},
    labResults: [{ date: "Dec 1", hba1c: "7.1 %" }],
    journalEntries: [{ id: "j1", transcript: "tired" }],
    emergencyCountry: "GH",
  }, 456);
  assert.equal(backup.version, 2);
  const parsed = parseBackup(JSON.stringify(backup));
  assert.equal(parsed.labResults.length, 1);
  assert.equal(parsed.journalEntries.length, 1);
  assert.equal(parsed.emergencyCountry, "GH");
  const v1 = parseBackup(JSON.stringify({ app: "heedkea", version: 1, glucoseReadings: [] }));
  assert.deepEqual(v1.labResults, []);
  assert.equal(v1.emergencyCountry, null);
});
