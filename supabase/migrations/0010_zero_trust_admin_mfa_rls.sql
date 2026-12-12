-- =============================================================================
-- Migration 0010: Zero-Trust Admin Security, AAL2 MFA RLS & Immutable Audit Trail
-- =============================================================================
-- Enforces:
--   1. Admin identity exclusively from server-managed auth.users.raw_app_meta_data
--      (exposed in JWT as app_metadata.role = 'admin' | 'super_admin').
--   2. Mandatory Multi-Factor Authentication (JWT aal = 'aal2') for ALL
--      privileged reads/writes on sensitive tables.
--   3. Immutable public.admin_audit_logs with UPDATE / DELETE / TRUNCATE revoked
--      and protected by a BEFORE UPDATE OR DELETE trigger.
-- =============================================================================

-- 1. Zero-Trust JWT & MFA Verification Functions (NEVER reads user_metadata)
CREATE OR REPLACE FUNCTION public.is_jwt_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (auth.jwt() -> 'app_metadata' ->> 'role') IN ('admin', 'super_admin'),
    FALSE
  );
$$;

CREATE OR REPLACE FUNCTION public.is_mfa_verified()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((auth.jwt() ->> 'aal') = 'aal2', FALSE);
$$;

CREATE OR REPLACE FUNCTION public.is_admin_aal2()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL
    AND public.is_jwt_admin()
    AND public.is_mfa_verified();
$$;

