-- =============================================================================
-- Migration 0007: Agri Marketplace Sellers, Products & Prices
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.marketplace_sellers (
  id TEXT PRIMARY KEY,
  seller_name TEXT NOT NULL,
  business_name TEXT NOT NULL,
  official_website TEXT NOT NULL,
  verification_status TEXT NOT NULL DEFAULT 'retailer_listed' CHECK (
    verification_status IN ('verified_authorized', 'retailer_listed', 'unverified')
  ),
  ondc_participant_id TEXT DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.marketplace_products (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  brand TEXT NOT NULL,
  category_slug TEXT NOT NULL,
  category_name TEXT NOT NULL,
  short_description TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  seller_id TEXT NOT NULL REFERENCES public.marketplace_sellers(id) ON UPDATE CASCADE,
  seller_name TEXT NOT NULL,
  purchase_url TEXT NOT NULL,
  target_crops TEXT[] NOT NULL DEFAULT '{}',
  target_states TEXT[] NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'unavailable', 'archived')),
  last_checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_marketplace_products_cat ON public.marketplace_products(category_slug, status);

CREATE TABLE IF NOT EXISTS public.product_prices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id TEXT NOT NULL REFERENCES public.marketplace_products(id) ON DELETE CASCADE,
  seller_id TEXT NOT NULL REFERENCES public.marketplace_sellers(id) ON DELETE CASCADE,
  retailer_name TEXT NOT NULL,
  current_price_inr NUMERIC(12, 2),
  original_price_inr NUMERIC(12, 2),
  discount_pct NUMERIC(5, 2),
  price_status TEXT NOT NULL DEFAULT 'check_retailer' CHECK (
    price_status IN ('verified_price', 'check_retailer', 'unavailable')
  ),
  purchase_url TEXT NOT NULL,
  last_checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(product_id, seller_id, retailer_name)
);

ALTER TABLE public.marketplace_sellers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_prices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "mkt_sellers_read" ON public.marketplace_sellers;
CREATE POLICY "mkt_sellers_read" ON public.marketplace_sellers FOR SELECT USING (is_active = TRUE OR public.is_admin());
DROP POLICY IF EXISTS "mkt_sellers_admin" ON public.marketplace_sellers;
CREATE POLICY "mkt_sellers_admin" ON public.marketplace_sellers FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "mkt_products_read" ON public.marketplace_products;
CREATE POLICY "mkt_products_read" ON public.marketplace_products FOR SELECT USING (status = 'active' OR public.is_admin());
DROP POLICY IF EXISTS "mkt_products_admin" ON public.marketplace_products;
CREATE POLICY "mkt_products_admin" ON public.marketplace_products FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "product_prices_read" ON public.product_prices;
CREATE POLICY "product_prices_read" ON public.product_prices FOR SELECT USING (TRUE);
DROP POLICY IF EXISTS "product_prices_admin" ON public.product_prices;
CREATE POLICY "product_prices_admin" ON public.product_prices FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());
