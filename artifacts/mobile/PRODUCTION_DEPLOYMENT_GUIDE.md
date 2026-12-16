# 🚀 HEEDKEA PRO: Production Deployment & Configuration Guide

This document provides a comprehensive, step-by-step guide to deploying the **HEEDKEA** health companion app to production. Follow these steps to activate native features, cloud syncing, AI intelligence, and subscription monetization.

---

## 📋 Pre-Deployment Checklist
- [ ] **Supabase Account**: Set up for cloud sync and authentication.
- [ ] **RevenueCat Project**: Configured for In-App Purchases (iOS/Android).
- [ ] **AI API Keys**: Groq (chat/voice) and Google Gemini (vision/lab) —
      set on the **api-server only**, never in the app or EAS `EXPO_PUBLIC_*`
      vars (anything `EXPO_PUBLIC_*` ships inside the APK/AAB).
- [ ] **Alert channels**: Expo push + Resend email are primary; Arkesel SMS
      is optional and only if configured. There is no Twilio anywhere.
- [ ] **EAS Account**: Expo Application Services for native builds.
- [ ] **App Store / Play Console**: Developer accounts ready for submission.

---

## 🛠️ Step 1: Database Setup (Supabase)
Run the canonical schema at the repo root, `supabase_schema.sql`, in your
**Supabase SQL Editor**. It is safe to re-run and is the single source of
truth (profiles, glucose/BP readings, medications, health events, caregiver
links, push tokens, alert delivery history, marketplace tables, RLS
policies). Do not copy table definitions from older guides — they drift.
After running it, confirm RLS is enabled on every table (see
`PLAY_STORE_CHECKLIST.md` → Supabase dashboard checks).

---

## 💰 Step 2: Subscription Setup (RevenueCat)
The app uses **RevenueCat** to handle pro feature gating.

1.  **Entitlements**: Create an entitlement with ID `pro`.
2.  **Offerings**: Create a `default` offering.
3.  **Packages** (must match Play Console / App Store Connect and
    `PLAY_STORE_CHECKLIST.md` — these are the real product IDs):
    *   `monthly`: Link to product ID `heedkea_pro_monthly`
        (Play base plan `monthly`, $8.99/month).
    *   `annual`: Link to product ID `heedkea_pro_annual`
        (Play base plan `annual`, $49.99/year).
    *   **No free trial is offered.** The app never promises one; do
        not add a trial offer in the stores without updating the
        paywall copy to read it from the store offer first.
4.  **API Keys**: Keys are **never hard-coded** in `lib/purchases.ts`.
    Set them as EAS/`.env` public variables, which the app reads at
    build time:
    *   `EXPO_PUBLIC_REVENUECAT_IOS_KEY`: RevenueCat iOS public SDK key.
    *   `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY`: RevenueCat Android public SDK key.
    Without them the paywall honestly shows "plans unavailable"
    instead of pretending to sell.

---

## 🧬 Step 3: Native Features & Permissions
Update your `app.json` (or `app.config.js`) to include the necessary usage descriptions for store approval.

The real config already lives in `artifacts/mobile/app.json` — edit it
there, not from snippets in this guide. Current truth:

### iOS (`com.heedkea.app`)
- Bundle ID `com.heedkea.app`; HealthKit entitlement on, **read-only**
  import (`NSHealthShareUsageDescription`) — HEEDKEA does not write to
  Apple Health, so there is deliberately no `NSHealthUpdateUsageDescription`.
- Usage descriptions present for microphone (voice logging), camera
  (meal/glucometer/lab scans), photo library (chosen uploads), location
  when-in-use (SOS only), and Face ID (optional unlock).

### Android (`com.heedkea.app`)
- Permissions: `CAMERA`, `RECORD_AUDIO`, `ACCESS_FINE_LOCATION` (SOS only),
  `POST_NOTIFICATIONS`, `RECEIVE_BOOT_COMPLETED`, `VIBRATE`,
  `USE_BIOMETRIC`, `USE_FINGERPRINT`.
- **Blocked on purpose:** `BODY_SENSORS`, all Health Connect
  glucose/BP permissions, and `ACCESS_COARSE_LOCATION`. There is no Android
  health sync — do not add BODY_SENSORS/Health Connect permissions or claim
  Android health sync in any listing.

---

## 🤖 Step 4: AI Intelligence Config
Ensure your AI services are linked properly:

1.  **Groq (AI chat + voice transcription)**:
    *   Get a key from [Groq Console](https://console.groq.com/).
    *   Powers the AI companion chat and voice-logging/journal transcription.
      AI output is informational only — it must never diagnose, predict
      readings, or change medication doses (enforced in server prompts).
2.  **Google Gemini (Vision & Docs)**:
    *   Get a key from [Google AI Studio](https://aistudio.google.com/).
    *   Powers meal, glucometer/BP screen, and lab-document image analysis.
3.  **Environment Variables**: AI keys go on the **api-server only** (never in the app): `GROQ_API_KEY`, `GEMINI_API_KEY`, `ARKESEL_API_KEY`, `ARKESEL_SENDER_ID`. The app only needs `EXPO_PUBLIC_API_URL` pointing at the deployed api-server.

---

## 📦 Step 5: Final EAS Build Process
Standard Expo Go does not support native code (RevenueCat/HealthKit). You must create a **Development Build** or **Production Build**.

1.  **Install EAS**: `npm install -g eas-cli`
2.  **Initialize**: run `eas init` in `artifacts/mobile` once — it links the
    real EAS project and writes `extra.eas.projectId` into `app.json`
    (currently a TODO placeholder note; never invent a projectId — Expo
    push tokens need the real one). Then `eas build:configure` if needed.
    The `eas.json` submit profile also has TODO placeholders (Play service
    account path, Apple ID / ASC app ID / team ID) to replace before
    `eas submit`; never commit the Play service-account JSON key.
3.  **Build**:
    *   **iOS**: `eas build --profile production --platform ios`
    *   **Android**: `eas build --profile production --platform android`
4.  **Submission**: Use `eas submit --platform ios` to push directly to App Store Connect.

---

## ✅ Deployment Checklist (Final Review)
- [ ] **API Keys**: Groq/Gemini/Resend keys active on the api-server only;
      `<api-url>/api/healthz` reports integrations configured/reachable.
- [ ] **Health import**: Apple HealthKit import verified on iPhone (PRO);
      Android has no health sync — nothing to verify there.
- [ ] **Circle of Care**: Test caregiver alert end-to-end (Expo push +
      email; SMS only if Arkesel enabled) with a real accepted caregiver.
- [ ] **Lab Parser**: Tested a sample lab document; extraction checked by eye.
- [ ] **Subscription**: Verified PRO unlocks after a real sandbox purchase
      (Play internal-testing / RevenueCat sandbox), survives app restart,
      and restores on a second phone with the same store account. There is
      no simulated-purchase mode — never claim PRO works without this test.
- [ ] **Store pages**: `docs/privacy.html` and `docs/delete-account.html`
      hosted at public URLs and pasted into Play Console (privacy policy +
      account-deletion URL) and the Data Safety form.
- [ ] **Claims check**: no diagnosis, treatment, or prediction claims in
      the listing, paywall, or screenshots.

---
*HEEDKEA — personal tracking for diabetes and blood pressure. It does not diagnose, predict, or treat any condition.*
