# HEEDKEA — Play Store Closed Testing Checklist

Status after 12 Dec 2026 final-audit blocker fix pass. App: `com.heedkea.app`, HEEDKEA PRO
(entitlement `pro`, $8.99/mo `heedkea_pro_monthly`, $49.99/yr `heedkea_pro_annual`).

> **Lockfile:** regenerated 12 Dec 2026 (mockup-sandbox/shop-portal
> importers gone, NetInfo + expo-image-manipulator in);
> `pnpm install --frozen-lockfile` verified passing. On your laptop just
> run `pnpm install` once to install the new dependency before building.

## Before building (Emmanuel / laptop)
- [ ] `cd artifacts/mobile && eas init` — links a real EAS projectId into app.json
      (fake `"heedkea-health"` projectId was removed in the fix pass).
- [ ] Set EAS secrets (production environment):
      `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`,
      `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY`
      (app launches in local mode without Supabase vars, but cloud/AI/payments need them).
      **Do NOT set any AI provider key in EAS/app env** — no
      `EXPO_PUBLIC_GROQ_API_KEY` / `EXPO_PUBLIC_GEMINI_API_KEY`. AI keys live
      only on the api-server (below); anything `EXPO_PUBLIC_*` ships in the APK.
- [ ] Confirm Supabase phone-auth SMS provider is configured in the Supabase
      dashboard (Auth → Providers → Phone), or tell testers to use local PIN
      mode. Note: Arkesel keys below power the api-server's own caregiver/
      emergency SMS endpoints (server OTP endpoints were deleted — zero app callers); Supabase phone sign-in needs its own
      provider/hook configuration in the dashboard.
- [ ] `eas build --platform android --profile production` (AAB; autoIncrement now on).
- [ ] Smoke-test the AAB/APK on a real phone: launch, onboarding, log glucose/BP, paywall opens.

## Play Console
- [ ] Create app, upload AAB to **Closed testing** track.
- [ ] Testers: reuse "Intimate Beta Testers" list (35). Production access needs
      **12 testers opted in + 14 days** of closed testing.
- [ ] Host `docs/privacy.html` AND `docs/delete-account.html` at public URLs
      (same host/path so their relative links work) and paste them into the
      listing, the data-safety form, and Play Console's account-deletion URL
      field (App content → Data safety / account deletion). Play requires a
      web deletion path for apps with account creation — in-app deletion
      alone is not enough. Hosting still to do.
- [ ] Data safety declarations (declare ALL of these — incomplete lists are
      a rejection risk): **health data** (glucose/BP readings, medications,
      symptoms, lab documents, meal/health events, A1C), **name and age**
      (profile), **caregiver contact details** (names, phone numbers, emails
      the user saves), **phone number / email** (account mode), **location**
      (SOS only, at that moment), **audio** (voice logging), **photos**
      (meal/glucometer/lab scans). Collected; shared with: **Supabase**
      (sign-in + cloud sync), **Groq** (AI chat text, voice audio),
      **Google Gemini** (scan images), **Expo push** (caregiver push tokens +
      alert title/body, which can include the user's name and the triggering
      reading), **Arkesel ONLY IF SMS alerts are enabled in the shipped
      server config** (caregiver phone numbers + alert text — if Arkesel is
      not configured at release, do not declare SMS sharing; if you enable
      it later, update Data Safety first). **There is no Twilio anywhere in
      the code — never declare it.**
      **Resend** (alert/account email), **RevenueCat + Google Play**
      (subscription/entitlement), **WhatsApp / the user's SMS/email app**
      (messages the user sends to caregivers or pharmacies; listed
      pharmacies receive whatever the user sends when ordering),
      **Apple HealthKit** (iOS only: glucose/BP import with permission).
      Encrypted in transit; in-app deletion available (see service-role
      note below for complete deletion). Do NOT claim data is encrypted
      at rest on-device or HIPAA compliance — neither is true.
- [ ] **Health apps declaration form**: complete it because HEEDKEA handles
      health data (glucose/BP tracking for diabetes/hypertension) and gives
      health information — NOT because of Health Connect: Android Health
      Connect / BODY_SENSORS permissions are blocked in app.json and there
      is no Android health sync. (Apple HealthKit import is iOS-only and
      PRO-gated; declare it in App Store privacy, not Play.) Answer as a
      health-tracking/information app, not a medical device; no diagnosis,
      treatment, or prediction claims anywhere in the listing.
- [ ] Target audience 18+ recommended (health + AI chat).
- [ ] Subscriptions in Play Console: `heedkea_pro_monthly` (base plan `monthly`,
      $8.99) and `heedkea_pro_annual` (base plan `annual`, $49.99); attach both to
      RevenueCat entitlement `pro`, offering `default`, packages `$rc_monthly`/`$rc_annual`
      (or run updated `scripts/src/seedRevenueCat.ts`). **Trial wording: the
      app promises NO free trial. Only add trial copy if a trial offer
      actually exists on that base plan in Play Console — see below.**
