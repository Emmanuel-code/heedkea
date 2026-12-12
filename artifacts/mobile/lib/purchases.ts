import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import { purchaseError } from "./purchaseResult";
import { MAX_AUTOMATIC_ALERT_CONTACTS } from "./proGates";

// Only import native module on mobile to prevent Web crashes
let Purchases: any;
if (Platform.OS !== "web") {
  Purchases = require("react-native-purchases").default;
}

// Keys are loaded from .env — set EXPO_PUBLIC_REVENUECAT_IOS_KEY and EXPO_PUBLIC_REVENUECAT_ANDROID_KEY
const REVENUE_CAT_API_KEYS = {
  apple: process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY ?? "",
  google: process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY ?? "",
};

/**
 * The single truthful HEEDKEA PRO feature list. Both paywalls render this
 * exact list so they can never drift apart. Every item is actually gated
 * on `isPro` in the app today:
 *  - caregivers.tsx: free = 1 caregiver in TOTAL (the legacy primary
 *    caregiver in Settings and Circle of Care entries share the one
 *    slot; see lib/proGates.ts); PRO = adding more than one. Alerting
 *    itself is NOT sold: critical/SOS alerts to your saved
 *    caregiver(s) work on the free plan too (delivery still depends on
 *    account mode, network, and provider configuration), and automatic
 *    alerts go to at most MAX_AUTOMATIC_ALERT_CONTACTS (5) contacts
 *    per alert — disclosed in the feature copy below, never sold as
 *    unlimited alerting.
 *  - live-chat.tsx / AIChatBubble: AI companion chat. The Home trend
 *    summary is computed on-device from your readings, is not AI,
 *    and is free for everyone.
 *  - VoiceLogModal: voice logging.
 *  - lab-results.tsx: lab result AI analysis.
 *  - log-meal.tsx / Home AI Vision entry: AI meal-photo scan. Scanning
 *    a glucometer/BP-monitor screen stays free.
 *  - marketplace.tsx: ordering from listed pharmacies (directory free).
 *  - AppContext.syncHealthData: Apple HealthKit import (iOS only,
 *    where HealthKit is available; there is no Android health sync).
 * FREE, deliberately not sold: core tracking, 1 caregiver + alerts,
 * CSV export (History/Settings), device-screen scan, on-device Home
 * summary, pharmacy directory browsing, SOS, cloud sync with an
 * account. Deliberately NOT promised: PDF reports (don't exist),
 * free trial (not read from a Play offer), nurse/clinician access
 * (doesn't exist), emergency automation (alerting is ungated).
 */
export const PRO_FEATURES: Array<{ icon: string; title: string; desc: string }> = [
  {
    icon: "people",
    title: "Care Circle: More Than One Caregiver",
    desc: `Add more than one caregiver. Free includes 1 caregiver in total (including a primary caregiver saved in Settings), and critical-reading alerts to your saved caregivers are free on every plan — PRO only lifts the one-caregiver limit. Automatic alerts go to up to ${MAX_AUTOMATIC_ALERT_CONTACTS} contacts per alert.`,
  },
  {
    icon: "chatbubbles",
    title: "AI Companion & Voice Logging",
    desc: "Chat with the automated HEEDKEA AI companion and log readings by voice. The AI is not a clinician. The Home trend summary stays free — it is computed on your device and is not AI.",
  },
  {
    icon: "camera",
    title: "AI Vision Meal Scan",
    desc: "Photograph your plate for an AI estimate of carbs and calories. Scanning a glucometer or BP-monitor screen stays free.",
  },
  {
    icon: "flask",
    title: "Lab Result AI Analysis",
    desc: "Upload a lab report photo or PDF for an AI summary of its markers.",
  },
  {
    icon: "cart",
    title: "Pharmacy Ordering",
    desc: "Message listed partner pharmacies on WhatsApp to order supplies. Browsing the directory is free; listings depend on pharmacies joining.",
  },
  {
    icon: "heart",
    title: "Apple HealthKit Import (iOS)",
    desc: "Import glucose and blood pressure from Apple HealthKit on iPhone, where HealthKit is available. There is no Android health sync yet.",
  },
];

export const PRO_PRICE_MONTHLY = "$8.99";
export const PRO_PRICE_ANNUAL = "$49.99";
/** $49.99 / 12 = $4.1658... -> $4.17. Use everywhere; never $4.16. */
export const PRO_PRICE_ANNUAL_PER_MONTH = "$4.17";

