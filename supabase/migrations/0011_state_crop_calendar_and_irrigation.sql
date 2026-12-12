-- =============================================================================
-- Migration 0011: Relational State-Wise Crop Calendar & Field Irrigation Logs
-- =============================================================================
-- Establishes normalized relational tables for state- & district-specific
-- crop calendars across Kharif, Rabi, Zaid, and Perennial seasons, plus
-- farmer field rainfall & irrigation observation logs.
-- =============================================================================

-- 1. States Reference Table
CREATE TABLE IF NOT EXISTS public.states (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  region TEXT NOT NULL DEFAULT 'India',
  seasons_summary TEXT NOT NULL DEFAULT '',
  agro_climatic_summary TEXT NOT NULL DEFAULT '',
  official_source TEXT NOT NULL DEFAULT 'State Agriculture Department / ICAR',
  verified_date DATE NOT NULL DEFAULT CURRENT_DATE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Districts Reference Table (linked to states.id)
CREATE TABLE IF NOT EXISTS public.districts (
  id TEXT PRIMARY KEY,
  state_id TEXT NOT NULL REFERENCES public.states(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  agro_climatic_zone TEXT NOT NULL DEFAULT '',
  typical_annual_rainfall_mm NUMERIC(8, 2) NOT NULL DEFAULT 800,
  dominant_soils TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  latitude NUMERIC(9, 6),
  longitude NUMERIC(9, 6),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (state_id, name)
);

CREATE INDEX IF NOT EXISTS idx_districts_state ON public.districts(state_id);

-- 3. Crops Catalog Table
CREATE TABLE IF NOT EXISTS public.crops (
  id TEXT PRIMARY KEY,
  crop_name TEXT NOT NULL UNIQUE,
  scientific_name TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'Field Crop',
  local_names JSONB NOT NULL DEFAULT '{}'::JSONB,
  suitable_seasons TEXT[] NOT NULL DEFAULT ARRAY['Kharif']::TEXT[],
  duration_days INTEGER NOT NULL DEFAULT 115,
  soil_requirements TEXT NOT NULL DEFAULT '',
  water_requirements TEXT NOT NULL DEFAULT '',
  official_source TEXT NOT NULL DEFAULT 'ICAR / State Agricultural Universities',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. State & District Crop Calendar Entries (All 10 Cultivation Guidance Details)
CREATE TABLE IF NOT EXISTS public.crop_calendar_entries (
  id TEXT PRIMARY KEY,
  state_id TEXT NOT NULL REFERENCES public.states(id) ON DELETE CASCADE,
  district_id TEXT REFERENCES public.districts(id) ON DELETE SET NULL,
  crop_id TEXT NOT NULL REFERENCES public.crops(id) ON DELETE CASCADE,
  season TEXT NOT NULL CHECK (season IN ('Kharif', 'Rabi', 'Zaid', 'Annual', 'Perennial')),
  best_sowing_period TEXT NOT NULL,
  land_preparation TEXT NOT NULL,
  seed_selection TEXT NOT NULL,
  sowing_transplanting TEXT NOT NULL,
  fertilizer_stages TEXT NOT NULL,
  irrigation_schedule TEXT NOT NULL,
  weed_management TEXT NOT NULL,
  pest_disease_monitoring TEXT NOT NULL,
  harvesting_period TEXT NOT NULL,
  post_harvest_guidance TEXT NOT NULL,
  monthly_schedule JSONB NOT NULL DEFAULT '[]'::JSONB,
  growth_stage_reminders JSONB NOT NULL DEFAULT '[]'::JSONB,
  weather_adjustments TEXT NOT NULL DEFAULT '',
  official_source TEXT NOT NULL DEFAULT 'ICAR / State Agriculture University',
  verified_date DATE NOT NULL DEFAULT CURRENT_DATE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cce_state_season ON public.crop_calendar_entries(state_id, season);
CREATE INDEX IF NOT EXISTS idx_cce_district ON public.crop_calendar_entries(district_id);
CREATE INDEX IF NOT EXISTS idx_cce_crop ON public.crop_calendar_entries(crop_id);

-- 5. Farmer Manual Rainfall & Irrigation Observations
CREATE TABLE IF NOT EXISTS public.irrigation_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_uid UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  state TEXT NOT NULL DEFAULT '',
  district TEXT NOT NULL DEFAULT '',
  crop_name TEXT NOT NULL,
  growth_stage TEXT NOT NULL DEFAULT 'Vegetative',
  soil_type TEXT NOT NULL DEFAULT 'Loamy',
  observed_rainfall_mm NUMERIC(8, 2) NOT NULL DEFAULT 0 CHECK (observed_rainfall_mm >= 0),
  forecast_rainfall_24h_mm NUMERIC(8, 2) NOT NULL DEFAULT 0 CHECK (forecast_rainfall_24h_mm >= 0),
  soil_moisture_pct NUMERIC(5, 2) NOT NULL DEFAULT 40 CHECK (soil_moisture_pct >= 0 AND soil_moisture_pct <= 100),
  waterlogging_observed BOOLEAN NOT NULL DEFAULT FALSE,
  scheduled_date_reached BOOLEAN NOT NULL DEFAULT FALSE,
  irrigation_applied_litres NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (irrigation_applied_litres >= 0),
  recommendation_status TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  observed_at DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_irrigation_logs_owner ON public.irrigation_logs(owner_uid, observed_at DESC);

-- Enable RLS
ALTER TABLE public.states ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.districts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crops ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crop_calendar_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.irrigation_logs ENABLE ROW LEVEL SECURITY;

-- Public Read Policies for Reference Calendar Tables; Admin AAL2 Writes
DROP POLICY IF EXISTS "states_public_read" ON public.states;
CREATE POLICY "states_public_read" ON public.states FOR SELECT USING (TRUE);
DROP POLICY IF EXISTS "states_admin_manage" ON public.states;
CREATE POLICY "states_admin_manage" ON public.states
  FOR ALL USING (public.is_admin_aal2()) WITH CHECK (public.is_admin_aal2());

DROP POLICY IF EXISTS "districts_public_read" ON public.districts;
CREATE POLICY "districts_public_read" ON public.districts FOR SELECT USING (TRUE);
DROP POLICY IF EXISTS "districts_admin_manage" ON public.districts;
CREATE POLICY "districts_admin_manage" ON public.districts
  FOR ALL USING (public.is_admin_aal2()) WITH CHECK (public.is_admin_aal2());

DROP POLICY IF EXISTS "crops_public_read" ON public.crops;
CREATE POLICY "crops_public_read" ON public.crops FOR SELECT USING (TRUE);
DROP POLICY IF EXISTS "crops_admin_manage" ON public.crops;
CREATE POLICY "crops_admin_manage" ON public.crops
  FOR ALL USING (public.is_admin_aal2()) WITH CHECK (public.is_admin_aal2());

DROP POLICY IF EXISTS "cce_public_read" ON public.crop_calendar_entries;
CREATE POLICY "cce_public_read" ON public.crop_calendar_entries FOR SELECT USING (TRUE);
DROP POLICY IF EXISTS "cce_admin_manage" ON public.crop_calendar_entries;
CREATE POLICY "cce_admin_manage" ON public.crop_calendar_entries
  FOR ALL USING (public.is_admin_aal2()) WITH CHECK (public.is_admin_aal2());

-- Owner-Scoped RLS for Farmer Irrigation & Rainfall Logs
DROP POLICY IF EXISTS "irrigation_logs_owner_or_admin" ON public.irrigation_logs;
CREATE POLICY "irrigation_logs_owner_or_admin" ON public.irrigation_logs
  FOR ALL USING (auth.uid() = owner_uid OR public.is_admin_aal2())
  WITH CHECK (auth.uid() = owner_uid OR public.is_admin_aal2());
