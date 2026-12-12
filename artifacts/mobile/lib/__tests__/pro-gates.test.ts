// @ts-nocheck — node:test types are not in the mobile tsconfig.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canAddCaregiver,
  distinctCaregiverCount,
  FREE_CAREGIVER_LIMIT,
  MAX_AUTOMATIC_ALERT_CONTACTS,
} from "../proGates.ts";
import { normalizePhoneForWhatsApp } from "../phone.ts";
import { classifyPurchaseFailure, purchaseError } from "../purchaseResult.ts";

const empty = { caregiverPhone: "", caregiverEmail: "", caregivers: [] };

test("caregivers: free slot is 1 total across primary + Circle of Care", () => {
  assert.equal(FREE_CAREGIVER_LIMIT, 1);
  assert.equal(distinctCaregiverCount(empty), 0);
  assert.equal(canAddCaregiver(false, empty), true);

  // Legacy primary caregiver alone uses the free slot.
  const primaryOnly = { caregiverPhone: "0244123456", caregiverEmail: "", caregivers: [] };
  assert.equal(distinctCaregiverCount(primaryOnly), 1);
  assert.equal(canAddCaregiver(false, primaryOnly), false);

  // Circle-of-Care entry alone also uses it.
  const circleOnly = { ...empty, caregivers: [{ phone: "0244123456", email: "" }] };
  assert.equal(distinctCaregiverCount(circleOnly), 1);
  assert.equal(canAddCaregiver(false, circleOnly), false);

  // Primary + a DIFFERENT circle caregiver = 2 (the old loophole).
  const both = {
    caregiverPhone: "0244123456",
    caregiverEmail: "",
    caregivers: [{ phone: "0555123456", email: "" }],
  };
  assert.equal(distinctCaregiverCount(both), 2);
  assert.equal(canAddCaregiver(false, both), false);
  // PRO can always add; existing free users keep who they have
  // (gate only blocks adding, never removes or stops alerts).
  assert.equal(canAddCaregiver(true, both), true);
});

test("caregivers: same person in both places counts once", () => {
  // Same number, Ghana local vs international format.
  const samePhone = {
    caregiverPhone: "0244 123 456",
    caregiverEmail: "",
    caregivers: [{ phone: "+233 24 412 3456", email: "" }],
  };
  assert.equal(distinctCaregiverCount(samePhone), 1);

  // Same email (case-insensitive), different/absent phones.
  const sameEmail = {
    caregiverPhone: "",
    caregiverEmail: "Ama@Example.com",
    caregivers: [{ phone: "0244123456", email: "ama@example.com" }],
  };
  assert.equal(distinctCaregiverCount(sameEmail), 1);

  // Transitive merge: A shares phone with B, B shares email with C.
  const chain = {
    caregiverPhone: "0244123456",
    caregiverEmail: "",
    caregivers: [
      { phone: "+233244123456", email: "ama@example.com" },
      { phone: "0555123456", email: "ama@example.com" },
    ],
  };
  assert.equal(distinctCaregiverCount(chain), 1);

  // Entries with no contact method cannot receive alerts: not counted.
  const blanks = { ...empty, caregivers: [{ phone: "", email: "" }, { name: "x" }] };
  assert.equal(distinctCaregiverCount(blanks), 0);
  assert.equal(canAddCaregiver(false, blanks), true);
});

test("caregivers: automatic-alert cap disclosed is 5", () => {
  // Must stay equal to MAX_SERVER_CONTACTS in services/emergencyService.ts.
  assert.equal(MAX_AUTOMATIC_ALERT_CONTACTS, 5);
});

test("proGates phone normalisation matches lib/phone.ts", () => {
  // distinctCaregiverCount merging relies on the mirrored normaliser;
  // probe it through merge behaviour against phone.ts outputs.
  for (const raw of ["0244123456", "+233 24 412 3456", "00233244123456", "244123456"]) {
    const canonical = normalizePhoneForWhatsApp(raw);
    const profile = {
      caregiverPhone: raw,
      caregiverEmail: "",
      caregivers: [{ phone: `+${canonical}`, email: "" }],
    };
    assert.equal(distinctCaregiverCount(profile), 1, raw);
  }
});

test("purchase errors: unavailable is distinct from nothing-to-restore", () => {
  const unavailable = classifyPurchaseFailure(
    purchaseError("unavailable", "Subscriptions are not available in Expo Go."),
    "restore"
  );
  assert.deepEqual(unavailable.ok, false);
  assert.equal(unavailable.code, "unavailable");

  const nothing = classifyPurchaseFailure(
    purchaseError(
      "nothing_to_restore",
      "No active HEEDKEA PRO subscription was found for this store account."
    ),
    "restore"
  );
  assert.equal(nothing.code, "nothing_to_restore");

  // Legacy/plain errors still classify by message.
  assert.equal(
    classifyPurchaseFailure(new Error("Subscriptions are not configured in this build yet."), "purchase").code,
    "unavailable"
  );
  assert.equal(
    classifyPurchaseFailure(
      new Error("No active HEEDKEA PRO subscription was found for this store account."),
      "restore"
    ).code,
    "nothing_to_restore"
  );
  assert.equal(
    classifyPurchaseFailure(
      new Error("The purchase finished but HEEDKEA PRO was not activated on this account."),
      "purchase"
    ).code,
    "not_activated"
  );
});

test("purchase errors: user cancellation is its own outcome", () => {
  const rc = Object.assign(new Error("Purchase was cancelled."), { userCancelled: true });
  const out = classifyPurchaseFailure(rc, "purchase");
  assert.equal(out.code, "cancelled");
  assert.match(out.message, /Nothing was charged/);

  const generic = classifyPurchaseFailure(new Error("Network unreachable"), "restore");
  assert.equal(generic.code, "error");
  assert.equal(generic.message, "Network unreachable");
});
