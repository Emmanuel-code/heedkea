# HEEDKEA — Play Store Closed Testing Checklist

Status after 11 Dec 2026 fix pass. App: `com.heedkea.app`, HEEDKEA PRO
(entitlement `pro`, $8.99/mo `heedkea_pro_monthly`, $49.99/yr `heedkea_pro_annual`).

## Before building (Emmanuel / laptop)
- [ ] `cd artifacts/mobile && eas init` — links a real EAS projectId into app.json
      (fake `"heedkea-health"` projectId was removed in the fix pass).
- [ ] Set EAS secrets (all five, production environment):
      `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`,
      `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_GROQ_API_KEY`,
      `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY`
      (app now launches in local mode without Supabase vars, but cloud/AI/payments need them).
- [ ] Confirm Supabase phone-auth provider (Twilio etc.) is configured, or tell testers to use local PIN mode.
- [ ] `eas build --platform android --profile production` (AAB; autoIncrement now on).
- [ ] Smoke-test the AAB/APK on a real phone: launch, onboarding, log glucose/BP, paywall opens.

## Play Console
- [ ] Create app, upload AAB to **Closed testing** track.
- [ ] Testers: reuse "Intimate Beta Testers" list (35). Production access needs
      **12 testers opted in + 14 days** of closed testing.
- [ ] Host `docs/privacy.html` at a public URL and paste it into the listing +
      data-safety form (hosting still to do — Muse can host it like Umbra's).
- [ ] Data safety declarations: health data (glucose/BP/meds/symptoms), location
      (SOS only), audio (voice logging), photos (lab/meal scans), phone number
      (account mode). Collected; shared with Supabase (sync) and Groq/Google
      Gemini (AI features). Encrypted in transit; deletion available in-app.
- [ ] **Health apps declaration form** (Health Connect glucose/BP permissions trigger it).
- [ ] Target audience 18+ recommended (health + AI chat).
- [ ] Subscriptions in Play Console: `heedkea_pro_monthly` (base plan `monthly`,
      $8.99) and `heedkea_pro_annual` (base plan `annual`, $49.99); attach both to
      RevenueCat entitlement `pro`, offering `default`, packages `$rc_monthly`/`$rc_annual`
      (or run updated `scripts/src/seedRevenueCat.ts`).
- [ ] Listing icon: use converted true-PNG `artifacts/mobile/assets/images/icon.png` (1024×1024).

## Known limits (fix during closed testing, before production)
- Caregiver SMS is simulated server-side; app copy no longer claims automatic SMS.
  Wire Twilio or keep WhatsApp/SMS-draft flow.
- Marketplace is a labelled coming-soon preview with sample listings; ordering disabled.
- AI keys ship in the APK (EXPO_PUBLIC_*); move Groq/Gemini calls behind `/api/ai`.
- Google Fit path disabled (API shut down 2025); Health Connect integration pending.
- api-server needs a stable deploy (Render/Railway) for `EXPO_PUBLIC_API_URL`.

## HEEDKEA PRO premium features (paywall copy must match these)
AI Vision meal scan · lab result AI analysis · voice logging · unlimited
caregivers / Circle of Care (free = 1) · emergency automation on critical
glucose/BP · marketplace Local Health Hub (PRO-gated; coming-soon preview
until real shops join) · CSV/data export + doctor reports · Premium Nurse
Coach call · cloud sync/backup · pattern insights (no prediction claims).
One price set everywhere: $8.99/mo, $49.99/yr.

## Server env (api-server) — real dispatch, no simulations
- `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` — caregiver
  emergency SMS + OTP SMS. Without them the API returns honest 503
  `sms_not_configured` (never fake success).
- `RESEND_API_KEY` — caregiver/emergency email. Without it: honest 503.
- Marketplace reads live Supabase `shops`/`master_products`/`shop_inventory`;
  empty until real pharmacies (subscription_status='active') add stock.
- Lab analysis + AI coach call real AI services; failures show error states.
