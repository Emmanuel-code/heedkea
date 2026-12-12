import { Platform } from "react-native";
import Constants from "expo-constants";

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
 *  - caregivers.tsx: free = 1 caregiver; PRO = unlimited + alerts to circle
 *  - AIChatBubble / VoiceLogModal: AI companion chat + voice logging
 *  - lab-results.tsx: lab result AI analysis
 *  - history.tsx / AppContext.exportDataAsCSV: CSV export
 *  - marketplace.tsx: ordering from listed pharmacies (directory is free)
 * Deliberately NOT promised: PDF reports (don't exist), free trial (not
 * read from a Play offer), cloud sync / meal scanner / digital twin /
 * risk forecasts (not PRO-gated), nurse/clinician access (doesn't exist).
 */
export const PRO_FEATURES: Array<{ icon: string; title: string; desc: string }> = [
  {
    icon: "people",
    title: "Unlimited Care Circle",
    desc: "Add more than one caregiver and send critical-reading alerts to your full circle. Free includes 1 caregiver.",
  },
  {
    icon: "chatbubbles",
    title: "AI Companion & Voice Logging",
    desc: "Chat with the automated HEEDKEA AI companion and log readings by voice. It is not a clinician.",
  },
  {
    icon: "flask",
    title: "Lab Result AI Analysis",
    desc: "Upload a lab report photo or PDF for an AI summary of its markers.",
  },
  {
    icon: "download",
    title: "CSV Export",
    desc: "Export your glucose and blood pressure readings as a CSV file to share.",
  },
  {
    icon: "cart",
    title: "Pharmacy Ordering",
    desc: "Message listed partner pharmacies on WhatsApp to order supplies. Browsing the directory is free; listings depend on pharmacies joining.",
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
    throw new Error(getPurchasesUnavailableReason() ?? "Purchases are not available in this build.");
  }
  const { customerInfo } = await Purchases.purchasePackage(pack);
  const status = checkSubscriptionStatus(customerInfo);
  if (!status.isPro) {
    // Throwing (rather than returning a non-PRO status) matters: callers
    // in AppContext.purchasePro return `true` for any non-throwing result,
    // which previously produced "Welcome to PRO" with nothing granted.
    throw new Error(
      "The purchase finished but HEEDKEA PRO was not activated on this account. If you were charged, tap Restore Purchases, or contact support before paying again."
    );
  }
  return status;
};

export const restorePurchases = async (): Promise<SubscriptionStatus> => {
  if (!(await initPurchases())) {
    throw new Error(getPurchasesUnavailableReason() ?? "Purchases are not available in this build.");
  }
  const customerInfo = await Purchases.restorePurchases();
  const status = checkSubscriptionStatus(customerInfo);
  if (!status.isPro) {
    throw new Error(
      "No active HEEDKEA PRO subscription was found for this store account. Make sure you are signed in with the account you subscribed with."
    );
  }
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
