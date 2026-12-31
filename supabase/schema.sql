-- ============================================================================
-- NEXTGEN SOCIAL — Complete PostgreSQL / Supabase Production Database Schema
-- Includes all core relational tables, indexes, constraints, referral helper
-- functions, and Row Level Security (RLS) policies.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. USERS
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE,
  phone TEXT UNIQUE,
  password_hash TEXT NOT NULL,
  auth_provider TEXT NOT NULL DEFAULT 'email' CHECK (auth_provider IN ('email', 'phone', 'google')),
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  is_suspended BOOLEAN NOT NULL DEFAULT FALSE,
  suspension_reason TEXT DEFAULT '',
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  terms_accepted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  privacy_accepted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. PROFILES
CREATE TABLE IF NOT EXISTS profiles (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  username TEXT NOT NULL UNIQUE,
  bio TEXT DEFAULT '',
  location TEXT DEFAULT '',
  dob DATE,
  avatar_url TEXT DEFAULT '',
  cover_url TEXT DEFAULT '',
  is_private BOOLEAN NOT NULL DEFAULT FALSE,
  referral_code TEXT NOT NULL UNIQUE,
  referred_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_profiles_username ON profiles(username);
CREATE INDEX IF NOT EXISTS idx_profiles_referral_code ON profiles(referral_code);

-- 3. POSTS
CREATE TABLE IF NOT EXISTS posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content TEXT NOT NULL DEFAULT '',
  background_style TEXT,
  visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'friends', 'private')),
  hashtags TEXT[] NOT NULL DEFAULT '{}',
  share_of_post_id UUID REFERENCES posts(id) ON DELETE SET NULL,
  share_count INT NOT NULL DEFAULT 0,
  view_count INT NOT NULL DEFAULT 0,
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_posts_author ON posts(author_id);
CREATE INDEX IF NOT EXISTS idx_posts_created_at ON posts(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_posts_hashtags ON posts USING GIN(hashtags);

-- 4. POST MEDIA
CREATE TABLE IF NOT EXISTS post_media (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  media_type TEXT NOT NULL CHECK (media_type IN ('image', 'video')),
  mime_type TEXT NOT NULL,
  size_bytes BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. COMMENTS
CREATE TABLE IF NOT EXISTS comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  parent_comment_id UUID REFERENCES comments(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_comments_post ON comments(post_id, created_at);

-- 6. REACTIONS
CREATE TABLE IF NOT EXISTS reactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  target_type TEXT NOT NULL CHECK (target_type IN ('post', 'comment')),
  target_id UUID NOT NULL,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('like', 'love', 'haha', 'wow', 'sad', 'angry')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (target_type, target_id, user_id)
);

-- 7. SAVED POSTS
CREATE TABLE IF NOT EXISTS saved_posts (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, post_id)
);

-- 8. FOLLOWERS
CREATE TABLE IF NOT EXISTS followers (
  follower_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  following_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (follower_id <> following_id),
  PRIMARY KEY (follower_id, following_id)
);

CREATE INDEX IF NOT EXISTS idx_followers_following ON followers(following_id);

-- 9. FRIEND REQUESTS
CREATE TABLE IF NOT EXISTS friend_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  from_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (from_user_id <> to_user_id)
);

-- 10. FRIENDSHIPS
CREATE TABLE IF NOT EXISTS friendships (
  user_a_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_b_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (user_a_id < user_b_id),
  PRIMARY KEY (user_a_id, user_b_id)
);

-- 11. BLOCKED USERS
CREATE TABLE IF NOT EXISTS blocked_users (
  blocker_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (blocker_id <> blocked_id),
  PRIMARY KEY (blocker_id, blocked_id)
);

-- 12. STORIES (24H Expiration)
CREATE TABLE IF NOT EXISTS stories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  media_url TEXT,
  media_type TEXT NOT NULL CHECK (media_type IN ('image', 'video', 'text')),
  caption TEXT DEFAULT '',
  background_style TEXT,
  privacy TEXT NOT NULL DEFAULT 'public' CHECK (privacy IN ('public', 'friends')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours')
);

CREATE INDEX IF NOT EXISTS idx_stories_expires ON stories(expires_at);

