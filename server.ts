import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import express, { type Request, type Response } from 'express';
import multer from 'multer';
import { WebSocketServer, WebSocket } from 'ws';
import { z } from 'zod';
import {
  attachOptionalAuth,
  clearSessionCookie,
  createSessionToken,
  extractTokenFromRequest,
  generateOtpCode,
  hashSecret,
  hashToken,
  rateLimit,
  requireAuth,
  setSessionCookie,
  verifySecret,
  verifySessionToken,
  type AuthedRequest,
} from './server/auth.ts';
import {
  areFriends,
  ensureDataDirs,
  expireElapsedBoosts,
  extractHashtags,
  generateUniqueReferralCode,
  getDb,
  getMessengerSettings,
  isBlockedBetween,
  newId,
  pushNotification,
  saveDb,
  UPLOAD_DIR,
} from './server/store.ts';
import {
  REACTION_TYPES,
  serializeComments,
  serializeConversation,
  serializeMessage,
  serializeNotification,
  serializePost,
  serializeStory,
  serializeUser,
} from './server/serializers.ts';
import { registerAdminRoutes } from './server/adminRoutes.ts';
import { registerAdvancedRoutes } from './server/advancedRoutes.ts';
import type { ReactionType, StoryMusicTrack } from './src/types.ts';

ensureDataDirs();
getDb();

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '5mb' }));

// Security headers (no X-Frame-Options so AI Studio preview iframe works properly)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Safe static upload serving with path confinement & participant-only guard on voice audio
app.get('/uploads/:filename', attachOptionalAuth, (req: AuthedRequest, res: Response) => {
  const filename = path.basename(String(req.params['filename'] || ''));
  if (!filename || !/^[a-zA-Z0-9._-]+$/.test(filename)) {
    res.status(400).end();
    return;
  }
  const resolved = path.resolve(UPLOAD_DIR, filename);
  if (!resolved.startsWith(UPLOAD_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).end();
    return;
  }
  // Enforce participant-only access for Messenger voice messages
  const db = getDb();
  const voiceRec = db.voice_messages.find((v) => v.filename === filename || v.audioUrl === `/uploads/${filename}`);
  if (voiceRec) {
    const uid = req.authUser?.id;
    const isMember = uid
      ? db.conversation_members.some((m) => m.conversationId === voiceRec.conversationId && m.userId === uid)
      : false;
    if (!isMember) {
      res.status(403).json({ error: 'Only chat participants can access this voice message.' });
      return;
    }
  }
  res.sendFile(resolved);
});

const ALLOWED_MIMES: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'audio/webm': '.webm',
  'audio/mpeg': '.mp3',
  'audio/mp3': '.mp3',
  'audio/mp4': '.m4a',
  'audio/m4a': '.m4a',
  'audio/x-m4a': '.m4a',
  'audio/mp4a-latm': '.m4a',
  'audio/aac': '.aac',
  'audio/ogg': '.ogg',
  'audio/opus': '.opus',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
};

function normalizeMime(raw: string): string {
  return raw.split(';')[0].trim().toLowerCase();
}

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
    filename: (_req, file, cb) => {
      const ext = ALLOWED_MIMES[normalizeMime(file.mimetype)] || '.bin';
      cb(null, `${crypto.randomUUID()}${ext}`);
    },
  }),
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIMES[normalizeMime(file.mimetype)]) cb(null, true);
    else {
      cb(
        new Error(
          'Unsupported file type. Allowed: JPEG, PNG, WebP, GIF, MP4, WebM, M4A, AAC, Opus, MP3, OGG, WAV.',
        ),
      );
    }
  },
});

// Real-time WebSocket Presence & Event Hub
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
const socketsByUser = new Map<string, Set<WebSocket>>();
const onlineUsers = new Set<string>();

function broadcastToUsers(userIds: string[], event: string, payload: unknown): void {
  const frame = JSON.stringify({ event, payload });
  const uniqueIds = new Set(userIds);
  for (const uid of uniqueIds) {
    const conns = socketsByUser.get(uid);
    if (!conns) continue;
    for (const ws of conns) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(frame);
      }
    }
  }
}

function broadcastPresence(userId: string, online: boolean): void {
  const db = getDb();
  const settings = getMessengerSettings(db, userId);
  const exposedOnline = online && settings.showActiveStatus;
  const user = db.users.find((u) => u.id === userId);
  const frame = JSON.stringify({
    event: 'presence:update',
    payload: {
      userId,
      isOnline: exposedOnline,
      lastSeen: settings.showLastSeen && user ? user.lastSeen : null,
    },
  });
  for (const [uid, conns] of socketsByUser.entries()) {
    if (uid !== userId && isBlockedBetween(db, uid, userId)) continue;
    for (const ws of conns) {
      if (ws.readyState === WebSocket.OPEN) ws.send(frame);
    }
  }
}

wss.on('connection', (ws, req) => {
  let authedUserId: string | null = null;

  const attachUser = (uid: string) => {
    authedUserId = uid;
    if (!socketsByUser.has(uid)) socketsByUser.set(uid, new Set());
    socketsByUser.get(uid)!.add(ws);
    const wasOnline = onlineUsers.has(uid);
    onlineUsers.add(uid);
    const db = getDb();
    const user = db.users.find((u) => u.id === uid);
    if (user) user.lastSeen = new Date().toISOString();
    if (!wasOnline) broadcastPresence(uid, true);
    ws.send(JSON.stringify({ event: 'auth:ok', payload: { userId: uid } }));
  };

  // Support cookie auth on upgrade immediately
  const fakeReq = { headers: req.headers } as unknown as Request;
  const { token } = extractTokenFromRequest(fakeReq);
  if (token) {
    const payload = verifySessionToken(token);
    if (payload) {
      const user = getDb().users.find((u) => u.id === payload.sub && !u.isSuspended);
      if (user) attachUser(user.id);
    }
  }

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(String(raw)) as { event?: string; token?: string; payload?: Record<string, unknown> };
      if (msg.event === 'auth' && typeof msg.token === 'string') {
        const payload = verifySessionToken(msg.token);
        if (payload) {
          const user = getDb().users.find((u) => u.id === payload.sub && !u.isSuspended);
          if (user) attachUser(user.id);
        }
        return;
      }
      if (!authedUserId) return;

      if (msg.event === 'presence:heartbeat') {
        const user = getDb().users.find((u) => u.id === authedUserId);
        if (user) user.lastSeen = new Date().toISOString();
        return;
      }

      if (msg.event === 'typing' && msg.payload) {
        const conversationId = String(msg.payload['conversationId'] || '');
        const isTyping = Boolean(msg.payload['isTyping']);
        const db = getDb();
        const isMember = db.conversation_members.some(
          (m) => m.conversationId === conversationId && m.userId === authedUserId,
        );
        if (!isMember) return;
        const recipientIds = db.conversation_members
          .filter((m) => m.conversationId === conversationId && m.userId !== authedUserId)
          .map((m) => m.userId);
        broadcastToUsers(recipientIds, 'typing:update', {
          conversationId,
          userId: authedUserId,
          isTyping,
        });
        return;
      }

      // WebRTC Voice & Video Call Signaling (authorized non-blocked users + privacy + persistence)
      const callEvents = new Set(['call:offer', 'call:answer', 'call:ice', 'call:reject', 'call:end', 'call:busy']);
      if (msg.event && callEvents.has(msg.event) && msg.payload) {
        const toUserId = String(msg.payload['toUserId'] || '');
        const conversationId = String(msg.payload['conversationId'] || '');
        if (!toUserId || toUserId === authedUserId) return;
        const db = getDb();
        if (!db.app_settings.features.voiceCalls && msg.event === 'call:offer') {
          broadcastToUsers([authedUserId], 'call:unavailable', {
            fromUserId: toUserId,
            reason: 'Voice and video calling is disabled by administrator.',
          });
          return;
        }
        if (isBlockedBetween(db, authedUserId, toUserId)) {
          if (msg.event === 'call:offer') {
            broadcastToUsers([authedUserId], 'call:unavailable', {
              fromUserId: toUserId,
              reason: 'Unable to reach this user.',
            });
          }
          return;
        }

        const callerProfile = db.profiles.find((p) => p.userId === authedUserId);
        const nowIso = new Date().toISOString();
        const incomingCallId = String(msg.payload['callId'] || '');

        if (msg.event === 'call:offer') {
          const receiverSettings = getMessengerSettings(db, toUserId);
          if (
            receiverSettings.callPrivacy === 'nobody' ||
            (receiverSettings.callPrivacy === 'friends' && !areFriends(db, authedUserId, toUserId))
          ) {
            broadcastToUsers([authedUserId], 'call:unavailable', {
              fromUserId: toUserId,
              reason: 'This user only accepts calls based on their privacy settings.',
            });
            return;
          }

          const callId = newId('vcall');
          const callType = msg.payload['callType'] === 'video' ? 'video' : 'audio';
          const isOnline = onlineUsers.has(toUserId) && (socketsByUser.get(toUserId)?.size ?? 0) > 0;

          db.voice_calls.push({
            id: callId,
            conversationId,
            callerId: authedUserId,
            receiverId: toUserId,
            callType,
            status: isOnline ? 'ringing' : 'unavailable',
            startedAt: nowIso,
            answeredAt: null,
            endedAt: isOnline ? null : nowIso,
            durationSec: 0,
          });
          db.call_participants.push(
            { callId, userId: authedUserId, role: 'caller', joinedAt: nowIso, leftAt: isOnline ? null : nowIso },
            { callId, userId: toUserId, role: 'receiver', joinedAt: nowIso, leftAt: isOnline ? null : nowIso },
          );
          db.call_signals.push({
            id: newId('csig'),
            callId,
            conversationId,
            fromUserId: authedUserId,
            toUserId,
            signalType: 'offer',
            createdAt: nowIso,
          });

          if (!isOnline) {
            // Do not fake connection — notify caller that peer is offline and push missed call alert
            pushNotification({
              userId: toUserId,
              type: 'call',
              actorId: authedUserId,
              title: `Missed ${callType === 'video' ? 'Video' : 'Voice'} Call`,
              body: `${callerProfile?.name ?? 'Someone'} tried to call you while you were offline.`,
              entityType: 'conversation',
              entityId: conversationId,
            });
            db.call_history.push({
              id: newId('cal'),
              conversationId,
              callerId: authedUserId,
              receiverId: toUserId,
              callType,
              status: 'missed',
              durationSec: 0,
              startedAt: nowIso,
              endedAt: nowIso,
            });
            void saveDb();
            broadcastToUsers([authedUserId], 'call:unavailable', {
              fromUserId: toUserId,
              callId,
              reason: 'User is currently offline. A missed call notification was sent.',
            });
            return;
          }

          void saveDb();
          broadcastToUsers([toUserId], 'call:offer', {
            ...msg.payload,
            callId,
            fromUserId: authedUserId,
            fromName: callerProfile?.name ?? 'User',
            fromAvatar: callerProfile?.avatarUrl ?? '',
          });
          broadcastToUsers([authedUserId], 'call:ringing', {
            fromUserId: toUserId,
            callId,
          });
          return;
        }

        // Update authoritative call record for answer/reject/end
        if (incomingCallId) {
          const callRec = db.voice_calls.find((c) => c.id === incomingCallId);
          if (callRec) {
            if (msg.event === 'call:answer') {
              callRec.status = 'answered';
              callRec.answeredAt = nowIso;
            } else if (msg.event === 'call:reject') {
              callRec.status = 'rejected';
              callRec.endedAt = nowIso;
            } else if (msg.event === 'call:end') {
              callRec.status = callRec.answeredAt ? 'ended' : 'missed';
              callRec.endedAt = nowIso;
              if (callRec.answeredAt) {
                callRec.durationSec = Math.max(
                  0,
                  Math.floor((Date.now() - new Date(callRec.answeredAt).getTime()) / 1000),
                );
              }
            }
          }
          if (msg.event !== 'call:ice') {
            db.call_signals.push({
              id: newId('csig'),
              callId: incomingCallId,
              conversationId,
              fromUserId: authedUserId,
              toUserId,
              signalType: msg.event.replace('call:', ''),
              createdAt: nowIso,
            });
            void saveDb();
          }
        }

        broadcastToUsers([toUserId], msg.event, {
          ...msg.payload,
          fromUserId: authedUserId,
          fromName: callerProfile?.name ?? 'User',
          fromAvatar: callerProfile?.avatarUrl ?? '',
        });
      }
    } catch {
      // Ignore malformed WebSocket payloads
    }
  });

  ws.on('close', () => {
    if (!authedUserId) return;
    const set = socketsByUser.get(authedUserId);
    if (set) {
      set.delete(ws);
      if (set.size === 0) {
        socketsByUser.delete(authedUserId);
        onlineUsers.delete(authedUserId);
        const user = getDb().users.find((u) => u.id === authedUserId);
        if (user) {
          user.lastSeen = new Date().toISOString();
          void saveDb();
        }
        broadcastPresence(authedUserId, false);
      }
    }
  });
});

