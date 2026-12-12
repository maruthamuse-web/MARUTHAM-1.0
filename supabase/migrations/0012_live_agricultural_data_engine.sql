-- =============================================================================
-- Migration 0012: MARUTHAM Complete Live Agricultural Data Engine Tables
-- =============================================================================
-- Establishes all 19 relational tables with source provenance, timestamps,
-- reporting dates, data quality status, indexing, foreign keys, and RLS policies.
-- =============================================================================

-- 1. data_sources
CREATE TABLE IF NOT EXISTS public.data_sources (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  provider_type TEXT NOT NULL, -- 'IMD', 'OpenMeteo', 'AGMARKNET', 'SoilHealthCard', 'ICAR', 'MyScheme', 'Custom'
  base_url TEXT NOT NULL DEFAULT '',
  auth_type TEXT NOT NULL DEFAULT 'ApiKey',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  rate_limit_per_min INTEGER NOT NULL DEFAULT 30,
  last_synced_at TIMESTAMPTZ,
  sync_status TEXT NOT NULL DEFAULT 'idle',
  error_message TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. data_sync_logs
CREATE TABLE IF NOT EXISTS public.data_sync_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id TEXT NOT NULL REFERENCES public.data_sources(id) ON DELETE CASCADE,
  source_name TEXT NOT NULL,
  sync_type TEXT NOT NULL, -- 'scheduled_poll', 'manual_refresh', 'webhook'
  records_fetched INTEGER NOT NULL DEFAULT 0,
  records_inserted INTEGER NOT NULL DEFAULT 0,
  records_updated INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('success', 'partial', 'failed')),
  error_details TEXT,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. weather_observations
CREATE TABLE IF NOT EXISTS public.weather_observations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  state TEXT NOT NULL,
  district TEXT NOT NULL,
  station_code TEXT NOT NULL DEFAULT '',
  temperature_c NUMERIC(5, 2),
  max_temp_c NUMERIC(5, 2),
  min_temp_c NUMERIC(5, 2),
  humidity_pct NUMERIC(5, 2),
  wind_speed_kmh NUMERIC(5, 2),
  rainfall_mm NUMERIC(8, 2) NOT NULL DEFAULT 0,
  pressure_hpa NUMERIC(7, 2),
  source_name TEXT NOT NULL DEFAULT 'IMD / Open-Meteo',
  source_record_id TEXT,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reporting_date DATE NOT NULL DEFAULT CURRENT_DATE,
  data_quality_status TEXT NOT NULL DEFAULT 'verified_live'
);

-- 4. weather_forecasts
CREATE TABLE IF NOT EXISTS public.weather_forecasts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  state TEXT NOT NULL,
  district TEXT NOT NULL,
  forecast_date DATE NOT NULL,
  max_temp_c NUMERIC(5, 2),
  min_temp_c NUMERIC(5, 2),
  expected_rainfall_mm NUMERIC(8, 2) NOT NULL DEFAULT 0,
  wind_gust_kmh NUMERIC(5, 2),
  weather_summary TEXT NOT NULL DEFAULT '',
  source_name TEXT NOT NULL DEFAULT 'IMD Agromet / Open-Meteo',
  source_record_id TEXT,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  data_quality_status TEXT NOT NULL DEFAULT 'forecast'
);

-- 5. rainfall_records
CREATE TABLE IF NOT EXISTS public.rainfall_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  state TEXT NOT NULL,
  district TEXT NOT NULL,
  subdivision TEXT NOT NULL DEFAULT '',
  actual_rainfall_mm NUMERIC(8, 2) NOT NULL DEFAULT 0,
  normal_rainfall_mm NUMERIC(8, 2) NOT NULL DEFAULT 0,
  departure_pct NUMERIC(6, 2) NOT NULL DEFAULT 0,
  source_name TEXT NOT NULL DEFAULT 'IMD Hydromet',
  source_record_id TEXT,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reporting_date DATE NOT NULL DEFAULT CURRENT_DATE,
  data_quality_status TEXT NOT NULL DEFAULT 'official_observation'
);

-- 6. weather_alerts
CREATE TABLE IF NOT EXISTS public.weather_alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  state TEXT NOT NULL,
  district TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('Green', 'Yellow', 'Orange', 'Red')),
  alert_title TEXT NOT NULL,
  alert_description TEXT NOT NULL,
  recommended_action TEXT NOT NULL DEFAULT '',
  valid_from TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  valid_to TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '24 hours',
  source_name TEXT NOT NULL DEFAULT 'IMD Weather Warning Services',
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  data_quality_status TEXT NOT NULL DEFAULT 'official_warning'
);