-- 13. STORY VIEWS
CREATE TABLE IF NOT EXISTS story_views (
  story_id UUID NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  viewer_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  viewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (story_id, viewer_id)
);

-- 14. CONVERSATIONS & MEMBERS
CREATE TABLE IF NOT EXISTS conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  is_group BOOLEAN NOT NULL DEFAULT FALSE,
  title TEXT DEFAULT '',
  avatar_url TEXT DEFAULT '',
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS conversation_members (
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (conversation_id, user_id)
);

-- 15. MESSAGES
CREATE TABLE IF NOT EXISTS messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL DEFAULT 'text' CHECK (type IN ('text', 'image', 'video', 'voice')),
  text TEXT DEFAULT '',
  media_url TEXT,
  reply_to_message_id UUID REFERENCES messages(id) ON DELETE SET NULL,
  reactions JSONB NOT NULL DEFAULT '{}'::jsonb,
  status_by_user JSONB NOT NULL DEFAULT '{}'::jsonb,
  deleted_for_all BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id, created_at);

-- 16. NOTIFICATIONS
CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at DESC);

-- 17. REFERRALS & REWARDS
CREATE TABLE IF NOT EXISTS referrals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  referrer_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  referred_user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  referral_code_used TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'qualified', 'rejected', 'fraud_review')),
  ip_hint TEXT DEFAULT '',
  fraud_flag TEXT,
  qualified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (referrer_id <> referred_user_id)
);

CREATE TABLE IF NOT EXISTS referral_rewards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  referral_id UUID NOT NULL UNIQUE REFERENCES referrals(id) ON DELETE CASCADE,
  referrer_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'paid', 'rejected')),
  note TEXT DEFAULT '',
  approved_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 18. MONETIZATION & WITHDRAWALS
CREATE TABLE IF NOT EXISTS monetization_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'needs_info', 'suspended')),
  notes TEXT DEFAULT '',
  admin_note TEXT DEFAULT '',
  followers_at_apply INT NOT NULL DEFAULT 0,
  reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS creator_earnings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('ad_share', 'referral_bonus', 'adjustment')),
  amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'available', 'paid')),
  eligible_ad_views INT NOT NULL DEFAULT 0,
  description TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS withdrawal_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  method TEXT NOT NULL,
  account_details TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'paid', 'rejected')),
  transaction_ref TEXT DEFAULT '',
  reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 19. ADVERTISING
CREATE TABLE IF NOT EXISTS ad_campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  advertiser_name TEXT NOT NULL,
  title TEXT NOT NULL,
  objective TEXT DEFAULT '',
  budget NUMERIC(12, 2) NOT NULL DEFAULT 0,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'ended')),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS advertisements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id UUID NOT NULL REFERENCES ad_campaigns(id) ON DELETE CASCADE,
  placement TEXT NOT NULL CHECK (placement IN ('feed', 'video', 'sponsored', 'banner')),
  title TEXT NOT NULL,
  body TEXT DEFAULT '',
  media_url TEXT DEFAULT '',
  cta_label TEXT DEFAULT 'Learn More',
  cta_url TEXT NOT NULL,
  impressions BIGINT NOT NULL DEFAULT 0,
  clicks BIGINT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'ended')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 20. REPORTS, ADMIN ROLES, AUDIT LOGS, SETTINGS
CREATE TABLE IF NOT EXISTS reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL CHECK (target_type IN ('post', 'comment', 'user', 'message')),
  target_id UUID NOT NULL,
  reason TEXT NOT NULL,
  details TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  resolution_note TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS admin_roles (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('super_admin', 'admin', 'moderator')),
  granted_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id UUID REFERENCES users(id) ON DELETE SET NULL,
  admin_email TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  details TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS app_settings (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  app_name TEXT NOT NULL DEFAULT 'NEXTGEN SOCIAL',
  app_logo_url TEXT DEFAULT '',
  referral_reward_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.50,
  referral_require_verification BOOLEAN NOT NULL DEFAULT TRUE,
  monetization_min_followers INT NOT NULL DEFAULT 1000,
  monetization_currency TEXT NOT NULL DEFAULT 'USD',
  community_guidelines TEXT DEFAULT '',
  announcement_banner TEXT DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Enable Row Level Security (RLS) on private user tables
ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE conversation_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE withdrawal_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_audit_logs ENABLE ROW LEVEL SECURITY;

-- Example RLS Policies (Supabase auth.uid())
CREATE POLICY "Participants can view own conversation messages"
  ON messages FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM conversation_members cm
      WHERE cm.conversation_id = messages.conversation_id
        AND cm.user_id = auth.uid()
    )
  );

