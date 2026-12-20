-- HEEDKEA Supabase Schema
-- Run this in your Supabase SQL Editor (Dashboard → SQL Editor → New Query)
-- Safe to re-run: tables/columns use IF NOT EXISTS and policies are dropped
-- and recreated. Re-run after pulling schema changes (audit 2026-12-11:
-- marketplace self-activation hole closed; updated_at/deleted_at added for
-- merge sync + tombstones).
--
-- ⚠ ACTION REQUIRED (security audit 2026-12-16): re-run this WHOLE file in
-- the Supabase SQL Editor. Until you do, the live database still allows:
-- a patient accepting their own caregiver invite, an unconfirmed-email
-- account accepting invites, and any client setting user_profiles.is_pro.
-- After re-running: is_pro can ONLY be set by the service role (dashboard
-- SQL / RevenueCat webhook / api-server with REVENUECAT_SECRET_API_KEY);
-- the app's client-synced is_pro writes are silently pinned, so wire the
-- RevenueCat webhook (or set REVENUECAT_SECRET_API_KEY on the api-server)
-- or real subscribers will look free to the server. Existing rows with a
-- client-set is_pro=true are NOT auto-cleared — audit them manually:
--   select id, name, is_pro from public.user_profiles where is_pro;

-- Enable UUID extension
create extension if not exists "uuid-ossp";

-- ─── User profiles ───────────────────────────────────────────────────────────
create table if not exists public.user_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  condition text,
  name text default '',
  age integer default 45,
  weight numeric default 70,
  height numeric default 170,
  diagnosis_year integer,
  glucose_baseline integer default 120,
  low_threshold integer default 70,
  high_threshold integer default 180,
  bp_systolic_target integer default 130,
  bp_diastolic_target integer default 80,
  alert_sensitivity text default 'medium',
  caregiver_name text default '',
  caregiver_phone text default '',
  caregiver_email text default '',
  caregivers jsonb default '[]',
  caregiver_contact_method text default 'sms',
  doctor_name text default '',
  doctor_phone text default '',
  glucose_unit text default 'mg/dL',
  condition_answers jsonb default '{}',
  pin_enabled boolean default false,
  notifications_enabled boolean default true,
  auth_mode text default 'local',
  sync_enabled boolean default true,
  is_pro boolean default false, -- SERVER-OWNED: pinned by trigger below; service role only
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

alter table public.user_profiles enable row level security;
drop policy if exists "Users can manage own profile" on public.user_profiles;
create policy "Users can manage own profile"
  on public.user_profiles for all using (auth.uid() = id) with check (auth.uid() = id);

-- is_pro is an entitlement, not a preference (audit P0): clients must never
-- set it (the app syncs it from RevenueCat client-side — that write is now
-- pinned/ignored). Only the service role (RevenueCat webhook, dashboard
-- SQL) may change it. RLS cannot compare old/new, so a trigger pins it,
-- same pattern as shops.approved.
create or replace function public.protect_is_pro_column()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') = 'service_role' or auth.uid() is null then
    return new; -- service role / dashboard SQL
  end if;
  if tg_op = 'INSERT' then
    new.is_pro := false;
  elsif tg_op = 'UPDATE' then
    new.is_pro := old.is_pro;
  end if;
  return new;
end;
$$;
drop trigger if exists protect_is_pro_column on public.user_profiles;
create trigger protect_is_pro_column
  before insert or update on public.user_profiles
  for each row execute function public.protect_is_pro_column();

-- ─── Glucose readings ─────────────────────────────────────────────────────────
create table if not exists public.glucose_readings (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid not null references auth.users(id) on delete cascade,
  value integer not null,
  timestamp bigint not null,
  meal_context text,
  notes text,
  insulin_dose numeric,
  carbs_grams integer,
  created_at timestamptz default now()
);

alter table public.glucose_readings enable row level security;
drop policy if exists "Users can manage own glucose readings" on public.glucose_readings;
create policy "Users can manage own glucose readings"
  on public.glucose_readings for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create index if not exists glucose_readings_user_timestamp on public.glucose_readings(user_id, timestamp desc);

