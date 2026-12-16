// @ts-nocheck — run with node --experimental-strip-types; node:test types are not in the mobile tsconfig.
// Regression tests for the 2026-12-16 clinical audit slice.
// Pure helpers are imported directly; files that pull in React Native or
// "@/..." aliases (unresolvable under plain node) get source assertions
// pinning the safety-critical ordering/wording instead.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normalizeGlucoseToMgDl, parseVoiceReadingFallback } from "../units.ts";
import { analyzeDawnPhenomenon } from "../../services/dawnPhenomenonService.ts";
import { runWhatIfSimulation } from "../../services/digitalTwinService.ts";

const src = (rel: string) =>
  readFileSync(new URL(rel, import.meta.url), "utf8");

// (1) Declared mg/dL under 35 is a severe low, never converted as mmol/L.
test("units: declared 30 mg/dL stays 30; mmol inferred only when unit unknown", () => {
  assert.deepEqual(normalizeGlucoseToMgDl(30, "mg/dL"), { valueMgDl: 30, assumedUnit: "mg/dL" });
  assert.deepEqual(normalizeGlucoseToMgDl(15, "mg/dl"), { valueMgDl: 15, assumedUnit: "mg/dL" });
  assert.deepEqual(normalizeGlucoseToMgDl(5.5, "mmol/L"), { valueMgDl: 99, assumedUnit: "mmol/L" });
  assert.deepEqual(normalizeGlucoseToMgDl(5.5), { valueMgDl: 99, assumedUnit: "mmol/L" });
  assert.deepEqual(normalizeGlucoseToMgDl(5.5, null), { valueMgDl: 99, assumedUnit: "mmol/L" });
  assert.deepEqual(normalizeGlucoseToMgDl(140), { valueMgDl: 140, assumedUnit: "mg/dL" });
});

// (10) Voice fallback accepts crisis ranges + spoken unit variants.
test("voice fallback: 650/15 glucose, 280/170 BP, unit variants", () => {
  assert.equal(parseVoiceReadingFallback("glucose is 650 mg/dL").glucoseMgDl, 650);
  assert.equal(parseVoiceReadingFallback("glucose is 650 mg/dL").crisisRange, true);
  assert.equal(parseVoiceReadingFallback("my sugar is 15").glucoseMgDl, 15);
  assert.equal(parseVoiceReadingFallback("glucose 0.8 millimoles per litre").glucoseMgDl, 14);
  assert.equal(parseVoiceReadingFallback("glucose is 36 mmol/L").glucoseMgDl, 649);
  const bp = parseVoiceReadingFallback("blood pressure 280 over 170");
  assert.equal(bp.systolic, 280);
  assert.equal(bp.diastolic, 170);
  assert.equal(bp.crisisRange, true);
  assert.equal(bp.glucoseMgDl, undefined); // BP number is not also glucose
  const variant = parseVoiceReadingFallback("glucose 120 milligrams per decilitre");
  assert.equal(variant.glucoseMgDl, 120);
  assert.equal(variant.unitVariant, true);
  // Ambiguous / unlabelled numbers are still refused.
  assert.equal(parseVoiceReadingFallback("I ate 2 apples").glucoseMgDl, undefined);
  assert.equal(parseVoiceReadingFallback("glucose 6.5").glucoseMgDl, undefined);
});

// (7) Dawn tips must not worsen nocturnal hypoglycaemia.
test("dawn: overnight low gets hypo-safe tips, never skip-snack/exercise advice", () => {
  const readings = [];
  for (let d = 1; d <= 3; d++) {
    const base = new Date(2026, 0, d, 4, 0).getTime();
    readings.push({ value: 55, timestamp: base }, { value: 160, timestamp: base + 3 * 3600e3 });
  }
  const r = analyzeDawnPhenomenon(readings);
  const tips = r.actionTips.join(" ");
  assert.match(tips, /overnight low/i);
  assert.match(tips, /Do NOT skip a bedtime snack/i);
  assert.doesNotMatch(tips, /Avoid high-carb snacks before bed/i);
  assert.doesNotMatch(tips, /walk before bed/i);
  assert.match(r.explanation, /overnight low/i);
});

// (5) Digital twin: NaN / no-data is unknown, never safe.
test("digital twin: NaN baseline and no-data never read as safe", async () => {
  const scenario = {
    carbsGrams: 60, exerciseMinutes: 0, sleepHours: 7, medicationTaken: true,
    stressLevel: 2, mealType: "medium", timeOfDay: "evening",
  };
  const nan = await runWhatIfSimulation(scenario, "type2_diabetes", NaN, [{ value: 120, timestamp: Date.now() }]);
  assert.equal(nan.success, false);
  assert.equal(nan.overallRisk, "unknown");
  const noData = await runWhatIfSimulation(scenario, "type2_diabetes", 110, []);
  assert.notEqual(noData.overallRisk, "safe");
  const withData = await runWhatIfSimulation(scenario, "type2_diabetes", 110, [{ value: 110, timestamp: Date.now() }]);
  assert.equal(withData.overallRisk, "safe"); // unchanged when data exists
});