CREATE POLICY "Users read own notifications"
  ON notifications FOR SELECT
  USING (user_id = auth.uid());

CREATE POLICY "Admins only audit logs"
  ON admin_audit_logs FOR SELECT
  USING (
    EXISTS (SELECT 1 FROM admin_roles ar WHERE ar.user_id = auth.uid())
  );

-- ============================================================================
-- ADVANCED MASTER FEATURES MIGRATION (Boost, Stories Music, Calls, Customization)
-- ============================================================================

-- Extended columns for existing tables
ALTER TABLE posts
  ADD COLUMN IF NOT EXISTS client_request_id TEXT,
  ADD COLUMN IF NOT EXISTS post_type TEXT NOT NULL DEFAULT 'standard' CHECK (post_type IN ('standard', 'profile_photo'));
CREATE UNIQUE INDEX IF NOT EXISTS idx_posts_author_client_req
  ON posts(author_id, client_request_id) WHERE client_request_id IS NOT NULL;

ALTER TABLE stories
  DROP CONSTRAINT IF EXISTS stories_privacy_check;
ALTER TABLE stories
  ADD CONSTRAINT stories_privacy_check CHECK (privacy IN ('public', 'friends', 'private')),
  ADD COLUMN IF NOT EXISTS music_track JSONB;

ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS description TEXT DEFAULT '';

ALTER TABLE messages
  DROP CONSTRAINT IF EXISTS messages_type_check;
ALTER TABLE messages
  ADD CONSTRAINT messages_type_check
    CHECK (type IN ('text', 'image', 'video', 'voice', 'post_share', 'story_reply', 'call')),
  ADD COLUMN IF NOT EXISTS shared_post_id UUID REFERENCES posts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS story_ref JSONB,
  ADD COLUMN IF NOT EXISTS forwarded_from TEXT;

ALTER TABLE app_settings
  ADD COLUMN IF NOT EXISTS app_icon_url TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS splash_screen_url TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS primary_color TEXT NOT NULL DEFAULT '#185ADB',
  ADD COLUMN IF NOT EXISTS secondary_color TEXT NOT NULL DEFAULT '#0A1931',
  ADD COLUMN IF NOT EXISTS background_color TEXT NOT NULL DEFAULT '#F2F4F8',
  ADD COLUMN IF NOT EXISTS app_description TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS website_url TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS support_email TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS contact_number TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS default_profile_pic_url TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS default_cover_photo_url TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS login_headline TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS login_subtitle TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS register_headline TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS register_subtitle TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS maintenance_mode BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS features JSONB NOT NULL DEFAULT '{"stories":true,"referrals":true,"postBoost":true,"monetization":true,"voiceCalls":true,"groupChats":true}'::jsonb;

