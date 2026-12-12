-- =============================================================================
-- Migration 0003: Farm Profiles & PostGIS Farm Fields (farm_profiles, farm_fields)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.farm_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_uid UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  farm_name TEXT NOT NULL,
  state TEXT NOT NULL,
  district TEXT NOT NULL,
  taluk TEXT DEFAULT '',
  village TEXT DEFAULT '',
  total_acres NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (total_acres >= 0),
  soil_type TEXT DEFAULT '',
  irrigation_source TEXT DEFAULT '',
  primary_crops TEXT[] NOT NULL DEFAULT '{}',
  agro_climatic_zone TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_farm_profiles_owner ON public.farm_profiles(owner_uid);

CREATE TABLE IF NOT EXISTS public.farm_fields (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_profile_id UUID REFERENCES public.farm_profiles(id) ON DELETE SET NULL,
  owner_uid UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  field_name TEXT NOT NULL,
  crop_name TEXT NOT NULL DEFAULT '',
  sowing_date DATE,
  area_acres NUMERIC(10, 3) NOT NULL DEFAULT 0 CHECK (area_acres >= 0),
  soil_type TEXT DEFAULT '',
  boundary_geojson JSONB NOT NULL,
  geom GEOMETRY(Polygon, 4326),
  centroid_lat DOUBLE PRECISION,
  centroid_lon DOUBLE PRECISION,
  last_ndvi_mean NUMERIC(5, 3),
  last_ndvi_status TEXT CHECK (last_ndvi_status IS NULL OR last_ndvi_status IN ('healthy', 'moderate_stress', 'severe_stress', 'not_configured')),
  last_ndvi_observed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_farm_fields_owner ON public.farm_fields(owner_uid);
CREATE INDEX IF NOT EXISTS idx_farm_fields_geom ON public.farm_fields USING GIST (geom);

DROP TRIGGER IF EXISTS trg_farm_profiles_updated_at ON public.farm_profiles;
CREATE TRIGGER trg_farm_profiles_updated_at
  BEFORE UPDATE ON public.farm_profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_row_updated_at();

DROP TRIGGER IF EXISTS trg_farm_fields_updated_at ON public.farm_fields;
CREATE TRIGGER trg_farm_fields_updated_at
  BEFORE UPDATE ON public.farm_fields
  FOR EACH ROW EXECUTE FUNCTION public.set_row_updated_at();

ALTER TABLE public.farm_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.farm_fields ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "farm_profiles_owner_or_admin" ON public.farm_profiles;
CREATE POLICY "farm_profiles_owner_or_admin" ON public.farm_profiles
  FOR ALL USING (auth.uid() = owner_uid OR public.is_admin())
  WITH CHECK (auth.uid() = owner_uid OR public.is_admin());

DROP POLICY IF EXISTS "farm_fields_owner_or_admin" ON public.farm_fields;
CREATE POLICY "farm_fields_owner_or_admin" ON public.farm_fields
  FOR ALL USING (auth.uid() = owner_uid OR public.is_admin())
  WITH CHECK (auth.uid() = owner_uid OR public.is_admin());
