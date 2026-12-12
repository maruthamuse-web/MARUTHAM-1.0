-- =============================================================================
-- Migration 0005: Privacy-Preserving 10 km Geo-Fenced Outbreak Radar (pest_outbreaks)
-- =============================================================================
-- Privacy Rule: Raw farmer location_geom is NEVER readable by peer farmers.
-- Farmers ONLY call get_anonymized_outbreak_clusters(lat, lon, radius_meters)
-- which snaps coordinates to ~1.5 km grid cells and aggregates counts >= 1.
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.pest_outbreaks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_uid UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  scan_id UUID REFERENCES public.scan_history(id) ON DELETE SET NULL,
  crop_name TEXT NOT NULL,
  disease_or_pest_name TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'Moderate' CHECK (severity IN ('Low', 'Moderate', 'High', 'Critical')),
  confidence_score NUMERIC(5, 2),
  state TEXT NOT NULL DEFAULT '',
  district TEXT NOT NULL DEFAULT '',
  location_geom GEOMETRY(Point, 4326) NOT NULL,
  moderation_status TEXT NOT NULL DEFAULT 'active' CHECK (moderation_status IN ('active', 'verified', 'dismissed')),
  advisory_note TEXT DEFAULT '',
  observed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pest_outbreaks_geom ON public.pest_outbreaks USING GIST (location_geom);
CREATE INDEX IF NOT EXISTS idx_pest_outbreaks_observed ON public.pest_outbreaks(observed_at DESC);
CREATE INDEX IF NOT EXISTS idx_pest_outbreaks_status ON public.pest_outbreaks(moderation_status);

DROP TRIGGER IF EXISTS trg_pest_outbreaks_updated_at ON public.pest_outbreaks;
CREATE TRIGGER trg_pest_outbreaks_updated_at
  BEFORE UPDATE ON public.pest_outbreaks
  FOR EACH ROW EXECUTE FUNCTION public.set_row_updated_at();

ALTER TABLE public.pest_outbreaks ENABLE ROW LEVEL SECURITY;

-- Farmers only see their own submitted outbreak rows; admins moderate all.
DROP POLICY IF EXISTS "pest_outbreaks_owner_or_admin_select" ON public.pest_outbreaks;
CREATE POLICY "pest_outbreaks_owner_or_admin_select" ON public.pest_outbreaks
  FOR SELECT USING (auth.uid() = reporter_uid OR public.is_admin());

DROP POLICY IF EXISTS "pest_outbreaks_owner_insert" ON public.pest_outbreaks;
CREATE POLICY "pest_outbreaks_owner_insert" ON public.pest_outbreaks
  FOR INSERT WITH CHECK (auth.uid() = reporter_uid OR reporter_uid IS NULL);

DROP POLICY IF EXISTS "pest_outbreaks_admin_update" ON public.pest_outbreaks;
CREATE POLICY "pest_outbreaks_admin_update" ON public.pest_outbreaks
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Privacy-preserving PostGIS cluster aggregation (10 km radius default, snapped ~1.5 km grid)
CREATE OR REPLACE FUNCTION public.get_anonymized_outbreak_clusters(
  center_lat DOUBLE PRECISION,
  center_lon DOUBLE PRECISION,
  radius_meters DOUBLE PRECISION DEFAULT 10000,
  days_back INTEGER DEFAULT 30,
  filter_crop TEXT DEFAULT NULL
)
RETURNS TABLE (
  cluster_key TEXT,
  crop_name TEXT,
  disease_or_pest_name TEXT,
  max_severity TEXT,
  report_count BIGINT,
  approx_lat DOUBLE PRECISION,
  approx_lon DOUBLE PRECISION,
  distance_km NUMERIC,
  latest_observed_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH origin AS (
    SELECT ST_SetSRID(ST_MakePoint(center_lon, center_lat), 4326)::geography AS pt
  )
  SELECT
    MD5(CONCAT(ROUND(ST_Y(o.location_geom)::numeric, 2), ':', ROUND(ST_X(o.location_geom)::numeric, 2), ':', o.crop_name, ':', o.disease_or_pest_name)) AS cluster_key,
    o.crop_name,
    o.disease_or_pest_name,
    MAX(o.severity) AS max_severity,
    COUNT(*)::BIGINT AS report_count,
    ROUND(ST_Y(o.location_geom)::numeric, 2)::DOUBLE PRECISION AS approx_lat,
    ROUND(ST_X(o.location_geom)::numeric, 2)::DOUBLE PRECISION AS approx_lon,
    ROUND((ST_Distance(o.location_geom::geography, (SELECT pt FROM origin)) / 1000.0)::numeric, 1) AS distance_km,
    MAX(o.observed_at) AS latest_observed_at
  FROM public.pest_outbreaks o
  WHERE o.moderation_status IN ('active', 'verified')
    AND o.observed_at >= NOW() - (GREATEST(1, days_back) || ' days')::INTERVAL
    AND (filter_crop IS NULL OR filter_crop = '' OR LOWER(o.crop_name) LIKE '%' || LOWER(filter_crop) || '%')
    AND ST_DWithin(
      o.location_geom::geography,
      (SELECT pt FROM origin),
      LEAST(25000, GREATEST(1000, radius_meters))
    )
  GROUP BY
    ROUND(ST_Y(o.location_geom)::numeric, 2),
    ROUND(ST_X(o.location_geom)::numeric, 2),
    o.crop_name,
    o.disease_or_pest_name
  ORDER BY latest_observed_at DESC;
$$;