-- ─── BP readings ──────────────────────────────────────────────────────────────
create table if not exists public.bp_readings (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid not null references auth.users(id) on delete cascade,
  systolic integer not null,
  diastolic integer not null,
  pulse integer,
  timestamp bigint not null,
  notes text,
  arm text,
  position text default 'sitting',
  created_at timestamptz default now()
);

alter table public.bp_readings enable row level security;
drop policy if exists "Users can manage own BP readings" on public.bp_readings;
create policy "Users can manage own BP readings"
  on public.bp_readings for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create index if not exists bp_readings_user_timestamp on public.bp_readings(user_id, timestamp desc);

-- ─── Symptom entries ──────────────────────────────────────────────────────────
create table if not exists public.symptom_entries (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid not null references auth.users(id) on delete cascade,
  symptoms text[] not null,
  severity integer not null,
  timestamp bigint not null,
  notes text,
  created_at timestamptz default now()
);

alter table public.symptom_entries enable row level security;
drop policy if exists "Users can manage own symptom entries" on public.symptom_entries;
create policy "Users can manage own symptom entries"
  on public.symptom_entries for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ─── Medications ──────────────────────────────────────────────────────────────
create table if not exists public.medications (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  dosage text not null,
  frequency text not null,
  times text[] not null,
  taken jsonb default '{}',
  type text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

alter table public.medications enable row level security;
drop policy if exists "Users can manage own medications" on public.medications;
create policy "Users can manage own medications"
  on public.medications for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ─── Alerts ───────────────────────────────────────────────────────────────────
create table if not exists public.alerts (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid not null references auth.users(id) on delete cascade,
  level text not null,
  message text not null,
  timestamp bigint not null,
  read boolean default false,
  glucose_value integer,
  systolic integer,
  diastolic integer,
  created_at timestamptz default now()
);

alter table public.alerts enable row level security;
drop policy if exists "Users can manage own alerts" on public.alerts;
create policy "Users can manage own alerts"
  on public.alerts for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create index if not exists alerts_user_timestamp on public.alerts(user_id, timestamp desc);

-- Merge-sync columns (audit #11): updated_at drives conflict resolution,
-- deleted_at is the tombstone that stops deleted rows resurrecting on restore.
alter table public.glucose_readings add column if not exists updated_at timestamptz default now();
alter table public.glucose_readings add column if not exists deleted_at timestamptz;
alter table public.bp_readings add column if not exists updated_at timestamptz default now();
alter table public.bp_readings add column if not exists deleted_at timestamptz;
alter table public.symptom_entries add column if not exists updated_at timestamptz default now();
alter table public.symptom_entries add column if not exists deleted_at timestamptz;
alter table public.medications add column if not exists deleted_at timestamptz;
alter table public.alerts add column if not exists updated_at timestamptz default now();
alter table public.alerts add column if not exists deleted_at timestamptz;

-- ─── Marketplace: Shops (Pharmacies) ─────────────────────────────────────────
create table if not exists public.shops (
  id uuid primary key default uuid_generate_v4(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  address text not null,
  latitude numeric not null,
  longitude numeric not null,
  whatsapp_number text not null,
  subscription_status text default 'inactive', -- 'active', 'inactive', 'trial'
  subscription_expiry timestamptz,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

alter table public.shops add column if not exists approved boolean not null default false;
alter table public.shops add column if not exists approved_at timestamptz;
alter table public.shops add column if not exists approved_by text;

alter table public.shops enable row level security;
-- Public sees a shop only when an admin has approved it AND its subscription
-- is active. Owners always see their own shop.
drop policy if exists "Anyone can view active shops" on public.shops;
drop policy if exists "Owners can manage own shop" on public.shops;
drop policy if exists "Public can view approved active shops" on public.shops;
drop policy if exists "Owners can view own shop" on public.shops;
drop policy if exists "Owners can create own shop unapproved" on public.shops;
drop policy if exists "Owners can update own shop" on public.shops;
drop policy if exists "Owners can delete own shop" on public.shops;
create policy "Public can view approved active shops"
  on public.shops for select using (approved = true and subscription_status = 'active');
create policy "Owners can view own shop"
  on public.shops for select using (auth.uid() = owner_id);
-- A shop is born unapproved and inactive. Self-activation is impossible:
-- the insert policy pins both flags, and the trigger below pins them on
-- update for every non-service-role caller.
create policy "Owners can create own shop unapproved"
  on public.shops for insert
  with check (auth.uid() = owner_id and approved = false and subscription_status = 'inactive');
create policy "Owners can update own shop"
  on public.shops for update using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "Owners can delete own shop"
  on public.shops for delete using (auth.uid() = owner_id);

-- RLS WITH CHECK cannot compare against the old row, so protected billing /
-- approval columns are pinned by trigger. Only the service role (Supabase
-- dashboard SQL / server-side admin) may approve a shop or change its
-- subscription. Approve manually, e.g.:
--   update public.shops set approved = true, approved_at = now(),
--     approved_by = 'emmanuel', subscription_status = 'active'
--   where id = '<shop-id>';
create or replace function public.protect_shop_approval_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') = 'service_role' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.approved := false;
    new.approved_at := null;
    new.approved_by := null;
    new.subscription_status := 'inactive';
    new.subscription_expiry := null;
  elsif tg_op = 'UPDATE' then
    new.approved := old.approved;
    new.approved_at := old.approved_at;
    new.approved_by := old.approved_by;
    new.subscription_status := old.subscription_status;
    new.subscription_expiry := old.subscription_expiry;
    new.owner_id := old.owner_id;
  end if;
  return new;
end;
$$;
drop trigger if exists protect_shop_approval_columns on public.shops;
create trigger protect_shop_approval_columns
  before insert or update on public.shops
  for each row execute function public.protect_shop_approval_columns();

-- ─── Marketplace: Master Products Catalog ────────────────────────────────────
create table if not exists public.master_products (
  id uuid primary key default uuid_generate_v4(),
  name text not null,
  category text not null, -- 'device', 'test_strips', 'medication', 'accessory'
  condition_target text, -- 'diabetes', 'hypertension', 'general'
  description text,
  image_url text,
  created_at timestamptz default now()
);

alter table public.master_products enable row level security;
-- Anyone can view the master product list. Writes are service-role only
-- (no insert/update/delete policy exists for authenticated users).
drop policy if exists "Anyone can view products" on public.master_products;
create policy "Anyone can view products"
  on public.master_products for select using (true);

-- ─── Marketplace: Shop Inventory ─────────────────────────────────────────────
create table if not exists public.shop_inventory (
  id uuid primary key default uuid_generate_v4(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  product_id uuid not null references public.master_products(id) on delete cascade,
  price numeric not null,
  in_stock boolean default true,
  last_updated timestamptz default now(),
  unique(shop_id, product_id)
);

alter table public.shop_inventory enable row level security;
-- Anyone can view inventory of approved, active shops only.
drop policy if exists "Anyone can view inventory" on public.shop_inventory;
drop policy if exists "Owners can manage own inventory" on public.shop_inventory;
create policy "Anyone can view inventory"
  on public.shop_inventory for select using (
    exists (
      select 1 from public.shops
      where id = shop_id and approved = true and subscription_status = 'active'
    )
  );
-- Only shop owners can manage their own inventory.
create policy "Owners can manage own inventory"
  on public.shop_inventory for all using (
    exists (select 1 from public.shops where id = shop_id and owner_id = auth.uid())
  ) with check (
    exists (select 1 from public.shops where id = shop_id and owner_id = auth.uid())
  );

-- ─── Health events (insulin / meal logs) ────────────────────────────────────
-- Previously local+CSV only: a phone change lost every insulin/meal log.
-- Own-row RLS like the other health tables; deleted_at tombstone included.
create table if not exists public.health_events (
  -- text, not uuid: local ids are not guaranteed UUIDs on every device,
  -- and the id must round-trip for merge-by-id restore dedupe.
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('insulin', 'meal')),
  timestamp bigint not null,
  notes text,
  insulin_dose numeric,
  insulin_type text,
  carbs_grams integer,
  food text,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  deleted_at timestamptz
);
alter table public.health_events enable row level security;
drop policy if exists "Users can manage own health events" on public.health_events;
create policy "Users can manage own health events"
  on public.health_events for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create index if not exists health_events_user_timestamp on public.health_events(user_id, timestamp desc);

-- ─── Caregiver links: email invite -> accept in app (2026-12-12) ───────────
-- Direction (Emmanuel): alerts via email + in-app push for caregivers who
-- have the app; SMS (Arkesel) optional later; no Twilio dependency.
-- A patient invites a caregiver by email. The caregiver signs in to
-- HEEDKEA with that same email, sees the pending invite (RLS matches the
-- JWT email), and accepts/declines in the app. Accepted links receive
-- Expo push alerts; email (Resend) is the fallback for everyone else.
alter table public.user_profiles add column if not exists is_pro boolean default false;

create table if not exists public.caregiver_links (
  id uuid primary key default uuid_generate_v4(),
  patient_id uuid not null references auth.users(id) on delete cascade,
  patient_name text default '',
  caregiver_email text not null check (caregiver_email = lower(caregiver_email)),
  caregiver_name text default '',
  caregiver_user_id uuid references auth.users(id) on delete set null,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'declined', 'revoked')),
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  responded_at timestamptz
);
-- One live invite/link per patient+email; declined/revoked can be re-invited.
create unique index if not exists caregiver_links_live_unique
  on public.caregiver_links(patient_id, caregiver_email)
  where status in ('pending', 'accepted');
create index if not exists caregiver_links_caregiver_email
  on public.caregiver_links(caregiver_email, status);
create index if not exists caregiver_links_caregiver_user
  on public.caregiver_links(caregiver_user_id, status);

alter table public.caregiver_links enable row level security;

-- Confirmed-email check (audit P0): the JWT carries no email_confirmed_at
-- claim, so read auth.users via a security-definer helper. An account
-- whose email is unconfirmed must not see or accept invites addressed to
-- that email (anyone can sign up with someone else's address).
create or replace function public.current_user_email_confirmed()
returns boolean
language sql
security definer
set search_path = public, auth
stable
as $$
  select exists (
    select 1 from auth.users
    where id = auth.uid() and email_confirmed_at is not null
  );
$$;
revoke all on function public.current_user_email_confirmed() from public;
grant execute on function public.current_user_email_confirmed() to authenticated;

-- Patient: split policies (audit P0 — the old "for all" policy let the
-- patient UPDATE status='accepted' on their own invite, manufacturing
-- caregiver consent). Insert is pinned to pending/unclaimed; transitions
-- are further pinned by the guard trigger below.
drop policy if exists "Patient manages own caregiver links" on public.caregiver_links;
drop policy if exists "Patient sees own caregiver links" on public.caregiver_links;
create policy "Patient sees own caregiver links"
  on public.caregiver_links for select using (auth.uid() = patient_id);
drop policy if exists "Patient creates pending caregiver invite" on public.caregiver_links;
create policy "Patient creates pending caregiver invite"
  on public.caregiver_links for insert
  with check (
    auth.uid() = patient_id
    and status = 'pending'
    and caregiver_user_id is null
  );
drop policy if exists "Patient updates own caregiver links" on public.caregiver_links;
create policy "Patient updates own caregiver links"
  on public.caregiver_links for update
  using (auth.uid() = patient_id)
  with check (auth.uid() = patient_id and status in ('pending', 'revoked'));
drop policy if exists "Patient deletes own caregiver links" on public.caregiver_links;
create policy "Patient deletes own caregiver links"
  on public.caregiver_links for delete using (auth.uid() = patient_id);

drop policy if exists "Caregiver sees invites for their email" on public.caregiver_links;
create policy "Caregiver sees invites for their email"
  on public.caregiver_links for select
  using (
    public.current_user_email_confirmed()
    and (
      auth.uid() = caregiver_user_id
      or lower(coalesce(auth.jwt() ->> 'email', '')) = caregiver_email
    )
  );
drop policy if exists "Caregiver responds to invite" on public.caregiver_links;
create policy "Caregiver responds to invite"
  on public.caregiver_links for update
  using (
    status = 'pending'
    and public.current_user_email_confirmed()
    and lower(coalesce(auth.jwt() ->> 'email', '')) = caregiver_email
    and auth.uid() <> patient_id
  )
  with check (
    caregiver_user_id = auth.uid()
    and status in ('accepted', 'declined')
  );

drop policy if exists "Caregiver leaves accepted link" on public.caregiver_links;
create policy "Caregiver leaves accepted link"
  on public.caregiver_links for update
  using (status = 'accepted' and auth.uid() = caregiver_user_id)
  with check (status = 'revoked' and caregiver_user_id = auth.uid());
-- Caregiver may delete their own link row (account deletion without
-- service role); patient delete is covered above.
drop policy if exists "Caregiver deletes own link" on public.caregiver_links;
create policy "Caregiver deletes own link"
  on public.caregiver_links for delete using (auth.uid() = caregiver_user_id);

-- Transition guard (defence in depth under the policies; RLS WITH CHECK
-- cannot see the old row):
--  * INSERT (non-service): patient creates pending + unclaimed only.
--  * PATIENT update: may rename / revoke (pending|accepted -> revoked)
--    or edit a still-pending invite. NEVER set accepted/declined, never
--    set caregiver_user_id, never change patient/email. A patient who is
--    also the invited email is treated as patient (no self-accept).
--  * CAREGIVER update: pending -> accepted/declined (confirmed email,
--    claims the row as self) or accepted -> revoked (leave). Nothing else;
--    identity columns immutable.
create or replace function public.guard_caregiver_link_response()
returns trigger language plpgsql as $$
begin
  if coalesce(auth.role(), '') = 'service_role' or auth.uid() is null then
    new.updated_at = now();
    return new; -- service role / dashboard SQL
  end if;
  if tg_op = 'INSERT' then
    if new.patient_id <> auth.uid() then
      raise exception 'patient_id must be the inviting user';
    end if;
    if new.status <> 'pending' or new.caregiver_user_id is not null then
      raise exception 'caregiver invites are created pending and unclaimed';
    end if;
    new.responded_at := null;
    new.updated_at = now();
    return new;
  end if;
  -- UPDATE
  if new.patient_id <> old.patient_id
     or new.caregiver_email <> old.caregiver_email
     or new.created_at <> old.created_at then
    raise exception 'caregiver link identity columns are immutable';
  end if;
  if auth.uid() = old.patient_id then
    if new.status in ('accepted', 'declined') then
      raise exception 'only the caregiver can accept or decline an invite';
    end if;
    if new.caregiver_user_id is distinct from old.caregiver_user_id then
      raise exception 'patient cannot set the caregiver user';
    end if;
    if not (
      (old.status = 'pending' and new.status in ('pending', 'revoked'))
      or (old.status = 'accepted' and new.status = 'revoked')
      or (old.status in ('declined', 'revoked') and new.status = old.status)
    ) then
      raise exception 'invalid caregiver link transition for patient';
    end if;
  elsif lower(coalesce(auth.jwt() ->> 'email', '')) = old.caregiver_email
        or auth.uid() = old.caregiver_user_id then
    if new.caregiver_name <> old.caregiver_name
       or new.patient_name <> old.patient_name then
      raise exception 'caregiver may only accept, decline or leave';
    end if;
    if old.status = 'pending' and new.status in ('accepted', 'declined') then
      if not public.current_user_email_confirmed() then
        raise exception 'confirm your email before responding to a caregiver invite';
      end if;
      if new.caregiver_user_id is distinct from auth.uid() then
        raise exception 'caregiver_user_id must be the responding user';
      end if;
      new.responded_at := now();
    elsif old.status = 'accepted' and new.status = 'revoked'
          and auth.uid() = old.caregiver_user_id then
      if new.caregiver_user_id is distinct from old.caregiver_user_id then
        raise exception 'caregiver_user_id is immutable';
      end if;
    else
      raise exception 'invalid caregiver link transition for caregiver';
    end if;
  else
    raise exception 'not a party to this caregiver link';
  end if;
  new.updated_at = now();
  return new;
end;
$$;
drop trigger if exists caregiver_links_guard on public.caregiver_links;
create trigger caregiver_links_guard
  before insert or update on public.caregiver_links
  for each row execute function public.guard_caregiver_link_response();

-- ─── Expo push tokens (one row per device token) ───────────────────────────
create table if not exists public.push_tokens (
  token text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  platform text default '',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create index if not exists push_tokens_user on public.push_tokens(user_id);
alter table public.push_tokens enable row level security;
drop policy if exists "Users manage own push tokens" on public.push_tokens;
create policy "Users manage own push tokens"
  on public.push_tokens for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
-- NOTE: the api-server reads caregiver tokens with the service-role key
-- (server env only). Without it, push honestly reports not_configured and
-- email remains the channel. Tokens are never readable by other users.

-- ─── Alert delivery history (per channel, honest status) ───────────────────
create table if not exists public.alert_deliveries (
  id uuid primary key default uuid_generate_v4(),
  patient_id uuid not null references auth.users(id) on delete cascade,
  caregiver_link_id uuid references public.caregiver_links(id) on delete set null,
  caregiver_user_id uuid references auth.users(id) on delete set null,
  caregiver_email text default '',
  caregiver_name text default '',
  channel text not null check (channel in ('push', 'email', 'sms')),
  status text not null check (status in ('sent', 'failed', 'no_app', 'not_configured', 'skipped')),
  detail text default '',
  level text default 'alert',
  created_at timestamptz default now()
);
create index if not exists alert_deliveries_patient_time
  on public.alert_deliveries(patient_id, created_at desc);
alter table public.alert_deliveries enable row level security;
drop policy if exists "Patient sees own alert deliveries" on public.alert_deliveries;
create policy "Patient sees own alert deliveries"
  on public.alert_deliveries for select using (auth.uid() = patient_id);
drop policy if exists "Caregiver sees deliveries to them" on public.alert_deliveries;
create policy "Caregiver sees deliveries to them"
  on public.alert_deliveries for select using (auth.uid() = caregiver_user_id);
drop policy if exists "Patient records own alert deliveries" on public.alert_deliveries;
create policy "Patient records own alert deliveries"
  on public.alert_deliveries for insert with check (auth.uid() = patient_id);
-- Own-row delete so account deletion completes without the service role.
drop policy if exists "Patient deletes own alert deliveries" on public.alert_deliveries;
create policy "Patient deletes own alert deliveries"
  on public.alert_deliveries for delete using (auth.uid() = patient_id);
drop policy if exists "Caregiver deletes deliveries to them" on public.alert_deliveries;
create policy "Caregiver deletes deliveries to them"
  on public.alert_deliveries for delete using (auth.uid() = caregiver_user_id);

-- ─── Promo codes (developer-shared PRO unlock) ──────────────────────────────
-- Codes are stored ONLY as SHA-256 hashes of the normalized code
-- (trimmed, uppercased, spaces removed). No plaintext code exists in the
-- app, the repo, or this database. To create/share a code, pick a LONG
-- random one (16+ chars, e.g. WORD-WORD-1234-5678) and run in the SQL
-- editor — replace the placeholder, never commit a real code:
--   insert into public.promo_codes (code_hash, label, max_redemptions)
--   values (encode(sha256(convert_to(upper(replace('YOUR-LONG-CODE-HERE',' ','')), 'UTF8')), 'hex'),
--           'dev share', null);
-- max_redemptions null = unlimited (dev/family); set a number for a
-- limited giveaway. Revoke anytime: update promo_codes set active=false
-- where label='dev share'; (already-redeemed accounts keep PRO until
-- their promo_redemptions row + is_pro are cleared manually.)
create table if not exists public.promo_codes (
  code_hash text primary key,
  label text default '',
  max_redemptions integer,
  redemption_count integer not null default 0,
  active boolean not null default true,
  expires_at timestamptz,
  created_at timestamptz default now()
);
alter table public.promo_codes enable row level security;
-- No policies: clients can neither read hashes nor write codes. Only the
-- service role (api-server) and dashboard SQL touch this table.

create table if not exists public.promo_redemptions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  code_hash text not null references public.promo_codes(code_hash),
  redeemed_at timestamptz default now()
);
alter table public.promo_redemptions enable row level security;
drop policy if exists "Users see own promo redemption" on public.promo_redemptions;
create policy "Users see own promo redemption"
  on public.promo_redemptions for select using (auth.uid() = user_id);
-- No insert/update/delete policies: a client can never grant itself promo.

-- Atomic redemption: validate code, record redemption once per account,
-- count it once, set is_pro. Executable by service_role ONLY so clients
-- cannot bypass the api-server rate limit by calling the RPC directly.
create or replace function public.redeem_promo_code(p_user_id uuid, p_code_hash text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code public.promo_codes%rowtype;
  v_inserted boolean := false;
begin
  if exists (select 1 from public.promo_redemptions where user_id = p_user_id) then
    insert into public.user_profiles (id, is_pro) values (p_user_id, true)
    on conflict (id) do update set is_pro = true;
    return jsonb_build_object('ok', true, 'already_redeemed', true);
  end if;

  select * into v_code from public.promo_codes
   where code_hash = p_code_hash and active
   for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  if v_code.expires_at is not null and v_code.expires_at <= now() then
    return jsonb_build_object('ok', false, 'reason', 'expired');
  end if;
  if v_code.max_redemptions is not null
     and v_code.redemption_count >= v_code.max_redemptions then
    return jsonb_build_object('ok', false, 'reason', 'exhausted');
  end if;

  insert into public.promo_redemptions (user_id, code_hash)
  values (p_user_id, p_code_hash)
  on conflict (user_id) do nothing
  returning true into v_inserted;

  if coalesce(v_inserted, false) then
    update public.promo_codes
       set redemption_count = redemption_count + 1
     where code_hash = p_code_hash;
  end if;

  -- Profile row may not exist yet for a fresh account; create the shell
  -- so the entitlement has somewhere to live (sync fills the rest).
  insert into public.user_profiles (id, is_pro) values (p_user_id, true)
  on conflict (id) do update set is_pro = true;

  return jsonb_build_object('ok', true, 'already_redeemed', not coalesce(v_inserted, false));
end;
$$;
revoke all on function public.redeem_promo_code(uuid, text) from public, anon, authenticated;
grant execute on function public.redeem_promo_code(uuid, text) to service_role;

-- ── Smart Connect: My Helper + Doctor share ─────────────────────────
alter table public.caregiver_links
  add column if not exists permission text not null default 'danger_only'
  check (permission in ('danger_only', 'see_readings', 'help_medicines'));

create table if not exists public.helper_invites (
  id uuid primary key default uuid_generate_v4(),
  patient_id uuid not null references auth.users(id) on delete cascade,
  patient_name text default '',
  code_hash text not null,
  permission text not null default 'danger_only'
    check (permission in ('danger_only', 'see_readings', 'help_medicines')),
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz default now()
);
create index if not exists helper_invites_code on public.helper_invites(code_hash);
alter table public.helper_invites enable row level security;
-- No client policies: only the service role (api-server) reads/writes.

create table if not exists public.doctor_shares (
  id uuid primary key default uuid_generate_v4(),
  patient_id uuid not null references auth.users(id) on delete cascade,
  token_hash text not null,
  summary jsonb not null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz default now()
);
create index if not exists doctor_shares_token on public.doctor_shares(token_hash);
alter table public.doctor_shares enable row level security;
-- No client policies: only the service role (api-server) reads/writes.