// (2) BP 190/55 = hypertensive crisis, crisis checked before low.
test("log-bp: crisis check precedes low classification (190/55)", () => {
  const s = src("../../app/log-bp.tsx");
  assert.match(s, /setCriticalType\(sys >= 180 \|\| dia >= 120 \? "high" : "low"\)/);
  assert.doesNotMatch(s, /setCriticalType\(sys < 90 \|\| dia < 60/);
});

// (3) Burnout self-harm -> crisis response, never neutral.
test("burnout: self-harm detection overrides sentiment with crisis guidance", () => {
  const s = src("../../services/burnoutService.ts");
  assert.match(s, /detectSelfHarmRisk/);
  assert.match(s, /kill \(myself\|me\)/);
  assert.match(s, /want\(s\|ed\)\? to die/);
  assert.match(s, /burnoutScore: 10,\s*\n\s*sentiment: "distressed",\s*\n\s*themes: \["self_harm_risk"\]/);
  assert.match(s, /call your local emergency number now/);
  assert.match(s, /selfHarmRisk \|\|/); // forces needsIntervention
});

// (4) Lab unknown flag defaults unknown/abnormal, never normal + disclaimer.
test("lab: unknown flag is unknown (never normal) and disclaimer is returned", () => {
  const s = src("../../services/labAnalysisService.ts");
  assert.match(s, /normalizeLabFlag\(m\.flag\)/);
  assert.doesNotMatch(s, /: "normal"\) as LabMarker/);
  assert.match(s, /treat it as unknown\/abnormal until your clinician reviews it, not as normal/);
  assert.equal((s.match(/disclaimer: LAB_DISCLAIMER/g) ?? []).length, 3);
});

// (5) Prediction no-data/error is unknown, NaN confidence guarded.
test("prediction: no-data/error/invalid risk is unknown, not low", () => {
  const s = src("../../services/predictionService.ts");
  assert.doesNotMatch(s, /riskLevel: 'low',/);
  assert.equal((s.match(/riskLevel: 'unknown'/g) ?? []).length, 2);
  assert.match(s, /: 'unknown',/);
  assert.match(s, /Number\.isFinite\(parsed\.confidence\)/);
});

// (6) Drug check: no early return hiding unchecked; no prescribing directives.
test("drug: local hit does not end the check; recommendations consult clinician", () => {
  const s = src("../../services/drugInteractionService.ts");
  assert.doesNotMatch(s, /if \(local\.interactions\.length > 0\) return local;/);
  assert.match(s, /other medication combinations were NOT checked/);
  assert.match(s, /sanitizeDrugRecommendation/);
  assert.doesNotMatch(s, /Hold metformin 48 hours/);
  assert.doesNotMatch(s, /Substitute with pantoprazole/);
  assert.doesNotMatch(s, /Cap simvastatin dose/);
  assert.doesNotMatch(s, /Use paracetamol \(acetaminophen\) instead/);
});

// (7) Velocity: stale readings ignored; diastolic crisis is critical.
test("velocity: stale guard + diastolic/systolic crisis on either number", () => {
  const s = src("../../services/velocityEngine.ts");
  assert.match(s, /ageMinutes > 240/);
  assert.match(s, /ageHours > 24/);
  assert.match(s, /latest\.systolic >= 180 \|\| latest\.diastolic >= 120/);
  assert.match(s, /diastolicDelta >= 15 && latest\.diastolic >= 100/);
});

// (8) Learn: dosing guides sanitised at render + disclaimer.
test("learn: qualifyDosing applied across guide, disclaimer shown", () => {
  const s = src("../../app/learn.tsx");
  assert.match(s, /Educational information only — not medical advice and not a prescription/);
  assert.match(s, /Never start, stop, substitute or change the dose/);
  assert.match(s, /qualifyDosing\(guide\.overview\)/);
  assert.match(s, /qualifyTiming\(selectedMed\.takenWith\)/);
  assert.doesNotMatch(s, />\{selectedMed\.takenWith\}</);
  assert.doesNotMatch(s, />How to take</);
});

// (9) Insulin strict parse + large-dose confirm; A1C failure is not success.
test("insulin/A1C: strict parse, large-dose confirm, rejected A1C not success", () => {
  const insulin = src("../../app/log-insulin.tsx");
  assert.match(insulin, /\/\^\\d\+\(\\\.\\d\+\)\?\$\//);
  assert.doesNotMatch(insulin, /parseFloat\(dose\)/);
  assert.match(insulin, /doseNum > 30/);
  assert.match(insulin, /Large dose — is this right\?/);
  const a1c = src("../../app/log-a1c.tsx");
  assert.doesNotMatch(a1c, /parseFloat\(value\)/);
  assert.match(a1c, /const saved = addHealthEvent/);
  assert.match(a1c, /if \(!saved\)/);
});

// (10) Voice modal wires the crisis fallback into logging.
test("voice modal: crisis fallback logs locally with emergency guidance", () => {
  const s = src("../../components/VoiceLogModal.tsx");
  assert.match(s, /parseVoiceReadingFallback\(transcript\)/);
  assert.match(s, /if \(fallback\.crisisRange\) logFallback\(true\)/);
  assert.match(s, /critical reading — follow your clinician's plan now/);
});