// Helper to check follower count and trigger 1,000-follower monetization notification
function checkMonetizationEligibilityNotify(userId: string): void {
  const db = getDb();
  const minFollowers = db.app_settings.monetizationMinFollowers;
  const followers = db.followers.filter((f) => f.followingId === userId).length;
  if (followers >= minFollowers) {
    const alreadyNotified = db.notifications.some(
      (n) => n.userId === userId && n.type === 'monetization' && n.entityType === 'eligibility',
    );
    if (!alreadyNotified) {
      pushNotification({
        userId,
        type: 'monetization',
        actorId: null,
        title: 'Monetization Milestone Reached',
        body: `You reached ${minFollowers.toLocaleString()} genuine followers. Review eligibility rules and submit your creator application.`,
        entityType: 'eligibility',
        entityId: userId,
      });
      broadcastToUsers([userId], 'notification:new', { type: 'monetization' });
    }
  }
}

// ============================================================================
// PUBLIC APP SETTINGS & ADS
// ============================================================================
app.get('/api/settings/public', (_req: Request, res: Response) => {
  const s = getDb().app_settings;
  res.json({
    appName: s.appName,
    appLogoUrl: s.appLogoUrl,
    appIconUrl: s.appIconUrl,
    splashScreenUrl: s.splashScreenUrl,
    primaryColor: s.primaryColor,
    secondaryColor: s.secondaryColor,
    backgroundColor: s.backgroundColor,
    appDescription: s.appDescription,
    websiteUrl: s.websiteUrl,
    supportEmail: s.supportEmail,
    contactNumber: s.contactNumber,
    defaultProfilePicUrl: s.defaultProfilePicUrl,
    defaultCoverPhotoUrl: s.defaultCoverPhotoUrl,
    loginHeadline: s.loginHeadline,
    loginSubtitle: s.loginSubtitle,
    registerHeadline: s.registerHeadline,
    registerSubtitle: s.registerSubtitle,
    maintenanceMode: s.maintenanceMode,
    features: s.features,
    referralRewardAmount: s.referralRewardAmount,
    referralRequireVerification: s.referralRequireVerification,
    monetizationMinFollowers: s.monetizationMinFollowers,
    monetizationCurrency: s.monetizationCurrency,
    communityGuidelines: s.communityGuidelines,
    announcementBanner: s.announcementBanner,
  });
});

app.get('/api/ads', (req: Request, res: Response) => {
  const db = getDb();
  const placement = String(req.query['placement'] || '').trim();
  const today = new Date().toISOString().slice(0, 10);
  const activeCampaignIds = new Set(
    db.ad_campaigns
      .filter((c) => c.status === 'active' && c.startDate <= today && c.endDate >= today)
      .map((c) => c.id),
  );
  const ads = db.advertisements
    .filter(
      (a) =>
        a.status === 'active' &&
        activeCampaignIds.has(a.campaignId) &&
        (!placement || a.placement === placement),
    )
    .map((a) => {
      const campaign = db.ad_campaigns.find((c) => c.id === a.campaignId);
      return { ...a, advertiserName: campaign?.advertiserName ?? 'Sponsored Partner' };
    });
  res.json({ ads });
});

app.post('/api/ads/:adId/event', rateLimit(60, 60_000), async (req: Request, res: Response) => {
  const parsed = z.object({ type: z.enum(['impression', 'click']) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid event.' });
    return;
  }
  const db = getDb();
  const ad = db.advertisements.find((a) => a.id === req.params['adId']);
  if (!ad) {
    res.status(404).json({ error: 'Ad not found.' });
    return;
  }
  if (parsed.data.type === 'impression') ad.impressions += 1;
  else ad.clicks += 1;
  await saveDb();
  res.json({ ok: true });
});

// ============================================================================
// MEDIA UPLOAD
// ============================================================================
app.post('/api/upload', requireAuth, rateLimit(30, 60_000), (req: AuthedRequest, res: Response) => {
  upload.single('file')(req, res, (err: unknown) => {
    if (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Upload failed.' });
      return;
    }
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'No file attached.' });
      return;
    }
    const kind = file.mimetype.startsWith('image/')
      ? 'image'
      : file.mimetype.startsWith('video/')
      ? 'video'
      : 'voice';
    res.json({
      url: `/uploads/${file.filename}`,
      mediaType: kind,
      mimeType: file.mimetype,
      sizeBytes: file.size,
    });
  });
});

// ============================================================================
// AUTHENTICATION & ACCOUNT RECOVERY
// ============================================================================
app.post('/api/auth/register', rateLimit(15, 60_000), async (req: Request, res: Response) => {
  const parsed = z
    .object({
      name: z.string().trim().min(2).max(80),
      username: z
        .string()
        .trim()
        .min(3)
        .max(30)
        .regex(/^[a-zA-Z0-9._]+$/, 'Username may only contain letters, numbers, dots, and underscores.'),
      email: z.string().trim().email().max(160).optional().or(z.literal('')),
      phone: z.string().trim().min(6).max(24).optional().or(z.literal('')),
      password: z.string().min(8).max(128),
      dob: z.string().trim().max(20).optional().default(''),
      referralCode: z.string().trim().max(24).optional().default(''),
      acceptTerms: z.literal(true),
      acceptPrivacy: z.literal(true),
      authProvider: z.enum(['email', 'phone']).default('email'),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data.' });
    return;
  }

  const email = (parsed.data.email || '').toLowerCase();
  const phone = (parsed.data.phone || '').replace(/\s+/g, '');
  if (!email && !phone) {
    res.status(400).json({ error: 'Provide either an email address or mobile number.' });
    return;
  }

  const db = getDb();
  const usernameLower = parsed.data.username.toLowerCase();
  if (db.profiles.some((p) => p.username.toLowerCase() === usernameLower)) {
    res.status(409).json({ error: 'That username is already taken.' });
    return;
  }
  if (email && db.users.some((u) => u.email && u.email.toLowerCase() === email)) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }
  if (phone && db.users.some((u) => u.phone && u.phone === phone)) {
    res.status(409).json({ error: 'An account with this mobile number already exists.' });
    return;
  }

  // Validate referral code STRICTLY on backend if provided
  const rawRef = parsed.data.referralCode.trim().toUpperCase();
  let referrerProfile = null;
  if (rawRef) {
    referrerProfile = db.profiles.find((p) => p.referralCode.toUpperCase() === rawRef) || null;
    if (!referrerProfile) {
      res.status(400).json({ error: 'Invalid referral code. Leave blank or enter a valid code.' });
      return;
    }
  }

  const { hash, salt } = hashSecret(parsed.data.password);
  const otp = generateOtpCode();
  const now = new Date().toISOString();
  const userId = newId('usr');
  const myReferralCode = generateUniqueReferralCode(db);

  const newUser = {
    id: userId,
    email,
    phone,
    passwordHash: hash,
    passwordSalt: salt,
    authProvider: parsed.data.authProvider,
    isVerified: false,
    isSuspended: false,
    suspensionReason: '',
    role: 'user' as const,
    otpHash: hashToken(otp),
    otpExpiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    resetTokenHash: null,
    resetExpiresAt: null,
    termsAcceptedAt: now,
    privacyAcceptedAt: now,
    lastSeen: now,
    createdAt: now,
  };
  db.users.push(newUser);
  db.profiles.push({
    userId,
    name: parsed.data.name,
    username: usernameLower,
    bio: '',
    location: '',
    dob: parsed.data.dob,
    avatarUrl: db.app_settings.defaultProfilePicUrl || '',
    coverUrl: db.app_settings.defaultCoverPhotoUrl || '/src/assets/images/nextgen_cover_default_1798696434108.jpg',
    isPrivate: false,
    referralCode: myReferralCode,
    referredByUserId: referrerProfile ? referrerProfile.userId : null,
  });

  // Record referral transaction atomically (prevents self-referral & duplicates)
  if (referrerProfile && referrerProfile.userId !== userId) {
    const ipHint = String(req.headers['x-forwarded-for'] || req.ip || 'direct').split(',')[0].trim();
    const recentSameIp = db.referrals.filter(
      (r) =>
        r.referrerId === referrerProfile!.userId &&
        r.ipHint === ipHint &&
        Date.now() - new Date(r.createdAt).getTime() < 24 * 3600_000,
    ).length;

    const fraudFlag = recentSameIp >= 3 ? 'Multiple signups from same network within 24h' : null;
    const requireVerify = db.app_settings.referralRequireVerification;
    const status = fraudFlag ? 'fraud_review' : requireVerify ? 'pending' : 'qualified';
    const referral = {
      id: newId('ref'),
      referrerId: referrerProfile.userId,
      referredUserId: userId,
      referralCodeUsed: rawRef,
      status: status as 'pending' | 'qualified' | 'fraud_review',
      ipHint,
      fraudFlag,
      qualifiedAt: status === 'qualified' ? now : null,
      createdAt: now,
    };
    db.referrals.push(referral);
    db.referral_rewards.push({
      id: newId('rwd'),
      referralId: referral.id,
      referrerId: referrerProfile.userId,
      amount: db.app_settings.referralRewardAmount,
      status: status === 'qualified' ? 'approved' : 'pending',
      note: fraudFlag ? 'Held for admin fraud review' : requireVerify ? 'Awaiting account verification' : 'Auto-qualified',
      approvedBy: null,
      createdAt: now,
    });
    pushNotification({
      userId: referrerProfile.userId,
      type: 'referral',
      actorId: userId,
      title: 'New Referral Signup',
      body: `${parsed.data.name} registered using your referral code (${rawRef}). Status: ${status.replace('_', ' ')}.`,
      entityType: 'referral',
      entityId: referral.id,
    });
    broadcastToUsers([referrerProfile.userId], 'notification:new', { type: 'referral' });
  }

  await saveDb();
  const token = createSessionToken(newUser);
  setSessionCookie(res, token);

  res.status(201).json({
    token,
    user: serializeUser(db, userId, userId, onlineUsers, true),
    verificationRequired: true,
    // Delivered inline when no external SMS/SMTP provider is configured
    devOtpPreview: otp,
  });
});