-- 7. agricultural_markets
CREATE TABLE IF NOT EXISTS public.agricultural_markets (
  id TEXT PRIMARY KEY,
  state TEXT NOT NULL,
  district TEXT NOT NULL,
  market_name TEXT NOT NULL,
  market_type TEXT NOT NULL DEFAULT 'APMC Mandi',
  pincode TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. mandi_prices
CREATE TABLE IF NOT EXISTS public.mandi_prices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  commodity TEXT NOT NULL,
  variety TEXT NOT NULL DEFAULT 'FAQ',
  state TEXT NOT NULL,
  district TEXT NOT NULL,
  market_name TEXT NOT NULL,
  min_price_inr NUMERIC(10, 2) NOT NULL,
  max_price_inr NUMERIC(10, 2) NOT NULL,
  modal_price_inr NUMERIC(10, 2) NOT NULL,
  unit TEXT NOT NULL DEFAULT 'Quintal',
  source_name TEXT NOT NULL DEFAULT 'AGMARKNET / e-NAM',
  source_record_id TEXT,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reporting_date DATE NOT NULL DEFAULT CURRENT_DATE,
  data_quality_status TEXT NOT NULL DEFAULT 'live_benchmark'
);

-- 9. mandi_arrivals
CREATE TABLE IF NOT EXISTS public.mandi_arrivals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  commodity TEXT NOT NULL,
  state TEXT NOT NULL,
  district TEXT NOT NULL,
  market_name TEXT NOT NULL,
  arrival_quantity_tons NUMERIC(10, 2) NOT NULL DEFAULT 0,
  source_name TEXT NOT NULL DEFAULT 'AGMARKNET',
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reporting_date DATE NOT NULL DEFAULT CURRENT_DATE,
  data_quality_status TEXT NOT NULL DEFAULT 'reported'
);