function isPlaceholder(key: string): boolean {
  const k = key.trim();
  if (!k) return true;
  const lower = k.toLowerCase();
  // NOTE: never test includes("") -- that is always true and was the bug
  // that prevented Purchases.configure() from ever running.
  return (
    lower.includes("...") ||
    lower.includes("your ") ||
    lower.includes("placeholder") ||
    lower.includes("xxxx")
  );
}

export interface SubscriptionStatus {
  isPro: boolean;
  type: "free" | "monthly" | "annual";
  expiryDate: number | null;
}

let configured = false;
let unavailableReason: string | null = null;

/** Why purchases cannot run in this build/session, or null if they can. */
export function getPurchasesUnavailableReason(): string | null {
  if (Platform.OS === "web" || !Purchases) {
    return "Subscriptions are not available on web. Install HEEDKEA from Google Play to subscribe.";
  }
  if (Constants.appOwnership === "expo") {
    return "Subscriptions are not available in Expo Go. Install HEEDKEA from Google Play to subscribe.";
  }
  const apiKey = Platform.OS === "ios" ? REVENUE_CAT_API_KEYS.apple : REVENUE_CAT_API_KEYS.google;
  if (isPlaceholder(apiKey)) {
    return "Subscriptions are not configured in this build yet. Please update HEEDKEA from Google Play and try again.";
  }
  return unavailableReason;
}

export const initPurchases = async (userId?: string): Promise<boolean> => {
  if (configured) return true;
  const reason = getPurchasesUnavailableReason();
  if (reason) {
    unavailableReason = reason;
    if (__DEV__) console.warn("Purchases unavailable:", reason);
    return false;
  }
  try {
    const apiKey = Platform.OS === "ios" ? REVENUE_CAT_API_KEYS.apple : REVENUE_CAT_API_KEYS.google;
    Purchases.setLogLevel(__DEV__ ? Purchases.LOG_LEVEL.DEBUG : Purchases.LOG_LEVEL.WARN);
    Purchases.configure({ apiKey, appUserID: userId });
    configured = true;
    unavailableReason = null;
    return true;
  } catch (e) {
    unavailableReason = "Subscriptions could not be initialised. Check your connection and try again.";
    console.error("Error configuring Purchases:", e);
    return false;
  }
};

export const getOfferings = async (): Promise<any | null> => {
  // Real offerings only -- never fabricated packages. Null means the
  // paywall must show its honest "plans unavailable" state.
  if (!(await initPurchases())) return null;
  try {
    const offerings = await Purchases.getOfferings();
    if (offerings.current !== null) {
      return offerings.current;
    }
    unavailableReason = "No subscription plans are available right now. Please try again later.";
  } catch (e) {
    unavailableReason = "Subscription plans could not be loaded. Check your connection and try again.";
    console.error("Error fetching offerings", e);
  }
  return null;
};

export const purchasePackage = async (pack: any): Promise<SubscriptionStatus> => {
  if (!(await initPurchases())) {
    throw purchaseError("unavailable", getPurchasesUnavailableReason() ?? "Purchases are not available in this build.");
  }
  const { customerInfo } = await Purchases.purchasePackage(pack);
  const status = checkSubscriptionStatus(customerInfo);
  if (!status.isPro) {
    // Throwing (rather than returning a non-PRO status) matters: callers
    // in AppContext.purchasePro return `true` for any non-throwing result,
    // which previously produced "Welcome to PRO" with nothing granted.
    throw purchaseError(
      "not_activated",
      "The purchase finished but HEEDKEA PRO was not activated on this account. If you were charged, tap Restore Purchases, or contact support before paying again."
    );
  }
  await persistProState(true);
  return status;
};

export const restorePurchases = async (): Promise<SubscriptionStatus> => {
  if (!(await initPurchases())) {
    throw purchaseError("unavailable", getPurchasesUnavailableReason() ?? "Purchases are not available in this build.");
  }
  const customerInfo = await Purchases.restorePurchases();
  const status = checkSubscriptionStatus(customerInfo);
  if (!status.isPro) {
    throw purchaseError(
      "nothing_to_restore",
      "No active HEEDKEA PRO subscription was found for this store account. Make sure you are signed in with the same Google Play (or Apple ID) account you subscribed with — on a new phone, sign in with that same account first, then tap Restore Purchases."
    );
  }
  await persistProState(true);
  return status;
};

