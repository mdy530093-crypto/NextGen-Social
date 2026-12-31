import crypto from 'node:crypto';
import type { Express, Response } from 'express';
import { z } from 'zod';
import { rateLimit, requireAuth, type AuthedRequest } from './auth.ts';
import {
  expireElapsedBoosts,
  getDb,
  getMessengerSettings,
  isBlockedBetween,
  newId,
  pushNotification,
  saveDb,
} from './store.ts';
import { serializeConversation, serializeMessage, serializePost, serializeUser } from './serializers.ts';
import type { WsBroadcaster } from './adminRoutes.ts';

export function registerAdvancedRoutes(
  app: Express,
  broadcastToUsers: WsBroadcaster,
  onlineUsers: Set<string>,
): void {
  // ==========================================================================
  // PAID POST BOOST SYSTEM (bKash / Nagad manual TrxID verification)
  // ==========================================================================
  app.get('/api/boost/packages', requireAuth, (_req: AuthedRequest, res: Response) => {
    const db = getDb();
    res.json({
      packages: db.boost_packages.filter((p) => p.isActive),
      paymentSettings: db.payment_settings,
    });
  });

  app.get('/api/boost/my-requests', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    expireElapsedBoosts(db);
    const list = db.boost_requests
      .filter((r) => r.userId === req.authUser!.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((r) => {
        const post = db.posts.find((p) => p.id === r.postId);
        const media = db.post_media.find((m) => m.postId === r.postId);
        return {
          ...r,
          postPreview: post?.content.slice(0, 100) || '[Media post]',
          postImage: media?.url || null,
        };
      });
    res.json({ requests: list });
  });

  app.post('/api/boost/requests', requireAuth, rateLimit(15, 60_000), async (req: AuthedRequest, res: Response) => {
    const parsed = z
      .object({
        postId: z.string().min(1),
        packageId: z.string().min(1),
        targetAudience: z.string().trim().min(2).max(160).default('All active users in Bangladesh'),
        paymentMethod: z.enum(['bKash', 'Nagad']),
        senderNumber: z
          .string()
          .trim()
          .min(9)
          .max(20)
          .regex(/^[0-9+ -]+$/, 'Enter a valid mobile number.'),
        transactionId: z.string().trim().min(5).max(60),
        amount: z.number().positive().max(1_000_000),
        screenshotUrl: z.string().trim().max(400).nullable().optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid boost request data.' });
      return;
    }

    const db = getDb();
    const uid = req.authUser!.id;
    const post = db.posts.find((p) => p.id === parsed.data.postId && !p.isDeleted);
    if (!post) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    if (post.authorId !== uid) {
      res.status(403).json({ error: 'You can only boost your own posts.' });
      return;
    }
    const pkg = db.boost_packages.find((p) => p.id === parsed.data.packageId && p.isActive);
    if (!pkg) {
      res.status(404).json({ error: 'Selected boost package is unavailable.' });
      return;
    }

    // Strict Transaction ID uniqueness check (NEVER allow reusing a TrxID)
    const cleanTrx = parsed.data.transactionId.trim().toUpperCase();
    if (db.boost_requests.some((r) => r.transactionId.toUpperCase() === cleanTrx)) {
      res.status(409).json({
        error: 'This Transaction ID has already been submitted. Each boost requires a unique payment Transaction ID.',
      });
      return;
    }

    if (Number(parsed.data.amount) < pkg.price) {
      res.status(400).json({
        error: `Minimum payment for ${pkg.name} is ${pkg.price} ${pkg.currency}.`,
      });
      return;
    }

    const now = new Date().toISOString();
    const requestCode = `BST-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const boostReq = {
      id: newId('bst'),
      requestCode,
      userId: uid,
      postId: post.id,
      packageId: pkg.id,
      packageName: pkg.name,
      durationDays: pkg.durationDays,
      targetAudience: parsed.data.targetAudience,
      estimatedReach: pkg.estimatedReach,
      amount: Number(parsed.data.amount),
      currency: pkg.currency,
      paymentMethod: parsed.data.paymentMethod,
      senderNumber: parsed.data.senderNumber.replace(/\s+/g, ''),
      transactionId: cleanTrx,
      screenshotUrl: parsed.data.screenshotUrl ?? null,
      status: 'pending' as const,
      rejectionReason: '',
      reviewedBy: null,
      startsAt: null,
      expiresAt: null,
      createdAt: now,
      updatedAt: now,
    };

    db.boost_requests.push(boostReq);

    // Notify all admins of new pending payment verification
    const adminIds = db.users
      .filter((u) => u.role === 'admin' || db.admin_roles.some((ar) => ar.userId === u.id))
      .map((u) => u.id);
    const author = db.profiles.find((p) => p.userId === uid);
    for (const adminId of adminIds) {
      pushNotification({
        userId: adminId,
        type: 'boost',
        actorId: uid,
        title: `New Boost Request (${requestCode})`,
        body: `${author?.name ?? 'User'} submitted ${boostReq.paymentMethod} TrxID ${cleanTrx} (${boostReq.amount} ${boostReq.currency}).`,
        entityType: 'boost',
        entityId: boostReq.id,
      });
    }
    if (adminIds.length) {
      broadcastToUsers(adminIds, 'notification:new', { type: 'boost' });
    }

    await saveDb();
    res.status(201).json({ request: boostReq });
  });

  // ==========================================================================
  // ADVANCED POST SHARING (Inside NextGen Social + External Analytics)
  // ==========================================================================
  app.post('/api/posts/:postId/share-direct', requireAuth, async (req: AuthedRequest, res: Response) => {
    const parsed = z
      .object({
        channel: z.enum(['timeline', 'messenger', 'group', 'external', 'copy_link']),
        recipientUserIds: z.array(z.string()).max(20).optional().default([]),
        groupConversationId: z.string().nullable().optional(),
        note: z.string().trim().max(500).optional().default(''),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid share request.' });
      return;
    }

    const db = getDb();
    const uid = req.authUser!.id;
    const post = db.posts.find((p) => p.id === req.params['postId'] && !p.isDeleted);
    if (!post) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    const now = new Date().toISOString();
    let deliveries = 0;

    if (parsed.data.channel === 'messenger' && parsed.data.recipientUserIds.length > 0) {
      const actor = db.profiles.find((p) => p.userId === uid);
      for (const targetId of Array.from(new Set(parsed.data.recipientUserIds))) {
        if (targetId === uid || isBlockedBetween(db, uid, targetId)) continue;
        let conv = db.conversations.find((c) => {
          if (c.isGroup) return false;
          const mems = db.conversation_members.filter((m) => m.conversationId === c.id).map((m) => m.userId);
          return mems.length === 2 && mems.includes(uid) && mems.includes(targetId);
        });
        if (!conv) {
          conv = {
            id: newId('cnv'),
            isGroup: false,
            title: '',
            description: '',
            avatarUrl: '',
            createdBy: uid,
            createdAt: now,
            updatedAt: now,
          };
          db.conversations.push(conv);
          db.conversation_members.push(
            { conversationId: conv.id, userId: uid, role: 'admin', joinedAt: now, lastReadAt: now },
            { conversationId: conv.id, userId: targetId, role: 'member', joinedAt: now, lastReadAt: now },
          );
        }
        const msg = {
          id: newId('msg'),
          conversationId: conv.id,
          senderId: uid,
          type: 'post_share' as const,
          text: parsed.data.note || post.content.slice(0, 220) || 'Shared a post with you',
          mediaUrl: null,
          sharedPostId: post.id,
          replyToMessageId: null,
          reactions: {},
          statusByUser: { [targetId]: onlineUsers.has(targetId) ? ('delivered' as const) : ('sent' as const) },
          deletedForAll: false,
          createdAt: now,
        };
        db.messages.push(msg);
        conv.updatedAt = now;
        deliveries += 1;
        broadcastToUsers([uid, targetId], 'message:new', serializeMessage(db, msg));
        pushNotification({
          userId: targetId,
          type: 'share',
          actorId: uid,
          title: 'Shared a Post in Messenger',
          body: `${actor?.name ?? 'Someone'} sent you a post.`,
          entityType: 'conversation',
          entityId: conv.id,
        });
        broadcastToUsers([targetId], 'notification:new', { type: 'share' });
      }
      post.shareCount += deliveries;
    } else if (parsed.data.channel === 'group' && parsed.data.groupConversationId) {
      const convId = parsed.data.groupConversationId;
      const isMember = db.conversation_members.some((m) => m.conversationId === convId && m.userId === uid);
      if (!isMember) {
        res.status(403).json({ error: 'Not a member of that group.' });
        return;
      }
      const msg = {
        id: newId('msg'),
        conversationId: convId,
        senderId: uid,
        type: 'post_share' as const,
        text: parsed.data.note || post.content.slice(0, 220) || 'Shared a post to the group',
        mediaUrl: null,
        sharedPostId: post.id,
        replyToMessageId: null,
        reactions: {},
        statusByUser: {},
        deletedForAll: false,
        createdAt: now,
      };
      db.messages.push(msg);
      const conv = db.conversations.find((c) => c.id === convId);
      if (conv) conv.updatedAt = now;
      const memIds = db.conversation_members.filter((m) => m.conversationId === convId).map((m) => m.userId);
      broadcastToUsers(memIds, 'message:new', serializeMessage(db, msg));
      post.shareCount += 1;
      deliveries = 1;
    } else if (parsed.data.channel === 'external') {
      post.shareCount += 1;
      deliveries = 1;
    }

    db.post_shares.push({
      id: newId('shr'),
      postId: post.id,
      userId: uid,
      channel: parsed.data.channel,
      targetId: parsed.data.groupConversationId || parsed.data.recipientUserIds[0] || null,
      createdAt: now,
    });
    await saveDb();
    res.json({ ok: true, shareCount: post.shareCount, deliveries });
  });

  // ==========================================================================
  // PROFILE PICTURE UPLOAD → TIMELINE POST + HISTORY
  // ==========================================================================
  app.post('/api/profile/photo', requireAuth, async (req: AuthedRequest, res: Response) => {
    const parsed = z
      .object({
        url: z.string().min(1).max(400),
        caption: z.string().trim().max(1000).default(''),
        createPost: z.boolean().default(true),
        mimeType: z.string().max(80).default('image/jpeg'),
        sizeBytes: z.number().int().min(0).default(0),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid profile picture data.' });
      return;
    }

    const db = getDb();
    const uid = req.authUser!.id;
    const profile = db.profiles.find((p) => p.userId === uid);
    if (!profile) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }
    const now = new Date().toISOString();
    profile.avatarUrl = parsed.data.url;
    db.profile_photo_history.push({
      id: newId('pph'),
      userId: uid,
      url: parsed.data.url,
      caption: parsed.data.caption,
      createdAt: now,
    });

    let createdPost = null;
    if (parsed.data.createPost) {
      const postId = newId('pst');
      const post = {
        id: postId,
        authorId: uid,
        content: parsed.data.caption,
        backgroundStyle: null,
        visibility: 'public' as const,
        hashtags: [],
        shareOfPostId: null,
        shareCount: 0,
        viewCount: 0,
        postType: 'profile_photo' as const,
        clientRequestId: null,
        isDeleted: false,
        createdAt: now,
        updatedAt: now,
      };
      db.posts.push(post);
      db.post_media.push({
        id: newId('med'),
        postId,
        url: parsed.data.url,
        mediaType: 'image',
        mimeType: parsed.data.mimeType,
        sizeBytes: parsed.data.sizeBytes,
        createdAt: now,
      });
      createdPost = serializePost(db, post, uid, onlineUsers);
    }

    await saveDb();
    res.json({
      user: serializeUser(db, uid, uid, onlineUsers, true),
      post: createdPost,
      photoHistory: db.profile_photo_history.filter((h) => h.userId === uid).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    });
  });

  // Searchable Friends, Followers, Following lists for any user profile
  app.get('/api/profile/:idOrUsername/connections', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const raw = String(req.params['idOrUsername'] || '').toLowerCase();
    const type = String(req.query['type'] || 'friends');
    const q = String(req.query['q'] || '').trim().toLowerCase();
    const viewerId = req.authUser!.id;
    const profile = db.profiles.find((p) => p.userId.toLowerCase() === raw || p.username.toLowerCase() === raw);
    if (!profile) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }

    let userIds: string[] = [];
    if (type === 'followers') {
      userIds = db.followers.filter((f) => f.followingId === profile.userId).map((f) => f.followerId);
    } else if (type === 'following') {
      userIds = db.followers.filter((f) => f.followerId === profile.userId).map((f) => f.followingId);
    } else {
      userIds = db.friendships
        .filter((f) => f.userAId === profile.userId || f.userBId === profile.userId)
        .map((f) => (f.userAId === profile.userId ? f.userBId : f.userAId));
    }

    const users = userIds
      .map((id) => serializeUser(db, id, viewerId, onlineUsers))
      .filter((u): u is NonNullable<typeof u> => Boolean(u))
      .filter((u) => !q || u.name.toLowerCase().includes(q) || u.username.toLowerCase().includes(q));

    res.json({ users });
  });

  // ==========================================================================
  // ADVANCED MESSENGER SETTINGS & CONVERSATION ACTIONS
  // ==========================================================================
  app.get('/api/messenger/settings', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const settings = getMessengerSettings(db, req.authUser!.id);
    res.json({ settings });
  });

  app.put('/api/messenger/settings', requireAuth, async (req: AuthedRequest, res: Response) => {
    const parsed = z
      .object({
        showActiveStatus: z.boolean().optional(),
        showLastSeen: z.boolean().optional(),
        allowMessageRequests: z.boolean().optional(),
        notificationsEnabled: z.boolean().optional(),
        soundEnabled: z.boolean().optional(),
        incomingCallSound: z.boolean().optional(),
        ringtoneId: z.enum(['classic', 'pulse', 'chime', 'silent']).optional(),
        ringtoneVolume: z.number().min(0).max(1).optional(),
        vibrationEnabled: z.boolean().optional(),
        speakerPreference: z.enum(['earpiece', 'speaker']).optional(),
        bluetoothPreferred: z.boolean().optional(),
        callPrivacy: z.enum(['everyone', 'friends', 'nobody']).optional(),
        chatTheme: z.enum(['cobalt', 'slate', 'ocean', 'emerald', 'sunset']).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid messenger settings.' });
      return;
    }
    const db = getDb();
    const settings = getMessengerSettings(db, req.authUser!.id);
    Object.assign(settings, parsed.data, { updatedAt: new Date().toISOString() });
    await saveDb();
    broadcastToUsers(
      Array.from(onlineUsers),
      'presence:update',
      { userId: req.authUser!.id, isOnline: settings.showActiveStatus && onlineUsers.has(req.authUser!.id) },
    );
    res.json({ settings });
  });

  app.post('/api/conversations/:convId/flag', requireAuth, async (req: AuthedRequest, res: Response) => {
    const parsed = z
      .object({ flag: z.enum(['pin', 'mute', 'archive']) })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid flag.' });
      return;
    }
    const db = getDb();
    const convId = req.params['convId'];
    const settings = getMessengerSettings(db, req.authUser!.id);
    const key =
      parsed.data.flag === 'pin'
        ? 'pinnedConversationIds'
        : parsed.data.flag === 'mute'
        ? 'mutedConversationIds'
        : 'archivedConversationIds';
    const arr = settings[key];
    const idx = arr.indexOf(convId);
    if (idx >= 0) arr.splice(idx, 1);
    else arr.push(convId);
    settings.updatedAt = new Date().toISOString();
    await saveDb();
    res.json({ settings, conversation: serializeConversation(db, convId, req.authUser!.id, onlineUsers) });
  });

  app.delete('/api/conversations/:convId', requireAuth, async (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const uid = req.authUser!.id;
    const convId = req.params['convId'];
    const conv = db.conversations.find((c) => c.id === convId);
    const member = db.conversation_members.find((m) => m.conversationId === convId && m.userId === uid);
    if (!conv || !member) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    if (conv.isGroup && member.role !== 'admin') {
      // Non-admin leaves the group instead of deleting for everyone
      db.conversation_members = db.conversation_members.filter(
        (m) => !(m.conversationId === convId && m.userId === uid),
      );
    } else {
      db.conversations = db.conversations.filter((c) => c.id !== convId);
      db.conversation_members = db.conversation_members.filter((m) => m.conversationId !== convId);
      db.messages = db.messages.filter((m) => m.conversationId !== convId);
    }
    await saveDb();
    res.json({ ok: true });
  });

  // Group Admin Controls
  app.put('/api/conversations/:convId/group', requireAuth, async (req: AuthedRequest, res: Response) => {
    const parsed = z
      .object({
        title: z.string().trim().min(2).max(80).optional(),
        description: z.string().trim().max(300).optional(),
        avatarUrl: z.string().trim().max(400).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid group details.' });
      return;
    }
    const db = getDb();
    const convId = req.params['convId'];
    const conv = db.conversations.find((c) => c.id === convId && c.isGroup);
    const mem = db.conversation_members.find((m) => m.conversationId === convId && m.userId === req.authUser!.id);
    if (!conv || !mem || mem.role !== 'admin') {
      res.status(403).json({ error: 'Only group admins can update group info.' });
      return;
    }
    if (parsed.data.title !== undefined) conv.title = parsed.data.title;
    if (parsed.data.description !== undefined) conv.description = parsed.data.description;
    if (parsed.data.avatarUrl !== undefined) conv.avatarUrl = parsed.data.avatarUrl;
    conv.updatedAt = new Date().toISOString();
    await saveDb();
    res.json({ conversation: serializeConversation(db, convId, req.authUser!.id, onlineUsers) });
  });

  app.post('/api/conversations/:convId/members', requireAuth, async (req: AuthedRequest, res: Response) => {
    const parsed = z.object({ userId: z.string().min(1) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'User ID required.' });
      return;
    }
    const db = getDb();
    const convId = req.params['convId'];
    const mem = db.conversation_members.find((m) => m.conversationId === convId && m.userId === req.authUser!.id);
    if (!mem || mem.role !== 'admin') {
      res.status(403).json({ error: 'Only group admins can add members.' });
      return;
    }
    if (!db.conversation_members.some((m) => m.conversationId === convId && m.userId === parsed.data.userId)) {
      const now = new Date().toISOString();
      db.conversation_members.push({
        conversationId: convId,
        userId: parsed.data.userId,
        role: 'member',
        joinedAt: now,
        lastReadAt: now,
      });
      await saveDb();
    }
    res.json({ conversation: serializeConversation(db, convId, req.authUser!.id, onlineUsers) });
  });

  app.post('/api/conversations/:convId/members/:targetId/role', requireAuth, async (req: AuthedRequest, res: Response) => {
    const parsed = z.object({ role: z.enum(['admin', 'member']) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid role.' });
      return;
    }
    const db = getDb();
    const convId = req.params['convId'];
    const myMem = db.conversation_members.find((m) => m.conversationId === convId && m.userId === req.authUser!.id);
    if (!myMem || myMem.role !== 'admin') {
      res.status(403).json({ error: 'Only group admins can change roles.' });
      return;
    }
    const target = db.conversation_members.find((m) => m.conversationId === convId && m.userId === req.params['targetId']);
    if (!target) {
      res.status(404).json({ error: 'Member not found.' });
      return;
    }
    target.role = parsed.data.role;
    await saveDb();
    res.json({ conversation: serializeConversation(db, convId, req.authUser!.id, onlineUsers) });
  });

  app.delete('/api/conversations/:convId/members/:targetId', requireAuth, async (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const convId = req.params['convId'];
    const uid = req.authUser!.id;
    const targetId = req.params['targetId'];
    const myMem = db.conversation_members.find((m) => m.conversationId === convId && m.userId === uid);
    if (!myMem || (targetId !== uid && myMem.role !== 'admin')) {
      res.status(403).json({ error: 'Permission denied.' });
      return;
    }
    db.conversation_members = db.conversation_members.filter(
      (m) => !(m.conversationId === convId && m.userId === targetId),
    );
    await saveDb();
    res.json({ ok: true });
  });

  // Forward message
  app.post('/api/messages/:messageId/forward', requireAuth, async (req: AuthedRequest, res: Response) => {
    const parsed = z.object({ targetConversationId: z.string().min(1) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Target conversation required.' });
      return;
    }
    const db = getDb();
    const uid = req.authUser!.id;
    const orig = db.messages.find((m) => m.id === req.params['messageId'] && !m.deletedForAll);
    if (!orig) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }
    const isSrcMember = db.conversation_members.some((m) => m.conversationId === orig.conversationId && m.userId === uid);
    const isDstMember = db.conversation_members.some((m) => m.conversationId === parsed.data.targetConversationId && m.userId === uid);
    if (!isSrcMember || !isDstMember) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const now = new Date().toISOString();
    const msg = {
      id: newId('msg'),
      conversationId: parsed.data.targetConversationId,
      senderId: uid,
      type: orig.type,
      text: orig.text,
      mediaUrl: orig.mediaUrl,
      sharedPostId: orig.sharedPostId ?? null,
      replyToMessageId: null,
      forwardedFrom: db.profiles.find((p) => p.userId === orig.senderId)?.name || 'Member',
      reactions: {},
      statusByUser: {},
      deletedForAll: false,
      createdAt: now,
    };
    db.messages.push(msg);
    const conv = db.conversations.find((c) => c.id === parsed.data.targetConversationId);
    if (conv) conv.updatedAt = now;
    await saveDb();
    const memIds = db.conversation_members
      .filter((m) => m.conversationId === parsed.data.targetConversationId)
      .map((m) => m.userId);
    const serialized = serializeMessage(db, msg);
    broadcastToUsers(memIds, 'message:new', serialized);
    res.status(201).json({ message: serialized });
  });

  // Blocked Contacts for Messenger Settings
  app.get('/api/messenger/blocked', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const uid = req.authUser!.id;
    const blocked = db.blocked_users
      .filter((b) => b.blockerId === uid)
      .map((b) => serializeUser(db, b.blockedId, uid, onlineUsers))
      .filter((u): u is NonNullable<typeof u> => Boolean(u));
    res.json({ blocked });
  });

  // WebRTC ICE / STUN / TURN Server Configuration (reads TURN credentials from server env)
  app.get('/api/calls/rtc-config', requireAuth, (_req: AuthedRequest, res: Response) => {
    const iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }> = [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
    ];
    const turnUrl = process.env['TURN_URL']?.trim();
    const turnUser = process.env['TURN_USERNAME']?.trim();
    const turnCred = process.env['TURN_CREDENTIAL']?.trim();
    if (turnUrl) {
      iceServers.push({
        urls: turnUrl.split(',').map((u) => u.trim()).filter(Boolean),
        ...(turnUser ? { username: turnUser } : {}),
        ...(turnCred ? { credential: turnCred } : {}),
      });
    }
    res.json({ iceServers, hasTurn: Boolean(turnUrl) });
  });

  // ==========================================================================
  // CALL HISTORY (WebRTC Voice / Video Calls)
  // ==========================================================================
  app.get('/api/calls/history', requireAuth, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const uid = req.authUser!.id;
    const list = db.call_history
      .filter((c) => c.callerId === uid || c.receiverId === uid)
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
      .slice(0, 60)
      .map((c) => {
        const caller = db.profiles.find((p) => p.userId === c.callerId);
        const receiver = db.profiles.find((p) => p.userId === c.receiverId);
        return {
          ...c,
          callerName: caller?.name ?? 'User',
          callerAvatar: caller?.avatarUrl ?? '',
          receiverName: receiver?.name ?? 'User',
          receiverAvatar: receiver?.avatarUrl ?? '',
        };
      });
    res.json({ calls: list });
  });

  app.post('/api/calls/log', requireAuth, async (req: AuthedRequest, res: Response) => {
    const parsed = z
      .object({
        conversationId: z.string().min(1),
        receiverId: z.string().min(1),
        callType: z.enum(['audio', 'video']),
        status: z.enum(['answered', 'missed', 'rejected', 'ended']),
        durationSec: z.number().int().min(0).default(0),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid call log.' });
      return;
    }
    const db = getDb();
    const uid = req.authUser!.id;
    const now = new Date().toISOString();
    const rec = {
      id: newId('cal'),
      conversationId: parsed.data.conversationId,
      callerId: uid,
      receiverId: parsed.data.receiverId,
      callType: parsed.data.callType,
      status: parsed.data.status,
      durationSec: parsed.data.durationSec,
      startedAt: now,
      endedAt: now,
    };
    db.call_history.push(rec);
    if (parsed.data.status === 'missed') {
      const caller = db.profiles.find((p) => p.userId === uid);
      pushNotification({
        userId: parsed.data.receiverId,
        type: 'call',
        actorId: uid,
        title: `Missed ${parsed.data.callType === 'video' ? 'Video' : 'Voice'} Call`,
        body: `You missed a call from ${caller?.name ?? 'Someone'}.`,
        entityType: 'conversation',
        entityId: parsed.data.conversationId,
      });
      broadcastToUsers([parsed.data.receiverId], 'notification:new', { type: 'call' });
    }
    await saveDb();
    res.status(201).json({ call: rec });
  });

  // ==========================================================================
  // REFERRAL WITHDRAWAL SYSTEM (Atomic bKash / Nagad)
  // ==========================================================================
  app.post('/api/referrals/withdraw', requireAuth, rateLimit(8, 60_000), async (req: AuthedRequest, res: Response) => {
    const parsed = z
      .object({
        amount: z.number().positive().max(100_000),
        method: z.enum(['bKash', 'Nagad']),
        accountNumber: z
          .string()
          .trim()
          .min(9)
          .max(20)
          .regex(/^[0-9+ -]+$/, 'Enter a valid bKash or Nagad number.'),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid withdrawal request.' });
      return;
    }
    const db = getDb();
    const uid = req.authUser!.id;
    const totalApproved = db.referral_rewards
      .filter((rw) => rw.referrerId === uid && (rw.status === 'approved' || rw.status === 'paid'))
      .reduce((sum, rw) => sum + rw.amount, 0);
    const committed = db.referral_withdrawals
      .filter((w) => w.userId === uid && w.status !== 'rejected')
      .reduce((sum, w) => sum + w.amount, 0);
    const available = Math.max(0, Number((totalApproved - committed).toFixed(2)));
    if (parsed.data.amount > available) {
      res.status(400).json({ error: `Insufficient referral balance. Available: ${available.toFixed(2)} ${db.app_settings.monetizationCurrency}.` });
      return;
    }
    const now = new Date().toISOString();
    const wd = {
      id: newId('rwd_req'),
      requestCode: `WDR-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      userId: uid,
      amount: Number(parsed.data.amount.toFixed(2)),
      method: parsed.data.method,
      accountNumber: parsed.data.accountNumber.replace(/\s+/g, ''),
      status: 'pending' as const,
      transactionRef: '',
      reviewedBy: null,
      createdAt: now,
      updatedAt: now,
    };
    db.referral_withdrawals.push(wd);
    await saveDb();
    res.status(201).json({ withdrawal: wd });
  });
}
