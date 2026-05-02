# Workspace

## Overview

pnpm workspace monorepo using TypeScript. Contains PulseGuard, a consumer-grade mobile health app for remote patient monitoring supporting T1/T2 diabetes, hypertension, hypotension, and general wellness.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **Mobile**: Expo (React Native) with Expo Router
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM (not used yet — mobile uses AsyncStorage)
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (CJS bundle)

## PulseGuard Mobile App (`artifacts/mobile`)

A consumer-grade health monitoring app for T1/T2 diabetes, hypertension, hypotension, and wellness patients.

### Conditions Supported
- Type 1 Diabetes — insulin reminder card, A1C tracker
- Type 2 Diabetes — A1C tracker, oral med adherence
- Hypertension — crisis banner, symptom log
- Hypotension — fainting risk card, hydration tracker
- General Wellness — composite score card

### Auth Architecture
Two modes chosen at first launch:
- **Local mode** — no account, PIN/biometric protection, data stays on device
- **Account mode** — phone OTP creates cloud identity, data syncs to API server

Lock screen (biometric + PIN numpad) shows automatically when app returns from background if PIN is enabled.

### Features
- Swipeable onboarding educational screens
- Auth mode choice: Local (PIN/Face ID) vs Account (phone OTP)
- 6-digit PIN setup with confirmation during onboarding
- Full-screen lock screen with biometric + PIN fallback, 5-attempt lockout
- Auto-lock when app comes from background (AppState listener)
- Condition-specific dashboards (5 distinct layouts driven by `condConfig.dashboardCards`)
- Glucose input with full-screen numeric keypad and instant risk recalculation
- Blood pressure logging with position tracking
- History charts (daily/weekly) with AI pattern insights
- AI companion chat with contextual health nudges
- Multi-level alert system (low, medium, critical) with caregiver SMS escalation
- Medication adherence tracking with dose completion
- Offline-first with AsyncStorage — works without internet
- Cloud sync (push/pull) to API server with sync status and last-synced time
- Settings: Security & Privacy section (PIN toggle, change PIN, biometric, lock now), Cloud Sync section

### Known Issues
- `hooks/useColors.ts` has a pre-existing TS error on the `radius` field — do NOT touch

### Key Files
- `artifacts/mobile/context/AppContext.tsx` — full global state: auth mode, lock state, sync, glucose/BP logic
- `artifacts/mobile/app/_layout.tsx` — root layout, AppState listener for auto-lock, lock overlay
- `artifacts/mobile/app/auth.tsx` — auth mode choice + PIN setup + OTP flow
- `artifacts/mobile/app/lock.tsx` — full-screen lock overlay (biometric + PIN numpad)
- `artifacts/mobile/app/onboarding.tsx` — swipeable intro screens
- `artifacts/mobile/app/setup.tsx` — 4-step personalization setup
- `artifacts/mobile/app/condition-select.tsx` — condition picker
- `artifacts/mobile/app/(tabs)/index.tsx` — condition-specific card-driven dashboard
- `artifacts/mobile/app/(tabs)/settings.tsx` — Settings with Security & Cloud Sync sections
- `artifacts/mobile/app/(tabs)/history.tsx` — charts and AI insights
- `artifacts/mobile/app/(tabs)/medication.tsx` — adherence tracking
- `artifacts/mobile/app/(tabs)/alerts.tsx` — alert center
- `artifacts/mobile/app/log-glucose.tsx` — full-screen glucose keypad
- `artifacts/mobile/app/log-bp.tsx` — BP input modal
- `artifacts/mobile/constants/colors.ts` — blue-to-teal design tokens
- `artifacts/mobile/constants/conditions.ts` — condition config (label, icon, accentColor, dashboardCards)

## API Server (`artifacts/api-server`)

Express 5 server at `/api` path prefix.

### Routes
- `GET /api/healthz` — health check
- `POST /api/auth/otp/request` — request OTP (demo: always succeeds, use 123456)
- `POST /api/auth/otp/verify` — verify OTP, returns `{ userId, token }` (demo: any 6 digits accepted)
- `POST /api/sync/push` — receive `{ userId, payload }`, store in-memory
- `POST /api/sync/pull` — receive `{ userId }`, return stored payload

Note: sync store is in-memory Map — resets on server restart. Demo only.

### Key Files
- `artifacts/api-server/src/routes/index.ts` — route registry
- `artifacts/api-server/src/routes/health.ts` — healthz
- `artifacts/api-server/src/routes/auth.ts` — OTP request/verify
- `artifacts/api-server/src/routes/sync.ts` — push/pull cloud sync
