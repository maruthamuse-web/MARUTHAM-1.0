-- =============================================================================
-- MARUTHAM Smart Agriculture Platform — Supabase PostgreSQL Schema & RLS
-- =============================================================================
-- Run this script in the Supabase SQL Editor to create all tables, indexes,
-- storage buckets, helper functions, and Row Level Security policies.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- -----------------------------------------------------------------------------
-- 1. PROFILES
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL DEFAULT '',
  phone TEXT DEFAULT '',
  district TEXT DEFAULT '',
  state TEXT DEFAULT '',
  primary_crops TEXT[] DEFAULT '{}',
  farm_size_acres NUMERIC(10, 2) DEFAULT 0,
  avatar_url TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_profiles_email ON public.profiles(email);
CREATE INDEX IF NOT EXISTS idx_profiles_state_district ON public.profiles(state, district);

-- -----------------------------------------------------------------------------
-- 2. USER ROLES (Strict separation between farmers and administrators)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('farmer', 'admin', 'super_admin')),
  permissions TEXT[] NOT NULL DEFAULT '{}',
  assigned_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id)
);

CREATE INDEX IF NOT EXISTS idx_user_roles_user_id ON public.user_roles(user_id);
CREATE INDEX IF NOT EXISTS idx_user_roles_role ON public.user_roles(role);

-- Security-definer helper to check administrator status without RLS recursion
CREATE OR REPLACE FUNCTION public.is_admin(check_user_id UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = check_user_id
      AND role IN ('admin', 'super_admin')
  );
$$;

