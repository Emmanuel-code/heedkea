# 🚀 HEEDKEA PRO: Production Deployment & Configuration Guide

This document provides a comprehensive, step-by-step guide to deploying the **HEEDKEA** health companion app to production. Follow these steps to activate native features, cloud syncing, AI intelligence, and subscription monetization.

---

## 📋 Pre-Deployment Checklist
- [ ] **Supabase Account**: Set up for cloud sync and authentication.
- [ ] **RevenueCat Project**: Configured for In-App Purchases (iOS/Android).
- [ ] **AI API Keys**: Groq (Voice) and Gemini 2.0 (Vision/Lab Results).
- [ ] **EAS Account**: Expo Application Services for native builds.
- [ ] **App Store / Play Console**: Developer accounts ready for submission.

---

## 🛠️ Step 1: Database Setup (Supabase)
Run the following SQL in your **Supabase SQL Editor** to initialize the schema and security policies.

### SQL Schema Script
```sql
-- Enable UUID extension
create extension if not exists "uuid-ossp";

-- 1. User Profiles
create table user_profiles (
  id uuid references auth.users on delete cascade primary key,
  condition text,
  name text,
  age integer,
  weight float,
  glucose_baseline integer default 100,
  low_threshold integer default 70,
  high_threshold integer default 180,
  pin_enabled boolean default false,
  notifications_enabled boolean default true,
  updated_at timestamp with time zone default now()
);
alter table user_profiles enable row level security;
create policy "Users can manage own profile" on user_profiles for all using (auth.uid() = id);

-- 2. Glucose Readings
create table glucose_readings (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid references auth.users on delete cascade,
  value integer not null,
  timestamp bigint not null,
  meal_context text,
  notes text,
  insulin_dose float,
  carbs_grams float
);
alter table glucose_readings enable row level security;
create policy "Users can manage own glucose" on glucose_readings for all using (auth.uid() = user_id);

-- 3. Blood Pressure Readings
create table bp_readings (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid references auth.users on delete cascade,
  systolic integer not null,
  diastolic integer not null,
  pulse integer,
  timestamp bigint not null,
  notes text
);
alter table bp_readings enable row level security;
create policy "Users can manage own bp" on bp_readings for all using (auth.uid() = user_id);

-- 4. Medication Tracking
create table medications (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid references auth.users on delete cascade,
  name text not null,
  dosage text,
  frequency text,
  times jsonb,
  taken jsonb default '{}'::jsonb,
  type text,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);
alter table medications enable row level security;
create policy "Users can manage own meds" on medications for all using (auth.uid() = user_id);
```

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

### iOS Configuration
```json
"ios": {
  "bundleIdentifier": "com.yourname.heedkea",
  "infoPlist": {
    "NSHealthShareUsageDescription": "HEEDKEA requires access to sync your CGM and Blood Pressure data from HealthKit.",
    "NSHealthUpdateUsageDescription": "HEEDKEA will save your blood sugar logs to the Health app.",
    "NSMicrophoneUsageDescription": "Required for AI Voice Logging.",
    "NSCameraUsageDescription": "Required for the AI Meal Scanner and Lab Result Analysis."
  },
  "entitlements": [
    "com.apple.developer.healthkit",
    "com.apple.developer.healthkit.access"
  ]
}
```

### Android Configuration
```json
"android": {
  "package": "com.yourname.heedkea",
  "permissions": [
    "android.permission.CAMERA",
    "android.permission.RECORD_AUDIO",
    "android.permission.BODY_SENSORS"
  ]
}
```

---

## 🤖 Step 4: AI Intelligence Config
Ensure your AI services are linked properly:

1.  **Groq (Voice Transcription)**:
    *   Get a key from [Groq Console](https://console.groq.com/).
    *   Used for Whisper-based medical voice command parsing.
2.  **Gemini (Vision & Docs)**:
    *   Get a key from [Google AI Studio](https://aistudio.google.com/).
    *   Used for Gemini 2.0 Flash multimodal analysis of food and lab PDFs.
3.  **Environment Variables**: AI keys go on the **api-server only** (never in the app): `GROQ_API_KEY`, `GEMINI_API_KEY`, `ARKESEL_API_KEY`, `ARKESEL_SENDER_ID`. The app only needs `EXPO_PUBLIC_API_URL` pointing at the deployed api-server.

---

## 📦 Step 5: Final EAS Build Process
Standard Expo Go does not support native code (RevenueCat/HealthKit). You must create a **Development Build** or **Production Build**.

1.  **Install EAS**: `npm install -g eas-cli`
2.  **Initialize**: `eas build:configure`
3.  **Build**:
    *   **iOS**: `eas build --profile production --platform ios`
    *   **Android**: `eas build --profile production --platform android`
4.  **Submission**: Use `eas submit --platform ios` to push directly to App Store Connect.

---

## ✅ Deployment Checklist (Final Review)
- [ ] **App Mode**: Toggle `Settings > App Mode` to **Production**.
- [ ] **API Keys**: Verified Groq and Gemini keys are active.
- [ ] **Health Bridge**: Successfully synchronized data from native health app.
- [ ] **Circle of Care**: Test emergency broadcast with a real contact number.
- [ ] **Lab Parser**: Tested a sample PDF to ensure Gemini extraction is accurate.
- [ ] **Subscription**: Verified the "Pro" badge appears after a simulated purchase.

---
*HEEDKEA — We don't just track, we help you stay ahead.*
