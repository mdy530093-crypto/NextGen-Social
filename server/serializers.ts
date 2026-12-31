import type {
  CommentItem,
  ConversationSummary,
  MessageItem,
  NotificationItem,
  PostItem,
  PublicUser,
  ReactionType,
  StoryItem,
  StoryReactionSummary,
} from '../src/types.ts';
import {
  areFriends,
  expireElapsedBoosts,
  getMessengerSettings,
  isBlockedBetween,
  type DatabaseSchema,
  type DbMessage,
  type DbPost,
  type DbStory,
} from './store.ts';

export const REACTION_TYPES: ReactionType[] = ['like', 'love', 'haha', 'wow', 'sad', 'angry'];

export function emptyReactionCounts(): Record<ReactionType, number> {
  return { like: 0, love: 0, haha: 0, wow: 0, sad: 0, angry: 0 };
}

export function formatActivityStatus(lastSeenIso: string, isOnline: boolean): string {
  if (isOnline) return 'Active Now';
  const diffMs = Math.max(0, Date.now() - new Date(lastSeenIso).getTime());
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return 'Active 1 Minute Ago';
  if (mins < 5) return 'Active 1 Minute Ago';
  if (mins < 10) return 'Active 5 Minutes Ago';
  if (mins < 30) return 'Active 10 Minutes Ago';
  if (mins < 60) return 'Active 30 Minutes Ago';
  const hours = Math.floor(mins / 60);
  if (hours < 24) return 'Active 1 Hour Ago';
  if (hours < 48) return 'Active Yesterday';
  return 'Offline';
}

export function serializeUser(
  db: DatabaseSchema,
  userId: string,
  viewerId: string | null,
  onlineUserIds: Set<string>,
  includePrivate = false,
): PublicUser | null {
  const user = db.users.find((u) => u.id === userId);
  const profile = db.profiles.find((p) => p.userId === userId);
  if (!user || !profile) return null;

  const followersCount = db.followers.filter((f) => f.followingId === userId).length;
  const followingCount = db.followers.filter((f) => f.followerId === userId).length;
  const friendsCount = db.friendships.filter((f) => f.userAId === userId || f.userBId === userId).length;
  const postsCount = db.posts.filter((p) => {
    if (p.authorId !== userId || p.isDeleted) return false;
    if (includePrivate || viewerId === userId) return true;
    if (p.visibility === 'public') return true;
    if (p.visibility === 'friends' && viewerId && areFriends(db, viewerId, userId)) return true;
    return false;
  }).length;

  const adminRoleEntry = db.admin_roles.find((r) => r.userId === userId);
  const targetMsgSettings = getMessengerSettings(db, userId);

  let isFollowing = false;
  let friendStatus: 'none' | 'friends' | 'sent' | 'received' = 'none';
  let friendRequestId: string | undefined;
  let isBlocked = false;
  let mutualFriendsCount = 0;

  let canSeePresence = targetMsgSettings.showActiveStatus;
  if (viewerId && viewerId !== userId) {
    isFollowing = db.followers.some((f) => f.followerId === viewerId && f.followingId === userId);
    isBlocked = db.blocked_users.some((b) => b.blockerId === viewerId && b.blockedId === userId);
    if (isBlockedBetween(db, viewerId, userId)) {
      canSeePresence = false;
    }
    if (areFriends(db, viewerId, userId)) {
      friendStatus = 'friends';
    } else {
      const pending = db.friend_requests.find(
        (r) =>
          r.status === 'pending' &&
          ((r.fromUserId === viewerId && r.toUserId === userId) ||
            (r.fromUserId === userId && r.toUserId === viewerId)),
      );
      if (pending) {
        friendStatus = pending.fromUserId === viewerId ? 'sent' : 'received';
        friendRequestId = pending.id;
      }
    }

    const viewerFriends = new Set(
      db.friendships
        .filter((f) => f.userAId === viewerId || f.userBId === viewerId)
        .map((f) => (f.userAId === viewerId ? f.userBId : f.userAId)),
    );
    mutualFriendsCount = db.friendships.filter((f) => {
      if (f.userAId !== userId && f.userBId !== userId) return false;
      const other = f.userAId === userId ? f.userBId : f.userAId;
      return viewerFriends.has(other);
    }).length;
  }

  const isActuallyOnline = onlineUserIds.has(userId);
  const exposedOnline = viewerId === userId ? isActuallyOnline : canSeePresence && isActuallyOnline;
  const activityLabel =
    viewerId === userId
      ? formatActivityStatus(user.lastSeen, isActuallyOnline)
      : !canSeePresence
      ? 'Offline'
      : isActuallyOnline
      ? 'Active Now'
      : targetMsgSettings.showLastSeen
      ? formatActivityStatus(user.lastSeen, false)
      : 'Offline';

  const baseSite = db.app_settings.websiteUrl?.replace(/\/$/, '') || '';

  return {
    id: user.id,
    name: profile.name,
    username: profile.username,
    bio: profile.bio,
    location: profile.location,
    avatarUrl: profile.avatarUrl || db.app_settings.defaultProfilePicUrl || '',
    coverUrl: profile.coverUrl || db.app_settings.defaultCoverPhotoUrl || '',
    isVerified: user.isVerified,
    isPrivate: profile.isPrivate,
    isSuspended: user.isSuspended,
    role: user.role,
    adminTier: adminRoleEntry?.role ?? (user.role === 'admin' ? 'admin' : null),
    followersCount,
    followingCount,
    friendsCount,
    postsCount,
    mutualFriendsCount,
    isFollowing,
    friendStatus,
    friendRequestId,
    isBlocked,
    isOnline: exposedOnline,
    activityLabel,
    lastSeen: user.lastSeen,
    profileLink: baseSite ? `${baseSite}/@${profile.username}` : `/@${profile.username}`,
    createdAt: user.createdAt,
    ...(includePrivate || viewerId === userId
      ? {
          referralCode: profile.referralCode,
          email: user.email,
          phone: user.phone,
          dob: profile.dob,
        }
      : {}),
  };
}

