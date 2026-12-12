# HEEDKEA email auth + caregiver alerts — setup (exact clicks)

Direction (12 Dec 2026): email + password login; caregiver alerts by
**email + in-app push** for caregivers who have the app. SMS is optional
Arkesel later. **No Twilio anywhere.** Alerting is free on every plan;
PRO only lifts the 1-caregiver limit.

## 1. Supabase — email/password provider

1. supabase.com → your HEEDKEA project → **Authentication → Sign In / Providers**.
2. **Email**: toggle **Enable Email provider** ON.
3. **Confirm email**: leave **ON** (recommended). The app handles it
   honestly: sign-up shows "Check your inbox", sign-in before confirming
   offers resend. Turn it OFF only if you accept unverified emails
   (sign-up then signs in immediately).
4. **Secure email change**: ON. **Minimum password length**: 8
   (matches the app rule: 8+ chars, letter + number).

## 2. Supabase — redirect URLs (confirmation + password reset links)

Authentication → **URL Configuration**:

- **Site URL**: your hosted privacy/site URL (any real https URL you own).
- **Redirect URLs** → Add URL, one per line:
  - `heedkea://auth-callback`  ← production/dev builds (app scheme)
  - `exp://**`  ← Expo Go testing only; remove before production if you prefer

Without these, confirmation/reset emails open a browser error instead of
returning to the app. The app parses both token-fragment links and PKCE
`?code=` links, routes recovery to the new-password form, and shows an
honest expired-link error otherwise.

## 3. Supabase — database (caregiver links, push tokens, delivery history)

1. Dashboard → **SQL Editor → New query**.
2. Paste the whole of `supabase_schema.sql` (repo root) → **Run**.
   It is safe to re-run. This adds `caregiver_links`, `push_tokens`,
   `alert_deliveries` with RLS (patient owns links; caregiver sees only
   invites addressed to their signed-in email and can only accept/decline;
   push tokens are private to their owner).

## 4. Expo push (in-app caregiver alerts)

1. On your laptop in `artifacts/mobile`: `npx eas init` — this writes
   `extra.eas.projectId` into `app.json`. Without it the app cannot get a
   push token and delivery history honestly shows `no_app`.
2. Android (FCM): `npx eas credentials` → Android → set up **FCM V1**
   service account key (Firebase console → Project settings → Service
   accounts → Generate new private key → upload to EAS).
3. iOS (APNs): `npx eas credentials` → iOS → Push Notifications key
   (EAS can create it with your Apple Developer login).
4. Build with EAS (`eas build`) — push tokens do not work in Expo Go on
   Android (SDK 53+); test in a development/production build.
5. Optional hardening: expo.dev → Account settings → **Access tokens** →
   create token → set `EXPO_ACCESS_TOKEN` on the api-server AND enable
   "Enhanced push security" in the Expo project. If you enable it in Expo
   but forget the server env, sends fail as `push_http_401` (visible in
   delivery history), never fake-sent.

Caregivers must also allow notifications on their phone (the app asks
when they sign in / schedule reminders). Denied = no push; email remains.

## 5. Resend (invite + alert email fallback)

1. resend.com → **API Keys → Create API Key** (Sending access).
2. **Domains → Add Domain** → add the DNS records Resend shows
   (SPF/DKIM) at your DNS host → wait for **Verified**.
   (`onboarding@resend.dev` only delivers to your own Resend account
   email — fine for your own test, useless for real caregivers.)
3. Api-server env:
   - `RESEND_API_KEY=re_…`
   - `RESEND_FROM_EMAIL=HEEDKEA Alerts <alerts@yourdomain>`
   - optional `RESEND_EMERGENCY_FROM_EMAIL=…`

## 6. Api-server env (complete alert set)

```
SUPABASE_URL=…                 # or EXPO_PUBLIC_SUPABASE_URL
SUPABASE_ANON_KEY=…
SUPABASE_SERVICE_ROLE_KEY=…    # REQUIRED for in-app push (reads caregiver
                               # push tokens; server-only, never in the app)
RESEND_API_KEY=…
RESEND_FROM_EMAIL=HEEDKEA Alerts <alerts@yourdomain>
EXPO_ACCESS_TOKEN=…            # optional, see §4.5
# Optional SMS later (not needed for email+push):
# ARKESEL_API_KEY=…  ARKESEL_SENDER_ID=HEEDKEA
```

Check `GET /api/healthz`: `checks.email: "configured"`,
`checks.push: "configured"`, `checks.sms: "not_configured_optional"`
is fine. Missing service-role key = push reports `not_configured` in
delivery history while email keeps working.

## 7. How it behaves (honest states)

- Invite: Circle of Care → Invite caregiver by email → invite email sent
  (or honest "email could not be sent, tell them to sign in and accept").
- Caregiver signs in with that exact email → Circle of Care shows the
  invite → Accept = in-app push + email; Decline = nothing.
- Critical/SOS dispatch reports per channel: `push: sent/no_app/
  not_configured/failed`, `email: sent/failed/not_configured`,
  `sms: …` only when Arkesel is configured and a phone is saved.
  History lives in Circle of Care → Recent alert deliveries.
  "Sent" = channel accepted it, never proof the caregiver saw it.
- Free plan: 1 caregiver total (primary in Settings counts), alerts to
  them free. Inviting that same saved caregiver is allowed; a second
  different caregiver needs PRO.
