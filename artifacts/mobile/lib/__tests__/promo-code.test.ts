// @ts-nocheck — node:test types are not in the mobile tsconfig.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizePromoCode,
  effectiveIsPro,
  promoAppliesTo,
  promoErrorMessage,
} from "../promoCode.ts";

test("normalize: trims, uppercases, strips spaces", () => {
  assert.equal(normalizePromoCode("  abcd-1234 "), "ABCD-1234");
  assert.equal(normalizePromoCode("abcd 1234"), "ABCD1234");
});

test("normalize: rejects short, long, non-string, bad chars", () => {
  assert.equal(normalizePromoCode("short"), null);
  assert.equal(normalizePromoCode("x".repeat(65)), null);
  assert.equal(normalizePromoCode(12345678), null);
  assert.equal(normalizePromoCode("code!@#$%^"), null);
  assert.equal(normalizePromoCode(""), null);
});

test("effective PRO: promo survives store saying free, store alone still works", () => {
  assert.equal(effectiveIsPro(false, true), true);
  assert.equal(effectiveIsPro(true, false), true);
  assert.equal(effectiveIsPro(false, false), false);
});

test("promo is tied to one account only", () => {
  assert.equal(promoAppliesTo("user-1", "user-1"), true);
  assert.equal(promoAppliesTo("user-1", "user-2"), false);
  assert.equal(promoAppliesTo("user-1", null), false);
  assert.equal(promoAppliesTo(null, "user-1"), false);
});

test("error messages are honest per status, server message wins", () => {
  assert.match(promoErrorMessage(401), /Sign in first/);
  assert.match(promoErrorMessage(429), /Too many/);
  assert.match(promoErrorMessage(404), /not valid/);
  assert.equal(promoErrorMessage(500, "Custom."), "Custom.");
});
