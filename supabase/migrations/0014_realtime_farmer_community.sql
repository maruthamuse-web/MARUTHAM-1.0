-- =============================================================================
-- Migration 0014: MARUTHAM Real-Time Farmer Community Network
-- =============================================================================
-- Creates:
--   1. community_profiles (strict non-PII public projection; zero email/phone)
--   2. community_groups (specialized official & farmer-created groups)
--   3. community_group_members (role-based memberships)
--   4. community_posts (feed + group posts, photos/videos, categories, language)
--   5. community_comments (threaded multi-level comments & replies)
--   6. community_reactions (likes / helpful / insightful)
--   7. community_conversations (1-on-1 DMs & group chat channels)
--   8. community_messages (live messaging with reply-to, delivery/read state)
--   9. community_notifications (real-time community activity alerts)
--  10. community_bookmarks (saved posts per farmer)
--  11. community_reports (abuse / unsafe advice moderation queue)
-- Plus strict RLS policies, indexes, triggers, storage buckets, and Realtime.
-- =============================================================================

-- 1. Community Profiles (Public view NEVER exposes email, phone, address, or PIN)
CREATE TABLE IF NOT EXISTS public.community_profiles (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL CHECK (char_length(display_name) BETWEEN 2 AND 80),
  avatar_url TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT '',
  district TEXT NOT NULL DEFAULT '',
  show_location BOOLEAN NOT NULL DEFAULT TRUE,
  preferred_language TEXT NOT NULL DEFAULT 'English',
  farming_experience_years INTEGER NOT NULL DEFAULT 0 CHECK (farming_experience_years BETWEEN 0 AND 90),
  bio TEXT NOT NULL DEFAULT '' CHECK (char_length(bio) <= 600),
  crops_cultivated TEXT[] NOT NULL DEFAULT '{}',
  farming_interests TEXT[] NOT NULL DEFAULT '{}',
  is_agricultural_expert BOOLEAN NOT NULL DEFAULT FALSE,
  show_online_status BOOLEAN NOT NULL DEFAULT TRUE,
  follower_uids UUID[] NOT NULL DEFAULT '{}',
  following_uids UUID[] NOT NULL DEFAULT '{}',
  suspended_until TIMESTAMPTZ,
  suspension_reason TEXT NOT NULL DEFAULT '',
  last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Community Groups
CREATE TABLE IF NOT EXISTS public.community_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 100),
  description TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 1000),
  category TEXT NOT NULL DEFAULT 'Crop Focus',
  region_focus TEXT NOT NULL DEFAULT 'All India',
  crop_focus TEXT NOT NULL DEFAULT '',
  cover_image_url TEXT NOT NULL DEFAULT '',
  is_official BOOLEAN NOT NULL DEFAULT FALSE,
  is_private BOOLEAN NOT NULL DEFAULT FALSE,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  member_count INTEGER NOT NULL DEFAULT 0 CHECK (member_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Community Group Members
CREATE TABLE IF NOT EXISTS public.community_group_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID NOT NULL REFERENCES public.community_groups(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'moderator', 'admin')),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(group_id, user_id)
);

-- 4. Community Posts
CREATE TABLE IF NOT EXISTS public.community_posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  author_uid UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  author_name TEXT NOT NULL CHECK (char_length(author_name) BETWEEN 1 AND 80),
  author_avatar_url TEXT NOT NULL DEFAULT '',
  group_id UUID REFERENCES public.community_groups(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN (
    'Question',
    'Experience & Success Story',
    'Disease & Pest Help',
    'Harvest Update',
    'Irrigation & Fertilizer',
    'Market Information',
    'Government Scheme Info',
    'Healthy Crop',
    'Soil/Water'
  )),
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 2 AND 180),
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 2 AND 5000),
  crop_name TEXT NOT NULL DEFAULT 'General',
  growth_stage TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT '',
  district TEXT NOT NULL DEFAULT '',
  show_location BOOLEAN NOT NULL DEFAULT TRUE,
  language TEXT NOT NULL DEFAULT 'English',
  image_urls TEXT[] NOT NULL DEFAULT '{}',
  video_url TEXT NOT NULL DEFAULT '',
  mentioned_uids UUID[] NOT NULL DEFAULT '{}',
  is_group_announcement BOOLEAN NOT NULL DEFAULT FALSE,
  likes_count INTEGER NOT NULL DEFAULT 0 CHECK (likes_count >= 0),
  comments_count INTEGER NOT NULL DEFAULT 0 CHECK (comments_count >= 0),
  shares_count INTEGER NOT NULL DEFAULT 0 CHECK (shares_count >= 0),
  moderation_status TEXT NOT NULL DEFAULT 'active' CHECK (moderation_status IN ('active', 'flagged', 'removed')),
  moderation_reason TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Community Comments (Nested replies via parent_comment_id)
