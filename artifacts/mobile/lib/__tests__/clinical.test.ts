// @ts-nocheck — run with node --experimental-strip-types; node:test types are not in the mobile tsconfig.
// Minimal unit tests for the pure clinical/unit helpers.
// Run: pnpm --filter @workspace/mobile test   (node:test + type stripping)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bpAlertLevel,
  bpRiskLevel,
  estimateA1C,
  glucoseAlertLevel,
  glucoseRiskLevel,
  isCriticalBP,
  isCriticalGlucose,
  isPlausibleBP,
  isPlausibleGlucoseMgDl,
  sanitizeThresholds,
} from "../clinical.ts";
import {
  convertToDisplay,
  convertToStore,
  formatGlucose,
  normalizeGlucoseToMgDl,
} from "../units.ts";

const now = Date.now();
const g = (value: number, minsAgo = 0) => ({ value, timestamp: now - minsAgo * 60000 });
const bp = (systolic: number, diastolic: number, minsAgo = 0) => ({
  systolic,
  diastolic,
  timestamp: now - minsAgo * 60000,
});

test("units: mmol/L <-> mg/dL round trip (Ghana lab values)", () => {
  assert.equal(convertToStore(5.5, "mmol/L"), 99);
  assert.equal(convertToDisplay(99, "mmol/L"), 5.5);
  assert.equal(convertToDisplay(180, "mmol/L"), 10);
  assert.equal(convertToStore(180, "mg/dL"), 180);
  assert.equal(formatGlucose(99, "mmol/L"), "5.5 mmol/L");
  assert.equal(formatGlucose(99, "mg/dL"), "99 mg/dL");
});

test("units: a scanned 5.5 is mmol/L, not a 5.5 mg/dL crisis", () => {
  const n = normalizeGlucoseToMgDl(5.5);
  assert.equal(n.assumedUnit, "mmol/L");
  assert.equal(n.valueMgDl, 99);
  assert.equal(isCriticalGlucose(n.valueMgDl), false);
  assert.equal(normalizeGlucoseToMgDl(140, "mg/dL").valueMgDl, 140);
});

test("glucose critical bounds are <70 and >250 mg/dL", () => {
  assert.equal(isCriticalGlucose(69), true);
  assert.equal(isCriticalGlucose(70), false);
  assert.equal(isCriticalGlucose(250), false);
  assert.equal(isCriticalGlucose(251), true);
  assert.equal(glucoseAlertLevel(55), "critical");
  assert.equal(glucoseAlertLevel(300), "critical");
  assert.equal(glucoseAlertLevel(120), "normal");
});

test("glucose alert: fasting 175 is not 'in range'; invalid 0 never alerts", () => {
  assert.notEqual(glucoseAlertLevel(175, { lowThreshold: 70, highThreshold: 180 }, "fasting"), "normal");
  assert.equal(glucoseAlertLevel(0), "normal"); // rejected upstream by plausibility
  assert.equal(isPlausibleGlucoseMgDl(0), false);
  assert.equal(isPlausibleGlucoseMgDl(99999), false);
});

test("thresholds are sanitised so alerting cannot be disabled", () => {
  assert.deepEqual(sanitizeThresholds(1, 10000), { lowThreshold: 40, highThreshold: 400 });
  const t = sanitizeThresholds(70, 180);
  assert.deepEqual(t, { lowThreshold: 70, highThreshold: 180 });
});

test("BP crisis and severe low alert regardless of condition", () => {
  assert.equal(bpAlertLevel(210, 130), "critical");
  assert.equal(bpAlertLevel(70, 40), "critical");
  assert.equal(isCriticalBP(180, 120), true);
  assert.equal(bpAlertLevel(170, 110), "medium");
  assert.equal(bpAlertLevel(125, 75), "low"); // elevated, not "Normal"
  assert.equal(bpAlertLevel(110, 70), "normal");
  assert.equal(isPlausibleBP(999, 999), false);
  assert.equal(isPlausibleBP(80, 120), false); // systolic must exceed diastolic
});

test("risk scores count lows: chronic hypo/hypotension is not 0%", () => {
  const hypoRisk = glucoseRiskLevel([g(50), g(52, 60), g(48, 120)]);
  assert.ok(hypoRisk >= 60, `expected high hypo risk, got ${hypoRisk}`);
  const lowBpRisk = bpRiskLevel([bp(70, 45), bp(72, 46, 60)]);
  assert.ok(lowBpRisk >= 50, `expected high low-BP risk, got ${lowBpRisk}`);
  assert.equal(glucoseRiskLevel([]), 0);
  assert.equal(bpRiskLevel([]), 0);
});

test("estimated A1C: formula, window, and honesty caveats", () => {
  const readings = Array.from({ length: 12 }, (_, i) => g(154, i * 60));
  const est = estimateA1C(readings, now);
  assert.equal(est.value, 7); // (154 + 46.7) / 28.7 = 6.99 -> 7.0
  assert.equal(est.sufficient, true);
  const one = estimateA1C([g(154)], now);
  assert.equal(one.sufficient, false);
  const none = estimateA1C([], now);
  assert.equal(none.value, null); // never "N/A%"
  const old = estimateA1C([g(154, 60 * 24 * 40)], now);
  assert.equal(old.value, null); // outside 30-day window
});
