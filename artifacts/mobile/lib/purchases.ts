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

const PLACEHOLDER_PATTERNS = ["goog_...", "your apple", "your google", ""];
function isPlaceholder(key: string) {
  return PLACEHOLDER_PATTERNS.some((p) => key.includes(p));
}

export interface SubscriptionStatus {
  isPro: boolean;
  type: "free" | "monthly" | "annual";
  expiryDate: number | null;
}

export const initPurchases = async (userId?: string) => {
  if (Platform.OS === "web" || !Purchases) return;

  // RevenueCat native features don't work in standard Expo Go.
  // We skip initialization in Expo Go to prevent crashes.
  if (Constants.appOwnership === "expo") {
    console.log("LOG: Expo Go app detected. Using RevenueCat in Browser Mode (Native features disabled).");
    return;
  }

  try {
    const apiKey = Platform.OS === "ios" ? REVENUE_CAT_API_KEYS.apple : REVENUE_CAT_API_KEYS.google;
    if (isPlaceholder(apiKey)) {
      if (__DEV__) {
        console.warn("RevenueCat API key not configured; skipping native Purchases.configure.");
      }
      return;
    }

    Purchases.setLogLevel(__DEV__ ? Purchases.LOG_LEVEL.DEBUG : Purchases.LOG_LEVEL.WARN);
    Purchases.configure({ apiKey, appUserID: userId });
  } catch (e) {
    console.error("Error configuring Purchases:", e);
  }
};

export const getOfferings = async (): Promise<any | null> => {
  // Real offerings only. In Expo Go/web or when RevenueCat is unreachable,
  // return null so the paywall shows an honest "plans unavailable" state
  // (display copy prices $8.99/$49.99 remain as labels only).
  if (Platform.OS === "web" || !Purchases || Constants.appOwnership === "expo") {
    return null;
  }
  try {
    const offerings = await Purchases.getOfferings();
    if (offerings.current !== null) {
      return offerings.current;
    }
  } catch (e) {
    console.error("Error fetching offerings", e);
  }
  return null;
};

export const purchasePackage = async (pack: any): Promise<SubscriptionStatus> => {
  if (Platform.OS === "web" || !Purchases || Constants.appOwnership === "expo") {
    throw new Error("Purchases are not available in this build. Install HEEDKEA from Google Play to subscribe.");
  }
  try {
    const { customerInfo } = await Purchases.purchasePackage(pack);
    return checkSubscriptionStatus(customerInfo);
  } catch (e: any) {
    if (!e.userCancelled) {
      console.error("Purchase error", e);
    }
    throw e;
  }
};

export const restorePurchases = async (): Promise<SubscriptionStatus> => {
  if (Platform.OS === "web" || !Purchases) throw new Error("Purchases not supported on web");
  try {
    const customerInfo = await Purchases.restorePurchases();
    return checkSubscriptionStatus(customerInfo);
  } catch (e) {
    console.error("Restore error", e);
    throw e;
  }
};

export const checkSubscriptionStatus = (customerInfo: any): SubscriptionStatus => {
  const isPro = typeof customerInfo.entitlements.active["pro"] !== "undefined";
  
  // Logic to determine if it's monthly or annual based on product ID
  // In production, you'd check specific identifiers
  let type: "free" | "monthly" | "annual" = "free";
  let expiryDate = null;

  if (isPro) {
    const entitlement = customerInfo.entitlements.active["pro"];
    expiryDate = entitlement.expirationDate ? new Date(entitlement.expirationDate).getTime() : null;
    
    if (entitlement.productIdentifier.includes("annual")) {
      type = "annual";
    } else {
      type = "monthly";
    }
  }

  return { isPro, type, expiryDate };
};