- [ ] Listing icon: use converted true-PNG `artifacts/mobile/assets/images/icon.png` (1024×1024).
      Brand PNGs verified real PNGs (icon/adaptive 1024×1024, splash
      1242×2436, notification 512×512, favicon 192×192). The tracked
      `.png.b64` sidecars match the PNGs byte-for-byte but are the source
      `scripts/generate-brand-assets.js` regenerates from — keep them; do
      not delete as "redundant" without also removing/updating that script.
- [ ] `eas.json` submit profile contains TODO placeholders
      (`TODO-google-play-service-account.json`, Apple ID / ASC app ID / team
      ID) — replace with real values before `eas submit`; never commit the
      Play service-account JSON key to the repo.
- [ ] Android permissions in app.json are explicit: CAMERA, RECORD_AUDIO,
      ACCESS_FINE_LOCATION (SOS only), POST_NOTIFICATIONS,
      RECEIVE_BOOT_COMPLETED + VIBRATE (reminders/alerts), USE_BIOMETRIC /
      USE_FINGERPRINT (optional unlock). BODY_SENSORS + Health Connect
      permissions stay blocked; coarse location blocked. If Play asks,
      justify fine location as SOS-only, user-initiated.

## Known limits (fix during closed testing, before production)
- Marketplace is a real directory backed by Supabase (`shops` /
  `master_products` / `shop_inventory`): browsing is free, ordering (WhatsApp
  message to the listed pharmacy) is PRO. It is empty until real pharmacies
  are approved + active and add stock — there are no sample listings and it
  is not a coming-soon preview. Listing copy must say listings depend on
  pharmacies joining.
- No Android health sync: Google Fit shut down (2025), Health Connect not
  integrated, its permissions blocked. Apple HealthKit import (iOS) is PRO.
- Server caregiver/emergency alerts require a signed-in account (JWT). Local-mode
  users get the on-device WhatsApp/SMS compose fallback — app copy must say so.
- AI in local mode runs under strict anonymous per-IP caps on the server;
  signed-in users get higher limits.

## HEEDKEA PRO premium features (paywall copy must match these — one gating matrix)
This is the exact matrix in `artifacts/mobile/lib/purchases.ts`
(`PRO_FEATURES`, rendered by both paywalls). Copying anything else into the
Play listing is a deceptive-behaviour risk.

| Feature | Free | PRO |
|---|---|---|
| Core tracking (glucose/BP/meds/symptoms/hydration), SOS | ✅ | ✅ |
| Caregivers | 1 caregiver | More than one caregiver |
| Critical/SOS caregiver alerting | ✅ (automatic push/email (SMS only if Arkesel enabled) needs a cloud account; local mode = compose/WhatsApp fallback) | ✅ (same — alerting is NOT a PRO feature) |
| AI Companion chat | ❌ | ✅ |
| Home trend summary (on-device, not AI) | ✅ | ✅ |
| Voice logging | ❌ | ✅ |
| AI Vision meal scan | ❌ | ✅ |
| Glucometer/BP screen scan | ✅ | ✅ |
| Lab result AI analysis | ❌ | ✅ |
| Pharmacy directory browsing | ✅ | ✅ |
| Pharmacy ordering (WhatsApp) | ❌ | ✅ |
| Apple HealthKit import (iOS only) | ❌ | ✅ |
| CSV export + backup export/import | ✅ free | ✅ |
| Cloud sync (with account) | ✅ | ✅ |

NOT features — never claim them: nurse/clinician coach or calls, emergency
automation (alerting is ungated), PDF/doctor reports, risk prediction,
free trial (unless a Play trial offer verifiably exists), Android health
sync. One price set everywhere: $8.99/mo, $49.99/yr ($4.17/mo billed yearly).
PRO persists across restarts and is revalidated against RevenueCat on
launch (expiry/refund enforced); restore works on a new phone with the
same Google Play account.

## Changing phones — what survives and what does not (support + listing truth)
- **Survives with a cloud account:** synced records (readings, medications,
  profile, caregivers, and health events where synced) after signing in on
  the new phone.
- **Survives via store account:** HEEDKEA PRO — sign in with the same
  Google Play (or Apple ID) account and tap Restore Purchases (Settings or
  PRO screen). No need to pay again.
- **Does NOT survive automatically:** local-only data (no account = data
  only on that phone) unless the user exported a backup file first and
  imports it on the new phone; the PIN/biometrics (per-device — set a new
  PIN on the new phone); demo/sample data; anything never synced because
  sync was off or the old phone was lost before syncing.
- Tell testers this BEFORE they switch phones; Settings shows the
  local-only warning and backup export/import rows.

## Server env (api-server) — real dispatch, no simulations
- [ ] **Rotate the Groq key** if it ever shipped in a build/APK or was set as an
      EAS secret (`EXPO_PUBLIC_GROQ_API_KEY`): create a new key in the Groq
      console, put it ONLY in the api-server env as `GROQ_API_KEY`, delete the
      old key, and remove the EAS secret. Same for any Gemini key that shipped.
