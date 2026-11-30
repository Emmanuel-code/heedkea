import { createClient } from "@replit/revenuecat-sdk";

const REVENUECAT_SECRET_KEY = process.env.REVENUECAT_SECRET_KEY;

if (!REVENUECAT_SECRET_KEY) {
  throw new Error(
    "REVENUECAT_SECRET_KEY is not set.\n" +
    "Set it as a secret: the value should start with 'sk_' and comes from\n" +
    "RevenueCat Dashboard → Project Settings → API Keys → Secret keys."
  );
}

export async function getUncachableRevenueCatClient() {
  return createClient({ apiKey: REVENUECAT_SECRET_KEY! });
}