CREATE TABLE IF NOT EXISTS public.community_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES public.community_posts(id) ON DELETE CASCADE,
  parent_comment_id UUID REFERENCES public.community_comments(id) ON DELETE CASCADE,
  author_uid UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  author_name TEXT NOT NULL CHECK (char_length(author_name) BETWEEN 1 AND 80),
  author_avatar_url TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  mentioned_uids UUID[] NOT NULL DEFAULT '{}',
  moderation_status TEXT NOT NULL DEFAULT 'active' CHECK (moderation_status IN ('active', 'flagged', 'removed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Community Reactions
CREATE TABLE IF NOT EXISTS public.community_reactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES public.community_posts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reaction_type TEXT NOT NULL DEFAULT 'like' CHECK (reaction_type IN ('like', 'helpful', 'celebrate')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(post_id, user_id)
);

-- 7. Community Conversations (1-on-1 Direct & Group Chat)
CREATE TABLE IF NOT EXISTS public.community_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_type TEXT NOT NULL CHECK (conversation_type IN ('direct', 'group')),
  group_id UUID REFERENCES public.community_groups(id) ON DELETE CASCADE,
  participant_uids UUID[] NOT NULL DEFAULT '{}',
  last_message_preview TEXT NOT NULL DEFAULT '',
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Community Messages
CREATE TABLE IF NOT EXISTS public.community_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.community_conversations(id) ON DELETE CASCADE,
  sender_uid UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  sender_name TEXT NOT NULL CHECK (char_length(sender_name) BETWEEN 1 AND 80),
  reply_to_message_id UUID REFERENCES public.community_messages(id) ON DELETE SET NULL,
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 3000),
  media_url TEXT NOT NULL DEFAULT '',
  delivery_status TEXT NOT NULL DEFAULT 'delivered' CHECK (delivery_status IN ('sent', 'delivered', 'read')),
  read_by_uids UUID[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Community Notifications
CREATE TABLE IF NOT EXISTS public.community_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_uid UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  actor_uid UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_name TEXT NOT NULL DEFAULT '',
  event_type TEXT NOT NULL CHECK (event_type IN (
    'post_like',
    'post_comment',
    'comment_reply',
    'direct_message',
    'mention',
    'group_invite',
    'group_announcement',
    'followed_discussion',
    'admin_community_notice'
  )),
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 180),
  message TEXT NOT NULL CHECK (char_length(message) BETWEEN 1 AND 800),
  action_path TEXT NOT NULL DEFAULT '/community',
  related_post_id UUID REFERENCES public.community_posts(id) ON DELETE CASCADE,
  related_group_id UUID REFERENCES public.community_groups(id) ON DELETE CASCADE,
  related_conversation_id UUID REFERENCES public.community_conversations(id) ON DELETE CASCADE,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. Community Bookmarks
CREATE TABLE IF NOT EXISTS public.community_bookmarks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  post_id UUID NOT NULL REFERENCES public.community_posts(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, post_id)
);

-- 11. Community Reports
CREATE TABLE IF NOT EXISTS public.community_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES public.community_posts(id) ON DELETE CASCADE,
  comment_id UUID REFERENCES public.community_comments(id) ON DELETE CASCADE,
  reporter_uid UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reporter_name TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL CHECK (char_length(reason) BETWEEN 3 AND 200),
  details TEXT NOT NULL DEFAULT '' CHECK (char_length(details) <= 1000),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed', 'action_taken', 'dismissed')),
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =============================================================================
-- Indexes
-- =============================================================================
CREATE INDEX IF NOT EXISTS idx_community_profiles_lang_state
  ON public.community_profiles(preferred_language, state, last_active_at DESC);
