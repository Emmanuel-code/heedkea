-- HEEDKEA Supabase Schema
-- Run this in your Supabase SQL Editor (Dashboard → SQL Editor → New Query)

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
create policy "Users can manage own profile"
  on public.user_profiles for all using (auth.uid() = id);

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
create policy "Users can manage own glucose readings"
  on public.glucose_readings for all using (auth.uid() = user_id);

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
create policy "Users can manage own BP readings"
  on public.bp_readings for all using (auth.uid() = user_id);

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
create policy "Users can manage own symptom entries"
  on public.symptom_entries for all using (auth.uid() = user_id);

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
create policy "Users can manage own medications"
  on public.medications for all using (auth.uid() = user_id);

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
create policy "Users can manage own alerts"
  on public.alerts for all using (auth.uid() = user_id);

create index if not exists alerts_user_timestamp on public.alerts(user_id, timestamp desc);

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

alter table public.shops enable row level security;
-- Anyone can view active shops
create policy "Anyone can view active shops"
  on public.shops for select using (subscription_status = 'active');
-- Only owners can manage their shops
create policy "Owners can manage own shop"
  on public.shops for all using (auth.uid() = owner_id);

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
-- Anyone can view the master product list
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
-- Anyone can view inventory of active shops
create policy "Anyone can view inventory"
  on public.shop_inventory for select using (
    exists (select 1 from public.shops where id = shop_id and subscription_status = 'active')
  );
-- Only shop owners can update their inventory
create policy "Owners can manage own inventory"
  on public.shop_inventory for all using (
    exists (select 1 from public.shops where id = shop_id and owner_id = auth.uid())
  );
