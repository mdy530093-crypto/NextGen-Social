import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  BoostPackage,
  MessengerSettings,
  PostVisibility,
  ReactionType,
  StoryMusicTrack,
  StoryPrivacy,
} from '../src/types.ts';

export interface DbUser {
  id: string;
  email: string;
  phone: string;
  passwordHash: string;
  passwordSalt: string;
  authProvider: 'email' | 'phone' | 'google';
  isVerified: boolean;
  isSuspended: boolean;
  suspensionReason: string;
  role: 'user' | 'admin';
  otpHash: string | null;
  otpExpiresAt: string | null;
  resetTokenHash: string | null;
  resetExpiresAt: string | null;
  termsAcceptedAt: string;
  privacyAcceptedAt: string;
  lastSeen: string;
  createdAt: string;
}

export interface DbProfile {
  userId: string;
  name: string;
  username: string;
  bio: string;
  location: string;
  dob: string;
  avatarUrl: string;
  coverUrl: string;
  isPrivate: boolean;
  referralCode: string;
  referredByUserId: string | null;
}

export interface DbProfilePhotoHistory {
  id: string;
  userId: string;
  url: string;
  caption: string;
  createdAt: string;
}

export interface DbPost {
  id: string;
  authorId: string;
  content: string;
  backgroundStyle: string | null;
  visibility: PostVisibility;
  hashtags: string[];
  shareOfPostId: string | null;
  shareCount: number;
  viewCount: number;
  postType?: 'standard' | 'profile_photo';
  musicTrack?: StoryMusicTrack | null;
  clientRequestId?: string | null;
  isDeleted: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DbMusicTrack extends StoryMusicTrack {
  allowInStories: boolean;
  allowInPosts: boolean;
  isActive: boolean;
  isBuiltIn?: boolean;
  addedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface DbPostMedia {
  id: string;
  postId: string;
  url: string;
  mediaType: 'image' | 'video';
  mimeType: string;
  sizeBytes: number;
  altText?: string;
  createdAt: string;
}

export interface DbPostView {
  postId: string;
  viewerKey: string; // userId or anonymous key
  totalHits: number;
  firstViewedAt: string;
  lastViewedAt: string;
}

export interface DbPostShare {
  id: string;
  postId: string;
  userId: string;
  channel: 'timeline' | 'messenger' | 'group' | 'external' | 'copy_link';
  targetId: string | null;
  createdAt: string;
}

export interface DbComment {
  id: string;
  postId: string;
  authorId: string;
  parentCommentId: string | null;
  content: string;
  isDeleted: boolean;
  createdAt: string;
}

export interface DbReaction {
  id: string;
  targetType: 'post' | 'comment';
  targetId: string;
  userId: string;
  type: ReactionType;
  createdAt: string;
}

export interface DbSavedPost {
  userId: string;
  postId: string;
  createdAt: string;
}

export interface DbFollower {
  followerId: string;
  followingId: string;
  createdAt: string;
}

export interface DbFriendRequest {
  id: string;
  fromUserId: string;
  toUserId: string;
  status: 'pending' | 'accepted' | 'rejected';
  createdAt: string;
  updatedAt: string;
}

export interface DbFriendship {
  userAId: string;
  userBId: string;
  createdAt: string;
}

export interface DbBlockedUser {
  blockerId: string;
  blockedId: string;
  createdAt: string;
}

export interface DbStory {
  id: string;
  authorId: string;
  mediaUrl: string | null;
  mediaType: 'image' | 'video' | 'text';
  caption: string;
  backgroundStyle: string | null;
  privacy: StoryPrivacy;
  musicTrack: StoryMusicTrack | null;
  createdAt: string;
  expiresAt: string;
}

export interface DbStoryView {
  storyId: string;
  viewerId: string;
  viewedAt: string;
}

export interface DbStoryReaction {
  id: string;
  storyId: string;
  userId: string;
  emoji: string;
  replyText: string;
  createdAt: string;
}

export interface DbConversation {
  id: string;
  isGroup: boolean;
  title: string;
  description: string;
  avatarUrl: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface DbConversationMember {
  conversationId: string;
  userId: string;
  role: 'admin' | 'member';
  joinedAt: string;
  lastReadAt: string;
}

export interface DbMessage {
  id: string;
  conversationId: string;
  senderId: string;
  type: 'text' | 'image' | 'video' | 'voice' | 'post_share' | 'story_reply' | 'call';
  text: string;
  mediaUrl: string | null;
  sharedPostId?: string | null;
  storyRef?: { storyId: string; caption: string; mediaUrl: string | null } | null;
  voiceMeta?: { durationSec: number; waveform: number[]; mimeType: string } | null;
  replyToMessageId: string | null;
  forwardedFrom?: string | null;
  reactions: Record<string, string>;
  statusByUser: Record<string, 'sent' | 'delivered' | 'seen'>;
  deletedForAll: boolean;
  createdAt: string;
}

export interface DbVoiceMessage {
  id: string;
  messageId: string;
  conversationId: string;
  senderId: string;
  audioUrl: string;
  filename: string;
  mimeType: string;
  durationSec: number;
  waveform: number[];
  createdAt: string;
}

export interface DbVoiceCall {
  id: string;
  conversationId: string;
  callerId: string;
  receiverId: string;
  callType: 'audio' | 'video';
  status: 'ringing' | 'answered' | 'rejected' | 'missed' | 'ended' | 'unavailable';
  startedAt: string;
  answeredAt: string | null;
  endedAt: string | null;
  durationSec: number;
}

export interface DbCallSignal {
  id: string;
  callId: string | null;
  conversationId: string;
  fromUserId: string;
  toUserId: string;
  signalType: string;
  createdAt: string;
}

export interface DbCallParticipant {
  callId: string;
  userId: string;
  role: 'caller' | 'receiver';
  joinedAt: string;
  leftAt: string | null;
}

export interface DbMessengerSettings extends MessengerSettings {
  userId: string;
  updatedAt: string;
}

export interface DbCallHistory {
  id: string;
  conversationId: string;
  callerId: string;
  receiverId: string;
  callType: 'audio' | 'video';
  status: 'answered' | 'missed' | 'rejected' | 'ended';
  durationSec: number;
  startedAt: string;
  endedAt: string;
}

export interface DbNotification {
  id: string;
  userId: string;
  type:
    | 'follow'
    | 'friend_request'
    | 'friend_accept'
    | 'reaction'
    | 'comment'
    | 'reply'
    | 'share'
    | 'message'
    | 'story_reaction'
    | 'referral'
    | 'monetization'
    | 'boost'
    | 'call'
    | 'announcement';
  actorId: string | null;
  title: string;
  body: string;
  entityType: string | null;
  entityId: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface DbReferral {
  id: string;
  referrerId: string;
  referredUserId: string;
  referralCodeUsed: string;
  status: 'pending' | 'qualified' | 'rejected' | 'fraud_review';
  ipHint: string;
  fraudFlag: string | null;
  qualifiedAt: string | null;
  createdAt: string;
}

export interface DbReferralReward {
  id: string;
  referralId: string;
  referrerId: string;
  amount: number;
  status: 'pending' | 'approved' | 'paid' | 'rejected';
  note: string;
  approvedBy: string | null;
  createdAt: string;
}

export interface DbReferralWithdrawal {
  id: string;
  requestCode: string;
  userId: string;
  amount: number;
  method: 'bKash' | 'Nagad';
  accountNumber: string;
  status: 'pending' | 'approved' | 'paid' | 'rejected';
  transactionRef: string;
  reviewedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DbBoostRequest {
  id: string;
  requestCode: string;
  userId: string;
  postId: string;
  packageId: string;
  packageName: string;
  durationDays: number;
  targetAudience: string;
  estimatedReach: string;
  amount: number;
  currency: string;
  paymentMethod: 'bKash' | 'Nagad';
  senderNumber: string;
  transactionId: string;
  screenshotUrl: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'expired' | 'stopped';
  rejectionReason: string;
  reviewedBy: string | null;
  startsAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DbActiveBoost {
  id: string;
  boostRequestId: string;
  postId: string;
  userId: string;
  startsAt: string;
  expiresAt: string;
  status: 'active' | 'expired' | 'stopped';
}

export interface DbMonetizationApplication {
  id: string;
  userId: string;
  status: 'pending' | 'approved' | 'rejected' | 'needs_info' | 'suspended';
  notes: string;
  adminNote: string;
  followersAtApply: number;
  reviewedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DbCreatorEarning {
  id: string;
  userId: string;
  type: 'ad_share' | 'referral_bonus' | 'adjustment';
  amount: number;
  status: 'pending' | 'available' | 'paid';
  eligibleAdViews: number;
  description: string;
  createdAt: string;
}

export interface DbWithdrawalRequest {
  id: string;
  userId: string;
  amount: number;
  method: string;
  accountDetails: string;
  status: 'pending' | 'approved' | 'paid' | 'rejected';
  transactionRef: string;
  reviewedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DbAdCampaign {
  id: string;
  advertiserName: string;
  title: string;
  objective: string;
  budget: number;
  startDate: string;
  endDate: string;
  status: 'active' | 'paused' | 'ended';
  createdBy: string;
  createdAt: string;
}

export interface DbAdvertisement {
  id: string;
  campaignId: string;
  placement: 'feed' | 'video' | 'sponsored' | 'banner';
  title: string;
  body: string;
  mediaUrl: string;
  ctaLabel: string;
  ctaUrl: string;
  impressions: number;
  clicks: number;
  status: 'active' | 'paused' | 'ended';
  createdAt: string;
}

export interface DbReport {
  id: string;
  reporterId: string;
  targetType: 'post' | 'comment' | 'user' | 'message';
  targetId: string;
  reason: string;
  details: string;
  status: 'open' | 'resolved' | 'dismissed';
  reviewedBy: string | null;
  resolutionNote: string;
  createdAt: string;
}

export interface DbAdminRole {
  userId: string;
  role: 'super_admin' | 'admin' | 'moderator';
  grantedBy: string;
  createdAt: string;
}

export interface DbAdminAuditLog {
  id: string;
  adminId: string;
  adminEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  createdAt: string;
}

export interface DbPaymentSettings {
  bkashNumber: string;
  nagadNumber: string;
  instructions: string;
  updatedAt: string;
}

export interface DbAppSettings {
  appName: string;
  appLogoUrl: string;
  appIconUrl: string;
  splashScreenUrl: string;
  primaryColor: string;
  secondaryColor: string;
  backgroundColor: string;
  appDescription: string;
  websiteUrl: string;
  supportEmail: string;
  contactNumber: string;
  defaultProfilePicUrl: string;
  defaultCoverPhotoUrl: string;
  loginHeadline: string;
  loginSubtitle: string;
  registerHeadline: string;
  registerSubtitle: string;
  maintenanceMode: boolean;
  features: {
    stories: boolean;
    referrals: boolean;
    postBoost: boolean;
    monetization: boolean;
    voiceCalls: boolean;
    groupChats: boolean;
  };
  referralRewardAmount: number;
  referralRequireVerification: boolean;
  monetizationMinFollowers: number;
  monetizationCurrency: string;
  communityGuidelines: string;
  announcementBanner: string;
  adminClaimedEmail: string | null;
  adminClaimedHash: string | null;
  adminClaimedSalt: string | null;
  updatedAt: string;
}

export interface DatabaseSchema {
  users: DbUser[];
  profiles: DbProfile[];
  profile_photo_history: DbProfilePhotoHistory[];
  posts: DbPost[];
  post_media: DbPostMedia[];
  post_views: DbPostView[];
  post_shares: DbPostShare[];
  comments: DbComment[];
  reactions: DbReaction[];
  saved_posts: DbSavedPost[];
  followers: DbFollower[];
  friend_requests: DbFriendRequest[];
  friendships: DbFriendship[];
  blocked_users: DbBlockedUser[];
  stories: DbStory[];
  story_views: DbStoryView[];
  story_reactions: DbStoryReaction[];
  music_library: DbMusicTrack[];
  conversations: DbConversation[];
  conversation_members: DbConversationMember[];
  messages: DbMessage[];
  voice_messages: DbVoiceMessage[];
  voice_calls: DbVoiceCall[];
  call_signals: DbCallSignal[];
  call_participants: DbCallParticipant[];
  messenger_settings: DbMessengerSettings[];
  call_history: DbCallHistory[];
  notifications: DbNotification[];
  referrals: DbReferral[];
  referral_rewards: DbReferralReward[];
  referral_withdrawals: DbReferralWithdrawal[];
  boost_packages: BoostPackage[];
  boost_requests: DbBoostRequest[];
  active_boosts: DbActiveBoost[];
  payment_settings: DbPaymentSettings;
  monetization_applications: DbMonetizationApplication[];
  creator_earnings: DbCreatorEarning[];
  withdrawal_requests: DbWithdrawalRequest[];
  ad_campaigns: DbAdCampaign[];
  advertisements: DbAdvertisement[];
  reports: DbReport[];
  admin_roles: DbAdminRole[];
  admin_audit_logs: DbAdminAuditLog[];
  app_settings: DbAppSettings;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOAD_DIR = path.resolve(DATA_DIR, 'uploads');
const DB_PATH = path.resolve(DATA_DIR, 'nextgen-db.json');

function defaultBoostPackages(): BoostPackage[] {
  return [
    {
      id: 'pkg_starter_3d',
      name: 'Starter Boost',
      durationDays: 3,
      price: 150,
      currency: 'BDT',
      estimatedReach: '2,000 - 4,500 people',
      description: 'Promote your post to active members for 3 days.',
      isActive: true,
    },
    {
      id: 'pkg_growth_7d',
      name: 'Growth Boost',
      durationDays: 7,
      price: 300,
      currency: 'BDT',
      estimatedReach: '6,000 - 12,000 people',
      description: 'Priority Sponsored placement across Home Feed for 7 days.',
      isActive: true,
    },
    {
      id: 'pkg_pro_14d',
      name: 'Pro Campaign',
      durationDays: 14,
      price: 550,
      currency: 'BDT',
      estimatedReach: '15,000 - 30,000 people',
      description: 'Extended Sponsored reach and top feed visibility for 14 days.',
      isActive: true,
    },
    {
      id: 'pkg_max_30d',
      name: 'Monthly Spotlight',
      durationDays: 30,
      price: 1000,
      currency: 'BDT',
      estimatedReach: '35,000 - 70,000 people',
      description: 'Full-month featured Sponsored promotion.',
      isActive: true,
    },
  ];
}

function defaultAppSettings(): DbAppSettings {
  return {
    appName: 'NEXTGEN SOCIAL',
    appLogoUrl: '/src/assets/images/nextgen_app_icon_1798696435214.jpg',
    appIconUrl: '/src/assets/images/nextgen_app_icon_1798696435214.jpg',
    splashScreenUrl: '/src/assets/images/nextgen_hero_social_1798696436096.jpg',
    primaryColor: '#185ADB',
    secondaryColor: '#0F172A',
    backgroundColor: '#F2F4F8',
    appDescription:
      'Publish stories, photos, and videos. Chat instantly with real-time Messenger, voice & video calling, verified referrals, post boosts, and creator monetization.',
    websiteUrl: 'https://nextgensocial.com',
    supportEmail: 'support@nextgensocial.com',
    contactNumber: '01930230434',
    defaultProfilePicUrl: '',
    defaultCoverPhotoUrl: '/src/assets/images/nextgen_cover_default_1798696434108.jpg',
    loginHeadline: 'Connect globally. Share freely. Grow your community.',
    loginSubtitle:
      'Sign in with your verified email or phone number and password. Real accounts only.',
    registerHeadline: 'Create your verified NextGen Social account',
    registerSubtitle: 'Use your real email address or mobile number to get started.',
    maintenanceMode: false,
    features: {
      stories: true,
      referrals: true,
      postBoost: true,
      monetization: true,
      voiceCalls: true,
      groupChats: true,
    },
    referralRewardAmount: 0.5,
    referralRequireVerification: true,
    monetizationMinFollowers: 1000,
    monetizationCurrency: 'USD',
    communityGuidelines:
      'Be respectful, share original content, do not spam or use automated accounts, and protect user privacy. Violation of platform rules may result in post removal, monetization suspension, or account suspension.',
    announcementBanner: '',
    adminClaimedEmail: null,
    adminClaimedHash: null,
    adminClaimedSalt: null,
    updatedAt: new Date().toISOString(),
  };
}

function defaultPaymentSettings(): DbPaymentSettings {
  return {
    bkashNumber: '01930230434',
    nagadNumber: '01930230434',
    instructions:
      'Send Money to the bKash or Nagad number below, then enter your sender mobile number and unique Transaction ID. Admin manually verifies every payment before activating your boost.',
    updatedAt: new Date().toISOString(),
  };
}

function defaultMusicLibrary(): DbMusicTrack[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'cobalt_horizon',
      title: 'Cobalt Horizon',
      artist: 'NextGen Ambient',
      category: 'Chill',
      durationSec: 30,
      bpm: 92,
      scaleNotes: [261.63, 329.63, 392.0, 493.88, 392.0, 329.63, 293.66, 392.0],
      audioUrl: null,
      coverUrl: null,
      allowInStories: true,
      allowInPosts: true,
      isActive: true,
      isBuiltIn: true,
      addedBy: 'system',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'golden_hour',
      title: 'Golden Hour Pulse',
      artist: 'Studio Lo-Fi',
      category: 'Lo-Fi',
      durationSec: 30,
      bpm: 84,
      scaleNotes: [293.66, 349.23, 440.0, 523.25, 440.0, 349.23, 261.63, 329.63],
      audioUrl: null,
      coverUrl: null,
      allowInStories: true,
      allowInPosts: true,
      isActive: true,
      isBuiltIn: true,
      addedBy: 'system',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'dhaka_nights',
      title: 'Dhaka Midnight Breeze',
      artist: 'Acoustic Flow',
      category: 'Bangla',
      durationSec: 30,
      bpm: 76,
      scaleNotes: [220.0, 261.63, 329.63, 392.0, 329.63, 293.66, 261.63, 246.94],
      audioUrl: null,
      coverUrl: null,
      allowInStories: true,
      allowInPosts: true,
      isActive: true,
      isBuiltIn: true,
      addedBy: 'system',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'electric_sky',
      title: 'Electric Sky',
      artist: 'Synth Wave',
      category: 'Trending',
      durationSec: 30,
      bpm: 112,
      scaleNotes: [329.63, 392.0, 493.88, 587.33, 659.25, 493.88, 440.0, 392.0],
      audioUrl: null,
      coverUrl: null,
      allowInStories: true,
      allowInPosts: true,
      isActive: true,
      isBuiltIn: true,
      addedBy: 'system',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'rain_window',
      title: 'Rain on Window',
      artist: 'Soft Piano',
      category: 'Romantic',
      durationSec: 30,
      bpm: 68,
      scaleNotes: [246.94, 293.66, 369.99, 440.0, 369.99, 329.63, 293.66, 246.94],
      audioUrl: null,
      coverUrl: null,
      allowInStories: true,
      allowInPosts: true,
      isActive: true,
      isBuiltIn: true,
      addedBy: 'system',
      createdAt: now,
      updatedAt: now,
    },
  ];
}

function createEmptyDb(): DatabaseSchema {
  return {
    users: [],
    profiles: [],
    profile_photo_history: [],
    posts: [],
    post_media: [],
    post_views: [],
    post_shares: [],
    comments: [],
    reactions: [],
    saved_posts: [],
    followers: [],
    friend_requests: [],
    friendships: [],
    blocked_users: [],
    stories: [],
    story_views: [],
    story_reactions: [],
    music_library: defaultMusicLibrary(),
    conversations: [],
    conversation_members: [],
    messages: [],
    voice_messages: [],
    voice_calls: [],
    call_signals: [],
    call_participants: [],
    messenger_settings: [],
    call_history: [],
    notifications: [],
    referrals: [],
    referral_rewards: [],
    referral_withdrawals: [],
    boost_packages: defaultBoostPackages(),
    boost_requests: [],
    active_boosts: [],
    payment_settings: defaultPaymentSettings(),
    monetization_applications: [],
    creator_earnings: [],
    withdrawal_requests: [],
    ad_campaigns: [],
    advertisements: [],
    reports: [],
    admin_roles: [],
    admin_audit_logs: [],
    app_settings: defaultAppSettings(),
  };
}

let dbCache: DatabaseSchema | null = null;
let writeQueue: Promise<void> = Promise.resolve();

export function ensureDataDirs(): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

export function getDb(): DatabaseSchema {
  ensureDataDirs();
  if (dbCache) return dbCache;
  if (fs.existsSync(DB_PATH)) {
    try {
      const raw = fs.readFileSync(DB_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
      const base = createEmptyDb();
      dbCache = {
        ...base,
        ...parsed,
        boost_packages:
          parsed.boost_packages && parsed.boost_packages.length > 0
            ? parsed.boost_packages
            : base.boost_packages,
        payment_settings: {
          ...base.payment_settings,
          ...(parsed.payment_settings ?? {}),
        },
        music_library: Array.isArray(parsed.music_library)
          ? parsed.music_library
          : base.music_library,
        app_settings: {
          ...base.app_settings,
          ...(parsed.app_settings ?? {}),
          features: {
            ...base.app_settings.features,
            ...(parsed.app_settings?.features ?? {}),
          },
        },
      };
      return dbCache;
    } catch (err) {
      console.error('Failed to read database file, initializing fresh store:', err);
    }
  }
  dbCache = createEmptyDb();
  persistDbSync();
  return dbCache;
}

export function persistDbSync(): void {
  ensureDataDirs();
  if (!dbCache) return;
  const tmpPath = `${DB_PATH}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(dbCache, null, 2), 'utf8');
  fs.renameSync(tmpPath, DB_PATH);
}

export function saveDb(): Promise<void> {
  writeQueue = writeQueue.then(async () => {
    ensureDataDirs();
    if (!dbCache) return;
    const tmpPath = `${DB_PATH}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    await fs.promises.writeFile(tmpPath, JSON.stringify(dbCache, null, 2), 'utf8');
    await fs.promises.rename(tmpPath, DB_PATH);
  });
  return writeQueue;
}

export function newId(prefix = ''): string {
  const id = crypto.randomUUID();
  return prefix ? `${prefix}_${id}` : id;
}

export function getMessengerSettings(db: DatabaseSchema, userId: string): DbMessengerSettings {
  let existing = db.messenger_settings.find((m) => m.userId === userId);
  if (!existing) {
    existing = {
      userId,
      showActiveStatus: true,
      showLastSeen: true,
      allowMessageRequests: true,
      notificationsEnabled: true,
      soundEnabled: true,
      incomingCallSound: true,
      ringtoneId: 'classic',
      ringtoneVolume: 0.75,
      vibrationEnabled: true,
      speakerPreference: 'speaker',
      bluetoothPreferred: true,
      callPrivacy: 'everyone',
      chatTheme: 'cobalt',
      pinnedConversationIds: [],
      mutedConversationIds: [],
      archivedConversationIds: [],
      updatedAt: new Date().toISOString(),
    };
    db.messenger_settings.push(existing);
  } else {
    // Hydrate newly added audio/calling settings defaults on older persisted profiles
    if (existing.incomingCallSound === undefined) existing.incomingCallSound = true;
    if (!existing.ringtoneId) existing.ringtoneId = 'classic';
    if (existing.ringtoneVolume === undefined) existing.ringtoneVolume = 0.75;
    if (existing.vibrationEnabled === undefined) existing.vibrationEnabled = true;
    if (!existing.speakerPreference) existing.speakerPreference = 'speaker';
    if (existing.bluetoothPreferred === undefined) existing.bluetoothPreferred = true;
    if (!existing.callPrivacy) existing.callPrivacy = 'everyone';
  }
  return existing;
}

export function generateUniqueReferralCode(db: DatabaseSchema): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = 'NXG';
    const bytes = crypto.randomBytes(6);
    for (let i = 0; i < 6; i++) {
      code += alphabet[bytes[i] % alphabet.length];
    }
    if (!db.profiles.some((p) => p.referralCode === code)) return code;
  }
  return `NXG${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

export function appendAuditLog(
  adminId: string,
  adminEmail: string,
  action: string,
  targetType: string,
  targetId: string,
  details: string,
): void {
  const db = getDb();
  db.admin_audit_logs.push({
    id: newId('aud'),
    adminId,
    adminEmail,
    action,
    targetType,
    targetId,
    details,
    createdAt: new Date().toISOString(),
  });
}

export function pushNotification(input: Omit<DbNotification, 'id' | 'isRead' | 'createdAt'>): DbNotification {
  const db = getDb();
  const notif: DbNotification = {
    id: newId('ntf'),
    ...input,
    isRead: false,
    createdAt: new Date().toISOString(),
  };
  db.notifications.push(notif);
  return notif;
}

export function extractHashtags(text: string): string[] {
  const matches = text.match(/#[a-zA-Z0-9_]{2,40}/g) ?? [];
  return Array.from(new Set(matches.map((m) => m.slice(1).toLowerCase()))).slice(0, 12);
}

export function isBlockedBetween(db: DatabaseSchema, userA: string, userB: string): boolean {
  return db.blocked_users.some(
    (b) => (b.blockerId === userA && b.blockedId === userB) || (b.blockerId === userB && b.blockedId === userA),
  );
}

export function areFriends(db: DatabaseSchema, userA: string, userB: string): boolean {
  const [a, b] = userA < userB ? [userA, userB] : [userB, userA];
  return db.friendships.some((f) => f.userAId === a && f.userBId === b);
}

export function expireElapsedBoosts(db: DatabaseSchema): boolean {
  const nowIso = new Date().toISOString();
  let changed = false;
  for (const ab of db.active_boosts) {
    if (ab.status === 'active' && ab.expiresAt <= nowIso) {
      ab.status = 'expired';
      const req = db.boost_requests.find((r) => r.id === ab.boostRequestId);
      if (req && req.status === 'approved') {
        req.status = 'expired';
        req.updatedAt = nowIso;
      }
      changed = true;
    }
  }
  return changed;
}

export function sanitizeExternalUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}