CREATE INDEX IF NOT EXISTS idx_community_groups_slug
  ON public.community_groups(slug);
CREATE INDEX IF NOT EXISTS idx_community_group_members_user
  ON public.community_group_members(user_id, group_id);
CREATE INDEX IF NOT EXISTS idx_community_posts_feed
  ON public.community_posts(moderation_status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_community_posts_group
  ON public.community_posts(group_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_community_posts_crop_cat
  ON public.community_posts(category, crop_name, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_community_comments_post
  ON public.community_comments(post_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_community_reactions_post
  ON public.community_reactions(post_id, user_id);
CREATE INDEX IF NOT EXISTS idx_community_conversations_participants
  ON public.community_conversations USING GIN (participant_uids);
CREATE INDEX IF NOT EXISTS idx_community_messages_conv
  ON public.community_messages(conversation_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_community_notifications_recipient
  ON public.community_notifications(recipient_uid, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_community_bookmarks_user
  ON public.community_bookmarks(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_community_reports_status
  ON public.community_reports(status, created_at DESC);

-- =============================================================================
-- Updated-At Triggers
-- =============================================================================
DROP TRIGGER IF EXISTS trg_community_profiles_updated ON public.community_profiles;
CREATE TRIGGER trg_community_profiles_updated
  BEFORE UPDATE ON public.community_profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_row_updated_at();

DROP TRIGGER IF EXISTS trg_community_groups_updated ON public.community_groups;
CREATE TRIGGER trg_community_groups_updated
  BEFORE UPDATE ON public.community_groups
  FOR EACH ROW EXECUTE FUNCTION public.set_row_updated_at();

DROP TRIGGER IF EXISTS trg_community_group_members_updated ON public.community_group_members;
CREATE TRIGGER trg_community_group_members_updated
  BEFORE UPDATE ON public.community_group_members
  FOR EACH ROW EXECUTE FUNCTION public.set_row_updated_at();

DROP TRIGGER IF EXISTS trg_community_posts_updated ON public.community_posts;
CREATE TRIGGER trg_community_posts_updated
  BEFORE UPDATE ON public.community_posts
  FOR EACH ROW EXECUTE FUNCTION public.set_row_updated_at();

DROP TRIGGER IF EXISTS trg_community_comments_updated ON public.community_comments;
CREATE TRIGGER trg_community_comments_updated
  BEFORE UPDATE ON public.community_comments
  FOR EACH ROW EXECUTE FUNCTION public.set_row_updated_at();

DROP TRIGGER IF EXISTS trg_community_conversations_updated ON public.community_conversations;
CREATE TRIGGER trg_community_conversations_updated
  BEFORE UPDATE ON public.community_conversations
  FOR EACH ROW EXECUTE FUNCTION public.set_row_updated_at();

DROP TRIGGER IF EXISTS trg_community_messages_updated ON public.community_messages;
CREATE TRIGGER trg_community_messages_updated
  BEFORE UPDATE ON public.community_messages
  FOR EACH ROW EXECUTE FUNCTION public.set_row_updated_at();

DROP TRIGGER IF EXISTS trg_community_reports_updated ON public.community_reports;
CREATE TRIGGER trg_community_reports_updated
  BEFORE UPDATE ON public.community_reports
  FOR EACH ROW EXECUTE FUNCTION public.set_row_updated_at();

-- =============================================================================
-- Row-Level Security (Strict Multi-User Isolation & Privacy)
-- =============================================================================
ALTER TABLE public.community_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.community_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.community_group_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.community_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.community_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.community_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.community_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.community_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.community_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.community_bookmarks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.community_reports ENABLE ROW LEVEL SECURITY;

-- community_profiles: authenticated farmers can view public profiles (NO PII stored here); owner/admin can update
DROP POLICY IF EXISTS "community_profiles_select" ON public.community_profiles;
CREATE POLICY "community_profiles_select" ON public.community_profiles
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "community_profiles_owner_write" ON public.community_profiles;
CREATE POLICY "community_profiles_owner_write" ON public.community_profiles
  FOR ALL USING (auth.uid() = user_id OR public.is_admin())
  WITH CHECK (auth.uid() = user_id OR public.is_admin());

-- community_groups: readable by authenticated farmers (or public non-private groups); creation/admin update restricted
DROP POLICY IF EXISTS "community_groups_select" ON public.community_groups;
CREATE POLICY "community_groups_select" ON public.community_groups
  FOR SELECT USING (
    NOT is_private
    OR public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.community_group_members m
      WHERE m.group_id = id AND m.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "community_groups_insert" ON public.community_groups;
CREATE POLICY "community_groups_insert" ON public.community_groups
  FOR INSERT WITH CHECK (auth.uid() IS NOT NULL AND created_by = auth.uid());

DROP POLICY IF EXISTS "community_groups_update" ON public.community_groups;
CREATE POLICY "community_groups_update" ON public.community_groups
  FOR UPDATE USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.community_group_members m
      WHERE m.group_id = id AND m.user_id = auth.uid() AND m.role IN ('admin', 'moderator')
    )
  );

-- community_group_members: members visible to authenticated farmers; self join/leave or group-admin/platform-admin role updates
DROP POLICY IF EXISTS "community_group_members_select" ON public.community_group_members;
CREATE POLICY "community_group_members_select" ON public.community_group_members
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "community_group_members_insert" ON public.community_group_members;
CREATE POLICY "community_group_members_insert" ON public.community_group_members
  FOR INSERT WITH CHECK (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "community_group_members_delete" ON public.community_group_members;
CREATE POLICY "community_group_members_delete" ON public.community_group_members
  FOR DELETE USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "community_group_members_update" ON public.community_group_members;
CREATE POLICY "community_group_members_update" ON public.community_group_members
  FOR UPDATE USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.community_group_members adm
      WHERE adm.group_id = group_id AND adm.user_id = auth.uid() AND adm.role = 'admin'
    )
  );

-- community_posts: active posts readable; author creates/edits/deletes own; admins moderate
DROP POLICY IF EXISTS "community_posts_select" ON public.community_posts;
CREATE POLICY "community_posts_select" ON public.community_posts
  FOR SELECT USING (
    moderation_status <> 'removed'
    OR author_uid = auth.uid()
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "community_posts_insert" ON public.community_posts;
CREATE POLICY "community_posts_insert" ON public.community_posts
  FOR INSERT WITH CHECK (
    auth.uid() = author_uid
    AND NOT EXISTS (
      SELECT 1 FROM public.community_profiles cp
      WHERE cp.user_id = auth.uid()
        AND cp.suspended_until IS NOT NULL
        AND cp.suspended_until > NOW()
    )
  );

DROP POLICY IF EXISTS "community_posts_update" ON public.community_posts;
CREATE POLICY "community_posts_update" ON public.community_posts
  FOR UPDATE USING (auth.uid() = author_uid OR public.is_admin())
  WITH CHECK (auth.uid() = author_uid OR public.is_admin());

DROP POLICY IF EXISTS "community_posts_delete" ON public.community_posts;
CREATE POLICY "community_posts_delete" ON public.community_posts
  FOR DELETE USING (auth.uid() = author_uid OR public.is_admin());

-- community_comments
DROP POLICY IF EXISTS "community_comments_select" ON public.community_comments;
CREATE POLICY "community_comments_select" ON public.community_comments
  FOR SELECT USING (moderation_status <> 'removed' OR author_uid = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "community_comments_insert" ON public.community_comments;
CREATE POLICY "community_comments_insert" ON public.community_comments
  FOR INSERT WITH CHECK (auth.uid() = author_uid);

DROP POLICY IF EXISTS "community_comments_update" ON public.community_comments;
CREATE POLICY "community_comments_update" ON public.community_comments
  FOR UPDATE USING (auth.uid() = author_uid OR public.is_admin());

DROP POLICY IF EXISTS "community_comments_delete" ON public.community_comments;
CREATE POLICY "community_comments_delete" ON public.community_comments
  FOR DELETE USING (auth.uid() = author_uid OR public.is_admin());

-- community_reactions
DROP POLICY IF EXISTS "community_reactions_select" ON public.community_reactions;
CREATE POLICY "community_reactions_select" ON public.community_reactions
  FOR SELECT USING (TRUE);

DROP POLICY IF EXISTS "community_reactions_owner" ON public.community_reactions;
CREATE POLICY "community_reactions_owner" ON public.community_reactions
  FOR ALL USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- community_conversations: STRICT participant-only access for direct messages; group members for group chats
DROP POLICY IF EXISTS "community_conversations_participants" ON public.community_conversations;
CREATE POLICY "community_conversations_participants" ON public.community_conversations
  FOR ALL USING (
    auth.uid() = ANY(participant_uids)
    OR (
      conversation_type = 'group'
      AND group_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.community_group_members gm
        WHERE gm.group_id = group_id AND gm.user_id = auth.uid()
      )
    )
    OR public.is_admin()
  )
  WITH CHECK (
    auth.uid() = ANY(participant_uids)
    OR public.is_admin()
  );

-- community_messages: STRICT participant-only reads & sender writes
DROP POLICY IF EXISTS "community_messages_select" ON public.community_messages;
CREATE POLICY "community_messages_select" ON public.community_messages
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.community_conversations c
      WHERE c.id = conversation_id
        AND (
          auth.uid() = ANY(c.participant_uids)
          OR (
            c.conversation_type = 'group'
            AND c.group_id IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM public.community_group_members gm
              WHERE gm.group_id = c.group_id AND gm.user_id = auth.uid()
            )
          )
        )
    )
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "community_messages_insert" ON public.community_messages;
CREATE POLICY "community_messages_insert" ON public.community_messages
  FOR INSERT WITH CHECK (
    auth.uid() = sender_uid
    AND EXISTS (
      SELECT 1 FROM public.community_conversations c
      WHERE c.id = conversation_id
        AND (
          auth.uid() = ANY(c.participant_uids)
          OR (
            c.conversation_type = 'group'
            AND c.group_id IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM public.community_group_members gm
              WHERE gm.group_id = c.group_id AND gm.user_id = auth.uid()
            )
          )
        )
    )
  );

DROP POLICY IF EXISTS "community_messages_update" ON public.community_messages;
CREATE POLICY "community_messages_update" ON public.community_messages
  FOR UPDATE USING (
    EXISTS (
      SELECT 1 FROM public.community_conversations c
      WHERE c.id = conversation_id AND auth.uid() = ANY(c.participant_uids)
    )
    OR public.is_admin()
  );

-- community_notifications: recipient-only read/update/delete; admin full
DROP POLICY IF EXISTS "community_notifications_recipient" ON public.community_notifications;
CREATE POLICY "community_notifications_recipient" ON public.community_notifications
  FOR ALL USING (auth.uid() = recipient_uid OR public.is_admin())
  WITH CHECK (auth.uid() = recipient_uid OR public.is_admin());

-- community_bookmarks: strictly owner-only
DROP POLICY IF EXISTS "community_bookmarks_owner" ON public.community_bookmarks;
CREATE POLICY "community_bookmarks_owner" ON public.community_bookmarks
  FOR ALL USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- community_reports: reporter can insert & read own; admins read/update all
DROP POLICY IF EXISTS "community_reports_insert" ON public.community_reports;
CREATE POLICY "community_reports_insert" ON public.community_reports
  FOR INSERT WITH CHECK (auth.uid() = reporter_uid);

DROP POLICY IF EXISTS "community_reports_select" ON public.community_reports;
CREATE POLICY "community_reports_select" ON public.community_reports
  FOR SELECT USING (auth.uid() = reporter_uid OR public.is_admin());

DROP POLICY IF EXISTS "community_reports_admin_update" ON public.community_reports;
CREATE POLICY "community_reports_admin_update" ON public.community_reports
  FOR UPDATE USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- =============================================================================
-- Realtime Publication Additions
-- =============================================================================
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.community_posts; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.community_comments; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.community_reactions; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.community_messages; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.community_notifications; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.community_groups; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.community_group_members; EXCEPTION WHEN duplicate_object THEN NULL; END;
  END IF;
END $$;

-- =============================================================================
-- Supabase Storage Buckets & Strict Path/MIME Policies
-- =============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  (
    'community-media',
    'community-media',
    TRUE,
    20971520,
    ARRAY['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm']
  ),
  (
    'community-avatars',
    'community-avatars',
    TRUE,
    4194304,
    ARRAY['image/jpeg', 'image/png', 'image/webp']
  )
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "community_media_public_read" ON storage.objects;
CREATE POLICY "community_media_public_read" ON storage.objects
  FOR SELECT USING (bucket_id IN ('community-media', 'community-avatars'));

DROP POLICY IF EXISTS "community_media_owner_upload" ON storage.objects;
CREATE POLICY "community_media_owner_upload" ON storage.objects
  FOR INSERT WITH CHECK (
    bucket_id IN ('community-media', 'community-avatars')
    AND auth.uid() IS NOT NULL
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "community_media_owner_delete" ON storage.objects;
CREATE POLICY "community_media_owner_delete" ON storage.objects
  FOR DELETE USING (
    bucket_id IN ('community-media', 'community-avatars')
    AND ((storage.foldername(name))[1] = auth.uid()::text OR public.is_admin())
  );

-- =============================================================================
-- Official Platform Communities Seed (Marked Official; Zero Fake Farmers)
-- =============================================================================
INSERT INTO public.community_groups (slug, name, description, category, region_focus, crop_focus, is_official)
VALUES
  ('rice-farmers', 'Rice Farmers', 'Official paddy and rice growers community covering SRI cultivation, nursery care, and water management.', 'Crop Focus', 'All India', 'Rice', TRUE),
  ('wheat-farmers', 'Wheat Farmers', 'Official Rabi wheat growers discussion on timely sowing, rust surveillance, and nutrient balancing.', 'Crop Focus', 'North & Central India', 'Wheat', TRUE),
  ('vegetable-farmers', 'Vegetable Farmers', 'Official horticulture group for tomato, brinjal, okra, chilli, and leafy crop producers.', 'Crop Focus', 'All India', 'Vegetables', TRUE),
  ('fruit-farmers', 'Fruit Farmers', 'Official orchard and perennial fruit growers community covering mango, banana, citrus, and pomegranate.', 'Crop Focus', 'All India', 'Fruits', TRUE),
  ('organic-farming', 'Organic Farming', 'Official natural and organic farming network sharing bio-inputs, composting, and Jeevamrutham practices.', 'Practice & Method', 'All India', 'Organic', TRUE),
  ('dairy-farming', 'Dairy Farming', 'Official livestock and green fodder management community for small and marginal dairy farmers.', 'Allied Farming', 'All India', 'Dairy & Fodder', TRUE),
  ('smart-irrigation', 'Smart Irrigation', 'Official drip, sprinkler, and sensor-driven water scheduling community for water-efficient farms.', 'Technology & Water', 'All India', 'Irrigation', TRUE),
  ('soil-health', 'Soil Health', 'Official soil testing, organic carbon restoration, micronutrient correction, and pH management group.', 'Soil & Nutrition', 'All India', 'Soil Health', TRUE),
  ('crop-disease-help', 'Crop Disease Help', 'Official peer and advisor triage desk for early leaf symptoms, fungal blights, and IPM diagnostics.', 'Plant Protection', 'All India', 'Crop Protection', TRUE),
  ('karnataka-farmers', 'Karnataka Farmers', 'Official state discussion forum for Karnataka districts covering Kharif, Rabi, and FPO networks.', 'Regional Hub', 'Karnataka', 'Regional', TRUE),
  ('tamil-nadu-farmers', 'Tamil Nadu Farmers', 'Official state discussion forum for Tamil Nadu farmers across Kuruvai, Samba, and Thaladi seasons.', 'Regional Hub', 'Tamil Nadu', 'Regional', TRUE),
  ('maharashtra-farmers', 'Maharashtra Farmers', 'Official state discussion forum for Maharashtra growers sharing cotton, soybean, sugarcane, and onion updates.', 'Regional Hub', 'Maharashtra', 'Regional', TRUE)
ON CONFLICT (slug) DO NOTHING;