-- 21. PROFILE PHOTO HISTORY
CREATE TABLE IF NOT EXISTS profile_photo_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  image_url TEXT NOT NULL,
  caption TEXT DEFAULT '',
  post_id UUID REFERENCES posts(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 22. UNIQUE POST VIEWS
CREATE TABLE IF NOT EXISTS post_views (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  viewer_key TEXT NOT NULL,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (post_id, viewer_key)
);

CREATE INDEX IF NOT EXISTS idx_post_views_post ON post_views(post_id);

-- 23. POST SHARES AUDIT
CREATE TABLE IF NOT EXISTS post_shares (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('timeline', 'messenger', 'group', 'copy_link', 'external')),
  target_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 24. MESSENGER SETTINGS
CREATE TABLE IF NOT EXISTS messenger_settings (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  show_active_status BOOLEAN NOT NULL DEFAULT TRUE,
  show_last_seen BOOLEAN NOT NULL DEFAULT TRUE,
  allow_message_requests BOOLEAN NOT NULL DEFAULT TRUE,
  notifications_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  sound_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  chat_theme TEXT NOT NULL DEFAULT 'cobalt' CHECK (chat_theme IN ('cobalt', 'slate', 'ocean', 'emerald', 'sunset')),
  pinned_conversation_ids TEXT[] NOT NULL DEFAULT '{}',
  muted_conversation_ids TEXT[] NOT NULL DEFAULT '{}',
  archived_conversation_ids TEXT[] NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 25. VOICE & VIDEO CALL HISTORY
CREATE TABLE IF NOT EXISTS call_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  caller_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  receiver_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  call_type TEXT NOT NULL CHECK (call_type IN ('audio', 'video')),
  status TEXT NOT NULL CHECK (status IN ('answered', 'missed', 'rejected', 'ended')),
  duration_sec INT NOT NULL DEFAULT 0,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_call_history_users ON call_history(caller_id, receiver_id, started_at DESC);

-- 26. REFERRAL WITHDRAWALS (bKash / Nagad)
CREATE TABLE IF NOT EXISTS referral_withdrawals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_code TEXT NOT NULL UNIQUE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  method TEXT NOT NULL CHECK (method IN ('bKash', 'Nagad')),
  account_number TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'paid', 'rejected')),
  transaction_ref TEXT DEFAULT '',
  reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 27. PAID POST BOOST SYSTEM
CREATE TABLE IF NOT EXISTS boost_packages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  duration_days INT NOT NULL CHECK (duration_days > 0),
  price NUMERIC(12, 2) NOT NULL CHECK (price > 0),
  currency TEXT NOT NULL DEFAULT 'BDT',
  estimated_reach TEXT NOT NULL,
  description TEXT DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS boost_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_code TEXT NOT NULL UNIQUE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  package_id UUID NOT NULL REFERENCES boost_packages(id),
  package_name TEXT NOT NULL,
  duration_days INT NOT NULL,
  target_audience TEXT DEFAULT '',
  estimated_reach TEXT DEFAULT '',
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL DEFAULT 'BDT',
  payment_method TEXT NOT NULL CHECK (payment_method IN ('bKash', 'Nagad')),
  sender_number TEXT NOT NULL,
  transaction_id TEXT NOT NULL UNIQUE,
  screenshot_url TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'expired', 'stopped')),
  rejection_reason TEXT DEFAULT '',
  reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  starts_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_boost_requests_status ON boost_requests(status, created_at DESC);

CREATE TABLE IF NOT EXISTS active_boosts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  boost_request_id UUID NOT NULL UNIQUE REFERENCES boost_requests(id) ON DELETE CASCADE,
  post_id UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  starts_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'stopped'))
);

