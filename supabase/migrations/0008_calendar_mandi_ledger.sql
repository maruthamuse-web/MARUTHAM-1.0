-- =============================================================================
-- Migration 0008: Crop Calendar, Mandi Prices, Farm Expenses & Income
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.crop_calendar (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_uid UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  crop_name TEXT NOT NULL,
  variety TEXT DEFAULT '',
  planting_date DATE NOT NULL,
  activity_name TEXT NOT NULL,
  stage_name TEXT NOT NULL,
  scheduled_date DATE NOT NULL,
  completed BOOLEAN NOT NULL DEFAULT FALSE,
  completed_at TIMESTAMPTZ,
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_crop_calendar_owner_date ON public.crop_calendar(owner_uid, scheduled_date);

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
  arrival_qty_tonnes NUMERIC(12, 2),
  market_date DATE NOT NULL DEFAULT CURRENT_DATE,
  data_source TEXT NOT NULL DEFAULT 'Marutham Admin / Benchmark Feed',
  trend TEXT NOT NULL DEFAULT 'Stable',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mandi_prices_lookup ON public.mandi_prices(state, district, commodity);

CREATE TABLE IF NOT EXISTS public.farm_expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_uid UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  crop_name TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL,
  amount_inr NUMERIC(12, 2) NOT NULL CHECK (amount_inr >= 0),
  expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_farm_expenses_owner ON public.farm_expenses(owner_uid, expense_date DESC);

CREATE TABLE IF NOT EXISTS public.farm_income (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_uid UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  crop_name TEXT NOT NULL,
  quantity_quintals NUMERIC(10, 2) NOT NULL DEFAULT 0,
  rate_per_quintal_inr NUMERIC(12, 2) NOT NULL DEFAULT 0,
  gross_amount_inr NUMERIC(12, 2) NOT NULL CHECK (gross_amount_inr >= 0),
  mandi_name TEXT DEFAULT '',
  sale_date DATE NOT NULL DEFAULT CURRENT_DATE,
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_farm_income_owner ON public.farm_income(owner_uid, sale_date DESC);

ALTER TABLE public.crop_calendar ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mandi_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.farm_expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.farm_income ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "crop_calendar_owner_or_admin" ON public.crop_calendar;
CREATE POLICY "crop_calendar_owner_or_admin" ON public.crop_calendar
  FOR ALL USING (auth.uid() = owner_uid OR public.is_admin())
  WITH CHECK (auth.uid() = owner_uid OR public.is_admin());

DROP POLICY IF EXISTS "mandi_prices_public_read" ON public.mandi_prices;
CREATE POLICY "mandi_prices_public_read" ON public.mandi_prices FOR SELECT USING (TRUE);
DROP POLICY IF EXISTS "mandi_prices_admin_manage" ON public.mandi_prices;
CREATE POLICY "mandi_prices_admin_manage" ON public.mandi_prices FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "farm_expenses_owner_or_admin" ON public.farm_expenses;
CREATE POLICY "farm_expenses_owner_or_admin" ON public.farm_expenses
  FOR ALL USING (auth.uid() = owner_uid OR public.is_admin())
  WITH CHECK (auth.uid() = owner_uid OR public.is_admin());

DROP POLICY IF EXISTS "farm_income_owner_or_admin" ON public.farm_income;
CREATE POLICY "farm_income_owner_or_admin" ON public.farm_income
  FOR ALL USING (auth.uid() = owner_uid OR public.is_admin())
  WITH CHECK (auth.uid() = owner_uid OR public.is_admin());
