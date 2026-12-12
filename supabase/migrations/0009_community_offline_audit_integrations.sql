-- =============================================================================
-- Migration 0009: Expert Queries, Offline Sync Queue, Admin Audit & Integrations
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.expert_queries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_uid UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  crop_name TEXT NOT NULL DEFAULT '',
  question TEXT NOT NULL,
  attachment_urls TEXT[] NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'answered', 'closed')),
  expert_answer TEXT DEFAULT '',
  answered_by TEXT DEFAULT '',
  answered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_expert_queries_owner ON public.expert_queries(owner_uid, created_at DESC);

CREATE TABLE IF NOT EXISTS public.offline_sync_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_uid UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  client_queue_id TEXT NOT NULL,
  record_type TEXT NOT NULL CHECK (record_type IN ('crop_scan', 'soil_test', 'expense', 'calendar_update')),
  payload JSONB NOT NULL,
  sync_status TEXT NOT NULL DEFAULT 'synced' CHECK (sync_status IN ('pending', 'synced', 'failed')),
  synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(owner_uid, client_queue_id)
);

CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_uid UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_email TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT DEFAULT '',
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created ON public.admin_audit_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS public.integration_status (
  id TEXT PRIMARY KEY,
  provider_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('connected', 'degraded', 'not_configured')),
  last_checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_success_at TIMESTAMPTZ,
  diagnostic_message TEXT DEFAULT ''
);

ALTER TABLE public.expert_queries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.offline_sync_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.integration_status ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "expert_queries_owner_or_admin" ON public.expert_queries;
CREATE POLICY "expert_queries_owner_or_admin" ON public.expert_queries
  FOR ALL USING (auth.uid() = owner_uid OR public.is_admin())
  WITH CHECK (auth.uid() = owner_uid OR public.is_admin());

DROP POLICY IF EXISTS "offline_sync_owner_or_admin" ON public.offline_sync_records;
CREATE POLICY "offline_sync_owner_or_admin" ON public.offline_sync_records
  FOR ALL USING (auth.uid() = owner_uid OR public.is_admin())
  WITH CHECK (auth.uid() = owner_uid OR public.is_admin());

-- Strictly Admin-only for Audit Logs and Integration Diagnostics
DROP POLICY IF EXISTS "admin_audit_logs_admin_only" ON public.admin_audit_logs;
CREATE POLICY "admin_audit_logs_admin_only" ON public.admin_audit_logs
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "integration_status_admin_only" ON public.integration_status;
CREATE POLICY "integration_status_admin_only" ON public.integration_status
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());