-- Automatically create farmer profile & default role on new Supabase Auth signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (
    id,
    email,
    full_name,
    state,
    district,
    preferred_language
  )
  VALUES (
    NEW.id,
    LOWER(COALESCE(NEW.email, '')),
    COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data->>'full_name'), ''), ''),
    COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data->>'state'), ''), ''),
    COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data->>'district'), ''), ''),
    COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data->>'preferred_language'), ''), 'English')
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_roles (user_id, role, permissions)
  VALUES (NEW.id, 'farmer', ARRAY['farmer:read', 'farmer:write_own'])
  ON CONFLICT (user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_profile_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- -----------------------------------------------------------------------------
-- 3. DATASET CATEGORIES
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.dataset_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  target_module TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.dataset_categories (slug, name, description, target_module) VALUES
  ('crop-diseases', 'Crop Diseases', 'Labeled disease symptoms, pathology records, and treatment guidelines.', 'AI Crop Doctor'),
  ('plant-images', 'Plant Images', 'Leaf and crop visual reference archives for diagnostic verification.', 'AI Crop Doctor'),
  ('pest-identification', 'Pest Identification', 'Regional pest taxonomy, life-cycle timing, and control thresholds.', 'Pest and Weed Library'),
  ('soil-health', 'Soil Health', 'NPK, pH, organic carbon, and micronutrient regional soil test records.', 'Soil Health Intelligence'),
  ('weather-information', 'Weather Information', 'District rainfall, humidity, evapotranspiration, and frost advisories.', 'Smart Weather'),
  ('crop-recommendations', 'Crop Recommendations', 'Seasonal sowing windows, seed varieties, and yield benchmarks.', 'Crop Calendar'),
  ('agricultural-research', 'Agricultural Research', 'Agronomy trials, university extension notes, and best practices.', 'Crop Knowledge Library'),
  ('government-schemes', 'Government Schemes', 'Central and state subsidies, insurance rules, and credit schemes.', 'Scheme Discovery'),
  ('market-prices', 'Market Prices', 'Daily APMC mandi arrivals, modal prices, and seasonal trends.', 'Mandi Price Intelligence')
ON CONFLICT (slug) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 4. DATASETS (Metadata referencing real files in Supabase Storage)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.datasets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category_id UUID REFERENCES public.dataset_categories(id) ON DELETE SET NULL,
  category_slug TEXT NOT NULL,
  tags TEXT[] NOT NULL DEFAULT '{}',
  target_module TEXT NOT NULL,
  file_name TEXT NOT NULL,
  file_type TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  file_size_bytes BIGINT NOT NULL DEFAULT 0,
  storage_bucket TEXT NOT NULL DEFAULT 'datasets',
  storage_path TEXT NOT NULL,
  processing_status TEXT NOT NULL DEFAULT 'uploaded' CHECK (
    processing_status IN ('uploaded', 'queued', 'processing', 'parsed_ready_for_ml', 'failed', 'replaced')
  ),
  row_count INTEGER DEFAULT 0,
  schema_columns TEXT[] DEFAULT '{}',
  preview_rows JSONB DEFAULT '[]'::jsonb,
  version INTEGER NOT NULL DEFAULT 1,
  uploaded_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_datasets_category_slug ON public.datasets(category_slug);
CREATE INDEX IF NOT EXISTS idx_datasets_target_module ON public.datasets(target_module);
CREATE INDEX IF NOT EXISTS idx_datasets_status ON public.datasets(processing_status);

-- -----------------------------------------------------------------------------
-- 5. DATASET PROCESSING JOBS (Pipeline readiness — never fakes ML training)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.dataset_processing_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dataset_id UUID NOT NULL REFERENCES public.datasets(id) ON DELETE CASCADE,
  job_type TEXT NOT NULL DEFAULT 'ingest_and_validate',
  status TEXT NOT NULL DEFAULT 'queued' CHECK (
    status IN ('queued', 'running', 'parsed_ready_for_ml', 'failed')
  ),
  records_parsed INTEGER NOT NULL DEFAULT 0,
  detected_columns TEXT[] NOT NULL DEFAULT '{}',
  pipeline_notes TEXT NOT NULL DEFAULT 'Structured and queued for downstream ML training pipeline. No model weights modified automatically.',
  error_message TEXT,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_processing_jobs_dataset_id ON public.dataset_processing_jobs(dataset_id);
CREATE INDEX IF NOT EXISTS idx_processing_jobs_status ON public.dataset_processing_jobs(status);

-- -----------------------------------------------------------------------------
-- 6. FARMER SCHEMES
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.farmer_schemes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  ministry_or_state TEXT NOT NULL,
  category TEXT NOT NULL,
  benefit_summary TEXT NOT NULL,
  eligibility TEXT NOT NULL,
  documents_required TEXT[] NOT NULL DEFAULT '{}',
  official_url TEXT NOT NULL DEFAULT '',
  document_storage_path TEXT DEFAULT '',
  deadline TEXT DEFAULT 'Open Year-Round',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_farmer_schemes_active ON public.farmer_schemes(is_active);
CREATE INDEX IF NOT EXISTS idx_farmer_schemes_category ON public.farmer_schemes(category);

-- -----------------------------------------------------------------------------
-- 7. CROP INFORMATION
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.crop_information (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  crop_name TEXT NOT NULL,
  scientific_name TEXT DEFAULT '',
  season TEXT NOT NULL,
  soil_type TEXT NOT NULL,
  water_requirement TEXT NOT NULL,
  duration_days INTEGER NOT NULL DEFAULT 110,
  recommended_fertilizer TEXT NOT NULL DEFAULT '',
  sowing_guide TEXT NOT NULL,
  harvest_guide TEXT NOT NULL,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_crop_info_season ON public.crop_information(season);

-- -----------------------------------------------------------------------------
-- 8. DISEASE INFORMATION
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.disease_information (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  disease_name TEXT NOT NULL,
  affected_crop TEXT NOT NULL,
  pathogen_type TEXT NOT NULL CHECK (pathogen_type IN ('Fungal', 'Bacterial', 'Viral', 'Nutrient', 'Pest')),
  symptoms TEXT NOT NULL,
  organic_remedy TEXT NOT NULL,
  chemical_remedy TEXT NOT NULL,
  prevention_steps TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'Moderate',
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_disease_info_crop ON public.disease_information(affected_crop);

-- -----------------------------------------------------------------------------
-- 9. MARKETPLACE LISTINGS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.marketplace_listings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  price_inr NUMERIC(12, 2) NOT NULL,
  unit TEXT NOT NULL,
  quantity_available NUMERIC(12, 2) NOT NULL DEFAULT 1,
  location TEXT NOT NULL,
  seller_name TEXT NOT NULL,
  seller_contact TEXT NOT NULL,
  seller_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'sold', 'archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_marketplace_category ON public.marketplace_listings(category);
CREATE INDEX IF NOT EXISTS idx_marketplace_status ON public.marketplace_listings(status);

-- -----------------------------------------------------------------------------
-- 10. ADMIN ACTIVITY LOGS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_email TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT DEFAULT '',
  details JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_logs_created_at ON public.admin_activity_logs(created_at DESC);

-- =============================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- =============================================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dataset_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.datasets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dataset_processing_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.farmer_schemes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crop_information ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.disease_information ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_listings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_activity_logs ENABLE ROW LEVEL SECURITY;

-- Profiles: Farmers read/insert/update own private profile only; Admins read/manage all
DROP POLICY IF EXISTS "Users read own profile" ON public.profiles;
CREATE POLICY "Users read own profile" ON public.profiles
  FOR SELECT USING (auth.uid() = id OR public.is_admin());

DROP POLICY IF EXISTS "Users insert own profile" ON public.profiles;
CREATE POLICY "Users insert own profile" ON public.profiles
  FOR INSERT WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Users update own profile" ON public.profiles;
CREATE POLICY "Users update own profile" ON public.profiles
  FOR UPDATE USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Admins manage profiles" ON public.profiles;
CREATE POLICY "Admins manage profiles" ON public.profiles
  FOR ALL USING (public.is_admin());

-- User Roles: Users read own role; Only Admins/Super Admins can write roles
CREATE POLICY "Users read own role" ON public.user_roles FOR SELECT USING (auth.uid() = user_id OR public.is_admin());
CREATE POLICY "Admins manage roles" ON public.user_roles FOR ALL USING (public.is_admin());

-- Dataset Categories: Public read; Admin write
CREATE POLICY "Public read dataset categories" ON public.dataset_categories FOR SELECT USING (TRUE);
CREATE POLICY "Admins manage dataset categories" ON public.dataset_categories FOR ALL USING (public.is_admin());

-- Datasets: Authenticated/public read of ready datasets for module grounding; Admin full control
CREATE POLICY "Public read ready datasets" ON public.datasets FOR SELECT USING (processing_status != 'replaced' OR public.is_admin());
CREATE POLICY "Admins manage datasets" ON public.datasets FOR ALL USING (public.is_admin());

-- Processing Jobs: Admins only
CREATE POLICY "Admins manage processing jobs" ON public.dataset_processing_jobs FOR ALL USING (public.is_admin());

-- Farmer Schemes: Public read active schemes; Admins full control
CREATE POLICY "Public read active schemes" ON public.farmer_schemes FOR SELECT USING (is_active = TRUE OR public.is_admin());
CREATE POLICY "Admins manage schemes" ON public.farmer_schemes FOR ALL USING (public.is_admin());

-- Crop & Disease Information: Public read; Admins write
CREATE POLICY "Public read crop info" ON public.crop_information FOR SELECT USING (TRUE);
CREATE POLICY "Admins manage crop info" ON public.crop_information FOR ALL USING (public.is_admin());

CREATE POLICY "Public read disease info" ON public.disease_information FOR SELECT USING (TRUE);
CREATE POLICY "Admins manage disease info" ON public.disease_information FOR ALL USING (public.is_admin());

-- Marketplace Listings: Public read active; Authenticated farmers create/manage own; Admins manage all
CREATE POLICY "Public read marketplace" ON public.marketplace_listings FOR SELECT USING (status = 'active' OR auth.uid() = seller_id OR public.is_admin());
CREATE POLICY "Authenticated users insert listing" ON public.marketplace_listings FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY "Owners or admins update listing" ON public.marketplace_listings FOR UPDATE USING (auth.uid() = seller_id OR public.is_admin());
CREATE POLICY "Owners or admins delete listing" ON public.marketplace_listings FOR DELETE USING (auth.uid() = seller_id OR public.is_admin());

-- Admin Activity Logs: Admins only
CREATE POLICY "Admins read activity logs" ON public.admin_activity_logs FOR SELECT USING (public.is_admin());
CREATE POLICY "Admins insert activity logs" ON public.admin_activity_logs FOR INSERT WITH CHECK (public.is_admin());

-- =============================================================================
-- SUPABASE STORAGE BUCKETS & POLICIES
-- =============================================================================
INSERT INTO storage.buckets (id, name, public)
VALUES ('datasets', 'datasets', FALSE), ('schemes', 'schemes', TRUE)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Admins upload and manage dataset files"
ON storage.objects FOR ALL
USING (bucket_id = 'datasets' AND public.is_admin())
WITH CHECK (bucket_id = 'datasets' AND public.is_admin());

CREATE POLICY "Public read scheme documents"
ON storage.objects FOR SELECT
USING (bucket_id = 'schemes');

CREATE POLICY "Admins manage scheme documents"
ON storage.objects FOR ALL
USING (bucket_id = 'schemes' AND public.is_admin())
WITH CHECK (bucket_id = 'schemes' AND public.is_admin());

-- =============================================================================
-- EXTENDED PLATFORM TABLES (SESSIONS, MODULES, TELEMETRY, DIAGNOSTICS)
-- =============================================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS taluk TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS village TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS pin_code TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS preferred_language TEXT DEFAULT 'English',
  ADD COLUMN IF NOT EXISTS soil_type TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS irrigation_availability TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS land_ownership_type TEXT DEFAULT 'Owner',
  ADD COLUMN IF NOT EXISTS ration_card_category TEXT DEFAULT 'Prefer not to say',
  ADD COLUMN IF NOT EXISTS account_status TEXT NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'disabled')),
  ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_logout_at TIMESTAMPTZ;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_profile_updated_at();

CREATE TABLE IF NOT EXISTS public.mandi_prices (
  id TEXT PRIMARY KEY,
  commodity TEXT NOT NULL,
  variety TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL,
  district TEXT NOT NULL,
  market TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT 'Quintal',
  min_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
  modal_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
  max_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
  trend TEXT NOT NULL DEFAULT 'Stable',
  updated_by_email TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.crop_diagnoses (
  id TEXT PRIMARY KEY,
  farmer_uid UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  farmer_name TEXT NOT NULL,
  farmer_location TEXT DEFAULT '',
  crop_name TEXT DEFAULT '',
  symptoms TEXT DEFAULT '',
  identified_crop TEXT NOT NULL,
  diagnosis_title TEXT NOT NULL,
  pathogen_category TEXT NOT NULL,
  severity_level TEXT NOT NULL,
  confidence_score NUMERIC(5, 2) NOT NULL DEFAULT 0,
  review_status TEXT NOT NULL DEFAULT 'pending_review' CHECK (review_status IN ('pending_review', 'approved', 'overridden')),
  agronomist_override_title TEXT DEFAULT '',
  agronomist_notes TEXT DEFAULT '',
  reviewed_by_email TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.field_telemetry (
  id TEXT PRIMARY KEY,
  zone_name TEXT NOT NULL,
  crop_name TEXT NOT NULL,
  location_label TEXT NOT NULL,
  soil_moisture_pct NUMERIC(5, 2) NOT NULL DEFAULT 0,
  nitrogen_mg_kg NUMERIC(8, 2) NOT NULL DEFAULT 0,
  phosphorus_mg_kg NUMERIC(8, 2) NOT NULL DEFAULT 0,
  potassium_mg_kg NUMERIC(8, 2) NOT NULL DEFAULT 0,
  soil_ph NUMERIC(4, 2) NOT NULL DEFAULT 7.0,
  temperature_c NUMERIC(5, 2) NOT NULL DEFAULT 28.0,
  valve_open BOOLEAN NOT NULL DEFAULT FALSE,
  pump_active BOOLEAN NOT NULL DEFAULT FALSE,
  automation_mode TEXT NOT NULL DEFAULT 'auto' CHECK (automation_mode IN ('auto', 'manual')),
  updated_by_email TEXT DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.user_sessions (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  user_email TEXT NOT NULL,
  user_name TEXT NOT NULL,
  user_role TEXT NOT NULL CHECK (user_role IN ('farmer', 'admin', 'super_admin')),
  state TEXT DEFAULT '',
  district TEXT DEFAULT '',
  portal TEXT NOT NULL CHECK (portal IN ('farmer', 'admin')),
  session_reference TEXT NOT NULL,
  device_summary TEXT DEFAULT '',
  login_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  logout_at TIMESTAMPTZ,
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  session_duration_seconds INTEGER,
  session_status TEXT NOT NULL DEFAULT 'active' CHECK (session_status IN ('active', 'confirmed_logout', 'expired', 'revoked', 'unconfirmed')),
  logout_reason TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.auth_activity_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  user_email TEXT NOT NULL,
  user_name TEXT NOT NULL,
  user_role TEXT NOT NULL CHECK (user_role IN ('farmer', 'admin', 'super_admin')),
  state TEXT DEFAULT '',
  district TEXT DEFAULT '',
  event_type TEXT NOT NULL,
  event_timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  event_source TEXT NOT NULL CHECK (event_source IN ('firebase_auth', 'session_guard', 'admin_action')),
  success BOOLEAN NOT NULL DEFAULT TRUE,
  safe_metadata TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.scheme_saved (
  id TEXT PRIMARY KEY,
  owner_uid UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  scheme_id TEXT NOT NULL,
  scheme_title TEXT NOT NULL,
  ministry_or_state TEXT DEFAULT '',
  official_url TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.scheme_applications (
  id TEXT PRIMARY KEY,
  owner_uid UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  scheme_id TEXT NOT NULL,
  scheme_title TEXT NOT NULL,
  official_url TEXT DEFAULT '',
  reference_number TEXT DEFAULT '',
  submission_date TEXT DEFAULT '',
  reminder_date TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'preparing', 'submitted_externally', 'approved', 'rejected')),
  checklist_completed TEXT[] NOT NULL DEFAULT '{}',
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.community_posts (
  id TEXT PRIMARY KEY,
  author_uid UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  author_name TEXT NOT NULL,
  state TEXT DEFAULT '',
  district TEXT DEFAULT '',
  show_location BOOLEAN NOT NULL DEFAULT TRUE,
  crop_tag TEXT DEFAULT '',
  crop_name TEXT DEFAULT '',
  growth_stage TEXT DEFAULT '',
  image_category TEXT DEFAULT 'Healthy Crop',
  image_urls TEXT[] NOT NULL DEFAULT '{}',
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  liked_by_uids TEXT[] NOT NULL DEFAULT '{}',
  report_count INTEGER NOT NULL DEFAULT 0,
  moderation_status TEXT NOT NULL DEFAULT 'active' CHECK (moderation_status IN ('active', 'flagged', 'removed')),
  replies JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.community_reports (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL,
  post_title TEXT DEFAULT '',
  post_author_uid TEXT DEFAULT '',
  reporter_uid UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reporter_name TEXT NOT NULL,
  reason TEXT NOT NULL,
  details TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed', 'dismissed', 'action_taken')),
  reviewed_by_email TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.machinery_listings (
  id TEXT PRIMARY KEY,
  owner_uid UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  owner_name TEXT NOT NULL,
  equipment_name TEXT NOT NULL,
  category TEXT NOT NULL,
  state TEXT NOT NULL,
  district TEXT NOT NULL,
  rate_per_hour_inr NUMERIC(10, 2) NOT NULL DEFAULT 0,
  rate_per_day_inr NUMERIC(10, 2) NOT NULL DEFAULT 0,
  contact_phone TEXT DEFAULT '',
  availability_status TEXT NOT NULL DEFAULT 'available' CHECK (availability_status IN ('available', 'booked', 'maintenance')),
  description TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.machinery_bookings (
  id TEXT PRIMARY KEY,
  farmer_uid UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  farmer_name TEXT NOT NULL,
  listing_id TEXT NOT NULL,
  equipment_name TEXT NOT NULL,
  booking_date TEXT NOT NULL,
  duration_days INTEGER NOT NULL DEFAULT 1,
  total_estimated_inr NUMERIC(12, 2) NOT NULL DEFAULT 0,
  district TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'confirmed', 'completed', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.livestock_records (
  id TEXT PRIMARY KEY,
  owner_uid UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  tag_number TEXT NOT NULL,
  animal_name TEXT NOT NULL,
  species TEXT NOT NULL,
  breed TEXT DEFAULT '',
  age_months INTEGER NOT NULL DEFAULT 0,
  daily_milk_litres NUMERIC(8, 2) NOT NULL DEFAULT 0,
  feed_per_day_kg NUMERIC(8, 2) NOT NULL DEFAULT 0,
  health_status TEXT NOT NULL DEFAULT 'Healthy',
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.livestock_health_records (
  id TEXT PRIMARY KEY,
  owner_uid UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  livestock_id TEXT NOT NULL,
  animal_label TEXT NOT NULL,
  record_type TEXT NOT NULL,
  date TEXT NOT NULL,
  next_due_date TEXT DEFAULT '',
  milk_litres_logged NUMERIC(8, 2) NOT NULL DEFAULT 0,
  expense_inr NUMERIC(10, 2) NOT NULL DEFAULT 0,
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.insurance_records (
  id TEXT PRIMARY KEY,
  owner_uid UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  scheme_name TEXT NOT NULL,
  crop_name TEXT NOT NULL,
  season TEXT NOT NULL,
  state TEXT DEFAULT '',
  district TEXT DEFAULT '',
  area_acres NUMERIC(10, 2) NOT NULL DEFAULT 1,
  sum_insured_inr NUMERIC(12, 2) NOT NULL DEFAULT 0,
  estimated_farmer_premium_inr NUMERIC(12, 2) NOT NULL DEFAULT 0,
  policy_number TEXT DEFAULT '',
  claim_status TEXT NOT NULL DEFAULT 'preparing_docs',
  checklist_completed TEXT[] NOT NULL DEFAULT '{}',
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.post_harvest_records (
  id TEXT PRIMARY KEY,
  owner_uid UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  crop_name TEXT NOT NULL,
  quantity_quintals NUMERIC(10, 2) NOT NULL DEFAULT 0,
  moisture_pct NUMERIC(5, 2) NOT NULL DEFAULT 0,
  storage_method TEXT NOT NULL,
  grade_quality TEXT NOT NULL,
  packaging_type TEXT DEFAULT '',
  spoilage_risk_pct NUMERIC(5, 2) NOT NULL DEFAULT 0,
  storage_location TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.mandi_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crop_diagnoses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.field_telemetry ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scheme_saved ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scheme_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.community_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.community_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.machinery_listings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.machinery_bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.livestock_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.livestock_health_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.insurance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.post_harvest_records ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public read mandi prices" ON public.mandi_prices FOR SELECT USING (TRUE);
CREATE POLICY "Admins manage mandi prices" ON public.mandi_prices FOR ALL USING (public.is_admin());

CREATE POLICY "Owners or admins read crop diagnoses" ON public.crop_diagnoses FOR SELECT USING (auth.uid() = farmer_uid OR public.is_admin());
CREATE POLICY "Authenticated farmers create diagnoses" ON public.crop_diagnoses FOR INSERT WITH CHECK (auth.uid() = farmer_uid);
CREATE POLICY "Admins update crop diagnoses" ON public.crop_diagnoses FOR UPDATE USING (public.is_admin());

CREATE POLICY "Admins manage field telemetry" ON public.field_telemetry FOR ALL USING (public.is_admin());

CREATE POLICY "Users read own or admin read sessions" ON public.user_sessions FOR SELECT USING (auth.uid() = user_id OR public.is_admin());
CREATE POLICY "Users manage own sessions" ON public.user_sessions FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users or admins update sessions" ON public.user_sessions FOR UPDATE USING (auth.uid() = user_id OR public.is_admin());

CREATE POLICY "Users read own or admin read auth logs" ON public.auth_activity_logs FOR SELECT USING (auth.uid()::text = user_id OR public.is_admin());
CREATE POLICY "Authenticated insert auth logs" ON public.auth_activity_logs FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);

CREATE POLICY "Owners manage saved schemes" ON public.scheme_saved FOR ALL USING (auth.uid() = owner_uid);
CREATE POLICY "Owners manage scheme applications" ON public.scheme_applications FOR ALL USING (auth.uid() = owner_uid);

CREATE POLICY "Public read active community posts" ON public.community_posts FOR SELECT USING (moderation_status != 'removed' OR public.is_admin());
CREATE POLICY "Verified users create community posts" ON public.community_posts FOR INSERT WITH CHECK (auth.uid() = author_uid);
CREATE POLICY "Owners or admins update community posts" ON public.community_posts FOR UPDATE USING (auth.uid() = author_uid OR public.is_admin());
CREATE POLICY "Owners or admins delete community posts" ON public.community_posts FOR DELETE USING (auth.uid() = author_uid OR public.is_admin());

CREATE POLICY "Reporters or admins read reports" ON public.community_reports FOR SELECT USING (auth.uid() = reporter_uid OR public.is_admin());
CREATE POLICY "Authenticated create reports" ON public.community_reports FOR INSERT WITH CHECK (auth.uid() = reporter_uid);
CREATE POLICY "Admins manage reports" ON public.community_reports FOR UPDATE USING (public.is_admin());

CREATE POLICY "Public read machinery listings" ON public.machinery_listings FOR SELECT USING (TRUE);
CREATE POLICY "Owners manage machinery listings" ON public.machinery_listings FOR ALL USING (auth.uid() = owner_uid OR public.is_admin());

CREATE POLICY "Farmers manage own machinery bookings" ON public.machinery_bookings FOR ALL USING (auth.uid() = farmer_uid OR public.is_admin());
CREATE POLICY "Owners manage livestock records" ON public.livestock_records FOR ALL USING (auth.uid() = owner_uid);
CREATE POLICY "Owners manage livestock health" ON public.livestock_health_records FOR ALL USING (auth.uid() = owner_uid);
CREATE POLICY "Owners manage insurance records" ON public.insurance_records FOR ALL USING (auth.uid() = owner_uid);
CREATE POLICY "Owners manage post harvest records" ON public.post_harvest_records FOR ALL USING (auth.uid() = owner_uid);

-- =============================================================================
-- AI CROP DOCTOR, 1000+ SCHEME CATALOGUE & MARUTHAM AI ASSISTANT EXTENSIONS
-- =============================================================================

ALTER TABLE public.farmer_schemes
  ADD COLUMN IF NOT EXISTS alternative_name TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS short_desc TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS detailed_desc TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS department TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS level TEXT DEFAULT 'Central' CHECK (level IN ('Central', 'State', 'District')),
  ADD COLUMN IF NOT EXISTS state_applicability TEXT DEFAULT 'All India',
  ADD COLUMN IF NOT EXISTS district_applicability TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS target_beneficiaries TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS eligible_farmer_types TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS landholding_conditions TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS tenant_conditions TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS crop_conditions TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS income_requirements TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS bpl_apl_requirements TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS social_category_conditions TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS women_eligibility TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS subsidy_type TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS subsidy_percentage TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS benefit_amount TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS max_benefit_limit TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS application_procedure TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS official_info_url TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS official_source_name TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS helpline TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS verification_status TEXT DEFAULT 'verified' CHECK (verification_status IN ('verified', 'district_unverified')),
  ADD COLUMN IF NOT EXISTS workflow_status TEXT DEFAULT 'verified' CHECK (workflow_status IN ('imported', 'needs_verification', 'verified', 'published', 'update_required', 'closed')),
  ADD COLUMN IF NOT EXISTS scheme_status TEXT DEFAULT 'active' CHECK (scheme_status IN ('active', 'closed', 'upcoming', 'suspended', 'unverified')),
  ADD COLUMN IF NOT EXISTS last_verified_date TEXT DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_farmer_schemes_level ON public.farmer_schemes(level);
CREATE INDEX IF NOT EXISTS idx_farmer_schemes_workflow ON public.farmer_schemes(workflow_status);

ALTER TABLE public.disease_information
  ADD COLUMN IF NOT EXISTS dataset_source TEXT DEFAULT 'ICAR / KVK Verified' CHECK (dataset_source IN ('PlantVillage', 'IP102', 'ICAR / KVK Verified')),
  ADD COLUMN IF NOT EXISTS dataset_license_note TEXT DEFAULT '';

ALTER TABLE public.crop_diagnoses
  ALTER COLUMN confidence_score DROP NOT NULL,
  ALTER COLUMN confidence_score DROP DEFAULT;

ALTER TABLE public.crop_diagnoses
  ADD COLUMN IF NOT EXISTS state TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS district TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS growth_stage TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS image_urls TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS uncertainty_explanation TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS image_quality_adequate BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS retake_photo_guidance TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS alternative_explanations JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS model_version TEXT NOT NULL DEFAULT 'gemini-4-hydrogen',
  ADD COLUMN IF NOT EXISTS is_public_shared BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS follow_up_status TEXT NOT NULL DEFAULT 'monitoring' CHECK (follow_up_status IN ('monitoring', 'treated', 'resolved', 'escalated_to_expert'));

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'crop_diagnoses' AND policyname = 'Farmers update own diagnosis follow up'
  ) THEN
    CREATE POLICY "Farmers update own diagnosis follow up"
      ON public.crop_diagnoses
      FOR UPDATE
      USING (auth.uid() = farmer_uid)
      WITH CHECK (auth.uid() = farmer_uid);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.scheme_import_logs (
  id TEXT PRIMARY KEY,
  file_name TEXT NOT NULL,
  total_rows INTEGER NOT NULL DEFAULT 0,
  imported_count INTEGER NOT NULL DEFAULT 0,
  duplicate_count INTEGER NOT NULL DEFAULT 0,
  rejected_count INTEGER NOT NULL DEFAULT 0,
  imported_by_email TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.ai_conversations (
  id TEXT PRIMARY KEY,
  owner_uid UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'English',
  last_message_preview TEXT NOT NULL DEFAULT '',
  message_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_conversations_owner ON public.ai_conversations(owner_uid, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.ai_messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES public.ai_conversations(id) ON DELETE CASCADE,
  owner_uid UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'English',
  model_version TEXT NOT NULL DEFAULT 'gemini-4-hydrogen',
  tools_used TEXT[] NOT NULL DEFAULT '{}',
  citations TEXT[] NOT NULL DEFAULT '{}',
  suggested_links JSONB NOT NULL DEFAULT '[]'::jsonb,
  feedback TEXT CHECK (feedback IS NULL OR feedback IN ('helpful', 'needs_improvement')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_messages_conv ON public.ai_messages(owner_uid, conversation_id, created_at ASC);

CREATE TABLE IF NOT EXISTS public.ai_feedback (
  id TEXT PRIMARY KEY,
  owner_uid UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  conversation_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  rating TEXT NOT NULL CHECK (rating IN ('helpful', 'needs_improvement')),
  module TEXT NOT NULL CHECK (module IN ('ai_assistant', 'crop_doctor')),
  language TEXT NOT NULL DEFAULT 'English',
  tools_used TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.scheme_import_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_feedback ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins read and insert scheme import logs" ON public.scheme_import_logs FOR SELECT USING (public.is_admin());
CREATE POLICY "Admins create scheme import logs" ON public.scheme_import_logs FOR INSERT WITH CHECK (public.is_admin());

CREATE POLICY "Owners manage own ai conversations" ON public.ai_conversations FOR ALL USING (auth.uid() = owner_uid) WITH CHECK (auth.uid() = owner_uid);
CREATE POLICY "Owners manage own ai messages" ON public.ai_messages FOR ALL USING (auth.uid() = owner_uid) WITH CHECK (auth.uid() = owner_uid);

CREATE POLICY "Owners create own ai feedback" ON public.ai_feedback FOR INSERT WITH CHECK (auth.uid() = owner_uid);
CREATE POLICY "Owners or admins read ai feedback" ON public.ai_feedback FOR SELECT USING (auth.uid() = owner_uid OR public.is_admin());


