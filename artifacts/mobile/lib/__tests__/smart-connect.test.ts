// @ts-nocheck
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  makeHelperCode, isHelperCode, expiryFrom, isExpired,
  buildDoctorSummary, doctorSummaryText, ladderStep, isWeeklySummaryDay,
} from "../smartConnect.ts";

test("helper code is 6 digits", () => {
  assert.equal(makeHelperCode(() => 0.000042), "000042");
  assert.equal(isHelperCode("123456"), true);
  assert.equal(isHelperCode("12345"), false);
});

test("doctor share expires after 7 days", () => {
  const now = 1_000_000;
  assert.equal(isExpired(expiryFrom(now, 7), now + 6 * 86400000), false);
  assert.equal(isExpired(expiryFrom(now, 7), now + 7 * 86400000), true);
});

test("summary counts danger days, plain text", () => {
  const now = Date.UTC(2026, 11, 20, 12);
  const s = buildDoctorSummary({
    name: "Ama", now,
    glucose: [{ value: 30, timestamp: now - 1000 }, { value: 120, timestamp: now - 2000 }],
    bp: [{ systolic: 190, diastolic: 55, timestamp: now - 1000 }],
    medicines: ["Metformin"], insulinDoses: 3,
  });
  assert.equal(s.sugar.low, 1);
  assert.equal(s.bp.dangerDays, 1);
  assert.equal(s.dangerDays, 1);
  assert.match(doctorSummaryText(s), /View only/);
});

test("ladder: ask first, escalate on repeat/no-reply, SOS immediate", () => {
  assert.equal(ladderStep({ sos: false, dangerCount: 1, patientRepliedOk: false, minutesSinceAsk: 2 }), "ask_patient");
  assert.equal(ladderStep({ sos: false, dangerCount: 1, patientRepliedOk: false, minutesSinceAsk: 11 }), "tell_helper");
  assert.equal(ladderStep({ sos: false, dangerCount: 2, patientRepliedOk: true, minutesSinceAsk: 2 }), "tell_helper");
  assert.equal(ladderStep({ sos: true, dangerCount: 1, patientRepliedOk: true, minutesSinceAsk: 0 }), "sos");
});

test("weekly summary Sunday only", () => {
  assert.equal(isWeeklySummaryDay(new Date(2026, 11, 20)), true); // Sunday
  assert.equal(isWeeklySummaryDay(new Date(2026, 11, 21)), false);
});
