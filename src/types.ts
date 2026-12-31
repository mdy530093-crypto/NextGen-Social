export type ReactionType = 'like' | 'love' | 'haha' | 'wow' | 'sad' | 'angry';

export type PostVisibility = 'public' | 'friends' | 'private';

export type StoryPrivacy = 'public' | 'friends' | 'private';

export interface StoryMusicTrack {
  id: string;
  title: string;
  artist: string;
  durationSec: number;
  category?: string;
  coverUrl?: string | null;
  bpm?: number;
  scaleNotes?: number[];
  audioUrl?: string | null;
}

export interface MusicTrackRecord extends StoryMusicTrack {
  allowInStories: boolean;
  allowInPosts: boolean;
  isActive: boolean;
  isBuiltIn?: boolean;
  usageCount?: number;
  addedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PublicUser {
  id: string;
  name: string;
  username: string;
  bio: string;
  location: string;
  avatarUrl: string;
  coverUrl: string;
  isVerified: boolean;
  isPrivate: boolean;
  isSuspended: boolean;
  role: 'user' | 'admin';
  adminTier?: 'super_admin' | 'admin' | 'moderator' | null;
  followersCount: number;
  followingCount: number;
  friendsCount: number;
  postsCount: number;
  mutualFriendsCount?: number;
  isFollowing?: boolean;
  friendStatus?: 'none' | 'friends' | 'sent' | 'received';
  friendRequestId?: string;
  isBlocked?: boolean;
  isOnline?: boolean;
  activityLabel?: string;
  lastSeen: string;
  profileLink?: string;
  referralCode?: string;
  email?: string;
  phone?: string;
  dob?: string;
  createdAt: string;
}

export interface PostMedia {
  id: string;
  url: string;
  mediaType: 'image' | 'video';
  mimeType: string;
  sizeBytes: number;
  altText?: string;
}

export interface CommentItem {
  id: string;
  postId: string;
  authorId: string;
  author: PublicUser;
  parentCommentId: string | null;
  content: string;
  createdAt: string;
  reactionCounts: Record<ReactionType, number>;
  myReaction: ReactionType | null;
  replies: CommentItem[];
}

export interface PostItem {
  id: string;
  authorId: string;
  author: PublicUser;
  content: string;
  backgroundStyle: string | null;
  visibility: PostVisibility;
  hashtags: string[];
  media: PostMedia[];
  shareOfPostId: string | null;
  sharedPost: PostItem | null;
  shareCount: number;
  viewCount: number;
  uniqueViewCount: number;
  commentCount: number;
  reactionCounts: Record<ReactionType, number>;
  totalReactions: number;
  myReaction: ReactionType | null;
  isSaved: boolean;
  isBoosted?: boolean;
  boostExpiresAt?: string | null;
  boostStatus?: 'none' | 'pending' | 'active' | 'expired';
  postType?: 'standard' | 'profile_photo';
  musicTrack?: StoryMusicTrack | null;
  createdAt: string;
  updatedAt: string;
}

export interface StoryReactionSummary {
  emoji: string;
  count: number;
}

export interface StoryItem {
  id: string;
  authorId: string;
  author: PublicUser;
  mediaUrl: string | null;
  mediaType: 'image' | 'video' | 'text';
  caption: string;
  backgroundStyle: string | null;
  privacy: StoryPrivacy;
  musicTrack: StoryMusicTrack | null;
  viewsCount: number;
  hasViewed: boolean;
  reactionSummary: StoryReactionSummary[];
  totalReactions: number;
  viewers?: Array<{ userId: string; name: string; username: string; avatarUrl: string; viewedAt: string }>;
  reactions: Array<{
    id: string;
    userId: string;
    userName: string;
    emoji: string;
    replyText: string;
    createdAt: string;
  }>;
  createdAt: string;
  expiresAt: string;
}

export type RingtoneId = 'classic' | 'pulse' | 'chime' | 'silent';
export type CallPrivacy = 'everyone' | 'friends' | 'nobody';

export interface MessengerSettings {
  showActiveStatus: boolean;
  showLastSeen: boolean;
  allowMessageRequests: boolean;
  notificationsEnabled: boolean;
  soundEnabled: boolean;
  incomingCallSound: boolean;
  ringtoneId: RingtoneId;
  ringtoneVolume: number;
  vibrationEnabled: boolean;
  speakerPreference: 'earpiece' | 'speaker';
  bluetoothPreferred: boolean;
  callPrivacy: CallPrivacy;
  chatTheme: 'cobalt' | 'slate' | 'ocean' | 'emerald' | 'sunset';
  pinnedConversationIds: string[];
  mutedConversationIds: string[];
  archivedConversationIds: string[];
}

export interface ConversationSummary {
  id: string;
  isGroup: boolean;
  title: string;
  description: string;
  avatarUrl: string;
  adminIds: string[];
  members: PublicUser[];
  lastMessage: MessageItem | null;
  unreadCount: number;
  isPinned?: boolean;
  isMuted?: boolean;
  isArchived?: boolean;
  updatedAt: string;
}

export interface MessageItem {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  senderAvatar: string;
  type: 'text' | 'image' | 'video' | 'voice' | 'post_share' | 'story_reply' | 'call';
  text: string;
  mediaUrl: string | null;
  sharedPostId?: string | null;
  storyRef?: { storyId: string; caption: string; mediaUrl: string | null } | null;
  voiceMeta?: { durationSec: number; waveform: number[]; mimeType: string } | null;
  replyToMessageId: string | null;
  replyPreview: { senderName: string; text: string; type: string } | null;
  reactions: Record<string, string>;
  statusByUser: Record<string, 'sent' | 'delivered' | 'seen'>;
  deletedForAll: boolean;
  forwardedFrom?: string | null;
  createdAt: string;
}

export interface CallHistoryItem {
  id: string;
  conversationId: string;
  callerId: string;
  callerName: string;
  callerAvatar?: string;
  receiverId: string;
  receiverName: string;
  receiverAvatar?: string;
  callType: 'audio' | 'video';
  status: 'answered' | 'missed' | 'rejected' | 'ended';
  durationSec: number;
  startedAt: string;
}

export interface NotificationItem {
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
  actor: { id: string; name: string; username: string; avatarUrl: string } | null;
  title: string;
  body: string;
  entityType: string | null;
  entityId: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface BoostPackage {
  id: string;
  name: string;
  durationDays: number;
  price: number;
  currency: string;
  estimatedReach: string;
  description: string;
  isActive: boolean;
}

export interface BoostRequestItem {
  id: string;
  requestCode: string;
  userId: string;
  userName?: string;
  username?: string;
  postId: string;
  postPreview?: string;
  postImage?: string | null;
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
  startsAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentSettings {
  bkashNumber: string;
  nagadNumber: string;
  instructions: string;
  updatedAt: string;
}

export interface ReferralSummary {
  referralCode: string;
  referralLink: string;
  rewardPerReferral: number;
  currency: string;
  totalInvited: number;
  successfulReferrals: number;
  pendingReferrals: number;
  flaggedReferrals: number;
  totalRewardsEarned: number;
  availableBalance: number;
  pendingBalance: number;
  history: Array<{
    id: string;
    referredUserId: string;
    referredUserName: string;
    referredUsername: string;
    isVerified: boolean;
    status: 'pending' | 'qualified' | 'rejected' | 'fraud_review';
    fraudFlag: string | null;
    rewardAmount: number;
    rewardStatus: string;
    createdAt: string;
    qualifiedAt: string | null;
  }>;
  earningsHistory: Array<{
    id: string;
    amount: number;
    type: string;
    status: string;
    description: string;
    referredUserName?: string;
    createdAt: string;
  }>;
  withdrawals: Array<{
    id: string;
    requestCode: string;
    amount: number;
    method: 'bKash' | 'Nagad';
    accountNumber: string;
    status: 'pending' | 'approved' | 'paid' | 'rejected';
    transactionRef: string;
    createdAt: string;
  }>;
}

export interface MonetizationSummary {
  eligibleFollowers: number;
  requiredFollowers: number;
  isAccountVerified: boolean;
  hasActiveViolations: boolean;
  isEligible: boolean;
  status: 'not_eligible' | 'eligible' | 'pending' | 'approved' | 'rejected' | 'needs_info' | 'suspended';
  application: {
    id: string;
    status: string;
    notes: string;
    adminNote: string;
    createdAt: string;
    updatedAt: string;
  } | null;
  currency: string;
  totalEarnings: number;
  availableBalance: number;
  pendingBalance: number;
  totalViews: number;
  eligibleAdViews: number;
  estimatedRevenue: number;
  earningsHistory: Array<{
    id: string;
    type: string;
    amount: number;
    status: string;
    eligibleAdViews: number;
    description: string;
    createdAt: string;
  }>;
  withdrawalHistory: Array<{
    id: string;
    amount: number;
    method: string;
    accountDetails: string;
    status: string;
    transactionRef: string;
    createdAt: string;
    updatedAt: string;
  }>;
}

export interface AdvertisementItem {
  id: string;
  campaignId: string;
  advertiserName: string;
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

export interface AppSettingsPublic {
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
}

export type AppView =
  | 'feed'
  | 'friends'
  | 'notifications'
  | 'profile'
  | 'referrals'
  | 'monetization'
  | 'messenger'
  | 'saved'
  | 'settings'
  | 'admin'
  | 'boosts';

export const DEFAULT_COVER_IMAGE = '/src/assets/images/nextgen_cover_default_1798696434108.jpg';
export const APP_ICON_IMAGE = '/src/assets/images/nextgen_app_icon_1798696435214.jpg';
export const HERO_SOCIAL_IMAGE = '/src/assets/images/nextgen_hero_social_1798696436096.jpg';
export const CREATOR_BANNER_IMAGE = '/src/assets/images/nextgen_creator_banner_1798696434551.jpg';
export const STORY_CITY_IMAGE = '/src/assets/images/nextgen_story_city_1798696437157.jpg';
export const STORY_STUDIO_IMAGE = '/src/assets/images/nextgen_story_studio_1798696434347.jpg';