-- 28. PAYMENT SETTINGS (bKash / Nagad)
CREATE TABLE IF NOT EXISTS payment_settings (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  bkash_number TEXT NOT NULL DEFAULT '01930230434',
  nagad_number TEXT NOT NULL DEFAULT '01930230434',
  instructions TEXT DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- RLS Policies for new private tables
ALTER TABLE messenger_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE call_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE referral_withdrawals ENABLE ROW LEVEL SECURITY;
ALTER TABLE boost_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users manage own messenger settings"
  ON messenger_settings FOR ALL
  USING (user_id = auth.uid());

CREATE POLICY "Participants view own call history"
  ON call_history FOR SELECT
  USING (caller_id = auth.uid() OR receiver_id = auth.uid());

CREATE POLICY "Users view own referral withdrawals"
  ON referral_withdrawals FOR SELECT
  USING (user_id = auth.uid());

CREATE POLICY "Users view own boost requests"
  ON boost_requests FOR SELECT
  USING (user_id = auth.uid());

-- =====================================================================
-- 29. VOICE MESSAGES (Participant-only audio metadata)
-- =====================================================================
CREATE TABLE IF NOT EXISTS voice_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID NOT NULL UNIQUE REFERENCES messages(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'audio/webm',
  duration_sec NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (duration_sec >= 0),
  waveform_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  file_size_bytes BIGINT NOT NULL DEFAULT 0 CHECK (file_size_bytes >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_voice_messages_conv ON voice_messages(conversation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_voice_messages_sender ON voice_messages(sender_id);

-- =====================================================================
-- 30. VOICE CALLS (Authoritative WebRTC call session state)
-- =====================================================================
CREATE TABLE IF NOT EXISTS voice_calls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
  caller_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  receiver_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  call_type TEXT NOT NULL CHECK (call_type IN ('audio', 'video')),
  status TEXT NOT NULL DEFAULT 'ringing' CHECK (status IN ('ringing', 'connected', 'ended', 'missed', 'rejected', 'cancelled', 'unavailable')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  answered_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  duration_sec INT NOT NULL DEFAULT 0 CHECK (duration_sec >= 0),
  end_reason TEXT DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_voice_calls_caller ON voice_calls(caller_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_voice_calls_receiver ON voice_calls(receiver_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_voice_calls_status ON voice_calls(status);

-- =====================================================================
-- 31. CALL PARTICIPANTS
-- =====================================================================
CREATE TABLE IF NOT EXISTS call_participants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  call_id UUID NOT NULL REFERENCES voice_calls(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('caller', 'receiver', 'member')),
  state TEXT NOT NULL DEFAULT 'invited' CHECK (state IN ('invited', 'ringing', 'joined', 'left', 'declined', 'missed', 'unavailable')),
  joined_at TIMESTAMPTZ,
  left_at TIMESTAMPTZ,
  muted BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (call_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_call_participants_user ON call_participants(user_id, state);

-- =====================================================================
-- 32. CALL SIGNALS (SDP offer/answer & ICE candidate log)
-- =====================================================================
CREATE TABLE IF NOT EXISTS call_signals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  call_id UUID NOT NULL REFERENCES voice_calls(id) ON DELETE CASCADE,
  from_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  signal_type TEXT NOT NULL CHECK (signal_type IN ('offer', 'answer', 'ice', 'accept', 'reject', 'cancel', 'end', 'unavailable')),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_call_signals_call ON call_signals(call_id, created_at ASC);

-- =====================================================================
-- 33. USER AUDIO & CALLING SETTINGS
-- =====================================================================
CREATE TABLE IF NOT EXISTS user_audio_settings (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  incoming_call_sound BOOLEAN NOT NULL DEFAULT TRUE,
  ringtone_id TEXT NOT NULL DEFAULT 'classic' CHECK (ringtone_id IN ('classic', 'pulse', 'chime', 'silent')),
  ringtone_volume INT NOT NULL DEFAULT 80 CHECK (ringtone_volume BETWEEN 0 AND 100),
  vibration_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  speaker_preference TEXT NOT NULL DEFAULT 'earpiece' CHECK (speaker_preference IN ('earpiece', 'speaker')),
  bluetooth_preferred BOOLEAN NOT NULL DEFAULT TRUE,
  call_privacy TEXT NOT NULL DEFAULT 'everyone' CHECK (call_privacy IN ('everyone', 'friends', 'nobody')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =====================================================================
-- 34. NOTIFICATION PREFERENCES
-- =====================================================================
CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  push_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  message_sound_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  call_notifications_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  missed_call_alerts BOOLEAN NOT NULL DEFAULT TRUE,
  story_reaction_alerts BOOLEAN NOT NULL DEFAULT TRUE,
  fcm_token TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =====================================================================
-- 35. USER PRESENCE (Real-time online status & last seen)
-- =====================================================================
CREATE TABLE IF NOT EXISTS user_presence (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  is_online BOOLEAN NOT NULL DEFAULT FALSE,
  show_active_status BOOLEAN NOT NULL DEFAULT TRUE,
  show_last_seen BOOLEAN NOT NULL DEFAULT TRUE,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  active_device TEXT DEFAULT 'web',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- RLS Policies for Audio, Calling & Presence tables
ALTER TABLE voice_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE voice_calls ENABLE ROW LEVEL SECURITY;
ALTER TABLE call_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE call_signals ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_audio_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_presence ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Conversation participants read voice messages"
  ON voice_messages FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM conversation_members cm
      WHERE cm.conversation_id = voice_messages.conversation_id
        AND cm.user_id = auth.uid()
    )
  );

CREATE POLICY "Sender inserts own voice messages"
  ON voice_messages FOR INSERT
  WITH CHECK (
    sender_id = auth.uid() AND
    EXISTS (
      SELECT 1 FROM conversation_members cm
      WHERE cm.conversation_id = voice_messages.conversation_id
        AND cm.user_id = auth.uid()
    )
  );

CREATE POLICY "Call participants view voice calls"
  ON voice_calls FOR SELECT
  USING (caller_id = auth.uid() OR receiver_id = auth.uid());

CREATE POLICY "Call participants view participant rows"
  ON call_participants FOR SELECT
  USING (
    user_id = auth.uid() OR
    EXISTS (
      SELECT 1 FROM call_participants cp2
      WHERE cp2.call_id = call_participants.call_id
        AND cp2.user_id = auth.uid()
    )
  );

CREATE POLICY "Call participants read own call signals"
  ON call_signals FOR SELECT
  USING (from_user_id = auth.uid() OR to_user_id = auth.uid());

CREATE POLICY "Users manage own audio settings"
  ON user_audio_settings FOR ALL
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users manage own notification preferences"
  ON notification_preferences FOR ALL
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "Authenticated users read visible presence"
  ON user_presence FOR SELECT
  USING (auth.uid() IS NOT NULL AND (show_active_status = TRUE OR user_id = auth.uid()));

CREATE POLICY "Users update own presence"
  ON user_presence FOR ALL
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- =====================================================================
-- SUPABASE STORAGE PRIVATE BUCKET FOR VOICE MESSAGES (Recommended)
-- Create private bucket: `voice-messages` (public = FALSE)
-- Upload path convention: `{conversation_id}/{sender_id}/{filename}`
-- Example Storage RLS policy (run in Supabase SQL Editor after bucket creation):
--
-- CREATE POLICY "Participants read voice audio"
--   ON storage.objects FOR SELECT
--   USING (
--     bucket_id = 'voice-messages' AND
--     EXISTS (
--       SELECT 1 FROM conversation_members cm
--       WHERE cm.conversation_id::text = (storage.foldername(name))[1]
--         AND cm.user_id = auth.uid()
--     )
--   );
--
-- CREATE POLICY "Participants upload voice audio"
--   ON storage.objects FOR INSERT
--   WITH CHECK (
--     bucket_id = 'voice-messages' AND
--     (storage.foldername(name))[2] = auth.uid()::text AND
--     EXISTS (
--       SELECT 1 FROM conversation_members cm
--       WHERE cm.conversation_id::text = (storage.foldername(name))[1]
--         AND cm.user_id = auth.uid()
--     )
--   );
-- =====================================================================

-- =====================================================================
-- 36. ADMIN-CURATED MUSIC LIBRARY (Stories & Posts)
-- =====================================================================
CREATE TABLE IF NOT EXISTS music_library (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  artist TEXT NOT NULL DEFAULT 'NextGen Music',
  category TEXT NOT NULL DEFAULT 'Trending',
  duration_sec INT NOT NULL DEFAULT 30 CHECK (duration_sec BETWEEN 1 AND 600),
  audio_url TEXT,
  cover_url TEXT,
  bpm INT,
  scale_notes_json JSONB,
  allow_in_stories BOOLEAN NOT NULL DEFAULT TRUE,
  allow_in_posts BOOLEAN NOT NULL DEFAULT TRUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_built_in BOOLEAN NOT NULL DEFAULT FALSE,
  added_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE posts ADD COLUMN IF NOT EXISTS music_track_json JSONB;

CREATE INDEX IF NOT EXISTS idx_music_library_active ON music_library(is_active, allow_in_stories, allow_in_posts);

ALTER TABLE music_library ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone reads active music library tracks"
  ON music_library FOR SELECT
  USING (is_active = TRUE);

CREATE POLICY "Admins manage music library"
  ON music_library FOR ALL
  USING (
    EXISTS (SELECT 1 FROM users u WHERE u.id = auth.uid() AND u.role = 'admin')
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM users u WHERE u.id = auth.uid() AND u.role = 'admin')
  );