app.post('/api/auth/verify-otp', requireAuth, rateLimit(20, 60_000), async (req: AuthedRequest, res: Response) => {
  const parsed = z.object({ otp: z.string().trim().length(6) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter the 6-digit verification code.' });
    return;
  }
  const db = getDb();
  const user = req.authUser!;
  if (user.isVerified) {
    res.json({ user: serializeUser(db, user.id, user.id, onlineUsers, true), alreadyVerified: true });
    return;
  }
  if (!user.otpHash || !user.otpExpiresAt || new Date(user.otpExpiresAt).getTime() < Date.now()) {
    res.status(400).json({ error: 'Verification code expired. Request a new code.' });
    return;
  }
  if (hashToken(parsed.data.otp) !== user.otpHash) {
    res.status(400).json({ error: 'Incorrect verification code.' });
    return;
  }

  user.isVerified = true;
  user.otpHash = null;
  user.otpExpiresAt = null;

  // Qualify any pending referral attributed to this newly verified user
  const pendingRef = db.referrals.find((r) => r.referredUserId === user.id && r.status === 'pending');
  if (pendingRef) {
    pendingRef.status = 'qualified';
    pendingRef.qualifiedAt = new Date().toISOString();
    const reward = db.referral_rewards.find((rw) => rw.referralId === pendingRef.id);
    if (reward && reward.status === 'pending') {
      reward.status = 'approved';
      reward.note = 'Qualified upon account verification';
    }
    pushNotification({
      userId: pendingRef.referrerId,
      type: 'referral',
      actorId: user.id,
      title: 'Referral Qualified',
      body: `Your invited member verified their account! Reward (${reward?.amount ?? 0} ${db.app_settings.monetizationCurrency}) is approved.`,
      entityType: 'referral',
      entityId: pendingRef.id,
    });
    broadcastToUsers([pendingRef.referrerId], 'notification:new', { type: 'referral' });
  }

  await saveDb();
  res.json({ user: serializeUser(db, user.id, user.id, onlineUsers, true) });
});

app.post('/api/auth/resend-otp', requireAuth, rateLimit(6, 60_000), async (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  const otp = generateOtpCode();
  user.otpHash = hashToken(otp);
  user.otpExpiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
  await saveDb();
  res.json({ ok: true, devOtpPreview: otp });
});

app.post('/api/auth/login', rateLimit(20, 60_000), async (req: Request, res: Response) => {
  const parsed = z
    .object({
      identifier: z.string().trim().min(3).max(160),
      password: z.string().min(1).max(128),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter your email/phone/username and password.' });
    return;
  }

  const db = getDb();
  const ident = parsed.data.identifier.toLowerCase();
  const profileMatch = db.profiles.find((p) => p.username.toLowerCase() === ident);
  const user = db.users.find(
    (u) =>
      (u.email && u.email.toLowerCase() === ident) ||
      (u.phone && u.phone === ident.replace(/\s+/g, '')) ||
      (profileMatch && u.id === profileMatch.userId),
  );
  if (!user || !verifySecret(parsed.data.password, user.passwordHash, user.passwordSalt)) {
    res.status(401).json({ error: 'Invalid credentials.' });
    return;
  }
  if (user.isSuspended) {
    res.status(403).json({ error: `Account suspended: ${user.suspensionReason || 'Policy violation'}` });
    return;
  }

  user.lastSeen = new Date().toISOString();
  await saveDb();

  const token = createSessionToken(user);
  setSessionCookie(res, token);
  res.json({
    token,
    user: serializeUser(db, user.id, user.id, onlineUsers, true),
  });
});

app.post('/api/auth/logout', (_req: Request, res: Response) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

app.post('/api/auth/forgot-password', rateLimit(8, 60_000), async (req: Request, res: Response) => {
  const parsed = z.object({ identifier: z.string().trim().min(3).max(160) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter your email or mobile number.' });
    return;
  }
  const db = getDb();
  const ident = parsed.data.identifier.toLowerCase();
  const user = db.users.find(
    (u) =>
      (u.email && u.email.toLowerCase() === ident) ||
      (u.phone && u.phone === ident.replace(/\s+/g, '')),
  );
  if (!user) {
    res.json({ ok: true, message: 'If that account exists, a reset code has been issued.' });
    return;
  }
  const resetCode = generateOtpCode();
  user.resetTokenHash = hashToken(resetCode);
  user.resetExpiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
  await saveDb();
  res.json({ ok: true, message: 'Reset code generated (valid 15 minutes).', devResetPreview: resetCode });
});

app.post('/api/auth/reset-password', rateLimit(12, 60_000), async (req: Request, res: Response) => {
  const parsed = z
    .object({
      identifier: z.string().trim().min(3).max(160),
      code: z.string().trim().length(6),
      newPassword: z.string().min(8).max(128),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide identifier, 6-digit code, and new password (8+ chars).' });
    return;
  }
  const db = getDb();
  const ident = parsed.data.identifier.toLowerCase();
  const user = db.users.find(
    (u) =>
      (u.email && u.email.toLowerCase() === ident) ||
      (u.phone && u.phone === ident.replace(/\s+/g, '')),
  );
  if (
    !user ||
    !user.resetTokenHash ||
    !user.resetExpiresAt ||
    new Date(user.resetExpiresAt).getTime() < Date.now() ||
    hashToken(parsed.data.code) !== user.resetTokenHash
  ) {
    res.status(400).json({ error: 'Invalid or expired reset code.' });
    return;
  }
  const { hash, salt } = hashSecret(parsed.data.newPassword);
  user.passwordHash = hash;
  user.passwordSalt = salt;
  user.resetTokenHash = null;
  user.resetExpiresAt = null;
  await saveDb();
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res: Response) => {
  const db = getDb();
  res.json({ user: serializeUser(db, req.authUser!.id, req.authUser!.id, onlineUsers, true) });
});

app.get('/api/account/export', requireAuth, (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const uid = req.authUser!.id;
  const profile = db.profiles.find((p) => p.userId === uid);
  const posts = db.posts.filter((p) => p.authorId === uid && !p.isDeleted);
  const comments = db.comments.filter((c) => c.authorId === uid && !c.isDeleted);
  const referrals = db.referrals.filter((r) => r.referrerId === uid);
  res.json({
    exportedAt: new Date().toISOString(),
    account: {
      id: req.authUser!.id,
      email: req.authUser!.email,
      phone: req.authUser!.phone,
      isVerified: req.authUser!.isVerified,
      createdAt: req.authUser!.createdAt,
    },
    profile,
    posts,
    comments,
    referrals,
  });
});

app.delete('/api/account', requireAuth, async (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const uid = req.authUser!.id;
  db.users = db.users.filter((u) => u.id !== uid);
  db.profiles = db.profiles.filter((p) => p.userId !== uid);
  db.posts.forEach((p) => {
    if (p.authorId === uid) p.isDeleted = true;
  });
  db.followers = db.followers.filter((f) => f.followerId !== uid && f.followingId !== uid);
  db.friendships = db.friendships.filter((f) => f.userAId !== uid && f.userBId !== uid);
  await saveDb();
  clearSessionCookie(res);
  res.json({ ok: true });
});

// ============================================================================
// PROFILES & SEARCH
// ============================================================================
app.get('/api/profile/:idOrUsername', attachOptionalAuth, (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const raw = String(req.params['idOrUsername'] || '').toLowerCase();
  const viewerId = req.authUser?.id ?? null;
  const profile = db.profiles.find((p) => p.userId.toLowerCase() === raw || p.username.toLowerCase() === raw);
  if (!profile) {
    res.status(404).json({ error: 'Profile not found.' });
    return;
  }
  if (viewerId && isBlockedBetween(db, viewerId, profile.userId)) {
    res.status(403).json({ error: 'This profile is unavailable.' });
    return;
  }
  const user = serializeUser(db, profile.userId, viewerId, onlineUsers, viewerId === profile.userId);
  const canSeePrivate = viewerId === profile.userId;
  const canSeeFriends = canSeePrivate || (viewerId && areFriends(db, viewerId, profile.userId));
  const posts = db.posts
    .filter((p) => {
      if (p.authorId !== profile.userId || p.isDeleted) return false;
      if (p.visibility === 'public') return true;
      if (p.visibility === 'friends') return canSeeFriends;
      return canSeePrivate;
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((p) => serializePost(db, p, viewerId, onlineUsers))
    .filter(Boolean);

  res.json({ user, posts });
});

app.put('/api/profile', requireAuth, async (req: AuthedRequest, res: Response) => {
  const parsed = z
    .object({
      name: z.string().trim().min(2).max(80).optional(),
      bio: z.string().trim().max(320).optional(),
      location: z.string().trim().max(100).optional(),
      dob: z.string().trim().max(20).optional(),
      avatarUrl: z.string().trim().max(300).optional(),
      coverUrl: z.string().trim().max(300).optional(),
      isPrivate: z.boolean().optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid profile update.' });
    return;
  }
  const db = getDb();
  const profile = db.profiles.find((p) => p.userId === req.authUser!.id);
  if (!profile) {
    res.status(404).json({ error: 'Profile not found.' });
    return;
  }
  Object.assign(profile, parsed.data);
  await saveDb();
  res.json({ user: serializeUser(db, req.authUser!.id, req.authUser!.id, onlineUsers, true) });
});

app.get('/api/search', attachOptionalAuth, (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const q = String(req.query['q'] || '').trim().toLowerCase();
  const viewerId = req.authUser?.id ?? null;
  if (!q) {
    res.json({ users: [], posts: [], hashtags: [] });
    return;
  }
  const users = db.profiles
    .filter((p) => p.name.toLowerCase().includes(q) || p.username.toLowerCase().includes(q))
    .filter((p) => !viewerId || !isBlockedBetween(db, viewerId, p.userId))
    .slice(0, 20)
    .map((p) => serializeUser(db, p.userId, viewerId, onlineUsers))
    .filter(Boolean);

  const posts = db.posts
    .filter((p) => !p.isDeleted && (p.visibility === 'public' || p.authorId === viewerId))
    .filter((p) => p.content.toLowerCase().includes(q) || p.hashtags.some((h) => h.includes(q.replace('#', ''))))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 20)
    .map((p) => serializePost(db, p, viewerId, onlineUsers))
    .filter(Boolean);

  const tagCounts = new Map<string, number>();
  for (const p of db.posts) {
    if (p.isDeleted || p.visibility !== 'public') continue;
    for (const h of p.hashtags) {
      if (h.includes(q.replace('#', ''))) tagCounts.set(h, (tagCounts.get(h) ?? 0) + 1);
    }
  }
  const hashtags = Array.from(tagCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([tag, count]) => ({ tag, count }));

  res.json({ users, posts, hashtags });
});

// ============================================================================
// POSTS, FEED, REACTIONS, COMMENTS, SHARE, SAVE, REPORT
// ============================================================================
app.get('/api/posts', attachOptionalAuth, (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const viewerId = req.authUser?.id ?? null;
  const sort = String(req.query['sort'] || 'recent');
  const tag = String(req.query['tag'] || '').trim().toLowerCase().replace(/^#/, '');
  const savedOnly = req.query['saved'] === '1';

  let list = db.posts.filter((p) => {
    if (p.isDeleted) return false;
    if (viewerId && isBlockedBetween(db, viewerId, p.authorId)) return false;
    if (p.visibility === 'public') return true;
    if (!viewerId) return false;
    if (p.authorId === viewerId) return true;
    if (p.visibility === 'friends') return areFriends(db, viewerId, p.authorId);
    return false;
  });

  if (tag) {
    list = list.filter((p) => p.hashtags.includes(tag));
  }
  if (savedOnly && viewerId) {
    const savedIds = new Set(db.saved_posts.filter((s) => s.userId === viewerId).map((s) => s.postId));
    list = list.filter((p) => savedIds.has(p.id));
  }

  expireElapsedBoosts(db);
  const serialized = list
    .map((p) => serializePost(db, p, viewerId, onlineUsers))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));

  if (sort === 'popular') {
    serialized.sort((a, b) => b.totalReactions + b.commentCount * 2 + b.shareCount * 3 - (a.totalReactions + a.commentCount * 2 + a.shareCount * 3));
  } else if (sort === 'trending') {
    const now = Date.now();
    const score = (p: typeof serialized[number]) => {
      const ageHours = Math.max(1, (now - new Date(p.createdAt).getTime()) / 3_600_000);
      const boostBonus = p.isBoosted ? 150 : 0;
      return (p.totalReactions * 2 + p.commentCount * 3 + p.shareCount * 4 + 1 + boostBonus) / Math.pow(ageHours, 0.8);
    };
    serialized.sort((a, b) => score(b) - score(a));
  } else {
    serialized.sort((a, b) => {
      if (Boolean(a.isBoosted) !== Boolean(b.isBoosted)) return a.isBoosted ? -1 : 1;
      return b.createdAt.localeCompare(a.createdAt);
    });
  }

  // Compute trending hashtags from real public posts
  const tagMap = new Map<string, number>();
  for (const p of db.posts) {
    if (p.isDeleted || p.visibility !== 'public') continue;
    for (const h of p.hashtags) {
      tagMap.set(h, (tagMap.get(h) ?? 0) + 1);
    }
  }
  const trendingHashtags = Array.from(tagMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([t, count]) => ({ tag: t, count }));

  res.json({ posts: serialized.slice(0, 60), trendingHashtags });
});

app.post('/api/posts', requireAuth, rateLimit(25, 60_000), async (req: AuthedRequest, res: Response) => {
  const parsed = z
    .object({
      content: z.string().trim().max(5000).default(''),
      backgroundStyle: z.string().trim().max(80).nullable().optional(),
      visibility: z.enum(['public', 'friends', 'private']).default('public'),
      media: z
        .array(
          z.object({
            url: z.string().min(1).max(400),
            mediaType: z.enum(['image', 'video']),
            mimeType: z.string().max(80),
            sizeBytes: z.number().int().min(0),
          }),
        )
        .max(8)
        .default([]),
      shareOfPostId: z.string().nullable().optional(),
      clientRequestId: z.string().trim().max(120).nullable().optional(),
      musicTrackId: z.string().trim().max(120).nullable().optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid post content.' });
    return;
  }
  if (!parsed.data.content && parsed.data.media.length === 0 && !parsed.data.shareOfPostId) {
    res.status(400).json({ error: 'Write something or attach media before posting.' });
    return;
  }

  const db = getDb();
  const uid = req.authUser!.id;
  const reqId = parsed.data.clientRequestId || null;

  // Strict single-submit idempotency: same clientRequestId returns existing post without duplicating
  if (reqId) {
    const existingByReq = db.posts.find((p) => p.authorId === uid && p.clientRequestId === reqId && !p.isDeleted);
    if (existingByReq) {
      res.status(200).json({ post: serializePost(db, existingByReq, uid, onlineUsers), deduplicated: true });
      return;
    }
  }

  // Secondary duplicate guard: identical content + media within 30 seconds by same user
  const thirtySecAgo = Date.now() - 30_000;
  const mediaKey = parsed.data.media.map((m) => m.url).join('|');
  const recentDup = db.posts.find((p) => {
    if (p.authorId !== uid || p.isDeleted) return false;
    if (new Date(p.createdAt).getTime() < thirtySecAgo) return false;
    if (p.content.trim() !== parsed.data.content.trim()) return false;
    if ((p.shareOfPostId || null) !== (parsed.data.shareOfPostId || null)) return false;
    const pMediaKey = db.post_media.filter((m) => m.postId === p.id).map((m) => m.url).join('|');
    return pMediaKey === mediaKey;
  });
  if (recentDup) {
    res.status(409).json({
      error: 'Duplicate post blocked. This exact post was already published.',
      post: serializePost(db, recentDup, uid, onlineUsers),
    });
    return;
  }

  let postMusicTrack: StoryMusicTrack | null = null;
  if (parsed.data.musicTrackId && parsed.data.musicTrackId !== 'none') {
    const foundTrack = db.music_library.find(
      (t) => t.id === parsed.data.musicTrackId && t.isActive && t.allowInPosts,
    );
    if (!foundTrack) {
      res.status(400).json({ error: 'Selected music track is not available for posts.' });
      return;
    }
    postMusicTrack = {
      id: foundTrack.id,
      title: foundTrack.title,
      artist: foundTrack.artist,
      durationSec: foundTrack.durationSec,
      category: foundTrack.category,
      coverUrl: foundTrack.coverUrl ?? null,
      bpm: foundTrack.bpm,
      scaleNotes: foundTrack.scaleNotes,
      audioUrl: foundTrack.audioUrl ?? null,
    };
  }

  const now = new Date().toISOString();
  const postId = newId('pst');
  const post = {
    id: postId,
    authorId: uid,
    content: parsed.data.content,
    backgroundStyle: parsed.data.media.length === 0 ? parsed.data.backgroundStyle ?? null : null,
    visibility: parsed.data.visibility,
    hashtags: extractHashtags(parsed.data.content),
    shareOfPostId: parsed.data.shareOfPostId ?? null,
    shareCount: 0,
    viewCount: 0,
    postType: 'standard' as const,
    musicTrack: postMusicTrack,
    clientRequestId: reqId,
    isDeleted: false,
    createdAt: now,
    updatedAt: now,
  };
  db.posts.push(post);

  for (const m of parsed.data.media) {
    db.post_media.push({
      id: newId('med'),
      postId,
      url: m.url,
      mediaType: m.mediaType,
      mimeType: m.mimeType,
      sizeBytes: m.sizeBytes,
      createdAt: now,
    });
  }

  if (parsed.data.shareOfPostId) {
    const original = db.posts.find((p) => p.id === parsed.data.shareOfPostId && !p.isDeleted);
    if (original) {
      original.shareCount += 1;
      if (original.authorId !== req.authUser!.id) {
        const actor = db.profiles.find((p) => p.userId === req.authUser!.id);
        pushNotification({
          userId: original.authorId,
          type: 'share',
          actorId: req.authUser!.id,
          title: 'Post Shared',
          body: `${actor?.name ?? 'Someone'} shared your post.`,
          entityType: 'post',
          entityId: original.id,
        });
        broadcastToUsers([original.authorId], 'notification:new', { type: 'share' });
      }
    }
  }

  await saveDb();
  const full = serializePost(db, post, req.authUser!.id, onlineUsers);
  res.status(201).json({ post: full });
});

app.put('/api/posts/:postId', requireAuth, async (req: AuthedRequest, res: Response) => {
  const parsed = z
    .object({
      content: z.string().trim().min(1).max(5000),
      visibility: z.enum(['public', 'friends', 'private']).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid post edit.' });
    return;
  }
  const db = getDb();
  const post = db.posts.find((p) => p.id === req.params['postId'] && !p.isDeleted);
  if (!post) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }
  if (post.authorId !== req.authUser!.id) {
    res.status(403).json({ error: 'You can only edit your own posts.' });
    return;
  }
  post.content = parsed.data.content;
  post.hashtags = extractHashtags(parsed.data.content);
  if (parsed.data.visibility) post.visibility = parsed.data.visibility;
  post.updatedAt = new Date().toISOString();
  await saveDb();
  res.json({ post: serializePost(db, post, req.authUser!.id, onlineUsers) });
});

app.delete('/api/posts/:postId', requireAuth, async (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const post = db.posts.find((p) => p.id === req.params['postId'] && !p.isDeleted);
  if (!post) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }
  if (post.authorId !== req.authUser!.id && req.authUser!.role !== 'admin') {
    res.status(403).json({ error: 'You can only delete your own posts.' });
    return;
  }
  post.isDeleted = true;
  await saveDb();
  res.json({ ok: true });
});

app.post('/api/posts/:postId/react', requireAuth, async (req: AuthedRequest, res: Response) => {
  const parsed = z.object({ type: z.enum(['like', 'love', 'haha', 'wow', 'sad', 'angry']) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid reaction.' });
    return;
  }
  const db = getDb();
  const post = db.posts.find((p) => p.id === req.params['postId'] && !p.isDeleted);
  if (!post) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }
  const uid = req.authUser!.id;
  const idx = db.reactions.findIndex((r) => r.targetType === 'post' && r.targetId === post.id && r.userId === uid);
  if (idx >= 0) {
    if (db.reactions[idx].type === parsed.data.type) {
      db.reactions.splice(idx, 1);
    } else {
      db.reactions[idx].type = parsed.data.type as ReactionType;
    }
  } else {
    db.reactions.push({
      id: newId('rxn'),
      targetType: 'post',
      targetId: post.id,
      userId: uid,
      type: parsed.data.type as ReactionType,
      createdAt: new Date().toISOString(),
    });
    if (post.authorId !== uid) {
      const actor = db.profiles.find((p) => p.userId === uid);
      pushNotification({
        userId: post.authorId,
        type: 'reaction',
        actorId: uid,
        title: 'New Reaction',
        body: `${actor?.name ?? 'Someone'} reacted (${parsed.data.type}) to your post.`,
        entityType: 'post',
        entityId: post.id,
      });
      broadcastToUsers([post.authorId], 'notification:new', { type: 'reaction' });
    }
  }
  await saveDb();
  res.json({ post: serializePost(db, post, uid, onlineUsers) });
});

app.post('/api/posts/:postId/save', requireAuth, async (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const postId = req.params['postId'];
  const uid = req.authUser!.id;
  const idx = db.saved_posts.findIndex((s) => s.userId === uid && s.postId === postId);
  let isSaved = false;
  if (idx >= 0) {
    db.saved_posts.splice(idx, 1);
  } else {
    db.saved_posts.push({ userId: uid, postId, createdAt: new Date().toISOString() });
    isSaved = true;
  }
  await saveDb();
  res.json({ isSaved });
});

app.get('/api/posts/:postId/comments', attachOptionalAuth, (req: AuthedRequest, res: Response) => {
  const db = getDb();
  res.json({
    comments: serializeComments(db, req.params['postId'], req.authUser?.id ?? null, onlineUsers),
  });
});

app.post('/api/posts/:postId/comments', requireAuth, rateLimit(40, 60_000), async (req: AuthedRequest, res: Response) => {
  const parsed = z
    .object({
      content: z.string().trim().min(1).max(2000),
      parentCommentId: z.string().nullable().optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Comment cannot be empty.' });
    return;
  }
  const db = getDb();
  const post = db.posts.find((p) => p.id === req.params['postId'] && !p.isDeleted);
  if (!post) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }
  const comment = {
    id: newId('cmt'),
    postId: post.id,
    authorId: req.authUser!.id,
    parentCommentId: parsed.data.parentCommentId ?? null,
    content: parsed.data.content,
    isDeleted: false,
    createdAt: new Date().toISOString(),
  };
  db.comments.push(comment);

  const actor = db.profiles.find((p) => p.userId === req.authUser!.id);
  if (parsed.data.parentCommentId) {
    const parent = db.comments.find((c) => c.id === parsed.data.parentCommentId);
    if (parent && parent.authorId !== req.authUser!.id) {
      pushNotification({
        userId: parent.authorId,
        type: 'reply',
        actorId: req.authUser!.id,
        title: 'New Reply',
        body: `${actor?.name ?? 'Someone'} replied to your comment.`,
        entityType: 'post',
        entityId: post.id,
      });
      broadcastToUsers([parent.authorId], 'notification:new', { type: 'reply' });
    }
  } else if (post.authorId !== req.authUser!.id) {
    pushNotification({
      userId: post.authorId,
      type: 'comment',
      actorId: req.authUser!.id,
      title: 'New Comment',
      body: `${actor?.name ?? 'Someone'} commented on your post.`,
      entityType: 'post',
      entityId: post.id,
    });
    broadcastToUsers([post.authorId], 'notification:new', { type: 'comment' });
  }

  await saveDb();
  res.status(201).json({
    comments: serializeComments(db, post.id, req.authUser!.id, onlineUsers),
  });
});

app.post('/api/comments/:commentId/react', requireAuth, async (req: AuthedRequest, res: Response) => {
  const parsed = z.object({ type: z.enum(REACTION_TYPES as [ReactionType, ...ReactionType[]]) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid reaction.' });
    return;
  }
  const db = getDb();
  const comment = db.comments.find((c) => c.id === req.params['commentId'] && !c.isDeleted);
  if (!comment) {
    res.status(404).json({ error: 'Comment not found.' });
    return;
  }
  const uid = req.authUser!.id;
  const idx = db.reactions.findIndex((r) => r.targetType === 'comment' && r.targetId === comment.id && r.userId === uid);
  if (idx >= 0) {
    if (db.reactions[idx].type === parsed.data.type) db.reactions.splice(idx, 1);
    else db.reactions[idx].type = parsed.data.type;
  } else {
    db.reactions.push({
      id: newId('rxn'),
      targetType: 'comment',
      targetId: comment.id,
      userId: uid,
      type: parsed.data.type,
      createdAt: new Date().toISOString(),
    });
  }
  await saveDb();
  res.json({ comments: serializeComments(db, comment.postId, uid, onlineUsers) });
});

app.post('/api/posts/:postId/view', attachOptionalAuth, async (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const post = db.posts.find((p) => p.id === req.params['postId'] && !p.isDeleted);
  if (!post) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }
  const ipKey = String(req.headers['x-forwarded-for'] || req.ip || 'anon').split(',')[0].trim();
  const viewerKey = req.authUser ? `usr:${req.authUser.id}` : `ip:${hashToken(ipKey).slice(0, 16)}`;
  const now = new Date().toISOString();
  const existing = db.post_views.find((v) => v.postId === post.id && v.viewerKey === viewerKey);
  let alreadyViewed = false;
  if (existing) {
    alreadyViewed = true;
  } else {
    db.post_views.push({
      postId: post.id,
      viewerKey,
      totalHits: 1,
      firstViewedAt: now,
      lastViewedAt: now,
    });
  }
  const uniqueViewCount = db.post_views.filter((v) => v.postId === post.id).length;
  if (!alreadyViewed || post.viewCount !== uniqueViewCount) {
    post.viewCount = uniqueViewCount;
    await saveDb();
  }
  res.json({ ok: true, alreadyViewed, viewCount: uniqueViewCount, uniqueViewCount });
});

app.post('/api/reports', requireAuth, rateLimit(15, 60_000), async (req: AuthedRequest, res: Response) => {
  const parsed = z
    .object({
      targetType: z.enum(['post', 'comment', 'user', 'message']),
      targetId: z.string().min(1),
      reason: z.string().trim().min(2).max(120),
      details: z.string().trim().max(500).default(''),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a report reason.' });
    return;
  }
  const db = getDb();
  const report = {
    id: newId('rpt'),
    reporterId: req.authUser!.id,
    ...parsed.data,
    status: 'open' as const,
    reviewedBy: null,
    resolutionNote: '',
    createdAt: new Date().toISOString(),
  };
  db.reports.push(report);
  await saveDb();
  res.status(201).json({ report });
});

// ============================================================================
// FOLLOWERS, FRIENDS, BLOCKS
// ============================================================================
app.get('/api/network', requireAuth, (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const uid = req.authUser!.id;
  const blockedIds = new Set(db.blocked_users.filter((b) => b.blockerId === uid).map((b) => b.blockedId));

  const incomingRequests = db.friend_requests
    .filter((r) => r.toUserId === uid && r.status === 'pending')
    .map((r) => ({
      id: r.id,
      user: serializeUser(db, r.fromUserId, uid, onlineUsers),
      createdAt: r.createdAt,
    }))
    .filter((r) => Boolean(r.user));

  const friends = db.friendships
    .filter((f) => f.userAId === uid || f.userBId === uid)
    .map((f) => serializeUser(db, f.userAId === uid ? f.userBId : f.userAId, uid, onlineUsers))
    .filter(Boolean);

  const followers = db.followers
    .filter((f) => f.followingId === uid)
    .map((f) => serializeUser(db, f.followerId, uid, onlineUsers))
    .filter(Boolean);

  const following = db.followers
    .filter((f) => f.followerId === uid)
    .map((f) => serializeUser(db, f.followingId, uid, onlineUsers))
    .filter(Boolean);

  const blocked = Array.from(blockedIds)
    .map((bid) => serializeUser(db, bid, uid, onlineUsers))
    .filter(Boolean);

  const suggestions = db.users
    .filter((u) => u.id !== uid && !u.isSuspended && !blockedIds.has(u.id) && !isBlockedBetween(db, uid, u.id))
    .map((u) => serializeUser(db, u.id, uid, onlineUsers))
    .filter((u): u is NonNullable<typeof u> => Boolean(u))
    .slice(0, 30);

  res.json({ incomingRequests, friends, followers, following, blocked, suggestions });
});

app.post('/api/users/:targetId/follow', requireAuth, async (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const uid = req.authUser!.id;
  const targetId = req.params['targetId'];
  if (uid === targetId) {
    res.status(400).json({ error: 'You cannot follow yourself.' });
    return;
  }
  const idx = db.followers.findIndex((f) => f.followerId === uid && f.followingId === targetId);
  let isFollowing = false;
  if (idx >= 0) {
    db.followers.splice(idx, 1);
  } else {
    db.followers.push({ followerId: uid, followingId: targetId, createdAt: new Date().toISOString() });
    isFollowing = true;
    const actor = db.profiles.find((p) => p.userId === uid);
    pushNotification({
      userId: targetId,
      type: 'follow',
      actorId: uid,
      title: 'New Follower',
      body: `${actor?.name ?? 'Someone'} started following you.`,
      entityType: 'user',
      entityId: uid,
    });
    broadcastToUsers([targetId], 'notification:new', { type: 'follow' });
    checkMonetizationEligibilityNotify(targetId);
  }
  await saveDb();
  res.json({ isFollowing, user: serializeUser(db, targetId, uid, onlineUsers) });
});

app.post('/api/users/:targetId/friend-request', requireAuth, async (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const uid = req.authUser!.id;
  const targetId = req.params['targetId'];
  if (uid === targetId) {
    res.status(400).json({ error: 'You cannot send a friend request to yourself.' });
    return;
  }
  if (areFriends(db, uid, targetId)) {
    res.status(400).json({ error: 'Already friends.' });
    return;
  }
  const existing = db.friend_requests.find(
    (r) =>
      r.status === 'pending' &&
      ((r.fromUserId === uid && r.toUserId === targetId) || (r.fromUserId === targetId && r.toUserId === uid)),
  );
  if (existing) {
    res.json({ request: existing });
    return;
  }
  const now = new Date().toISOString();
  const fr = {
    id: newId('frq'),
    fromUserId: uid,
    toUserId: targetId,
    status: 'pending' as const,
    createdAt: now,
    updatedAt: now,
  };
  db.friend_requests.push(fr);
  const actor = db.profiles.find((p) => p.userId === uid);
  pushNotification({
    userId: targetId,
    type: 'friend_request',
    actorId: uid,
    title: 'Friend Request',
    body: `${actor?.name ?? 'Someone'} sent you a friend request.`,
    entityType: 'friend_request',
    entityId: fr.id,
  });
  broadcastToUsers([targetId], 'notification:new', { type: 'friend_request' });
  await saveDb();
  res.status(201).json({ request: fr });
});

app.post('/api/friend-requests/:requestId/respond', requireAuth, async (req: AuthedRequest, res: Response) => {
  const parsed = z.object({ action: z.enum(['accept', 'reject']) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid response action.' });
    return;
  }
  const db = getDb();
  const uid = req.authUser!.id;
  const fr = db.friend_requests.find((r) => r.id === req.params['requestId'] && r.toUserId === uid && r.status === 'pending');
  if (!fr) {
    res.status(404).json({ error: 'Friend request not found.' });
    return;
  }
  fr.status = parsed.data.action === 'accept' ? 'accepted' : 'rejected';
  fr.updatedAt = new Date().toISOString();

  if (parsed.data.action === 'accept') {
    const [a, b] = fr.fromUserId < fr.toUserId ? [fr.fromUserId, fr.toUserId] : [fr.toUserId, fr.fromUserId];
    if (!db.friendships.some((f) => f.userAId === a && f.userBId === b)) {
      db.friendships.push({ userAId: a, userBId: b, createdAt: new Date().toISOString() });
    }
    const actor = db.profiles.find((p) => p.userId === uid);
    pushNotification({
      userId: fr.fromUserId,
      type: 'friend_accept',
      actorId: uid,
      title: 'Friend Request Accepted',
      body: `${actor?.name ?? 'Someone'} accepted your friend request.`,
      entityType: 'user',
      entityId: uid,
    });
    broadcastToUsers([fr.fromUserId], 'notification:new', { type: 'friend_accept' });
  }
  await saveDb();
  res.json({ ok: true, status: fr.status });
});

app.delete('/api/friends/:targetId', requireAuth, async (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const uid = req.authUser!.id;
  const targetId = req.params['targetId'];
  const [a, b] = uid < targetId ? [uid, targetId] : [targetId, uid];
  db.friendships = db.friendships.filter((f) => !(f.userAId === a && f.userBId === b));
  await saveDb();
  res.json({ ok: true });
});

app.post('/api/users/:targetId/block', requireAuth, async (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const uid = req.authUser!.id;
  const targetId = req.params['targetId'];
  if (uid === targetId) {
    res.status(400).json({ error: 'Cannot block yourself.' });
    return;
  }
  const idx = db.blocked_users.findIndex((b) => b.blockerId === uid && b.blockedId === targetId);
  let isBlocked = false;
  if (idx >= 0) {
    db.blocked_users.splice(idx, 1);
  } else {
    db.blocked_users.push({ blockerId: uid, blockedId: targetId, createdAt: new Date().toISOString() });
    db.followers = db.followers.filter(
      (f) => !(f.followerId === uid && f.followingId === targetId) && !(f.followerId === targetId && f.followingId === uid),
    );
    const [a, b] = uid < targetId ? [uid, targetId] : [targetId, uid];
    db.friendships = db.friendships.filter((f) => !(f.userAId === a && f.userBId === b));
    isBlocked = true;
  }
  await saveDb();
  res.json({ isBlocked });
});

// ============================================================================
// REAL REFERRAL SYSTEM
// ============================================================================
app.get('/api/referrals/me', requireAuth, (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const uid = req.authUser!.id;
  const profile = db.profiles.find((p) => p.userId === uid);
  const code = profile?.referralCode || '';
  const origin = process.env['APP_URL']?.replace(/\/$/, '') || `${req.protocol}://${req.get('host')}`;
  const refs = db.referrals.filter((r) => r.referrerId === uid).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  let totalRewardsEarned = 0;
  let pendingBalance = 0;
  const history = refs.map((r) => {
    const referredProfile = db.profiles.find((p) => p.userId === r.referredUserId);
    const referredUser = db.users.find((u) => u.id === r.referredUserId);
    const reward = db.referral_rewards.find((rw) => rw.referralId === r.id);
    if (reward && (reward.status === 'approved' || reward.status === 'paid')) {
      totalRewardsEarned += reward.amount;
    } else if (reward && reward.status === 'pending') {
      pendingBalance += reward.amount;
    }
    return {
      id: r.id,
      referredUserId: r.referredUserId,
      referredUserName: referredProfile?.name ?? 'User',
      referredUsername: referredProfile?.username ?? '',
      isVerified: referredUser?.isVerified ?? false,
      status: r.status,
      fraudFlag: r.fraudFlag,
      rewardAmount: reward?.amount ?? 0,
      rewardStatus: reward?.status ?? 'pending',
      createdAt: r.createdAt,
      qualifiedAt: r.qualifiedAt,
    };
  });

  const withdrawals = db.referral_withdrawals
    .filter((w) => w.userId === uid)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const committedWithdrawals = withdrawals
    .filter((w) => w.status !== 'rejected')
    .reduce((sum, w) => sum + w.amount, 0);

  const availableBalance = Math.max(0, Number((totalRewardsEarned - committedWithdrawals).toFixed(2)));

  const earningsHistory = db.referral_rewards
    .filter((rw) => rw.referrerId === uid)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((rw) => {
      const ref = db.referrals.find((r) => r.id === rw.referralId);
      const refProfile = ref ? db.profiles.find((p) => p.userId === ref.referredUserId) : null;
      return {
        id: rw.id,
        amount: rw.amount,
        type: 'referral_reward',
        status: rw.status,
        description: rw.note || `Referral bonus from ${refProfile?.name ?? 'member'}`,
        referredUserName: refProfile?.name ?? 'User',
        createdAt: rw.createdAt,
      };
    });

  res.json({
    referralCode: code,
    referralLink: `${origin}/?ref=${encodeURIComponent(code)}`,
    rewardPerReferral: db.app_settings.referralRewardAmount,
    currency: db.app_settings.monetizationCurrency,
    totalInvited: refs.length,
    successfulReferrals: refs.filter((r) => r.status === 'qualified').length,
    pendingReferrals: refs.filter((r) => r.status === 'pending').length,
    flaggedReferrals: refs.filter((r) => r.status === 'fraud_review').length,
    totalRewardsEarned: Number(totalRewardsEarned.toFixed(2)),
    availableBalance,
    pendingBalance: Number(pendingBalance.toFixed(2)),
    history,
    earningsHistory,
    withdrawals,
  });
});

// ============================================================================
// STORIES (24-HOUR EXPIRATION)
// ============================================================================
// ============================================================================
// ADMIN-CURATED MUSIC LIBRARY (Read-only for users)
// ============================================================================
app.get('/api/music', attachOptionalAuth, (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const scope = String(req.query['scope'] || 'all').toLowerCase();
  const q = String(req.query['q'] || '').trim().toLowerCase();
  const category = String(req.query['category'] || '').trim().toLowerCase();

  const tracks = db.music_library
    .filter((t) => t.isActive)
    .filter((t) => {
      if (scope === 'story' || scope === 'stories') return t.allowInStories;
      if (scope === 'post' || scope === 'posts') return t.allowInPosts;
      return true;
    })
    .filter((t) => {
      if (category && category !== 'all' && (t.category || '').toLowerCase() !== category) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        (t.category || '').toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      if (Boolean(a.isBuiltIn) !== Boolean(b.isBuiltIn)) return a.isBuiltIn ? 1 : -1;
      return b.createdAt.localeCompare(a.createdAt);
    })
    .map((t) => ({
      id: t.id,
      title: t.title,
      artist: t.artist,
      category: t.category || 'Trending',
      durationSec: t.durationSec,
      coverUrl: t.coverUrl ?? null,
      bpm: t.bpm,
      scaleNotes: t.scaleNotes,
      audioUrl: t.audioUrl ?? null,
      allowInStories: t.allowInStories,
      allowInPosts: t.allowInPosts,
    }));

  res.json({ tracks });
});

app.get('/api/stories', requireAuth, (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const uid = req.authUser!.id;
  const nowIso = new Date().toISOString();
  const active = db.stories
    .filter((s) => s.expiresAt > nowIso)
    .filter((s) => !isBlockedBetween(db, uid, s.authorId))
    .filter((s) => {
      if (s.authorId === uid) return true;
      if (s.privacy === 'private') return false;
      if (s.privacy === 'friends') return areFriends(db, uid, s.authorId);
      return true;
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((s) => serializeStory(db, s, uid, onlineUsers))
    .filter(Boolean);
  res.json({ stories: active });
});

app.post('/api/stories', requireAuth, rateLimit(20, 60_000), async (req: AuthedRequest, res: Response) => {
  const db = getDb();
  if (!db.app_settings.features.stories) {
    res.status(403).json({ error: 'Stories feature is currently disabled by administrator.' });
    return;
  }
  const parsed = z
    .object({
      mediaUrl: z.string().trim().max(400).nullable().optional(),
      mediaType: z.enum(['image', 'video', 'text']).default('text'),
      caption: z.string().trim().max(300).default(''),
      backgroundStyle: z.string().trim().max(80).nullable().optional(),
      privacy: z.enum(['public', 'friends', 'private']).default('public'),
      musicTrackId: z.string().trim().max(120).nullable().optional(),
      musicTrack: z
        .object({
          id: z.string().min(1).max(80),
        })
        .passthrough()
        .nullable()
        .optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid story.' });
    return;
  }

  // Strictly resolve music only from the Admin-managed Music Library
  const requestedTrackId = parsed.data.musicTrackId || parsed.data.musicTrack?.id || null;
  let resolvedMusic: StoryMusicTrack | null = null;
  if (requestedTrackId && requestedTrackId !== 'none') {
    const foundTrack = db.music_library.find(
      (t) => t.id === requestedTrackId && t.isActive && t.allowInStories,
    );
    if (!foundTrack) {
      res.status(403).json({
        error: 'Only music tracks added by the administrator can be used in stories.',
      });
      return;
    }
    resolvedMusic = {
      id: foundTrack.id,
      title: foundTrack.title,
      artist: foundTrack.artist,
      durationSec: foundTrack.durationSec,
      category: foundTrack.category,
      coverUrl: foundTrack.coverUrl ?? null,
      bpm: foundTrack.bpm,
      scaleNotes: foundTrack.scaleNotes,
      audioUrl: foundTrack.audioUrl ?? null,
    };
  }

  const now = Date.now();
  const story = {
    id: newId('sty'),
    authorId: req.authUser!.id,
    mediaUrl: parsed.data.mediaUrl ?? null,
    mediaType: parsed.data.mediaType,
    caption: parsed.data.caption,
    backgroundStyle: parsed.data.backgroundStyle ?? 'from-blue-600 to-indigo-700',
    privacy: parsed.data.privacy,
    musicTrack: resolvedMusic,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 24 * 3600_000).toISOString(),
  };
  db.stories.push(story);
  await saveDb();
  res.status(201).json({ story: serializeStory(db, story, req.authUser!.id, onlineUsers) });
});

app.post('/api/stories/:storyId/view', requireAuth, async (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const uid = req.authUser!.id;
  const storyId = req.params['storyId'];
  if (!db.story_views.some((v) => v.storyId === storyId && v.viewerId === uid)) {
    db.story_views.push({ storyId, viewerId: uid, viewedAt: new Date().toISOString() });
    await saveDb();
  }
  res.json({ ok: true });
});

app.post('/api/stories/:storyId/react', requireAuth, async (req: AuthedRequest, res: Response) => {
  const parsed = z
    .object({
      emoji: z.string().trim().max(16).default('❤️'),
      replyText: z.string().trim().max(500).default(''),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid reaction.' });
    return;
  }
  const db = getDb();
  const uid = req.authUser!.id;
  const story = db.stories.find((s) => s.id === req.params['storyId']);
  if (!story) {
    res.status(404).json({ error: 'Story not found or expired.' });
    return;
  }
  // Strict rule: story owner cannot react or reply to their own story
  if (story.authorId === uid) {
    res.status(403).json({ error: 'You cannot like or reply to your own story.' });
    return;
  }

  const now = new Date().toISOString();
  const replyText = parsed.data.replyText.trim();
  const actor = db.profiles.find((p) => p.userId === uid);
  let deliveredConversationId: string | null = null;

  if (replyText) {
    // Route story reply DIRECTLY to 1-to-1 Messenger conversation
    let conv = db.conversations.find((c) => {
      if (c.isGroup) return false;
      const mems = db.conversation_members.filter((m) => m.conversationId === c.id).map((m) => m.userId);
      return mems.length === 2 && mems.includes(uid) && mems.includes(story.authorId);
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
        { conversationId: conv.id, userId: story.authorId, role: 'member', joinedAt: now, lastReadAt: now },
      );
    }
    const msg = {
      id: newId('msg'),
      conversationId: conv.id,
      senderId: uid,
      type: 'story_reply' as const,
      text: replyText,
      mediaUrl: null,
      storyRef: {
        storyId: story.id,
        caption: story.caption || 'Story',
        mediaUrl: story.mediaUrl,
      },
      replyToMessageId: null,
      reactions: {},
      statusByUser: {
        [story.authorId]: onlineUsers.has(story.authorId) ? ('delivered' as const) : ('sent' as const),
      },
      deletedForAll: false,
      createdAt: now,
    };
    db.messages.push(msg);
    conv.updatedAt = now;
    deliveredConversationId = conv.id;

    db.story_reactions.push({
      id: newId('srx'),
      storyId: story.id,
      userId: uid,
      emoji: '💬',
      replyText,
      createdAt: now,
    });

    broadcastToUsers([uid, story.authorId], 'message:new', serializeMessage(db, msg));
    pushNotification({
      userId: story.authorId,
      type: 'message',
      actorId: uid,
      title: 'Story Reply in Messenger',
      body: `${actor?.name ?? 'Someone'} replied to your story: ${replyText.slice(0, 120)}`,
      entityType: 'conversation',
      entityId: conv.id,
    });
    broadcastToUsers([story.authorId], 'notification:new', { type: 'message' });
  } else {
    // Reaction only: upsert per user+story so counts stay genuine and never spam duplicate likes
    const existingIdx = db.story_reactions.findIndex(
      (r) => r.storyId === story.id && r.userId === uid && !r.replyText,
    );
    if (existingIdx >= 0) {
      if (db.story_reactions[existingIdx].emoji === parsed.data.emoji) {
        db.story_reactions.splice(existingIdx, 1);
      } else {
        db.story_reactions[existingIdx].emoji = parsed.data.emoji;
        db.story_reactions[existingIdx].createdAt = now;
      }
    } else {
      db.story_reactions.push({
        id: newId('srx'),
        storyId: story.id,
        userId: uid,
        emoji: parsed.data.emoji,
        replyText: '',
        createdAt: now,
      });
      pushNotification({
        userId: story.authorId,
        type: 'story_reaction',
        actorId: uid,
        title: 'Story Reaction',
        body: `${actor?.name ?? 'Someone'} reacted ${parsed.data.emoji} to your story.`,
        entityType: 'story',
        entityId: story.id,
      });
      broadcastToUsers([story.authorId], 'notification:new', { type: 'story_reaction' });
    }
  }

  await saveDb();
  res.json({ story: serializeStory(db, story, uid, onlineUsers), conversationId: deliveredConversationId });
});

// ============================================================================
// REAL-TIME MESSENGER (AUTHORIZED PARTICIPANTS ONLY)
// ============================================================================
app.get('/api/conversations', requireAuth, (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const uid = req.authUser!.id;
  const ids = db.conversation_members.filter((m) => m.userId === uid).map((m) => m.conversationId);
  const list = ids
    .map((id) => serializeConversation(db, id, uid, onlineUsers))
    .filter((c): c is NonNullable<typeof c> => Boolean(c))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  res.json({ conversations: list });
});

app.post('/api/conversations', requireAuth, async (req: AuthedRequest, res: Response) => {
  const parsed = z
    .object({
      participantIds: z.array(z.string().min(1)).min(1).max(30),
      isGroup: z.boolean().default(false),
      title: z.string().trim().max(80).default(''),
      description: z.string().trim().max(300).default(''),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Select at least one participant.' });
    return;
  }
  const db = getDb();
  const uid = req.authUser!.id;
  const uniqueMembers = Array.from(new Set([uid, ...parsed.data.participantIds]));
  const willBeGroup = parsed.data.isGroup || uniqueMembers.length > 2;
  if (willBeGroup && !db.app_settings.features.groupChats) {
    res.status(403).json({ error: 'Group chats are currently disabled by administrator.' });
    return;
  }

  // Reuse existing 1-to-1 conversation
  if (!willBeGroup && uniqueMembers.length === 2) {
    const otherId = uniqueMembers.find((id) => id !== uid)!;
    if (isBlockedBetween(db, uid, otherId)) {
      res.status(403).json({ error: 'Messaging unavailable with this user.' });
      return;
    }
    const existing = db.conversations.find((c) => {
      if (c.isGroup) return false;
      const members = db.conversation_members.filter((m) => m.conversationId === c.id).map((m) => m.userId);
      return members.length === 2 && members.includes(uid) && members.includes(otherId);
    });
    if (existing) {
      res.json({ conversation: serializeConversation(db, existing.id, uid, onlineUsers) });
      return;
    }
  }

  const now = new Date().toISOString();
  const convId = newId('cnv');
  db.conversations.push({
    id: convId,
    isGroup: willBeGroup,
    title: parsed.data.title,
    description: parsed.data.description || '',
    avatarUrl: '',
    createdBy: uid,
    createdAt: now,
    updatedAt: now,
  });
  for (const memberId of uniqueMembers) {
    db.conversation_members.push({
      conversationId: convId,
      userId: memberId,
      role: memberId === uid ? 'admin' : 'member',
      joinedAt: now,
      lastReadAt: now,
    });
  }
  await saveDb();
  res.status(201).json({ conversation: serializeConversation(db, convId, uid, onlineUsers) });
});

app.get('/api/conversations/:convId/messages', requireAuth, async (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const uid = req.authUser!.id;
  const convId = req.params['convId'];
  const membership = db.conversation_members.find((m) => m.conversationId === convId && m.userId === uid);
  if (!membership) {
    res.status(403).json({ error: 'Access denied to this conversation.' });
    return;
  }
  const q = String(req.query['q'] || '').trim().toLowerCase();
  const now = new Date().toISOString();
  membership.lastReadAt = now;

  const msgs = db.messages
    .filter((m) => m.conversationId === convId)
    .filter((m) => !q || (!m.deletedForAll && m.text.toLowerCase().includes(q)))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  let changed = false;
  for (const m of msgs) {
    if (m.senderId !== uid && m.statusByUser[uid] !== 'seen') {
      m.statusByUser[uid] = 'seen';
      changed = true;
    }
  }
  if (changed) {
    const others = db.conversation_members
      .filter((m) => m.conversationId === convId && m.userId !== uid)
      .map((m) => m.userId);
    broadcastToUsers(others, 'message:seen', { conversationId: convId, userId: uid });
  }
  await saveDb();
  res.json({ messages: msgs.map((m) => serializeMessage(db, m)) });
});

app.post('/api/conversations/:convId/messages', requireAuth, rateLimit(60, 60_000), async (req: AuthedRequest, res: Response) => {
  const parsed = z
    .object({
      type: z.enum(['text', 'image', 'video', 'voice']).default('text'),
      text: z.string().trim().max(4000).default(''),
      mediaUrl: z.string().trim().max(400).nullable().optional(),
      replyToMessageId: z.string().nullable().optional(),
      voiceMeta: z
        .object({
          durationSec: z.number().min(0).max(600),
          waveform: z.array(z.number().min(0).max(1)).max(80).default([]),
          mimeType: z.string().max(80).default('audio/webm'),
        })
        .nullable()
        .optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid message.' });
    return;
  }
  if (!parsed.data.text && !parsed.data.mediaUrl) {
    res.status(400).json({ error: 'Message cannot be empty.' });
    return;
  }

  const db = getDb();
  const uid = req.authUser!.id;
  const convId = req.params['convId'];
  const conv = db.conversations.find((c) => c.id === convId);
  const myMember = db.conversation_members.find((m) => m.conversationId === convId && m.userId === uid);
  if (!conv || !myMember) {
    res.status(403).json({ error: 'Access denied to this conversation.' });
    return;
  }

  const members = db.conversation_members.filter((m) => m.conversationId === convId);
  const statusByUser: Record<string, 'sent' | 'delivered' | 'seen'> = {};
  for (const m of members) {
    if (m.userId === uid) continue;
    statusByUser[m.userId] = onlineUsers.has(m.userId) ? 'delivered' : 'sent';
  }

  const now = new Date().toISOString();
  const msg = {
    id: newId('msg'),
    conversationId: convId,
    senderId: uid,
    type: parsed.data.type,
    text: parsed.data.text,
    mediaUrl: parsed.data.mediaUrl ?? null,
    voiceMeta: parsed.data.type === 'voice' ? parsed.data.voiceMeta ?? null : null,
    replyToMessageId: parsed.data.replyToMessageId ?? null,
    reactions: {},
    statusByUser,
    deletedForAll: false,
    createdAt: now,
  };
  db.messages.push(msg);
  if (parsed.data.type === 'voice' && parsed.data.mediaUrl) {
    const fname = parsed.data.mediaUrl.split('/').pop() || '';
    db.voice_messages.push({
      id: newId('vmsg'),
      messageId: msg.id,
      conversationId: convId,
      senderId: uid,
      audioUrl: parsed.data.mediaUrl,
      filename: fname,
      mimeType: parsed.data.voiceMeta?.mimeType || 'audio/webm',
      durationSec: parsed.data.voiceMeta?.durationSec ?? 0,
      waveform: parsed.data.voiceMeta?.waveform ?? [],
      createdAt: now,
    });
  }
  conv.updatedAt = now;
  myMember.lastReadAt = now;

  const recipientIds = members.filter((m) => m.userId !== uid).map((m) => m.userId);
  const actor = db.profiles.find((p) => p.userId === uid);
  for (const rid of recipientIds) {
    if (!onlineUsers.has(rid)) {
      pushNotification({
        userId: rid,
        type: 'message',
        actorId: uid,
        title: `Message from ${actor?.name ?? 'Someone'}`,
        body: parsed.data.text.slice(0, 120) || `[${parsed.data.type}]`,
        entityType: 'conversation',
        entityId: convId,
      });
    }
  }
  await saveDb();

  const serialized = serializeMessage(db, msg);
  broadcastToUsers(
    members.map((m) => m.userId),
    'message:new',
    serialized,
  );
  res.status(201).json({ message: serialized });
});

app.post('/api/messages/:messageId/react', requireAuth, async (req: AuthedRequest, res: Response) => {
  const parsed = z.object({ emoji: z.string().trim().min(1).max(16) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid emoji.' });
    return;
  }
  const db = getDb();
  const uid = req.authUser!.id;
  const msg = db.messages.find((m) => m.id === req.params['messageId']);
  if (!msg) {
    res.status(404).json({ error: 'Message not found.' });
    return;
  }
  const isMember = db.conversation_members.some((m) => m.conversationId === msg.conversationId && m.userId === uid);
  if (!isMember) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }
  if (msg.reactions[uid] === parsed.data.emoji) delete msg.reactions[uid];
  else msg.reactions[uid] = parsed.data.emoji;
  await saveDb();
  const memberIds = db.conversation_members
    .filter((m) => m.conversationId === msg.conversationId)
    .map((m) => m.userId);
  const serialized = serializeMessage(db, msg);
  broadcastToUsers(memberIds, 'message:reaction', serialized);
  res.json({ message: serialized });
});

app.delete('/api/messages/:messageId', requireAuth, async (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const uid = req.authUser!.id;
  const msg = db.messages.find((m) => m.id === req.params['messageId']);
  if (!msg || msg.senderId !== uid) {
    res.status(403).json({ error: 'You can only delete your own messages.' });
    return;
  }
  msg.deletedForAll = true;
  msg.text = '';
  msg.mediaUrl = null;
  await saveDb();
  const memberIds = db.conversation_members
    .filter((m) => m.conversationId === msg.conversationId)
    .map((m) => m.userId);
  broadcastToUsers(memberIds, 'message:deleted', { id: msg.id, conversationId: msg.conversationId });
  res.json({ ok: true });
});

// ============================================================================
// NOTIFICATIONS
// ============================================================================
app.get('/api/notifications', requireAuth, (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const uid = req.authUser!.id;
  const list = db.notifications
    .filter((n) => n.userId === uid)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 80)
    .map((n) => serializeNotification(db, n));
  const unreadCount = db.notifications.filter((n) => n.userId === uid && !n.isRead).length;
  res.json({ notifications: list, unreadCount });
});

app.post('/api/notifications/read-all', requireAuth, async (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const uid = req.authUser!.id;
  db.notifications.forEach((n) => {
    if (n.userId === uid) n.isRead = true;
  });
  await saveDb();
  res.json({ ok: true });
});

// ============================================================================
// CREATOR MONETIZATION
// ============================================================================
app.get('/api/monetization/me', requireAuth, (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const uid = req.authUser!.id;
  const eligibleFollowers = db.followers.filter((f) => f.followingId === uid).length;
  const requiredFollowers = db.app_settings.monetizationMinFollowers;
  const isAccountVerified = req.authUser!.isVerified;
  const hasActiveViolations = req.authUser!.isSuspended;
  const isEligible = eligibleFollowers >= requiredFollowers && isAccountVerified && !hasActiveViolations;

  const application = db.monetization_applications.find((m) => m.userId === uid) || null;
  let status: string = 'not_eligible';
  if (application) status = application.status;
  else if (isEligible) status = 'eligible';

  const earnings = db.creator_earnings
    .filter((e) => e.userId === uid)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const withdrawals = db.withdrawal_requests
    .filter((w) => w.userId === uid)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const totalEarnings = earnings.reduce((s, e) => s + e.amount, 0);
  const pendingEarnings = earnings.filter((e) => e.status === 'pending').reduce((s, e) => s + e.amount, 0);
  const withdrawnTotal = withdrawals
    .filter((w) => w.status === 'approved' || w.status === 'paid' || w.status === 'pending')
    .reduce((s, w) => s + w.amount, 0);
  const availableEarnings = Math.max(
    0,
    earnings.filter((e) => e.status === 'available').reduce((s, e) => s + e.amount, 0) - withdrawnTotal,
  );
  const totalViews = db.posts
    .filter((p) => p.authorId === uid && !p.isDeleted)
    .reduce((s, p) => s + db.post_views.filter((v) => v.postId === p.id).length, 0);
  const eligibleAdViews = earnings.reduce((s, e) => s + e.eligibleAdViews, 0);

  res.json({
    eligibleFollowers,
    requiredFollowers,
    isAccountVerified,
    hasActiveViolations,
    isEligible,
    status,
    application,
    currency: db.app_settings.monetizationCurrency,
    totalEarnings: Number(totalEarnings.toFixed(2)),
    availableBalance: Number(availableEarnings.toFixed(2)),
    pendingBalance: Number(pendingEarnings.toFixed(2)),
    totalViews,
    eligibleAdViews,
    estimatedRevenue: Number(totalEarnings.toFixed(2)),
    earningsHistory: earnings,
    withdrawalHistory: withdrawals,
  });
});

app.post('/api/monetization/apply', requireAuth, async (req: AuthedRequest, res: Response) => {
  const parsed = z.object({ notes: z.string().trim().max(500).default('') }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid application notes.' });
    return;
  }
  const db = getDb();
  const uid = req.authUser!.id;
  const followers = db.followers.filter((f) => f.followingId === uid).length;
  const minFollowers = db.app_settings.monetizationMinFollowers;
  if (!req.authUser!.isVerified) {
    res.status(400).json({ error: 'Verify your account before applying for monetization.' });
    return;
  }
  if (followers < minFollowers) {
    res.status(400).json({ error: `Minimum ${minFollowers.toLocaleString()} genuine followers required.` });
    return;
  }
  const now = new Date().toISOString();
  const existing = db.monetization_applications.find((m) => m.userId === uid);
  if (existing && (existing.status === 'pending' || existing.status === 'approved')) {
    res.status(409).json({ error: 'An active application already exists.' });
    return;
  }
  if (existing) {
    existing.status = 'pending';
    existing.notes = parsed.data.notes;
    existing.followersAtApply = followers;
    existing.updatedAt = now;
  } else {
    db.monetization_applications.push({
      id: newId('map'),
      userId: uid,
      status: 'pending',
      notes: parsed.data.notes,
      adminNote: '',
      followersAtApply: followers,
      reviewedBy: null,
      createdAt: now,
      updatedAt: now,
    });
  }
  await saveDb();
  res.status(201).json({ ok: true });
});

app.post('/api/monetization/withdraw', requireAuth, async (req: AuthedRequest, res: Response) => {
  const parsed = z
    .object({
      amount: z.number().positive().max(100000),
      method: z.string().trim().min(2).max(60),
      accountDetails: z.string().trim().min(4).max(200),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide valid withdrawal amount, method, and payout details.' });
    return;
  }
  const db = getDb();
  const uid = req.authUser!.id;
  const availableGross = db.creator_earnings
    .filter((e) => e.userId === uid && e.status === 'available')
    .reduce((s, e) => s + e.amount, 0);
  const committed = db.withdrawal_requests
    .filter((w) => w.userId === uid && w.status !== 'rejected')
    .reduce((s, w) => s + w.amount, 0);
  const available = availableGross - committed;
  if (parsed.data.amount > available) {
    res.status(400).json({ error: `Insufficient available balance (${available.toFixed(2)}).` });
    return;
  }
  const now = new Date().toISOString();
  const wd = {
    id: newId('wd'),
    userId: uid,
    amount: Number(parsed.data.amount.toFixed(2)),
    method: parsed.data.method,
    accountDetails: parsed.data.accountDetails,
    status: 'pending' as const,
    transactionRef: '',
    reviewedBy: null,
    createdAt: now,
    updatedAt: now,
  };
  db.withdrawal_requests.push(wd);
  await saveDb();
  res.status(201).json({ withdrawal: wd });
});

// Register Advanced & Admin routes
registerAdvancedRoutes(app, broadcastToUsers, onlineUsers);
registerAdminRoutes(app, broadcastToUsers, onlineUsers);

// Health check
app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));

// Error handler for API
app.use('/api', (err: unknown, _req: Request, res: Response, _next: express.NextFunction) => {
  console.error('API Error:', err);
  res.status(500).json({ error: 'Internal server error.' });
});

// Serve frontend (Vite dev middleware in dev, dist in prod)
async function start() {
  const port = Number(process.env['PORT'] || 3000);
  const isProd = process.env['NODE_ENV'] === 'production' && fs.existsSync(path.resolve(process.cwd(), 'dist'));

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  server.listen(port, '0.0.0.0', () => {
    console.log(`NEXTGEN SOCIAL listening on http://localhost:${port}`);
  });
}

void start();