- [ ] Deploy `artifacts/api-server` to a stable host (Render/Railway) and set
      `EXPO_PUBLIC_API_URL` (EAS) to its public URL. Without it the app shows
      honest "AI unavailable — server not configured" errors.
- [ ] api-server env vars:
      `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`
      (**required for complete account deletion** — without it the Supabase
      auth user and shop rows survive deletion; server-only secret, NEVER
      in the app, EAS secrets, or repo),
      `GROQ_API_KEY` (AI chat/voice/drug/burnout),
      `GEMINI_API_KEY` (meal/lab/glucometer scans — separate key from Groq),
      `ARKESEL_API_KEY`, `ARKESEL_SENDER_ID` (OPTIONAL SMS provider — alerts work via Expo push + Resend without it; see
      Arkesel setup below; caregiver/emergency SMS. Without them: honest
      503, never fake success. There is no Twilio fallback and no Twilio env
      vars — do not set any),
      `RESEND_API_KEY` + `RESEND_FROM_EMAIL` on a **verified domain**
      (`onboarding@resend.dev` only delivers to the Resend account owner),
      optional `RESEND_EMERGENCY_FROM_EMAIL`, `CORS_ALLOWED_ORIGINS`
      (exact web origins, comma-separated), `TRUST_PROXY` (default 0 =
      trust no proxy; set to the exact hop count, e.g. 1 behind one
      Render/Railway edge — higher re-opens X-Forwarded-For spoofing).
- [ ] After deploy, open `<api-url>/api/healthz` — it must report each
      integration `configured`/`reachable`, not `degraded`.
- [ ] Rate limits are in-memory: fine for ONE api-server instance. If you
      scale to multiple instances, move limits to Redis/Upstash first.

## Arkesel SMS setup (Emmanuel — OPTIONAL, only if enabling SMS alerts)
- [ ] Sign up at arkesel.com and generate the Main API key
      (Dashboard → SMS API).
- [ ] Buy an SMS bundle (~GHS 20 to start) via MoMo
      (Recharge → Purchase SMS Plan).
- [ ] Register sender ID `HEEDKEA` (max 11 characters) in the dashboard and
      wait for approval — sends fail until the sender ID is approved.
- [ ] Set `ARKESEL_API_KEY` + `ARKESEL_SENDER_ID=HEEDKEA` in the api-server
      env (never in the app/EAS). Send yourself a test caregiver alert and
      confirm delivery + balance deduction in the Arkesel dashboard.
- API shape coded from Arkesel's public docs (verified Dec 2026):
  `POST https://sms.arkesel.com/api/v2/sms/send`, `api-key` header,
  `{sender, message, recipients[]}`. (Server OTP endpoints were deleted
  12 Dec — zero app callers; phone sign-in OTP is Supabase's own.)

## Supabase dashboard checks (Emmanuel)
- [ ] Re-run the updated `supabase_schema.sql` in the SQL Editor (safe to
      re-run). It adds `updated_at`/`deleted_at` merge columns and closes the
      marketplace self-activation hole and adds the `health_events` table
      (insulin/meal events now sync + restore on a new phone): shops are
      born `approved=false`,
      `subscription_status='inactive'`, and only service-role/dashboard SQL
      can approve them (example UPDATE is in the schema comments).
- [ ] Confirm RLS is enabled on every table (Authentication → Policies):
      health tables own-row only; `shops` public-select requires
      `approved=true AND subscription_status='active'`.
- [ ] Confirm no service-role key exists in the app, EAS secrets, or repo (api-server env only — it is required there for complete deletion).
- [ ] Auth settings: email/phone providers as intended, OTP expiry short,
      leaked-password protection on if available on your plan.
- [ ] Marketplace reads live `shops`/`master_products`/`shop_inventory`;
      empty until real pharmacies are approved + active and add stock.

## RevenueCat / Play trial verification (Emmanuel)
- [ ] Trial wording: the app and paywalls promise **no free trial**, and
      that is the safe default — keep it that way unless you deliberately
      add a trial offer to a base plan in Play Console AND update the
      paywall copy to match that exact offer. Never claim a trial that
      does not exist on the plan being sold (deceptive-subscription risk).
- [ ] In RevenueCat, confirm entitlement `pro` is attached to both products,
      offering `default` has `$rc_monthly`/`$rc_annual` packages, and prices
      read $8.99/mo and $49.99/yr.
- [ ] Sandbox-test purchase + restore on a real phone and confirm PRO only
      unlocks when the entitlement is actually granted, survives killing
      and restarting the app, and restores on a second phone signed in
      with the same Google Play account.

- [ ] `SUPABASE_SERVICE_ROLE_KEY` is set on the api-server only (see Server
      env above) so account deletion is complete; test deletion end-to-end
      and confirm the auth user is gone, not just the health records.
