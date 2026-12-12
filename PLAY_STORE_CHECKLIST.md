# HEEDKEA — Play Store Closed Testing Checklist

Status after 11 Dec 2026 fix pass. App: `com.heedkea.app`, HEEDKEA PRO
(entitlement `pro`, $8.99/mo `heedkea_pro_monthly`, $49.99/yr `heedkea_pro_annual`).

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
      emergency SMS + OTP endpoints; Supabase phone sign-in needs its own
      provider/hook configuration in the dashboard.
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
      (or run updated `scripts/src/seedRevenueCat.ts`). **Verify the 7-day trial
      actually exists on each base plan — see RevenueCat section below.**
- [ ] Listing icon: use converted true-PNG `artifacts/mobile/assets/images/icon.png` (1024×1024).

## Known limits (fix during closed testing, before production)
- Marketplace is a labelled coming-soon preview with sample listings; ordering disabled.
- Google Fit path disabled (API shut down 2025); Health Connect integration pending.
- Server caregiver/emergency alerts require a signed-in account (JWT). Local-mode
  users get the on-device WhatsApp/SMS compose fallback — app copy must say so.
- AI in local mode runs under strict anonymous per-IP caps on the server;
  signed-in users get higher limits.

## HEEDKEA PRO premium features (paywall copy must match these)
AI Vision meal scan · lab result AI analysis · voice logging · unlimited
caregivers / Circle of Care (free = 1) · emergency automation on critical
glucose/BP · marketplace Local Health Hub (PRO-gated; coming-soon preview
until real shops join) · CSV/data export + doctor reports · Premium Nurse
Coach call · cloud sync/backup · pattern insights (no prediction claims).
One price set everywhere: $8.99/mo, $49.99/yr.

## Server env (api-server) — real dispatch, no simulations
- [ ] **Rotate the Groq key** if it ever shipped in a build/APK or was set as an
      EAS secret (`EXPO_PUBLIC_GROQ_API_KEY`): create a new key in the Groq
      console, put it ONLY in the api-server env as `GROQ_API_KEY`, delete the
      old key, and remove the EAS secret. Same for any Gemini key that shipped.
- [ ] Deploy `artifacts/api-server` to a stable host (Render/Railway) and set
      `EXPO_PUBLIC_API_URL` (EAS) to its public URL. Without it the app shows
      honest "AI unavailable — server not configured" errors.
- [ ] api-server env vars:
      `SUPABASE_URL`, `SUPABASE_ANON_KEY` (anon key only — never service-role),
      `GROQ_API_KEY` (AI chat/voice/drug/burnout),
      `GEMINI_API_KEY` (meal/lab/glucometer scans — separate key from Groq),
      `ARKESEL_API_KEY`, `ARKESEL_SENDER_ID` (primary SMS provider — see
      Arkesel setup below; caregiver/emergency/OTP SMS. Without them: honest
      503, never fake success. Twilio env `TWILIO_ACCOUNT_SID` /
      `TWILIO_AUTH_TOKEN` / `TWILIO_FROM_NUMBER` is an optional fallback only,
      used if Arkesel is unconfigured or a send fails),
      `RESEND_API_KEY` + `RESEND_FROM_EMAIL` on a **verified domain**
      (`onboarding@resend.dev` only delivers to the Resend account owner),
      optional `RESEND_EMERGENCY_FROM_EMAIL`, `CORS_ALLOWED_ORIGINS`
      (exact web origins, comma-separated), `TRUST_PROXY` (default 1 for
      Render/Railway; set 0 if the server is directly exposed).
- [ ] After deploy, open `<api-url>/api/healthz` — it must report each
      integration `configured`/`reachable`, not `degraded`.
- [ ] Rate limits are in-memory: fine for ONE api-server instance. If you
      scale to multiple instances, move limits to Redis/Upstash first.

## Arkesel SMS setup (Emmanuel — primary SMS/OTP provider)
- [ ] Sign up at arkesel.com and generate the Main API key
      (Dashboard → SMS API). OTP needs the main key, not a sub-key.
- [ ] Buy an SMS bundle (~GHS 20 to start) via MoMo
      (Recharge → Purchase SMS Plan; OTP/voice bill the Main Balance, so top
      that up too if you use OTP).
- [ ] Register sender ID `HEEDKEA` (max 11 characters) in the dashboard and
      wait for approval — sends fail until the sender ID is approved.
- [ ] Set `ARKESEL_API_KEY` + `ARKESEL_SENDER_ID=HEEDKEA` in the api-server
      env (never in the app/EAS). Send yourself a test caregiver alert and
      confirm delivery + balance deduction in the Arkesel dashboard.
- API shape coded from Arkesel's public docs (verified Dec 2026):
  `POST https://sms.arkesel.com/api/v2/sms/send`, `api-key` header,
  `{sender, message, recipients[]}`. OTP codes are generated on our server
  and sent by SMS (burn after 5 wrong attempts, 10-minute expiry).

## Supabase dashboard checks (Emmanuel)
- [ ] Re-run the updated `supabase_schema.sql` in the SQL Editor (safe to
      re-run). It adds `updated_at`/`deleted_at` merge columns and closes the
      marketplace self-activation hole: shops are born `approved=false`,
      `subscription_status='inactive'`, and only service-role/dashboard SQL
      can approve them (example UPDATE is in the schema comments).
- [ ] Confirm RLS is enabled on every table (Authentication → Policies):
      health tables own-row only; `shops` public-select requires
      `approved=true AND subscription_status='active'`.
- [ ] Confirm no service-role key exists in the app, EAS secrets, or repo.
- [ ] Auth settings: email/phone providers as intended, OTP expiry short,
      leaked-password protection on if available on your plan.
- [ ] Marketplace reads live `shops`/`master_products`/`shop_inventory`;
      empty until real pharmacies are approved + active and add stock.

## RevenueCat / Play trial verification (Emmanuel)
- [ ] In Play Console, check the actual base plans/offers for
      `heedkea_pro_monthly` and `heedkea_pro_annual`: does a 7-day free trial
      offer really exist on each plan the paywall claims it for? If a plan has
      no trial offer, remove the trial copy for that plan before submitting —
      claiming a trial that does not exist is a deceptive-subscription risk.
- [ ] In RevenueCat, confirm entitlement `pro` is attached to both products,
      offering `default` has `$rc_monthly`/`$rc_annual` packages, and prices
      read $8.99/mo and $49.99/yr.
- [ ] Sandbox-test purchase + restore on a real phone and confirm PRO only
      unlocks when the entitlement is actually granted.

- [ ] Optional but recommended: set `SUPABASE_SERVICE_ROLE_KEY` on the api-server only (never in the app) so account deletion also removes the Supabase auth user; without it deletion removes health records and honestly tells the user to contact support for the sign-in identity.
- [ ] Run `pnpm install` on your laptop to regenerate `pnpm-lock.yaml` (mockup-sandbox/shop-portal removed, NetInfo added, deps moved to dependencies) — the lockfile could not be regenerated in the fix environment (file owned by root, EPERM).
