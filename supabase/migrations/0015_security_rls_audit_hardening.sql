-- =============================================================================
-- Migration 0015: Supabase RLS & Auth Activity Log Hardening
-- =============================================================================
-- Tightens user-scoped audit insertion, enforces row-level security on core
-- administrative and marketplace tables, and restricts privileged mutations
-- exclusively to MFA-verified administrators (`public.is_admin_aal2()`).
-- =============================================================================

-- 1. Restrict auth_activity_logs inserts so callers can only log for their own UID
ALTER TABLE public.auth_activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_activity_logs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated insert auth logs" ON public.auth_activity_logs;
DROP POLICY IF EXISTS "Users insert own auth logs" ON public.auth_activity_logs;
CREATE POLICY "Users insert own auth logs" ON public.auth_activity_logs
  FOR INSERT WITH CHECK (
    auth.uid() IS NOT NULL
    AND (auth.uid()::text = user_id OR public.is_admin_aal2())
  );

-- 2. Enforce strict owner/AAL2 admin access on user_sessions & crop_diagnoses
ALTER TABLE public.user_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_sessions FORCE ROW LEVEL SECURITY;

ALTER TABLE public.crop_diagnoses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crop_diagnoses FORCE ROW LEVEL SECURITY;

-- 3. Require AAL2 MFA admin status for marketplace catalog mutations
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'marketplace_products'
  ) THEN
    ALTER TABLE public.marketplace_products ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS "Admins manage marketplace products" ON public.marketplace_products;
    DROP POLICY IF EXISTS "marketplace_products_admin_aal2" ON public.marketplace_products;
    CREATE POLICY "marketplace_products_admin_aal2" ON public.marketplace_products
      FOR ALL USING (public.is_admin_aal2()) WITH CHECK (public.is_admin_aal2());
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'marketplace_sellers'
  ) THEN
    ALTER TABLE public.marketplace_sellers ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS "Admins manage marketplace sellers" ON public.marketplace_sellers;
    DROP POLICY IF EXISTS "marketplace_sellers_admin_aal2" ON public.marketplace_sellers;
    CREATE POLICY "marketplace_sellers_admin_aal2" ON public.marketplace_sellers
      FOR ALL USING (public.is_admin_aal2()) WITH CHECK (public.is_admin_aal2());
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'farmer_schemes'
  ) THEN
    ALTER TABLE public.farmer_schemes ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS "Admins manage farmer schemes" ON public.farmer_schemes;
    DROP POLICY IF EXISTS "farmer_schemes_admin_aal2" ON public.farmer_schemes;
    CREATE POLICY "farmer_schemes_admin_aal2" ON public.farmer_schemes
      FOR ALL USING (public.is_admin_aal2()) WITH CHECK (public.is_admin_aal2());
  END IF;
END $$;