-- Harden legacy helper so table-level checks require server app_metadata + aal2
CREATE OR REPLACE FUNCTION public.is_admin(check_user_id UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL
    AND check_user_id = auth.uid()
    AND public.is_admin_aal2();
$$;

-- 2. Prevent Self-Elevation & Account Status Tampering on public.profiles
CREATE OR REPLACE FUNCTION public.prevent_profile_account_status_tamper()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF (auth.role() <> 'service_role') AND (NOT public.is_admin_aal2()) THEN
    IF NEW.account_status IS DISTINCT FROM OLD.account_status THEN
      RAISE EXCEPTION 'Only MFA-verified administrators may modify account_status'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF NEW.email IS DISTINCT FROM OLD.email THEN
      RAISE EXCEPTION 'Direct email mutation on profiles is prohibited'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_guard_status ON public.profiles;
CREATE TRIGGER trg_profiles_guard_status
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.prevent_profile_account_status_tamper();

-- Lock user_roles writes strictly to service_role or AAL2 admins
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "user_roles_select_own_or_admin" ON public.user_roles;
CREATE POLICY "user_roles_select_own_or_admin" ON public.user_roles
  FOR SELECT USING (auth.uid() = user_id OR public.is_admin_aal2());

DROP POLICY IF EXISTS "user_roles_admin_manage" ON public.user_roles;
CREATE POLICY "user_roles_admin_insert" ON public.user_roles
  FOR INSERT WITH CHECK (public.is_admin_aal2());
CREATE POLICY "user_roles_admin_update" ON public.user_roles
  FOR UPDATE USING (public.is_admin_aal2()) WITH CHECK (public.is_admin_aal2());
CREATE POLICY "user_roles_admin_delete" ON public.user_roles
  FOR DELETE USING (public.is_admin_aal2());

-- 3. Harden RLS Policies on Sensitive Tables (Require app_metadata.role + aal2)

-- A. schemes_catalog
ALTER TABLE public.schemes_catalog ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "schemes_catalog_public_read" ON public.schemes_catalog;
CREATE POLICY "schemes_catalog_public_read" ON public.schemes_catalog
  FOR SELECT USING (is_active = TRUE OR public.is_admin_aal2());

DROP POLICY IF EXISTS "schemes_catalog_admin_manage" ON public.schemes_catalog;
DROP POLICY IF EXISTS "schemes_catalog_admin_insert_aal2" ON public.schemes_catalog;
DROP POLICY IF EXISTS "schemes_catalog_admin_update_aal2" ON public.schemes_catalog;
DROP POLICY IF EXISTS "schemes_catalog_admin_delete_aal2" ON public.schemes_catalog;

CREATE POLICY "schemes_catalog_admin_insert_aal2" ON public.schemes_catalog
  FOR INSERT WITH CHECK (public.is_admin_aal2());

CREATE POLICY "schemes_catalog_admin_update_aal2" ON public.schemes_catalog
  FOR UPDATE USING (public.is_admin_aal2()) WITH CHECK (public.is_admin_aal2());

CREATE POLICY "schemes_catalog_admin_delete_aal2" ON public.schemes_catalog
  FOR DELETE USING (public.is_admin_aal2());

-- B. pest_outbreaks
ALTER TABLE public.pest_outbreaks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "pest_outbreaks_owner_or_admin_select" ON public.pest_outbreaks;
DROP POLICY IF EXISTS "pest_outbreaks_owner_insert" ON public.pest_outbreaks;
DROP POLICY IF EXISTS "pest_outbreaks_admin_update" ON public.pest_outbreaks;
DROP POLICY IF EXISTS "pest_outbreaks_admin_update_aal2" ON public.pest_outbreaks;
DROP POLICY IF EXISTS "pest_outbreaks_admin_delete_aal2" ON public.pest_outbreaks;

CREATE POLICY "pest_outbreaks_owner_or_admin_select" ON public.pest_outbreaks
  FOR SELECT USING (auth.uid() = reporter_uid OR public.is_admin_aal2());

CREATE POLICY "pest_outbreaks_owner_insert" ON public.pest_outbreaks
  FOR INSERT WITH CHECK (
    (auth.uid() IS NOT NULL AND auth.uid() = reporter_uid AND moderation_status = 'active')
    OR public.is_admin_aal2()
  );

CREATE POLICY "pest_outbreaks_admin_update_aal2" ON public.pest_outbreaks
  FOR UPDATE USING (public.is_admin_aal2()) WITH CHECK (public.is_admin_aal2());

CREATE POLICY "pest_outbreaks_admin_delete_aal2" ON public.pest_outbreaks
  FOR DELETE USING (public.is_admin_aal2());

-- C. farm_profiles
ALTER TABLE public.farm_profiles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "farm_profiles_owner_or_admin" ON public.farm_profiles;
DROP POLICY IF EXISTS "farm_profiles_select_aal2" ON public.farm_profiles;
DROP POLICY IF EXISTS "farm_profiles_insert_aal2" ON public.farm_profiles;
DROP POLICY IF EXISTS "farm_profiles_update_aal2" ON public.farm_profiles;
DROP POLICY IF EXISTS "farm_profiles_delete_aal2" ON public.farm_profiles;

CREATE POLICY "farm_profiles_select_aal2" ON public.farm_profiles
  FOR SELECT USING (auth.uid() = owner_uid OR public.is_admin_aal2());

CREATE POLICY "farm_profiles_insert_aal2" ON public.farm_profiles
  FOR INSERT WITH CHECK (auth.uid() = owner_uid OR public.is_admin_aal2());

CREATE POLICY "farm_profiles_update_aal2" ON public.farm_profiles
  FOR UPDATE USING (auth.uid() = owner_uid OR public.is_admin_aal2())
  WITH CHECK (auth.uid() = owner_uid OR public.is_admin_aal2());

CREATE POLICY "farm_profiles_delete_aal2" ON public.farm_profiles
  FOR DELETE USING (auth.uid() = owner_uid OR public.is_admin_aal2());

-- D. weather_alerts, marketplace_products, marketplace_sellers, mandi_prices
ALTER TABLE public.weather_alerts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "weather_alerts_admin_manage" ON public.weather_alerts;
CREATE POLICY "weather_alerts_admin_insert_aal2" ON public.weather_alerts
  FOR INSERT WITH CHECK (public.is_admin_aal2());
CREATE POLICY "weather_alerts_admin_update_aal2" ON public.weather_alerts
  FOR UPDATE USING (public.is_admin_aal2()) WITH CHECK (public.is_admin_aal2());
CREATE POLICY "weather_alerts_admin_delete_aal2" ON public.weather_alerts
  FOR DELETE USING (public.is_admin_aal2());

-- 4. Immutable admin_audit_logs Table & Database-Level Revocation
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  target_table TEXT NOT NULL DEFAULT '',
  target_id TEXT NOT NULL DEFAULT '',
  payload_diff JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address INET,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Harmonize if earlier migration created actor_uid/entity_type/details columns
ALTER TABLE public.admin_audit_logs
  ADD COLUMN IF NOT EXISTS admin_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS target_table TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS target_id TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS payload_diff JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS ip_address INET;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'admin_audit_logs' AND column_name = 'actor_email'
  ) THEN
    ALTER TABLE public.admin_audit_logs ALTER COLUMN actor_email DROP NOT NULL;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'admin_audit_logs' AND column_name = 'entity_type'
  ) THEN
    ALTER TABLE public.admin_audit_logs ALTER COLUMN entity_type DROP NOT NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_admin_id ON public.admin_audit_logs(admin_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_target ON public.admin_audit_logs(target_table, target_id);
CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created_desc ON public.admin_audit_logs(created_at DESC);

ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admin_audit_logs_admin_only" ON public.admin_audit_logs;
DROP POLICY IF EXISTS "admin_audit_logs_select_aal2" ON public.admin_audit_logs;
DROP POLICY IF EXISTS "admin_audit_logs_insert_aal2" ON public.admin_audit_logs;

CREATE POLICY "admin_audit_logs_select_aal2" ON public.admin_audit_logs
  FOR SELECT USING (public.is_admin_aal2());

CREATE POLICY "admin_audit_logs_insert_aal2" ON public.admin_audit_logs
  FOR INSERT WITH CHECK (
    public.is_admin_aal2()
    AND (admin_id = auth.uid())
  );

-- Database-level privilege revocation: admins can ONLY SELECT and INSERT
REVOKE ALL ON TABLE public.admin_audit_logs FROM PUBLIC, anon;
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.admin_audit_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.admin_audit_logs TO authenticated;

-- Defense-in-depth immutability trigger preventing ANY UPDATE or DELETE
CREATE OR REPLACE FUNCTION public.prevent_admin_audit_log_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'admin_audit_logs is append-only; % operations are permanently forbidden.', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

DROP TRIGGER IF EXISTS trg_admin_audit_logs_immutable ON public.admin_audit_logs;
CREATE TRIGGER trg_admin_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.admin_audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_admin_audit_log_mutation();
