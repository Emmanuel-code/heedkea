# Workspace

## Overview

pnpm workspace monorepo using TypeScript. Contains PulseGuard, a consumer-grade mobile health app for Type 2 Diabetes remote patient monitoring.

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

A consumer-grade health monitoring app for Type 2 Diabetes patients.

### Features
- Swipeable onboarding educational screens
- Phone number OTP authentication (mock for MVP)
- Personalized setup (age, weight, glucose, caregiver, alert sensitivity)
- Premium dashboard with hero glucose card, trend arrows, risk prediction gauge
- Glucose input with full-screen numeric keypad and instant risk recalculation
- History charts (daily/weekly) with AI pattern insights
- AI companion chat bubble with contextual nudges
- Multi-level alert system (low, medium, critical) with caregiver SMS escalation
- Medication adherence tracking with reminders and dose completion
- Offline-first with AsyncStorage — works without internet
- Settings with profile, medical preferences, PIN lock, notifications

### Key Files
- `artifacts/mobile/context/AppContext.tsx` — global state, glucose logic, risk calculation
- `artifacts/mobile/app/_layout.tsx` — root layout with auth routing
- `artifacts/mobile/app/onboarding.tsx` — swipeable intro screens
- `artifacts/mobile/app/auth.tsx` — OTP authentication
- `artifacts/mobile/app/setup.tsx` — 4-step personalization setup
- `artifacts/mobile/app/(tabs)/index.tsx` — main dashboard
- `artifacts/mobile/app/log-glucose.tsx` — full-screen glucose keypad
- `artifacts/mobile/app/(tabs)/history.tsx` — charts and AI insights
- `artifacts/mobile/app/(tabs)/medication.tsx` — adherence tracking
- `artifacts/mobile/app/(tabs)/alerts.tsx` — alert center
- `artifacts/mobile/app/(tabs)/settings.tsx` — user settings
- `artifacts/mobile/constants/colors.ts` — blue-to-teal design tokens

### Design
- Soft blue-to-teal gradient (#0EA5E9 → #14B8A6)
- Rounded cards, large readable health data
- Inter font family

## Key Commands

- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- `pnpm --filter @workspace/api-server run dev` — run API server locally

See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details.