export const checkSubscriptionStatus = (customerInfo: any): SubscriptionStatus => {
  const entitlement = customerInfo?.entitlements?.active?.["pro"];
  const isPro = typeof entitlement !== "undefined" && entitlement !== null;

  let type: "free" | "monthly" | "annual" = "free";
  let expiryDate: number | null = null;

  if (isPro) {
    expiryDate = entitlement.expirationDate ? new Date(entitlement.expirationDate).getTime() : null;
    const productId = String(entitlement.productIdentifier ?? "").toLowerCase();
    type = productId.includes("annual") || productId.includes("year") ? "annual" : "monthly";
  }

  return { isPro, type, expiryDate };
};

/* ---------------- Entitlement persistence & revalidation ----------------
 * Contract used by AppContext:
 *  - On launch: seed state from loadPersistedPro(), then call
 *    revalidatePro(); apply the result only when it is non-null
 *    (null = SDK unconfigured/offline/error: keep the cached value,
 *    never strip PRO because a check could not run).
 *  - Subscribe with subscribeProChanges() so expiry/refund/renewal
 *    changes RevenueCat reports while the app runs are enforced.
 *  - When a stable account id becomes known (cloud sign-in), call
 *    identifyPurchaser(cloudUserId); on sign-out call
 *    identifyPurchaser(null). Restore on a new phone works with the
 *    same Google Play / Apple ID account even without this, but
 *    logIn ties the entitlement to the HEEDKEA account as well.
 * The AsyncStorage key is exactly "isPro" (JSON boolean), matching
 * the key AppContext's loader already reads.
 */
const PRO_STORAGE_KEY = "isPro";

export async function persistProState(isPro: boolean): Promise<void> {
  try {
    await AsyncStorage.setItem(PRO_STORAGE_KEY, JSON.stringify(isPro));
  } catch {
    // A failed cache write must not fail a purchase/restore that the
    // store already confirmed; revalidation on next launch recovers.
  }
}

export async function loadPersistedPro(): Promise<boolean> {
  try {
    const raw = await AsyncStorage.getItem(PRO_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    return parsed === true;
  } catch {
    return false;
  }
}

/**
 * Ask RevenueCat for the current entitlement.
 * Returns true/false when the store answered (and persists it, so
 * expiry and refunds take effect), or null when the SDK is
 * unconfigured, offline, or errored — caller keeps its cached value.
 */
export async function revalidatePro(): Promise<boolean | null> {
  if (!(await initPurchases())) return null;
  try {
    const customerInfo = await Purchases.getCustomerInfo();
    const { isPro } = checkSubscriptionStatus(customerInfo);
    await persistProState(isPro);
    return isPro;
  } catch (e) {
    if (__DEV__) console.warn("PRO revalidation failed; keeping cached state", e);
    return null;
  }
}

/**
 * Listen for entitlement changes (renewal, expiry, refund, restore on
 * another device). Persists each change before calling back.
 * Returns an unsubscribe function; safe to call when unconfigured.
 */
export function subscribeProChanges(cb: (isPro: boolean) => void): () => void {
  if (Platform.OS === "web" || !Purchases) return () => {};
  let active = true;
  const listener = (customerInfo: any) => {
    const { isPro } = checkSubscriptionStatus(customerInfo);
    void persistProState(isPro);
    if (active) cb(isPro);
  };
  // Configure first (no-op if already configured); if configuration is
  // impossible in this build, the listener simply never fires and the
  // cached state stands.
  void initPurchases().then((ok) => {
    if (ok && active) {
      try {
        Purchases.addCustomerInfoUpdateListener(listener);
      } catch {
        // Listener registration failure: launch revalidation still applies.
      }
    }
  });
  return () => {
    active = false;
    try {
      Purchases.removeCustomerInfoUpdateListener(listener);
    } catch {
      // Already removed / never added.
    }
  };
}

/**
 * Tie RevenueCat to the signed-in HEEDKEA account id (Supabase user
 * id), or back to an anonymous id on sign-out (null). AppContext must
 * call this when cloudUserId is set/cleared. Returns the entitlement
 * after identification, or null if purchases are unavailable/errored
 * (caller keeps cached state). Never throws.
 */
export async function identifyPurchaser(userId: string | null): Promise<boolean | null> {
  if (!(await initPurchases())) return null;
  try {
    const customerInfo = userId
      ? (await Purchases.logIn(userId)).customerInfo
      : await Purchases.logOut();
    const { isPro } = checkSubscriptionStatus(customerInfo);
    await persistProState(isPro);
    return isPro;
  } catch (e) {
    if (__DEV__) console.warn("identifyPurchaser failed; keeping cached state", e);
    return null;
  }
}
