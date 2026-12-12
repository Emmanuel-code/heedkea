/**
 * Purchase/restore outcomes. Pure (no RN imports) so the classification
 * is unit-testable in plain Node.
 *
 * Why: "subscriptions are not available in this build" and "no
 * subscription exists to restore" used to collapse into the same
 * `false`, so users in Expo Go / on web / in a build without store
 * keys were told "Nothing to restore — sign in with the same account"
 * and sent chasing an account problem that did not exist. Callers now
 * get a distinct code + message for each failure mode.
 */
export type PurchaseFailureCode =
  | "unavailable" // store/SDK cannot run here (web, Expo Go, no keys, init failed)
  | "nothing_to_restore" // store answered: no active PRO on this store account
  | "cancelled" // user cancelled the store sheet; nothing was charged
  | "not_activated" // purchase finished but entitlement did not activate
  | "error"; // anything else (network, store error, …)

export type PurchaseOutcome =
  | { ok: true }
  | { ok: false; code: PurchaseFailureCode; message: string };

const CODES: PurchaseFailureCode[] = [
  "unavailable",
  "nothing_to_restore",
  "cancelled",
  "not_activated",
  "error",
];

/** Error carrying a PurchaseFailureCode, thrown by lib/purchases. */
export function purchaseError(code: PurchaseFailureCode, message: string): Error {
  const err = new Error(message) as Error & { code: PurchaseFailureCode };
  err.code = code;
  return err;
}

export function classifyPurchaseFailure(
  err: unknown,
  action: "purchase" | "restore"
): PurchaseOutcome {
  const e = err as { code?: unknown; userCancelled?: unknown; message?: unknown } | null;
  const message = typeof e?.message === "string" && e.message ? e.message : "";

  if (e && CODES.includes(e.code as PurchaseFailureCode)) {
    return { ok: false, code: e.code as PurchaseFailureCode, message };
  }
  // RevenueCat marks a user-cancelled store sheet this way.
  if (e?.userCancelled === true || /cancel/i.test(message)) {
    return {
      ok: false,
      code: "cancelled",
      message: "Purchase cancelled. Nothing was charged.",
    };
  }
  if (/no active heedkea pro subscription was found/i.test(message)) {
    return { ok: false, code: "nothing_to_restore", message };
  }
  if (/was not activated/i.test(message)) {
    return { ok: false, code: "not_activated", message };
  }
  if (
    /not available|not configured|expo go|could not be initialised|purchases are not available/i.test(
      message
    )
  ) {
    return { ok: false, code: "unavailable", message };
  }
  return {
    ok: false,
    code: "error",
    message:
      message ||
      (action === "restore"
        ? "Purchases could not be restored. Check your connection and try again."
        : "The purchase could not be completed. Check your connection and try again."),
  };
}
