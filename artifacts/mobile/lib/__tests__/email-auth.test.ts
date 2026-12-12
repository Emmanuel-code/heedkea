// @ts-nocheck — node:test types are not in the mobile tsconfig.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeEmail,
  validateEmail,
  validateNewPassword,
  validatePasswordPair,
  mapEmailAuthError,
  signUpOutcome,
  shouldPreserveLocalData,
  parseAuthDeepLink,
  isRecoveryLink,
} from "../emailAuth.ts";

test("email validation + normalization", () => {
  assert.equal(normalizeEmail("  Ama@Example.COM "), "ama@example.com");
  assert.equal(validateEmail("ama@example.com"), null);
  assert.equal(validateEmail("first.last+tag@sub.domain.co.uk"), null);
  assert.match(validateEmail(""), /Enter your email/);
  assert.match(validateEmail("not-an-email"), /doesn't look right/);
  assert.match(validateEmail("a@b"), /doesn't look right/);
  assert.match(validateEmail("a b@c.com"), /doesn't look right/);
  assert.match(validateEmail("a@@c.com"), /doesn't look right/);
  assert.match(validateEmail(".a@c.com"), /doesn't look right/);
});

test("new password rules; sign-in passwords are not re-judged here", () => {
  assert.match(validateNewPassword(""), /Choose a password/);
  assert.match(validateNewPassword("abc123"), /at least 8/);
  assert.match(validateNewPassword("abcdefgh"), /letter and one number/);
  assert.match(validateNewPassword("12345678"), /letter and one number/);
  assert.equal(validateNewPassword("heedkea1"), null);
  assert.match(validatePasswordPair("heedkea1", "heedkea2"), /don't match/);
  assert.equal(validatePasswordPair("heedkea1", "heedkea1"), null);
});

test("error mapping is honest and specific", () => {
  assert.equal(
    mapEmailAuthError({ message: "Invalid login credentials", code: "invalid_credentials" }).code,
    "invalid_credentials"
  );
  assert.match(
    mapEmailAuthError({ message: "Invalid login credentials" }).message,
    /Wrong email or password/
  );
  const unconfirmed = mapEmailAuthError({ message: "Email not confirmed", code: "email_not_confirmed" });
  assert.equal(unconfirmed.code, "unconfirmed");
  assert.match(unconfirmed.message, /resend/i);
  assert.equal(
    mapEmailAuthError({ message: "Password should be at least 6 characters", code: "weak_password" }, "sign_up").code,
    "weak_password"
  );
  assert.equal(
    mapEmailAuthError({ message: "User already registered", code: "user_already_exists" }, "sign_up").code,
    "already_registered"
  );
  assert.equal(mapEmailAuthError({ message: "Email rate limit exceeded", status: 429 }, "resend").code, "rate_limit");
  assert.equal(
    mapEmailAuthError({ message: "Email logins are disabled", code: "email_provider_disabled" }).code,
    "provider_disabled"
  );
  assert.equal(mapEmailAuthError(new Error("Network request failed")).code, "network");
  assert.match(mapEmailAuthError(new Error("Network request failed")).message, /nothing was changed/);
  assert.equal(
    mapEmailAuthError({ message: "Token has expired or is invalid", code: "otp_expired" }, "update_password").code,
    "expired_link"
  );
  assert.equal(mapEmailAuthError({ message: "something odd" }).code, "unknown");
  assert.equal(mapEmailAuthError(null).code, "unknown");
});

test("sign-up outcome: session vs confirm-email vs already-registered", () => {
  assert.equal(signUpOutcome({ session: { access_token: "x" }, user: { identities: [{}] } }), "session");
  // Confirmation ON: user returned, no session -> NOT signed in.
  assert.equal(signUpOutcome({ session: null, user: { identities: [{}] } }), "confirm_email");
  // Anti-enumeration fake success: empty identities -> already registered.
  assert.equal(signUpOutcome({ session: null, user: { identities: [] } }), "already_registered");
  assert.equal(signUpOutcome(null), "confirm_email");
});

test("preserve local data only for first account on this device", () => {
  assert.equal(shouldPreserveLocalData({ storedCloudUserId: null, localRecordCount: 5 }), true);
  assert.equal(shouldPreserveLocalData({ storedCloudUserId: undefined, localRecordCount: 1 }), true);
  assert.equal(shouldPreserveLocalData({ storedCloudUserId: null, localRecordCount: 0 }), false);
  // A previous account's data must never upload into a new account.
  assert.equal(shouldPreserveLocalData({ storedCloudUserId: "user-a", localRecordCount: 5 }), false);
});

test("auth deep links: recovery, confirmation, PKCE, errors, unrelated", () => {
  const recovery = parseAuthDeepLink(
    "heedkea://auth-callback#access_token=AT&refresh_token=RT&expires_in=3600&type=recovery"
  );
  assert.equal(recovery.type, "recovery");
  assert.equal(recovery.accessToken, "AT");
  assert.equal(recovery.refreshToken, "RT");
  assert.equal(isRecoveryLink(recovery), true);

  const confirm = parseAuthDeepLink("heedkea://auth-callback#access_token=AT&refresh_token=RT&type=signup");
  assert.equal(confirm.type, "signup");
  assert.equal(isRecoveryLink(confirm), false);

  const pkce = parseAuthDeepLink("heedkea://auth-callback?code=abc123");
  assert.equal(pkce.code, "abc123");

  const expired = parseAuthDeepLink(
    "heedkea://auth-callback#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired"
  );
  assert.match(expired.errorDescription, /invalid or has expired/);

  assert.equal(parseAuthDeepLink("tel:112"), null);
  assert.equal(parseAuthDeepLink("https://example.com/?code=promo"), null);
  assert.equal(parseAuthDeepLink("heedkea://auth-callback"), null);
  assert.equal(parseAuthDeepLink(null), null);
  assert.equal(parseAuthDeepLink(""), null);
});