export function serializeComments(
  db: DatabaseSchema,
  postId: string,
  viewerId: string | null,
  onlineUserIds: Set<string>,
): CommentItem[] {
  const all = db.comments.filter((c) => c.postId === postId && !c.isDeleted);
  const byId = new Map<string, CommentItem>();
  const roots: CommentItem[] = [];

  for (const c of all) {
    const author = serializeUser(db, c.authorId, viewerId, onlineUserIds);
    if (!author) continue;
    const reactionCounts = emptyReactionCounts();
    let myReaction: ReactionType | null = null;
    for (const r of db.reactions) {
      if (r.targetType === 'comment' && r.targetId === c.id) {
        reactionCounts[r.type] += 1;
        if (viewerId && r.userId === viewerId) myReaction = r.type;
      }
    }
    byId.set(c.id, {
      id: c.id,
      postId: c.postId,
      authorId: c.authorId,
      author,
      parentCommentId: c.parentCommentId,
      content: c.content,
      createdAt: c.createdAt,
      reactionCounts,
      myReaction,
      replies: [],
    });
  }

  for (const item of byId.values()) {
    if (item.parentCommentId && byId.has(item.parentCommentId)) {
      byId.get(item.parentCommentId)!.replies.push(item);
    } else {
      roots.push(item);
    }
  }

  return roots.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function serializePost(
  db: DatabaseSchema,
  post: DbPost,
  viewerId: string | null,
  onlineUserIds: Set<string>,
  depth = 0,
): PostItem | null {
  if (post.isDeleted) return null;
  if (viewerId && isBlockedBetween(db, viewerId, post.authorId)) return null;
  const author = serializeUser(db, post.authorId, viewerId, onlineUserIds);
  if (!author) return null;

  expireElapsedBoosts(db);

  const media = db.post_media
    .filter((m) => m.postId === post.id)
    .map((m) => ({
      id: m.id,
      url: m.url,
      mediaType: m.mediaType,
      mimeType: m.mimeType,
      sizeBytes: m.sizeBytes,
      altText: m.altText,
    }));

  const reactionCounts = emptyReactionCounts();
  let totalReactions = 0;
  let myReaction: ReactionType | null = null;
  for (const r of db.reactions) {
    if (r.targetType === 'post' && r.targetId === post.id) {
      reactionCounts[r.type] += 1;
      totalReactions += 1;
      if (viewerId && r.userId === viewerId) myReaction = r.type;
    }
  }

  const commentCount = db.comments.filter((c) => c.postId === post.id && !c.isDeleted).length;
  const isSaved = viewerId
    ? db.saved_posts.some((s) => s.userId === viewerId && s.postId === post.id)
    : false;

  const uniqueViewCount = db.post_views.filter((v) => v.postId === post.id).length;

  const activeBoost = db.active_boosts.find(
    (b) => b.postId === post.id && b.status === 'active' && b.expiresAt > new Date().toISOString(),
  );
  const pendingBoost =
    !activeBoost && viewerId === post.authorId
      ? db.boost_requests.find((r) => r.postId === post.id && r.status === 'pending')
      : null;
  const expiredBoost =
    !activeBoost && !pendingBoost
      ? db.boost_requests.find((r) => r.postId === post.id && r.status === 'expired')
      : null;

  let sharedPost: PostItem | null = null;
  if (post.shareOfPostId && depth < 1) {
    const orig = db.posts.find((p) => p.id === post.shareOfPostId && !p.isDeleted);
    if (orig) {
      sharedPost = serializePost(db, orig, viewerId, onlineUserIds, depth + 1);
    }
  }

  return {
    id: post.id,
    authorId: post.authorId,
    author,
    content: post.content,
    backgroundStyle: post.backgroundStyle,
    visibility: post.visibility,
    hashtags: post.hashtags,
    media,
    shareOfPostId: post.shareOfPostId,
    sharedPost,
    shareCount: post.shareCount,
    viewCount: uniqueViewCount,
    uniqueViewCount,
    commentCount,
    reactionCounts,
    totalReactions,
    myReaction,
    isSaved,
    isBoosted: Boolean(activeBoost),
    boostExpiresAt: activeBoost?.expiresAt ?? null,
    boostStatus: activeBoost ? 'active' : pendingBoost ? 'pending' : expiredBoost ? 'expired' : 'none',
    postType: post.postType || 'standard',
    musicTrack: post.musicTrack ?? null,
    createdAt: post.createdAt,
    updatedAt: post.updatedAt,
  };
}

export function serializeStory(
  db: DatabaseSchema,
  story: DbStory,
  viewerId: string,
  onlineUserIds: Set<string>,
): StoryItem | null {
  const author = serializeUser(db, story.authorId, viewerId, onlineUserIds);
  if (!author) return null;
  const views = db.story_views.filter((v) => v.storyId === story.id);
  const rawReactions = db.story_reactions.filter((r) => r.storyId === story.id);

  // Aggregate reaction emoji counts
  const countsMap = new Map<string, number>();
  for (const r of rawReactions) {
    if (!r.replyText) {
      countsMap.set(r.emoji, (countsMap.get(r.emoji) ?? 0) + 1);
    }
  }
  const reactionSummary: StoryReactionSummary[] = Array.from(countsMap.entries())
    .map(([emoji, count]) => ({ emoji, count }))
    .sort((a, b) => b.count - a.count);

  const isOwner = story.authorId === viewerId;

  const reactions = rawReactions.map((r) => {
    const profile = db.profiles.find((p) => p.userId === r.userId);
    return {
      id: r.id,
      userId: r.userId,
      userName: profile?.name ?? 'User',
      emoji: r.emoji,
      replyText: r.replyText,
      createdAt: r.createdAt,
    };
  });

  const viewers = isOwner
    ? views.map((v) => {
        const p = db.profiles.find((pr) => pr.userId === v.viewerId);
        return {
          userId: v.viewerId,
          name: p?.name ?? 'User',
          username: p?.username ?? '',
          avatarUrl: p?.avatarUrl ?? '',
          viewedAt: v.viewedAt,
        };
      })
    : undefined;

  return {
    id: story.id,
    authorId: story.authorId,
    author,
    mediaUrl: story.mediaUrl,
    mediaType: story.mediaType,
    caption: story.caption,
    backgroundStyle: story.backgroundStyle,
    privacy: story.privacy,
    musicTrack: story.musicTrack ?? null,
    viewsCount: views.length,
    hasViewed: views.some((v) => v.viewerId === viewerId),
    reactionSummary,
    totalReactions: reactionSummary.reduce((sum, x) => sum + x.count, 0),
    viewers,
    reactions,
    createdAt: story.createdAt,
    expiresAt: story.expiresAt,
  };
}

export function serializeMessage(db: DatabaseSchema, msg: DbMessage): MessageItem {
  const senderProfile = db.profiles.find((p) => p.userId === msg.senderId);
  let replyPreview: MessageItem['replyPreview'] = null;
  if (msg.replyToMessageId) {
    const parent = db.messages.find((m) => m.id === msg.replyToMessageId);
    if (parent) {
      const parentProfile = db.profiles.find((p) => p.userId === parent.senderId);
      replyPreview = {
        senderName: parentProfile?.name ?? 'User',
        text: parent.deletedForAll ? 'Message deleted' : parent.text || `[${parent.type}]`,
        type: parent.type,
      };
    }
  }
  return {
    id: msg.id,
    conversationId: msg.conversationId,
    senderId: msg.senderId,
    senderName: senderProfile?.name ?? 'User',
    senderAvatar: senderProfile?.avatarUrl ?? '',
    type: msg.type,
    text: msg.deletedForAll ? '' : msg.text,
    mediaUrl: msg.deletedForAll ? null : msg.mediaUrl,
    sharedPostId: msg.sharedPostId ?? null,
    storyRef: msg.storyRef ?? null,
    voiceMeta: msg.deletedForAll ? null : msg.voiceMeta ?? null,
    replyToMessageId: msg.replyToMessageId,
    replyPreview,
    reactions: msg.reactions,
    statusByUser: msg.statusByUser,
    deletedForAll: msg.deletedForAll,
    forwardedFrom: msg.forwardedFrom ?? null,
    createdAt: msg.createdAt,
  };
}

export function serializeConversation(
  db: DatabaseSchema,
  convId: string,
  viewerId: string,
  onlineUserIds: Set<string>,
): ConversationSummary | null {
  const conv = db.conversations.find((c) => c.id === convId);
  if (!conv) return null;
  const memberships = db.conversation_members.filter((m) => m.conversationId === convId);
  const myMember = memberships.find((m) => m.userId === viewerId);
  if (!myMember) return null;

  const mySettings = getMessengerSettings(db, viewerId);

  const members = memberships
    .map((m) => serializeUser(db, m.userId, viewerId, onlineUserIds))
    .filter((u): u is PublicUser => Boolean(u));

  const convMessages = db.messages
    .filter((m) => m.conversationId === convId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const lastMessage = convMessages.length
    ? serializeMessage(db, convMessages[convMessages.length - 1])
    : null;

  const unreadCount = convMessages.filter(
    (m) => m.senderId !== viewerId && m.createdAt > myMember.lastReadAt,
  ).length;

  const other = !conv.isGroup ? members.find((m) => m.id !== viewerId) : null;

  return {
    id: conv.id,
    isGroup: conv.isGroup,
    title: conv.isGroup ? conv.title || 'Group Chat' : other?.name || 'Conversation',
    description: conv.description || '',
    avatarUrl: conv.isGroup ? conv.avatarUrl : other?.avatarUrl || '',
    adminIds: memberships.filter((m) => m.role === 'admin').map((m) => m.userId),
    members,
    lastMessage,
    unreadCount,
    isPinned: mySettings.pinnedConversationIds.includes(convId),
    isMuted: mySettings.mutedConversationIds.includes(convId),
    isArchived: mySettings.archivedConversationIds.includes(convId),
    updatedAt: conv.updatedAt,
  };
}

export function serializeNotification(
  db: DatabaseSchema,
  n: DatabaseSchema['notifications'][number],
): NotificationItem {
  const actorProfile = n.actorId ? db.profiles.find((p) => p.userId === n.actorId) : null;
  return {
    id: n.id,
    userId: n.userId,
    type: n.type,
    actorId: n.actorId,
    actor: actorProfile
      ? {
          id: actorProfile.userId,
          name: actorProfile.name,
          username: actorProfile.username,
          avatarUrl: actorProfile.avatarUrl,
        }
      : null,
    title: n.title,
    body: n.body,
    entityType: n.entityType,
    entityId: n.entityId,
    isRead: n.isRead,
    createdAt: n.createdAt,
  };
}
