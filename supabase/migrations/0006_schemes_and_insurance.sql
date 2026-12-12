-- =============================================================================
-- Migration 0006: Schemes Catalog, Insurance Policies & Weather Alerts
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.schemes_catalog (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  ministry_or_state TEXT NOT NULL,
  level TEXT NOT NULL DEFAULT 'Central' CHECK (level IN ('Central', 'State', 'District')),
  state_applicability TEXT NOT NULL DEFAULT 'All India',
  category TEXT NOT NULL,
  benefit_summary TEXT NOT NULL,
  eligibility TEXT NOT NULL,
  documents_required TEXT[] NOT NULL DEFAULT '{}',
  official_url TEXT NOT NULL DEFAULT '',
  helpline TEXT DEFAULT '',
  deadline TEXT DEFAULT 'Open Year-Round',
  verification_status TEXT NOT NULL DEFAULT 'verified',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_schemes_catalog_active ON public.schemes_catalog(is_active, level);

CREATE TABLE IF NOT EXISTS public.insurance_policies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_uid UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  scheme_name TEXT NOT NULL DEFAULT 'PMFBY',
  crop_name TEXT NOT NULL,
  season TEXT NOT NULL CHECK (season IN ('Kharif', 'Rabi', 'Annual / Horticultural')),
  state TEXT NOT NULL DEFAULT '',
  district TEXT NOT NULL DEFAULT '',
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

CREATE INDEX IF NOT EXISTS idx_insurance_policies_owner ON public.insurance_policies(owner_uid);

CREATE TABLE IF NOT EXISTS public.weather_alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  state TEXT NOT NULL,
  district TEXT NOT NULL,
  alert_type TEXT NOT NULL CHECK (alert_type IN ('heavy_rain', 'heatwave', 'frost', 'hailstorm', 'high_wind', 'drought_watch')),
  severity TEXT NOT NULL CHECK (severity IN ('Advisory', 'Watch', 'Warning')),
  threshold_summary TEXT NOT NULL,
  pmfby_guidance TEXT DEFAULT '',
  valid_from TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  valid_until TIMESTAMPTZ NOT NULL,
  source_name TEXT NOT NULL DEFAULT 'Open-Meteo Weather Telemetry',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_weather_alerts_location ON public.weather_alerts(state, district, valid_until DESC);

ALTER TABLE public.schemes_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.insurance_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.weather_alerts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "schemes_catalog_public_read" ON public.schemes_catalog;
CREATE POLICY "schemes_catalog_public_read" ON public.schemes_catalog
  FOR SELECT USING (is_active = TRUE OR public.is_admin());

DROP POLICY IF EXISTS "schemes_catalog_admin_manage" ON public.schemes_catalog;
CREATE POLICY "schemes_catalog_admin_manage" ON public.schemes_catalog
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "insurance_policies_owner_or_admin" ON public.insurance_policies;
CREATE POLICY "insurance_policies_owner_or_admin" ON public.insurance_policies
  FOR ALL USING (auth.uid() = owner_uid OR public.is_admin())
  WITH CHECK (auth.uid() = owner_uid OR public.is_admin());

DROP POLICY IF EXISTS "weather_alerts_public_read" ON public.weather_alerts;
CREATE POLICY "weather_alerts_public_read" ON public.weather_alerts
  FOR SELECT USING (TRUE);

DROP POLICY IF EXISTS "weather_alerts_admin_manage" ON public.weather_alerts;
CREATE POLICY "weather_alerts_admin_manage" ON public.weather_alerts
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());
