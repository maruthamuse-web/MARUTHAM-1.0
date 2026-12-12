-- =============================================================================
-- Migration 0013: MARUTHAM Real-Time Farmer Notification System
-- =============================================================================
-- Creates notifications, per-user user_notifications state, notification_preferences,
-- and push_subscriptions with strict RLS, indexing, and Supabase Realtime support.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 180),
  message TEXT NOT NULL CHECK (char_length(message) BETWEEN 1 AND 1200),
  category TEXT NOT NULL CHECK (category IN (
    'general_announcement',
    'government_schemes',
    'weather_alerts',
    'crop_disease_alerts',
    'pest_weed_alerts',
    'marketplace_updates',
    'new_farming_resources',
    'crop_calendar_updates',
    'irrigation_alerts',
    'important_admin_messages',
    'weather',
    'scheme',
    'crop_advisory',
    'market',
    'system'
  )),
  target_scope TEXT NOT NULL DEFAULT 'all' CHECK (target_scope IN ('all', 'targeted', 'direct')),
  target_uid UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  target_state TEXT NOT NULL DEFAULT 'All',
  target_district TEXT NOT NULL DEFAULT 'All',
  target_crop TEXT NOT NULL DEFAULT 'All',
  target_farmer_category TEXT NOT NULL DEFAULT 'All',
  related_content_type TEXT NOT NULL DEFAULT '',
  related_content_id TEXT NOT NULL DEFAULT '',
  related_url TEXT NOT NULL DEFAULT '/',
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal', 'high', 'critical')),
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_by_email TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.user_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  notification_id UUID NOT NULL REFERENCES public.notifications(id) ON DELETE CASCADE,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMPTZ,
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, notification_id)
);

CREATE TABLE IF NOT EXISTS public.notification_preferences (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  non_essential_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  marketplace_updates_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  category_preferences JSONB NOT NULL DEFAULT '{
    "general_announcement": true,
    "government_schemes": true,
    "weather_alerts": true,
    "crop_disease_alerts": true,
    "pest_weed_alerts": true,
    "marketplace_updates": true,
    "new_farming_resources": true,
    "crop_calendar_updates": true,
    "irrigation_alerts": true,
    "important_admin_messages": true
  }'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL,
  p256dh TEXT NOT NULL DEFAULT '',
  auth TEXT NOT NULL DEFAULT '',
  permission_status TEXT NOT NULL DEFAULT 'default' CHECK (permission_status IN ('default', 'granted', 'denied')),
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  user_agent TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, endpoint)
);

-- Performance Indexes
CREATE INDEX IF NOT EXISTS idx_notifications_created_at
  ON public.notifications(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_category_created
  ON public.notifications(category, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_target_region
  ON public.notifications(target_state, target_district, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_notifications_user_unread
  ON public.user_notifications(user_id, is_deleted, is_read, delivered_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_notifications_notif
  ON public.user_notifications(notification_id, is_read);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user
  ON public.push_subscriptions(user_id, enabled);

-- Updated-at triggers
DROP TRIGGER IF EXISTS trg_notifications_updated_at ON public.notifications;
CREATE TRIGGER trg_notifications_updated_at
  BEFORE UPDATE ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.set_row_updated_at();

DROP TRIGGER IF EXISTS trg_user_notifications_updated_at ON public.user_notifications;
CREATE TRIGGER trg_user_notifications_updated_at
  BEFORE UPDATE ON public.user_notifications
  FOR EACH ROW EXECUTE FUNCTION public.set_row_updated_at();

DROP TRIGGER IF EXISTS trg_notification_preferences_updated_at ON public.notification_preferences;
CREATE TRIGGER trg_notification_preferences_updated_at
  BEFORE UPDATE ON public.notification_preferences
  FOR EACH ROW EXECUTE FUNCTION public.set_row_updated_at();

DROP TRIGGER IF EXISTS trg_push_subscriptions_updated_at ON public.push_subscriptions;
CREATE TRIGGER trg_push_subscriptions_updated_at
  BEFORE UPDATE ON public.push_subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.set_row_updated_at();

-- Enable RLS
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

-- Notifications RLS: Admins full CRUD; Farmers read public broadcasts or notifications targeted to them
DROP POLICY IF EXISTS "notifications_admin_all" ON public.notifications;
CREATE POLICY "notifications_admin_all" ON public.notifications
  FOR ALL USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "notifications_farmer_select" ON public.notifications;
CREATE POLICY "notifications_farmer_select" ON public.notifications
  FOR SELECT USING (
    auth.uid() IS NOT NULL AND (
      target_uid IS NULL
      OR target_uid = auth.uid()
    )
  );

-- User Notification State RLS: Farmers access & modify only their own rows; Admins can inspect aggregate delivery/read status
DROP POLICY IF EXISTS "user_notifications_owner_select" ON public.user_notifications;
CREATE POLICY "user_notifications_owner_select" ON public.user_notifications
  FOR SELECT USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "user_notifications_owner_insert" ON public.user_notifications;
CREATE POLICY "user_notifications_owner_insert" ON public.user_notifications
  FOR INSERT WITH CHECK (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "user_notifications_owner_update" ON public.user_notifications;
CREATE POLICY "user_notifications_owner_update" ON public.user_notifications
  FOR UPDATE USING (auth.uid() = user_id OR public.is_admin())
  WITH CHECK (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "user_notifications_admin_delete" ON public.user_notifications;
CREATE POLICY "user_notifications_admin_delete" ON public.user_notifications
  FOR DELETE USING (public.is_admin());

-- Notification Preferences RLS: Strictly Owner-Only
DROP POLICY IF EXISTS "notification_preferences_owner_all" ON public.notification_preferences;
CREATE POLICY "notification_preferences_owner_all" ON public.notification_preferences
  FOR ALL USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Push Subscriptions RLS: Strictly Owner-Only
DROP POLICY IF EXISTS "push_subscriptions_owner_all" ON public.push_subscriptions;
CREATE POLICY "push_subscriptions_owner_all" ON public.push_subscriptions
  FOR ALL USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Automatic fan-out trigger when a notification row is inserted directly in PostgreSQL
CREATE OR REPLACE FUNCTION public.fan_out_notification_to_users()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.target_uid IS NOT NULL THEN
    INSERT INTO public.user_notifications (user_id, notification_id)
    VALUES (NEW.target_uid, NEW.id)
    ON CONFLICT (user_id, notification_id) DO NOTHING;
  ELSE
    INSERT INTO public.user_notifications (user_id, notification_id)
    SELECT p.id, NEW.id
    FROM public.profiles p
    WHERE p.account_status = 'active'
      AND (NEW.target_state = 'All' OR LOWER(p.state) = LOWER(NEW.target_state))
      AND (NEW.target_district = 'All' OR LOWER(p.district) = LOWER(NEW.target_district))
      AND (
        NEW.target_crop = 'All'
        OR EXISTS (
          SELECT 1 FROM unnest(p.primary_crops) c
          WHERE LOWER(c) = LOWER(NEW.target_crop)
        )
      )
    ON CONFLICT (user_id, notification_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notifications_fan_out ON public.notifications;
CREATE TRIGGER trg_notifications_fan_out
  AFTER INSERT ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.fan_out_notification_to_users();

-- Enable Supabase Realtime publications for instant delivery
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.user_notifications;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;