-- 10. crop_master
CREATE TABLE IF NOT EXISTS public.crop_master (
  id TEXT PRIMARY KEY,
  crop_name TEXT NOT NULL UNIQUE,
  scientific_name TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'Field Crop',
  suitable_seasons TEXT[] NOT NULL DEFAULT ARRAY['Kharif']::TEXT[],
  duration_days INTEGER NOT NULL DEFAULT 115,
  soil_requirements TEXT NOT NULL DEFAULT '',
  water_requirements TEXT NOT NULL DEFAULT '',
  source_name TEXT NOT NULL DEFAULT 'ICAR Crop Database',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. crop_calendars
CREATE TABLE IF NOT EXISTS public.crop_calendars (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  state TEXT NOT NULL,
  district TEXT NOT NULL DEFAULT 'All Districts',
  crop_name TEXT NOT NULL,
  season TEXT NOT NULL,
  sowing_window TEXT NOT NULL,
  transplanting_window TEXT NOT NULL DEFAULT '',
  fertilizer_schedule TEXT NOT NULL,
  irrigation_schedule TEXT NOT NULL,
  pest_monitoring TEXT NOT NULL,
  harvesting_window TEXT NOT NULL,
  source_name TEXT NOT NULL DEFAULT 'ICAR / KVK / UPAg',
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  data_quality_status TEXT NOT NULL DEFAULT 'verified_regional'
);

-- 12. crop_production
CREATE TABLE IF NOT EXISTS public.crop_production (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  state TEXT NOT NULL,
  district TEXT NOT NULL,
  crop_name TEXT NOT NULL,
  year INTEGER NOT NULL,
  area_hectares NUMERIC(12, 2) NOT NULL DEFAULT 0,
  production_tons NUMERIC(12, 2) NOT NULL DEFAULT 0,
  yield_kg_ha NUMERIC(10, 2) NOT NULL DEFAULT 0,
  source_name TEXT NOT NULL DEFAULT 'Ministry of Agriculture / data.gov.in',
  reporting_date DATE NOT NULL DEFAULT CURRENT_DATE,
  data_quality_status TEXT NOT NULL DEFAULT 'official_statistic'
);

-- 13. soil_data
CREATE TABLE IF NOT EXISTS public.soil_data (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  state TEXT NOT NULL,
  district TEXT NOT NULL,
  soil_type TEXT NOT NULL,
  avg_ph NUMERIC(4, 2) NOT NULL DEFAULT 6.8,
  avg_nitrogen_kg_ha NUMERIC(8, 2) NOT NULL DEFAULT 240,
  avg_phosphorus_kg_ha NUMERIC(8, 2) NOT NULL DEFAULT 20,
  avg_potassium_kg_ha NUMERIC(8, 2) NOT NULL DEFAULT 190,
  avg_organic_carbon_pct NUMERIC(5, 2) NOT NULL DEFAULT 0.55,
  source_name TEXT NOT NULL DEFAULT 'Soil Health Card Portal / ICAR',
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  data_quality_status TEXT NOT NULL DEFAULT 'benchmark_regional'
);

-- 14. fertilizer_recommendations
CREATE TABLE IF NOT EXISTS public.fertilizer_recommendations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  crop_name TEXT NOT NULL,
  soil_type TEXT NOT NULL,
  target_yield_q_ha NUMERIC(6, 2) NOT NULL DEFAULT 40,
  nitrogen_recommendation_kg_acre NUMERIC(6, 2) NOT NULL,
  phosphorus_recommendation_kg_acre NUMERIC(6, 2) NOT NULL,
  potassium_recommendation_kg_acre NUMERIC(6, 2) NOT NULL,
  organic_amendment_notes TEXT NOT NULL DEFAULT '',
  source_name TEXT NOT NULL DEFAULT 'ICAR Fertilizer Guidance',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 15. crop_diseases
CREATE TABLE IF NOT EXISTS public.crop_diseases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  crop_name TEXT NOT NULL,
  disease_name TEXT NOT NULL,
  pathogen_category TEXT NOT NULL, -- Fungal, Bacterial, Viral, Insect, Pest
  symptoms TEXT NOT NULL,
  organic_treatment TEXT NOT NULL,
  chemical_treatment TEXT NOT NULL,
  prevention_checklist TEXT NOT NULL,
  source_name TEXT NOT NULL DEFAULT 'PlantVillage & ICAR Pathology',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 16. pest_library
CREATE TABLE IF NOT EXISTS public.pest_library (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pest_name TEXT NOT NULL,
  target_crops TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  damage_symptoms TEXT NOT NULL,
  biological_control TEXT NOT NULL,
  chemical_control TEXT NOT NULL,
  source_name TEXT NOT NULL DEFAULT 'IP102 & ICAR Entomology',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 17. weed_library
CREATE TABLE IF NOT EXISTS public.weed_library (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  weed_name TEXT NOT NULL,
  affected_crops TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  identification_traits TEXT NOT NULL,
  cultural_control TEXT NOT NULL,
  herbicide_recommendation TEXT NOT NULL,
  source_name TEXT NOT NULL DEFAULT 'ICAR Weed Science Research',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 18. government_schemes
CREATE TABLE IF NOT EXISTS public.government_schemes (
  id TEXT PRIMARY KEY,
  scheme_title TEXT NOT NULL,
  ministry_or_department TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'All India',
  eligibility_summary TEXT NOT NULL,
  benefits_summary TEXT NOT NULL,
  documents_required TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  application_url TEXT NOT NULL DEFAULT 'https://www.myscheme.gov.in/',
  source_name TEXT NOT NULL DEFAULT 'MyScheme.gov.in & PM-KISAN',
  last_verified_date DATE NOT NULL DEFAULT CURRENT_DATE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 19. crop_advisories
CREATE TABLE IF NOT EXISTS public.crop_advisories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  state TEXT NOT NULL,
  district TEXT NOT NULL,
  crop_name TEXT NOT NULL,
  advisory_title TEXT NOT NULL,
  advisory_body TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'Normal',
  source_name TEXT NOT NULL DEFAULT 'IMD Agromet & State KVK',
  reporting_date DATE NOT NULL DEFAULT CURRENT_DATE,
  data_quality_status TEXT NOT NULL DEFAULT 'official_advisory'
);

-- Indexes for performance
CREATE INDEX IF NOT EXISTS idx_weather_obs_dist ON public.weather_observations(state, district, reporting_date DESC);
CREATE INDEX IF NOT EXISTS idx_mandi_prices_comm ON public.mandi_prices(commodity, state, district);
CREATE INDEX IF NOT EXISTS idx_schemes_state ON public.government_schemes(state, is_active);
CREATE INDEX IF NOT EXISTS idx_crop_diseases_crop ON public.crop_diseases(crop_name);

-- Enable RLS
ALTER TABLE public.data_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.data_sync_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.weather_observations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.weather_forecasts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rainfall_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.weather_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agricultural_markets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mandi_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mandi_arrivals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crop_master ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crop_calendars ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crop_production ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.soil_data ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fertilizer_recommendations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crop_diseases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pest_library ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.weed_library ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.government_schemes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crop_advisories ENABLE ROW LEVEL SECURITY;

-- Public Read Policies for Reference & Public Data; Admin Writes
DROP POLICY IF EXISTS "public_read_weather_obs" ON public.weather_observations;
CREATE POLICY "public_read_weather_obs" ON public.weather_observations FOR SELECT USING (TRUE);
DROP POLICY IF EXISTS "public_read_mandi_prices" ON public.mandi_prices;
CREATE POLICY "public_read_mandi_prices" ON public.mandi_prices FOR SELECT USING (TRUE);
DROP POLICY IF EXISTS "public_read_schemes" ON public.government_schemes;
CREATE POLICY "public_read_schemes" ON public.government_schemes FOR SELECT USING (TRUE);
DROP POLICY IF EXISTS "public_read_crop_diseases" ON public.crop_diseases;
CREATE POLICY "public_read_crop_diseases" ON public.crop_diseases FOR SELECT USING (TRUE);
DROP POLICY IF EXISTS "public_read_pest_library" ON public.pest_library;
CREATE POLICY "public_read_pest_library" ON public.pest_library FOR SELECT USING (TRUE);
DROP POLICY IF EXISTS "public_read_crop_calendars" ON public.crop_calendars;
CREATE POLICY "public_read_crop_calendars" ON public.crop_calendars FOR SELECT USING (TRUE);
