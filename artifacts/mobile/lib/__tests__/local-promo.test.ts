// @ts-nocheck — node:test types are not in the mobile tsconfig.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  hashLocalPromoCode,
  verifyLocalPromoCode,
  nextAttempts,
  isLocked,
} from "../localPromo.ts";

test("local promo: hash never contains the code, correct code verifies", () => {
  const hash = hashLocalPromoCode("test-code-1234");
  assert.ok(hash);
  assert.equal(hash.includes("TEST"), false);
  assert.equal(verifyLocalPromoCode("TEST-CODE-1234", hash), true);
  assert.equal(verifyLocalPromoCode("wrong-code-9999", hash), false);
  assert.equal(verifyLocalPromoCode("test-code-1234", null), false);
});

test("local promo: short codes refused", () => {
  assert.equal(hashLocalPromoCode("abc"), null);
});

test("local promo: 5 wrong tries lock, success resets", () => {
  let a = null;
  const now = 1_000_000;
  for (let i = 0; i < 5; i++) a = nextAttempts(a, false, now);
  assert.equal(isLocked(a, now), true);
  assert.equal(isLocked(a, now + 16 * 60 * 1000), false);
  assert.deepEqual(nextAttempts(a, true, now), { fails: 0, lockedUntil: 0 });
});
