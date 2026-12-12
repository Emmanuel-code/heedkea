-- HEEDKEA Supabase Schema
-- Run this in your Supabase SQL Editor (Dashboard → SQL Editor → New Query)
-- Safe to re-run: tables/columns use IF NOT EXISTS and policies are dropped
-- and recreated. Re-run after pulling schema changes (audit 2026-12-11:
-- marketplace self-activation hole closed; updated_at/deleted_at added for
-- merge sync + tombstones).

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
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

alter table public.user_profiles enable row level security;
drop policy if exists "Users can manage own profile" on public.user_profiles;
create policy "Users can manage own profile"
  on public.user_profiles for all using (auth.uid() = id) with check (auth.uid() = id);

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
