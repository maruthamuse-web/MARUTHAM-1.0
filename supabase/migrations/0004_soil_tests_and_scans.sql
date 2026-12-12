-- =============================================================================
-- Migration 0004: Soil Tests & AI Crop Doctor Scan History (soil_tests, scan_history)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.soil_tests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_uid UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  farm_field_id UUID REFERENCES public.farm_fields(id) ON DELETE SET NULL,
  crop_name TEXT DEFAULT '',
  soil_type TEXT DEFAULT '',
  nitrogen_kg_ha NUMERIC(8, 2),
  phosphorus_kg_ha NUMERIC(8, 2),
  potassium_kg_ha NUMERIC(8, 2),
  ph NUMERIC(4, 2) CHECK (ph IS NULL OR (ph >= 0 AND ph <= 14)),
  organic_carbon_pct NUMERIC(5, 3),
  ec_ds_m NUMERIC(6, 3),
  sulphur_ppm NUMERIC(8, 2),
  zinc_ppm NUMERIC(8, 2),
  boron_ppm NUMERIC(8, 2),
  test_date DATE,
  lab_name TEXT DEFAULT '',
  extraction_source TEXT NOT NULL DEFAULT 'manual' CHECK (extraction_source IN ('manual', 'ocr_verified', 'demo')),
  nutrient_plan JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_soil_tests_owner ON public.soil_tests(owner_uid, created_at DESC);

CREATE TABLE IF NOT EXISTS public.scan_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_uid UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  farm_field_id UUID REFERENCES public.farm_fields(id) ON DELETE SET NULL,
  crop_name TEXT NOT NULL,
  growth_stage TEXT DEFAULT '',
  disease_name TEXT NOT NULL,
  confidence_score NUMERIC(5, 2) CHECK (confidence_score IS NULL OR (confidence_score >= 0 AND confidence_score <= 100)),
  severity TEXT NOT NULL DEFAULT 'Moderate' CHECK (severity IN ('Low', 'Moderate', 'High', 'Critical', 'Unknown')),
  expert_verification_required BOOLEAN NOT NULL DEFAULT TRUE,
  weather_context JSONB DEFAULT '{}'::jsonb,
  soil_context JSONB DEFAULT '{}'::jsonb,
  structured_response JSONB NOT NULL DEFAULT '{}'::jsonb,
  outbreak_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
  state TEXT DEFAULT '',
  district TEXT DEFAULT '',
  review_status TEXT NOT NULL DEFAULT 'pending_review' CHECK (review_status IN ('pending_review', 'approved', 'overridden')),
  agronomist_notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_scan_history_owner ON public.scan_history(owner_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_scan_history_crop_disease ON public.scan_history(crop_name, disease_name);

DROP TRIGGER IF EXISTS trg_soil_tests_updated_at ON public.soil_tests;
CREATE TRIGGER trg_soil_tests_updated_at
  BEFORE UPDATE ON public.soil_tests
  FOR EACH ROW EXECUTE FUNCTION public.set_row_updated_at();

DROP TRIGGER IF EXISTS trg_scan_history_updated_at ON public.scan_history;
CREATE TRIGGER trg_scan_history_updated_at
  BEFORE UPDATE ON public.scan_history
  FOR EACH ROW EXECUTE FUNCTION public.set_row_updated_at();

ALTER TABLE public.soil_tests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scan_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "soil_tests_owner_or_admin" ON public.soil_tests;
CREATE POLICY "soil_tests_owner_or_admin" ON public.soil_tests
  FOR ALL USING (auth.uid() = owner_uid OR public.is_admin())
  WITH CHECK (auth.uid() = owner_uid OR public.is_admin());

DROP POLICY IF EXISTS "scan_history_select_owner_or_admin" ON public.scan_history;
CREATE POLICY "scan_history_select_owner_or_admin" ON public.scan_history
  FOR SELECT USING (auth.uid() = owner_uid OR public.is_admin());

DROP POLICY IF EXISTS "scan_history_insert_owner" ON public.scan_history;
CREATE POLICY "scan_history_insert_owner" ON public.scan_history
  FOR INSERT WITH CHECK (auth.uid() = owner_uid);

DROP POLICY IF EXISTS "scan_history_update_owner_or_admin" ON public.scan_history;
CREATE POLICY "scan_history_update_owner_or_admin" ON public.scan_history
  FOR UPDATE USING (auth.uid() = owner_uid OR public.is_admin())
  WITH CHECK (auth.uid() = owner_uid OR public.is_admin());
