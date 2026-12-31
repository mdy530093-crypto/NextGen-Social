import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { z } from 'zod';
import {
  createSessionToken,
  hashSecret,
  rateLimit,
  requireAdmin,
  setSessionCookie,
  verifySecret,
  type AuthedRequest,
} from './auth.ts';
import {
  appendAuditLog,
  expireElapsedBoosts,
  generateUniqueReferralCode,
  getDb,
  newId,
  pushNotification,
  sanitizeExternalUrl,
  saveDb,
} from './store.ts';
import { serializeUser } from './serializers.ts';

export type WsBroadcaster = (userIds: string[], event: string, payload: unknown) => void;

function hasEnvAdminPasscode(): boolean {
  return Boolean(process.env['ADMIN_PASSCODE'] && process.env['ADMIN_PASSCODE'].trim().length >= 6);
}

function isAdminSetupRequired(): boolean {
  const db = getDb();
  return !hasEnvAdminPasscode() && !db.app_settings.adminClaimedHash;
}

function timingSafeStringMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isSuperAdmin(userId: string): boolean {
  const db = getDb();
  const roleEntry = db.admin_roles.find((r) => r.userId === userId);
  if (roleEntry?.role === 'super_admin') return true;
  // If there is only one admin claimed, treat them as super_admin
  const admins = db.users.filter((u) => u.role === 'admin');
  return admins.length <= 1 && admins.some((u) => u.id === userId);
}

export function registerAdminRoutes(app: Express, broadcastToUsers: WsBroadcaster, onlineUsers: Set<string>): void {
  app.get('/api/admin/status', (_req: Request, res: Response) => {
    const db = getDb();
    res.json({
      setupRequired: isAdminSetupRequired(),
      usesEnvPasscode: hasEnvAdminPasscode(),
      hasClaimedAdmin: Boolean(db.app_settings.adminClaimedHash),
    });
  });

  app.post('/api/admin/claim', rateLimit(10, 60_000), async (req: Request, res: Response) => {
    if (!isAdminSetupRequired()) {
      res.status(409).json({ error: 'Administrator credentials are already configured.' });
      return;
    }
    const parsed = z
      .object({
        email: z.string().email().max(160),
        name: z.string().trim().min(2).max(80).default('Super Admin'),
        password: z.string().min(8).max(128),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide a valid email and password (minimum 8 characters).' });
      return;
    }

    const db = getDb();
    const email = parsed.data.email.trim().toLowerCase();
    const { hash, salt } = hashSecret(parsed.data.password);
    db.app_settings.adminClaimedEmail = email;
    db.app_settings.adminClaimedHash = hash;
    db.app_settings.adminClaimedSalt = salt;
    db.app_settings.updatedAt = new Date().toISOString();

    let user = db.users.find((u) => u.email.toLowerCase() === email);
    if (!user) {
      const id = newId('usr');
      const now = new Date().toISOString();
      user = {
        id,
        email,
        phone: '',
        passwordHash: hash,
        passwordSalt: salt,
        authProvider: 'email',
        isVerified: true,
        isSuspended: false,
        suspensionReason: '',
        role: 'admin',
        otpHash: null,
        otpExpiresAt: null,
        resetTokenHash: null,
        resetExpiresAt: null,
        termsAcceptedAt: now,
        privacyAcceptedAt: now,
        lastSeen: now,
        createdAt: now,
      };
      db.users.push(user);
      db.profiles.push({
        userId: id,
        name: parsed.data.name,
        username: 'admin_' + crypto.randomBytes(3).toString('hex'),
        bio: 'Super Administrator',
        location: '',
        dob: '',
        avatarUrl: '/src/assets/images/nextgen_app_icon_1798696435214.jpg',
        coverUrl: '/src/assets/images/nextgen_cover_default_1798696434108.jpg',
        isPrivate: false,
        referralCode: generateUniqueReferralCode(db),
        referredByUserId: null,
      });
    } else {
      user.role = 'admin';
      user.isVerified = true;
    }

    if (!db.admin_roles.some((r) => r.userId === user!.id)) {
      db.admin_roles.push({
        userId: user.id,
        role: 'super_admin',
        grantedBy: user.id,
        createdAt: new Date().toISOString(),
      });
    }

    appendAuditLog(user.id, email, 'ADMIN_CLAIMED', 'admin', user.id, 'Initial super administrator claimed.');
    await saveDb();

    const token = createSessionToken(user);
    setSessionCookie(res, token);
    res.json({
      token,
      user: serializeUser(db, user.id, user.id, onlineUsers, true),
    });
  });

  app.post('/api/admin/login', rateLimit(12, 60_000), async (req: Request, res: Response) => {
    const parsed = z
      .object({
        email: z.string().email().max(160),
        password: z.string().min(1).max(128),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid administrator email and password are required.' });
      return;
    }

    const db = getDb();
    const email = parsed.data.email.trim().toLowerCase();
    const password = parsed.data.password;

    const envEmail = process.env['ADMIN_EMAIL']?.trim().toLowerCase();
    const envPass = process.env['ADMIN_PASSCODE']?.trim();

    let authenticated = false;
    if (envPass && envPass.length >= 6) {
      const emailOk = envEmail ? timingSafeStringMatch(email, envEmail) : true;
      const passOk = timingSafeStringMatch(password, envPass);
      authenticated = emailOk && passOk;
    } else if (db.app_settings.adminClaimedHash && db.app_settings.adminClaimedSalt && db.app_settings.adminClaimedEmail) {
      const emailOk = timingSafeStringMatch(email, db.app_settings.adminClaimedEmail.toLowerCase());
      const passOk = verifySecret(password, db.app_settings.adminClaimedHash, db.app_settings.adminClaimedSalt);
      authenticated = emailOk && passOk;
    }

    if (!authenticated) {
      const existingAdmin = db.users.find(
        (u) =>
          u.email.toLowerCase() === email &&
          (u.role === 'admin' || db.admin_roles.some((r) => r.userId === u.id)) &&
          !u.isSuspended,
      );
      if (existingAdmin && verifySecret(password, existingAdmin.passwordHash, existingAdmin.passwordSalt)) {
        authenticated = true;
      }
    }

    if (!authenticated) {
      res.status(401).json({ error: 'Invalid administrator credentials.' });
      return;
    }

    let user = db.users.find((u) => u.email.toLowerCase() === email);
    if (!user) {
      const id = newId('usr');
      const now = new Date().toISOString();
      const { hash, salt } = hashSecret(password);
      user = {
        id,
        email,
        phone: '',
        passwordHash: hash,
        passwordSalt: salt,
        authProvider: 'email',
        isVerified: true,
        isSuspended: false,
        suspensionReason: '',
        role: 'admin',
        otpHash: null,
        otpExpiresAt: null,
        resetTokenHash: null,
        resetExpiresAt: null,
        termsAcceptedAt: now,
        privacyAcceptedAt: now,
        lastSeen: now,
        createdAt: now,
      };
      db.users.push(user);
      db.profiles.push({
        userId: id,
        name: 'Super Admin',
        username: 'admin_' + crypto.randomBytes(3).toString('hex'),
        bio: 'Authorized NextGen Social Super Admin',
        location: '',
        dob: '',
        avatarUrl: '/src/assets/images/nextgen_app_icon_1798696435214.jpg',
        coverUrl: '/src/assets/images/nextgen_cover_default_1798696434108.jpg',
        isPrivate: false,
        referralCode: generateUniqueReferralCode(db),
        referredByUserId: null,
      });
    } else {
      user.role = 'admin';
      user.isSuspended = false;
      user.lastSeen = new Date().toISOString();
    }

    if (!db.admin_roles.some((r) => r.userId === user!.id)) {
      db.admin_roles.push({
        userId: user.id,
        role: 'super_admin',
        grantedBy: user.id,
        createdAt: new Date().toISOString(),
      });
    }

    appendAuditLog(user.id, email, 'ADMIN_LOGIN', 'admin', user.id, 'Administrator signed in.');
    await saveDb();

    const token = createSessionToken(user);
    setSessionCookie(res, token);
    res.json({
      token,
      user: serializeUser(db, user.id, user.id, onlineUsers, true),
    });
  });

  // Overview stats
  app.get('/api/admin/overview', requireAdmin, (_req: AuthedRequest, res: Response) => {
    const db = getDb();
    expireElapsedBoosts(db);
    const dayAgo = new Date(Date.now() - 86_400_000).toISOString();
    res.json({
      totalUsers: db.users.length,
      activeUsers: Math.max(onlineUsers.size, db.users.filter((u) => u.lastSeen >= dayAgo).length),
      newRegistrations: db.users.filter((u) => u.createdAt >= dayAgo).length,
      totalPosts: db.posts.filter((p) => !p.isDeleted).length,
      totalFollowers: db.followers.length,
      totalMessages: db.messages.filter((m) => !m.deletedForAll).length,
      totalGroups: db.conversations.filter((c) => c.isGroup).length,
      totalCalls: db.call_history.length,
      totalReferrals: db.referrals.length,
      openReports: db.reports.filter((r) => r.status === 'open').length,
      pendingMonetization: db.monetization_applications.filter((m) => m.status === 'pending').length,
      pendingWithdrawals:
        db.withdrawal_requests.filter((w) => w.status === 'pending').length +
        db.referral_withdrawals.filter((w) => w.status === 'pending').length,
      totalBoostRequests: db.boost_requests.length,
      pendingBoosts: db.boost_requests.filter((b) => b.status === 'pending').length,
      approvedBoosts: db.boost_requests.filter((b) => b.status === 'approved').length,
      rejectedBoosts: db.boost_requests.filter((b) => b.status === 'rejected').length,
      activeBoosts: db.active_boosts.filter((b) => b.status === 'active').length,
      expiredBoosts: db.active_boosts.filter((b) => b.status === 'expired').length,
      totalBoostRevenue: db.boost_requests
        .filter((b) => b.status === 'approved' || b.status === 'expired')
        .reduce((sum, b) => sum + b.amount, 0),
      totalAdImpressions: db.advertisements.reduce((sum, a) => sum + a.impressions, 0),
      totalAdClicks: db.advertisements.reduce((sum, a) => sum + a.clicks, 0),
      totalMusicTracks: db.music_library.length,
      activeMusicTracks: db.music_library.filter((t) => t.isActive).length,
    });
  });

  // Users
  app.get('/api/admin/users', requireAdmin, (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const q = String(req.query['q'] || '').trim().toLowerCase();
    const list = db.users
      .map((u) => serializeUser(db, u.id, req.authUser!.id, onlineUsers, true))
      .filter((u): u is NonNullable<typeof u> => Boolean(u))
      .filter(
        (u) =>
          !q ||
          u.name.toLowerCase().includes(q) ||
          u.username.toLowerCase().includes(q) ||
          (u.email ?? '').toLowerCase().includes(q),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json({ users: list });
  });

  app.post('/api/admin/users/:userId/action', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const parsed = z
      .object({
        action: z.enum(['suspend', 'restore', 'verify', 'unverify']),
        reason: z.string().trim().max(300).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid user action.' });
      return;
    }
    const db = getDb();
    const target = db.users.find((u) => u.id === req.params['userId']);
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const { action, reason } = parsed.data;
    if (action === 'suspend') {
      target.isSuspended = true;
      target.suspensionReason = reason || 'Policy violation';
    } else if (action === 'restore') {
      target.isSuspended = false;
      target.suspensionReason = '';
    } else if (action === 'verify') {
      target.isVerified = true;
      const pendingRefs = db.referrals.filter((r) => r.referredUserId === target.id && r.status === 'pending');
      for (const ref of pendingRefs) {
        ref.status = 'qualified';
        ref.qualifiedAt = new Date().toISOString();
        const reward = db.referral_rewards.find((rw) => rw.referralId === ref.id);
        if (reward && reward.status === 'pending') {
          reward.status = 'approved';
          reward.approvedBy = req.authUser!.id;
        }
        pushNotification({
          userId: ref.referrerId,
          type: 'referral',
          actorId: target.id,
          title: 'Referral Qualified',
          body: 'A friend you invited was verified and your referral reward is approved.',
          entityType: 'referral',
          entityId: ref.id,
        });
        broadcastToUsers([ref.referrerId], 'notification:new', { type: 'referral' });
      }
    } else if (action === 'unverify') {
      target.isVerified = false;
    }

    appendAuditLog(
      req.authUser!.id,
      req.authUser!.email,
      `USER_${action.toUpperCase()}`,
      'user',
      target.id,
      reason || `Performed ${action} on user`,
    );
    await saveDb();
    res.json({ user: serializeUser(db, target.id, req.authUser!.id, onlineUsers, true) });
  });

  // Posts & Reports
  app.get('/api/admin/posts', requireAdmin, (_req: AuthedRequest, res: Response) => {
    const db = getDb();
    const posts = db.posts
      .filter((p) => !p.isDeleted)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 120)
      .map((p) => {
        const author = db.profiles.find((pr) => pr.userId === p.authorId);
        return {
          id: p.id,
          authorId: p.authorId,
          authorName: author?.name ?? 'User',
          authorUsername: author?.username ?? '',
          content: p.content,
          visibility: p.visibility,
          mediaCount: db.post_media.filter((m) => m.postId === p.id).length,
          uniqueViews: db.post_views.filter((v) => v.postId === p.id).length,
          reportsCount: db.reports.filter((r) => r.targetType === 'post' && r.targetId === p.id && r.status === 'open').length,
          createdAt: p.createdAt,
        };
      });
    res.json({ posts });
  });

  app.delete('/api/admin/posts/:postId', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const post = db.posts.find((p) => p.id === req.params['postId']);
    if (!post) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    post.isDeleted = true;
    appendAuditLog(req.authUser!.id, req.authUser!.email, 'POST_REMOVED', 'post', post.id, 'Removed violating post.');
    await saveDb();
    res.json({ ok: true });
  });

  // Boost Management & Payment Verification
  app.get('/api/admin/boosts', requireAdmin, (_req: AuthedRequest, res: Response) => {
    const db = getDb();
    expireElapsedBoosts(db);
    const requests = [...db.boost_requests]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((r) => {
        const profile = db.profiles.find((p) => p.userId === r.userId);
        const post = db.posts.find((p) => p.id === r.postId);
        const media = db.post_media.find((m) => m.postId === r.postId);
        return {
          ...r,
          userName: profile?.name ?? 'User',
          username: profile?.username ?? '',
          postPreview: post?.content.slice(0, 120) || '[Media post]',
          postImage: media?.url || null,
        };
      });
    res.json({ requests, packages: db.boost_packages });
  });

  app.post('/api/admin/boosts/:boostId/action', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const parsed = z
      .object({
        action: z.enum(['approve', 'reject', 'stop', 'extend']),
        reason: z.string().trim().max(300).default(''),
        extendDays: z.number().int().min(1).max(90).default(7),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid boost action.' });
      return;
    }
    const db = getDb();
    const boostReq = db.boost_requests.find((b) => b.id === req.params['boostId']);
    if (!boostReq) {
      res.status(404).json({ error: 'Boost request not found.' });
      return;
    }

    const now = Date.now();
    const nowIso = new Date(now).toISOString();

    if (parsed.data.action === 'approve') {
      const expiresIso = new Date(now + boostReq.durationDays * 86_400_000).toISOString();
      boostReq.status = 'approved';
      boostReq.startsAt = nowIso;
      boostReq.expiresAt = expiresIso;
      boostReq.reviewedBy = req.authUser!.id;
      boostReq.updatedAt = nowIso;

      // Deactivate any prior active boost on same post
      db.active_boosts.forEach((ab) => {
        if (ab.postId === boostReq.postId && ab.status === 'active') ab.status = 'expired';
      });
      db.active_boosts.push({
        id: newId('ab'),
        boostRequestId: boostReq.id,
        postId: boostReq.postId,
        userId: boostReq.userId,
        startsAt: nowIso,
        expiresAt: expiresIso,
        status: 'active',
      });
      pushNotification({
        userId: boostReq.userId,
        type: 'boost',
        actorId: req.authUser!.id,
        title: `Boost Approved (${boostReq.requestCode})`,
        body: `Your post boost is now active for ${boostReq.durationDays} days.`,
        entityType: 'post',
        entityId: boostReq.postId,
      });
      broadcastToUsers([boostReq.userId], 'notification:new', { type: 'boost' });
    } else if (parsed.data.action === 'reject') {
      boostReq.status = 'rejected';
      boostReq.rejectionReason = parsed.data.reason || 'Payment could not be verified.';
      boostReq.reviewedBy = req.authUser!.id;
      boostReq.updatedAt = nowIso;
      pushNotification({
        userId: boostReq.userId,
        type: 'boost',
        actorId: req.authUser!.id,
        title: `Boost Rejected (${boostReq.requestCode})`,
        body: `Reason: ${boostReq.rejectionReason}`,
        entityType: 'boost',
        entityId: boostReq.id,
      });
      broadcastToUsers([boostReq.userId], 'notification:new', { type: 'boost' });
    } else if (parsed.data.action === 'stop') {
      boostReq.status = 'stopped';
      boostReq.updatedAt = nowIso;
      db.active_boosts.forEach((ab) => {
        if (ab.boostRequestId === boostReq.id) ab.status = 'stopped';
      });
    } else if (parsed.data.action === 'extend') {
      const baseMs = boostReq.expiresAt ? Math.max(now, new Date(boostReq.expiresAt).getTime()) : now;
      const newExp = new Date(baseMs + parsed.data.extendDays * 86_400_000).toISOString();
      boostReq.status = 'approved';
      boostReq.expiresAt = newExp;
      boostReq.updatedAt = nowIso;
      const active = db.active_boosts.find((ab) => ab.boostRequestId === boostReq.id);
      if (active) {
        active.status = 'active';
        active.expiresAt = newExp;
      } else {
        db.active_boosts.push({
          id: newId('ab'),
          boostRequestId: boostReq.id,
          postId: boostReq.postId,
          userId: boostReq.userId,
          startsAt: nowIso,
          expiresAt: newExp,
          status: 'active',
        });
      }
    }

    appendAuditLog(
      req.authUser!.id,
      req.authUser!.email,
      `BOOST_${parsed.data.action.toUpperCase()}`,
      'boost',
      boostReq.id,
      `${boostReq.requestCode} TrxID=${boostReq.transactionId} ${parsed.data.reason}`,
    );
    await saveDb();
    res.json({ request: boostReq });
  });

  // Payment Settings (Super Admin Only)
  app.get('/api/admin/payment-settings', requireAdmin, (_req: AuthedRequest, res: Response) => {
    res.json({ paymentSettings: getDb().payment_settings });
  });

  app.put('/api/admin/payment-settings', requireAdmin, async (req: AuthedRequest, res: Response) => {
    if (!isSuperAdmin(req.authUser!.id)) {
      res.status(403).json({ error: 'Only Super Admin can update payment settings.' });
      return;
    }
    const parsed = z
      .object({
        bkashNumber: z.string().trim().min(9).max(20),
        nagadNumber: z.string().trim().min(9).max(20),
        instructions: z.string().trim().max(500).default(''),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid payment settings.' });
      return;
    }
    const db = getDb();
    db.payment_settings = {
      ...parsed.data,
      updatedAt: new Date().toISOString(),
    };
    appendAuditLog(
      req.authUser!.id,
      req.authUser!.email,
      'PAYMENT_SETTINGS_UPDATED',
      'payment_settings',
      'global',
      `bKash=${parsed.data.bkashNumber} Nagad=${parsed.data.nagadNumber}`,
    );
    await saveDb();
    res.json({ paymentSettings: db.payment_settings });
  });

  // Messenger & Group Management
  app.get('/api/admin/groups', requireAdmin, (_req: AuthedRequest, res: Response) => {
    const db = getDb();
    const groups = db.conversations
      .filter((c) => c.isGroup)
      .map((c) => ({
        id: c.id,
        title: c.title || 'Group Chat',
        description: c.description || '',
        memberCount: db.conversation_members.filter((m) => m.conversationId === c.id).length,
        messageCount: db.messages.filter((m) => m.conversationId === c.id && !m.deletedForAll).length,
        createdAt: c.createdAt,
      }));
    res.json({ groups, totalCalls: db.call_history.length });
  });

  // Reports
  app.get('/api/admin/reports', requireAdmin, (_req: AuthedRequest, res: Response) => {
    const db = getDb();
    const reports = [...db.reports]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((r) => {
        const reporter = db.profiles.find((p) => p.userId === r.reporterId);
        return { ...r, reporterName: reporter?.name ?? 'User' };
      });
    res.json({ reports });
  });

  app.post('/api/admin/reports/:reportId/resolve', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const parsed = z
      .object({
        status: z.enum(['resolved', 'dismissed']),
        note: z.string().trim().max(300).default(''),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid report decision.' });
      return;
    }
    const db = getDb();
    const report = db.reports.find((r) => r.id === req.params['reportId']);
    if (!report) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    report.status = parsed.data.status;
    report.resolutionNote = parsed.data.note;
    report.reviewedBy = req.authUser!.id;
    appendAuditLog(
      req.authUser!.id,
      req.authUser!.email,
      `REPORT_${parsed.data.status.toUpperCase()}`,
      'report',
      report.id,
      parsed.data.note || 'Updated report status',
    );
    await saveDb();
    res.json({ report });
  });

  // Referrals & Referral Withdrawals
  app.get('/api/admin/referrals', requireAdmin, (_req: AuthedRequest, res: Response) => {
    const db = getDb();
    const referrals = [...db.referrals]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((r) => {
        const referrer = db.profiles.find((p) => p.userId === r.referrerId);
        const referred = db.profiles.find((p) => p.userId === r.referredUserId);
        const reward = db.referral_rewards.find((rw) => rw.referralId === r.id);
        return {
          ...r,
          referrerName: referrer?.name ?? 'User',
          referredName: referred?.name ?? 'User',
          rewardId: reward?.id ?? null,
          rewardAmount: reward?.amount ?? 0,
          rewardStatus: reward?.status ?? 'none',
        };
      });
    res.json({ referrals });
  });

  app.post('/api/admin/referrals/:referralId/action', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const parsed = z
      .object({
        action: z.enum(['approve', 'reject', 'flag_fraud']),
        note: z.string().trim().max(300).default(''),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid referral action.' });
      return;
    }
    const db = getDb();
    const ref = db.referrals.find((r) => r.id === req.params['referralId']);
    if (!ref) {
      res.status(404).json({ error: 'Referral record not found.' });
      return;
    }
    const reward = db.referral_rewards.find((rw) => rw.referralId === ref.id);
    if (parsed.data.action === 'approve') {
      ref.status = 'qualified';
      ref.qualifiedAt = ref.qualifiedAt || new Date().toISOString();
      ref.fraudFlag = null;
      if (reward) {
        reward.status = 'approved';
        reward.approvedBy = req.authUser!.id;
        reward.note = parsed.data.note;
      }
      pushNotification({
        userId: ref.referrerId,
        type: 'referral',
        actorId: req.authUser!.id,
        title: 'Referral Reward Approved',
        body: `Your referral reward (${reward?.amount ?? 0} ${db.app_settings.monetizationCurrency}) has been approved.`,
        entityType: 'referral',
        entityId: ref.id,
      });
      broadcastToUsers([ref.referrerId], 'notification:new', { type: 'referral' });
    } else if (parsed.data.action === 'reject') {
      ref.status = 'rejected';
      if (reward) reward.status = 'rejected';
    } else {
      ref.status = 'fraud_review';
      ref.fraudFlag = parsed.data.note || 'Flagged for suspicious activity';
      if (reward) reward.status = 'pending';
    }
    appendAuditLog(
      req.authUser!.id,
      req.authUser!.email,
      `REFERRAL_${parsed.data.action.toUpperCase()}`,
      'referral',
      ref.id,
      parsed.data.note || ref.status,
    );
    await saveDb();
    res.json({ referral: ref });
  });

  // Monetization & Creator Earnings
  app.get('/api/admin/monetization', requireAdmin, (_req: AuthedRequest, res: Response) => {
    const db = getDb();
    const applications = [...db.monetization_applications]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((appItem) => {
        const profile = db.profiles.find((p) => p.userId === appItem.userId);
        const user = db.users.find((u) => u.id === appItem.userId);
        const earnings = db.creator_earnings
          .filter((e) => e.userId === appItem.userId)
          .reduce((s, e) => s + e.amount, 0);
        return {
          ...appItem,
          name: profile?.name ?? 'Creator',
          username: profile?.username ?? '',
          isVerified: user?.isVerified ?? false,
          currentFollowers: db.followers.filter((f) => f.followingId === appItem.userId).length,
          totalEarnings: Number(earnings.toFixed(2)),
        };
      });
    res.json({ applications });
  });

  app.post('/api/admin/monetization/:appId/review', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const parsed = z
      .object({
        status: z.enum(['approved', 'rejected', 'needs_info', 'suspended']),
        adminNote: z.string().trim().max(400).default(''),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid monetization status.' });
      return;
    }
    const db = getDb();
    const appItem = db.monetization_applications.find((m) => m.id === req.params['appId']);
    if (!appItem) {
      res.status(404).json({ error: 'Application not found.' });
      return;
    }
    appItem.status = parsed.data.status;
    appItem.adminNote = parsed.data.adminNote;
    appItem.reviewedBy = req.authUser!.id;
    appItem.updatedAt = new Date().toISOString();
    pushNotification({
      userId: appItem.userId,
      type: 'monetization',
      actorId: req.authUser!.id,
      title: `Monetization ${parsed.data.status.replace('_', ' ')}`,
      body: parsed.data.adminNote || `Your creator monetization status is now ${parsed.data.status}.`,
      entityType: 'monetization',
      entityId: appItem.id,
    });
    broadcastToUsers([appItem.userId], 'notification:new', { type: 'monetization' });
    appendAuditLog(
      req.authUser!.id,
      req.authUser!.email,
      `MONETIZATION_${parsed.data.status.toUpperCase()}`,
      'monetization',
      appItem.id,
      parsed.data.adminNote || appItem.status,
    );
    await saveDb();
    res.json({ application: appItem });
  });

  // Combined Withdrawals (Creator + Referral bKash/Nagad)
  app.get('/api/admin/withdrawals', requireAdmin, (_req: AuthedRequest, res: Response) => {
    const db = getDb();
    const creatorWd = db.withdrawal_requests.map((w) => {
      const profile = db.profiles.find((p) => p.userId === w.userId);
      return {
        ...w,
        source: 'creator' as const,
        creatorName: profile?.name ?? 'Creator',
        creatorUsername: profile?.username ?? '',
      };
    });
    const refWd = db.referral_withdrawals.map((w) => {
      const profile = db.profiles.find((p) => p.userId === w.userId);
      return {
        id: w.id,
        userId: w.userId,
        amount: w.amount,
        method: w.method,
        accountDetails: w.accountNumber,
        status: w.status,
        transactionRef: w.transactionRef || w.requestCode,
        createdAt: w.createdAt,
        updatedAt: w.updatedAt,
        source: 'referral' as const,
        creatorName: profile?.name ?? 'User',
        creatorUsername: profile?.username ?? '',
      };
    });
    const all = [...creatorWd, ...refWd].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json({ withdrawals: all });
  });

  app.post('/api/admin/withdrawals/:id/review', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const parsed = z
      .object({
        status: z.enum(['approved', 'paid', 'rejected']),
        transactionRef: z.string().trim().max(120).default(''),
        source: z.enum(['creator', 'referral']).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid withdrawal action.' });
      return;
    }
    const db = getDb();
    const wdCreator = db.withdrawal_requests.find((w) => w.id === req.params['id']);
    const wdRef = db.referral_withdrawals.find((w) => w.id === req.params['id']);
    const target = wdCreator || wdRef;
    if (!target) {
      res.status(404).json({ error: 'Withdrawal request not found.' });
      return;
    }
    target.status = parsed.data.status;
    target.transactionRef = parsed.data.transactionRef;
    target.reviewedBy = req.authUser!.id;
    target.updatedAt = new Date().toISOString();

    pushNotification({
      userId: target.userId,
      type: wdRef ? 'referral' : 'monetization',
      actorId: req.authUser!.id,
      title: `Withdrawal ${target.status}`,
      body: `Request for ${target.amount.toFixed(2)} ${db.app_settings.monetizationCurrency} marked as ${target.status}.`,
      entityType: 'withdrawal',
      entityId: target.id,
    });
    broadcastToUsers([target.userId], 'notification:new', { type: 'monetization' });

    appendAuditLog(
      req.authUser!.id,
      req.authUser!.email,
      `WITHDRAWAL_${target.status.toUpperCase()}`,
      'withdrawal',
      target.id,
      `Amount ${target.amount} ref=${target.transactionRef}`,
    );
    await saveDb();
    res.json({ withdrawal: target });
  });

  // Record verified creator earnings payout entry
  app.post('/api/admin/earnings', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const parsed = z
      .object({
        userId: z.string().min(1),
        amount: z.number().positive().max(100000),
        eligibleAdViews: z.number().int().min(0).default(0),
        description: z.string().trim().min(2).max(200),
        status: z.enum(['pending', 'available']).default('available'),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid earning record.' });
      return;
    }
    const db = getDb();
    const earning = {
      id: newId('ern'),
      userId: parsed.data.userId,
      type: 'ad_share' as const,
      amount: Number(parsed.data.amount.toFixed(2)),
      status: parsed.data.status,
      eligibleAdViews: parsed.data.eligibleAdViews,
      description: parsed.data.description,
      createdAt: new Date().toISOString(),
    };
    db.creator_earnings.push(earning);
    appendAuditLog(
      req.authUser!.id,
      req.authUser!.email,
      'EARNING_RECORDED',
      'user',
      parsed.data.userId,
      `Recorded ${earning.amount} (${earning.description})`,
    );
    await saveDb();
    res.json({ earning });
  });

  // Ads & Campaigns
  app.get('/api/admin/ads', requireAdmin, (_req: AuthedRequest, res: Response) => {
    const db = getDb();
    res.json({
      campaigns: [...db.ad_campaigns].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      ads: [...db.advertisements].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    });
  });

  app.post('/api/admin/campaigns', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const parsed = z
      .object({
        advertiserName: z.string().trim().min(2).max(120),
        title: z.string().trim().min(2).max(140),
        objective: z.string().trim().max(240).default('Brand awareness'),
        budget: z.number().min(0).max(1_000_000).default(0),
        startDate: z.string().min(4).max(32),
        endDate: z.string().min(4).max(32),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid campaign fields.' });
      return;
    }
    const db = getDb();
    const campaign = {
      id: newId('cmp'),
      ...parsed.data,
      status: 'active' as const,
      createdBy: req.authUser!.id,
      createdAt: new Date().toISOString(),
    };
    db.ad_campaigns.push(campaign);
    appendAuditLog(req.authUser!.id, req.authUser!.email, 'CAMPAIGN_CREATED', 'campaign', campaign.id, campaign.title);
    await saveDb();
    res.json({ campaign });
  });

  app.post('/api/admin/ads', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const parsed = z
      .object({
        campaignId: z.string().min(1),
        placement: z.enum(['feed', 'video', 'sponsored', 'banner']),
        title: z.string().trim().min(2).max(120),
        body: z.string().trim().max(400).default(''),
        mediaUrl: z.string().trim().max(400).default(''),
        ctaLabel: z.string().trim().max(40).default('Learn More'),
        ctaUrl: z.string().trim().min(1).max(400),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid advertisement fields.' });
      return;
    }
    const safeCta = sanitizeExternalUrl(parsed.data.ctaUrl);
    if (!safeCta) {
      res.status(400).json({ error: 'CTA URL must start with https://, http://, or /' });
      return;
    }
    const db = getDb();
    const ad = {
      id: newId('ad'),
      campaignId: parsed.data.campaignId,
      placement: parsed.data.placement,
      title: parsed.data.title,
      body: parsed.data.body,
      mediaUrl: parsed.data.mediaUrl ? sanitizeExternalUrl(parsed.data.mediaUrl) || '' : '',
      ctaLabel: parsed.data.ctaLabel,
      ctaUrl: safeCta,
      impressions: 0,
      clicks: 0,
      status: 'active' as const,
      createdAt: new Date().toISOString(),
    };
    db.advertisements.push(ad);
    appendAuditLog(req.authUser!.id, req.authUser!.email, 'AD_CREATED', 'ad', ad.id, ad.title);
    await saveDb();
    res.json({ ad });
  });

  app.delete('/api/admin/ads/:adId', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const idx = db.advertisements.findIndex((a) => a.id === req.params['adId']);
    if (idx === -1) {
      res.status(404).json({ error: 'Ad not found.' });
      return;
    }
    const [removed] = db.advertisements.splice(idx, 1);
    appendAuditLog(req.authUser!.id, req.authUser!.email, 'AD_DELETED', 'ad', removed.id, removed.title);
    await saveDb();
    res.json({ ok: true });
  });

  // App Customization & Settings (Super Admin Only for mutations)
  app.get('/api/admin/settings', requireAdmin, (_req: AuthedRequest, res: Response) => {
    const db = getDb();
    const { adminClaimedHash: _h, adminClaimedSalt: _s, ...publicSettings } = db.app_settings;
    res.json({ settings: publicSettings });
  });

  app.put('/api/admin/settings', requireAdmin, async (req: AuthedRequest, res: Response) => {
    if (!isSuperAdmin(req.authUser!.id)) {
      res.status(403).json({ error: 'Only Super Admin can modify App Customization settings.' });
      return;
    }
    const parsed = z
      .object({
        appName: z.string().trim().min(2).max(60).optional(),
        appLogoUrl: z.string().trim().max(400).optional(),
        appIconUrl: z.string().trim().max(400).optional(),
        splashScreenUrl: z.string().trim().max(400).optional(),
        primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
        secondaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
        backgroundColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
        appDescription: z.string().trim().max(500).optional(),
        websiteUrl: z.string().trim().max(240).optional(),
        supportEmail: z.string().trim().max(160).optional(),
        contactNumber: z.string().trim().max(40).optional(),
        defaultProfilePicUrl: z.string().trim().max(400).optional(),
        defaultCoverPhotoUrl: z.string().trim().max(400).optional(),
        loginHeadline: z.string().trim().max(160).optional(),
        loginSubtitle: z.string().trim().max(300).optional(),
        registerHeadline: z.string().trim().max(160).optional(),
        registerSubtitle: z.string().trim().max(300).optional(),
        maintenanceMode: z.boolean().optional(),
        features: z
          .object({
            stories: z.boolean(),
            referrals: z.boolean(),
            postBoost: z.boolean(),
            monetization: z.boolean(),
            voiceCalls: z.boolean(),
            groupChats: z.boolean(),
          })
          .optional(),
        referralRewardAmount: z.number().min(0).max(1000).optional(),
        referralRequireVerification: z.boolean().optional(),
        monetizationMinFollowers: z.number().int().min(10).max(1_000_000).optional(),
        monetizationCurrency: z.string().trim().min(2).max(10).optional(),
        communityGuidelines: z.string().trim().max(2000).optional(),
        announcementBanner: z.string().trim().max(300).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid settings update.' });
      return;
    }
    const db = getDb();
    const prevAnnouncement = db.app_settings.announcementBanner;
    const d = parsed.data;
    if (d.appName !== undefined) db.app_settings.appName = d.appName;
    if (d.appLogoUrl !== undefined) db.app_settings.appLogoUrl = sanitizeExternalUrl(d.appLogoUrl) || '';
    if (d.appIconUrl !== undefined) db.app_settings.appIconUrl = sanitizeExternalUrl(d.appIconUrl) || '';
    if (d.splashScreenUrl !== undefined) db.app_settings.splashScreenUrl = sanitizeExternalUrl(d.splashScreenUrl) || '';
    if (d.primaryColor !== undefined) db.app_settings.primaryColor = d.primaryColor;
    if (d.secondaryColor !== undefined) db.app_settings.secondaryColor = d.secondaryColor;
    if (d.backgroundColor !== undefined) db.app_settings.backgroundColor = d.backgroundColor;
    if (d.appDescription !== undefined) db.app_settings.appDescription = d.appDescription;
    if (d.websiteUrl !== undefined) db.app_settings.websiteUrl = sanitizeExternalUrl(d.websiteUrl) || '';
    if (d.supportEmail !== undefined) db.app_settings.supportEmail = d.supportEmail;
    if (d.contactNumber !== undefined) db.app_settings.contactNumber = d.contactNumber;
    if (d.defaultProfilePicUrl !== undefined) db.app_settings.defaultProfilePicUrl = sanitizeExternalUrl(d.defaultProfilePicUrl) || '';
    if (d.defaultCoverPhotoUrl !== undefined) db.app_settings.defaultCoverPhotoUrl = sanitizeExternalUrl(d.defaultCoverPhotoUrl) || '';
    if (d.loginHeadline !== undefined) db.app_settings.loginHeadline = d.loginHeadline;
    if (d.loginSubtitle !== undefined) db.app_settings.loginSubtitle = d.loginSubtitle;
    if (d.registerHeadline !== undefined) db.app_settings.registerHeadline = d.registerHeadline;
    if (d.registerSubtitle !== undefined) db.app_settings.registerSubtitle = d.registerSubtitle;
    if (d.maintenanceMode !== undefined) db.app_settings.maintenanceMode = d.maintenanceMode;
    if (d.features !== undefined) db.app_settings.features = d.features;
    if (d.referralRewardAmount !== undefined) db.app_settings.referralRewardAmount = Number(d.referralRewardAmount.toFixed(2));
    if (d.referralRequireVerification !== undefined) db.app_settings.referralRequireVerification = d.referralRequireVerification;
    if (d.monetizationMinFollowers !== undefined) db.app_settings.monetizationMinFollowers = d.monetizationMinFollowers;
    if (d.monetizationCurrency !== undefined) db.app_settings.monetizationCurrency = d.monetizationCurrency.toUpperCase();
    if (d.communityGuidelines !== undefined) db.app_settings.communityGuidelines = d.communityGuidelines;
    if (d.announcementBanner !== undefined) {
      db.app_settings.announcementBanner = d.announcementBanner;
      if (d.announcementBanner && d.announcementBanner !== prevAnnouncement) {
        const allUserIds = db.users.map((u) => u.id);
        for (const uid of allUserIds) {
          pushNotification({
            userId: uid,
            type: 'announcement',
            actorId: req.authUser!.id,
            title: 'Platform Announcement',
            body: d.announcementBanner,
            entityType: 'announcement',
            entityId: null,
          });
        }
        broadcastToUsers(allUserIds, 'notification:new', { type: 'announcement' });
      }
    }
    db.app_settings.updatedAt = new Date().toISOString();
    appendAuditLog(req.authUser!.id, req.authUser!.email, 'APP_CUSTOMIZATION_UPDATED', 'settings', 'global', 'Updated app customization & settings.');
    await saveDb();
    const { adminClaimedHash: _h, adminClaimedSalt: _s, ...publicSettings } = db.app_settings;
    res.json({ settings: publicSettings });
  });

  // Broadcast custom admin notification
  app.post('/api/admin/notifications/broadcast', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const parsed = z
      .object({
        title: z.string().trim().min(2).max(120),
        body: z.string().trim().min(2).max(400),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Title and message required.' });
      return;
    }
    const db = getDb();
    const allIds = db.users.map((u) => u.id);
    for (const uid of allIds) {
      pushNotification({
        userId: uid,
        type: 'announcement',
        actorId: req.authUser!.id,
        title: parsed.data.title,
        body: parsed.data.body,
        entityType: 'announcement',
        entityId: null,
      });
    }
    broadcastToUsers(allIds, 'notification:new', { type: 'announcement' });
    appendAuditLog(req.authUser!.id, req.authUser!.email, 'NOTIFICATION_BROADCAST', 'notification', 'all', parsed.data.title);
    await saveDb();
    res.json({ sent: allIds.length });
  });

  // Music Library Management (Admin Only — controls music available for Stories & Posts)
  app.get('/api/admin/music', requireAdmin, (_req: AuthedRequest, res: Response) => {
    const db = getDb();
    const tracks = [...db.music_library]
      .sort((a, b) => {
        if (Boolean(a.isBuiltIn) !== Boolean(b.isBuiltIn)) return a.isBuiltIn ? 1 : -1;
        return b.createdAt.localeCompare(a.createdAt);
      })
      .map((track) => {
        const storyUses = db.stories.filter((s) => s.musicTrack?.id === track.id).length;
        const postUses = db.posts.filter((p) => !p.isDeleted && p.musicTrack?.id === track.id).length;
        return { ...track, usageCount: storyUses + postUses };
      });
    res.json({ tracks });
  });

  app.post('/api/admin/music', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const parsed = z
      .object({
        title: z.string().trim().min(1).max(120),
        artist: z.string().trim().max(120).default('NextGen Music'),
        category: z.string().trim().max(40).default('Trending'),
        durationSec: z.number().min(1).max(600).default(30),
        audioUrl: z.string().trim().min(1).max(500),
        coverUrl: z.string().trim().max(500).nullable().optional(),
        allowInStories: z.boolean().default(true),
        allowInPosts: z.boolean().default(true),
        isActive: z.boolean().default(true),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide a valid track title and audio file or URL.' });
      return;
    }
    const safeAudio = sanitizeExternalUrl(parsed.data.audioUrl);
    if (!safeAudio) {
      res.status(400).json({ error: 'Audio URL must be a valid uploaded file or https:// link.' });
      return;
    }
    const safeCover = parsed.data.coverUrl ? sanitizeExternalUrl(parsed.data.coverUrl) : null;
    if (!parsed.data.allowInStories && !parsed.data.allowInPosts) {
      res.status(400).json({ error: 'Enable the track for Stories, Posts, or both.' });
      return;
    }

    const db = getDb();
    const now = new Date().toISOString();
    const track = {
      id: newId('mus'),
      title: parsed.data.title,
      artist: parsed.data.artist || 'NextGen Music',
      category: parsed.data.category || 'Trending',
      durationSec: Math.round(parsed.data.durationSec),
      audioUrl: safeAudio,
      coverUrl: safeCover,
      allowInStories: parsed.data.allowInStories,
      allowInPosts: parsed.data.allowInPosts,
      isActive: parsed.data.isActive,
      isBuiltIn: false,
      addedBy: req.authUser!.id,
      createdAt: now,
      updatedAt: now,
    };
    db.music_library.push(track);
    appendAuditLog(
      req.authUser!.id,
      req.authUser!.email,
      'MUSIC_ADDED',
      'music',
      track.id,
      `${track.title} by ${track.artist} (Stories=${track.allowInStories}, Posts=${track.allowInPosts})`,
    );
    await saveDb();
    res.status(201).json({ track: { ...track, usageCount: 0 } });
  });

  app.put('/api/admin/music/:trackId', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const parsed = z
      .object({
        title: z.string().trim().min(1).max(120).optional(),
        artist: z.string().trim().max(120).optional(),
        category: z.string().trim().max(40).optional(),
        durationSec: z.number().min(1).max(600).optional(),
        audioUrl: z.string().trim().max(500).nullable().optional(),
        coverUrl: z.string().trim().max(500).nullable().optional(),
        allowInStories: z.boolean().optional(),
        allowInPosts: z.boolean().optional(),
        isActive: z.boolean().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid music track update.' });
      return;
    }
    const db = getDb();
    const track = db.music_library.find((t) => t.id === req.params['trackId']);
    if (!track) {
      res.status(404).json({ error: 'Music track not found.' });
      return;
    }
    const d = parsed.data;
    if (d.title !== undefined) track.title = d.title;
    if (d.artist !== undefined) track.artist = d.artist;
    if (d.category !== undefined) track.category = d.category;
    if (d.durationSec !== undefined) track.durationSec = Math.round(d.durationSec);
    if (d.audioUrl !== undefined) {
      track.audioUrl = d.audioUrl ? sanitizeExternalUrl(d.audioUrl) : null;
    }
    if (d.coverUrl !== undefined) {
      track.coverUrl = d.coverUrl ? sanitizeExternalUrl(d.coverUrl) : null;
    }
    if (d.allowInStories !== undefined) track.allowInStories = d.allowInStories;
    if (d.allowInPosts !== undefined) track.allowInPosts = d.allowInPosts;
    if (d.isActive !== undefined) track.isActive = d.isActive;
    track.updatedAt = new Date().toISOString();

    appendAuditLog(
      req.authUser!.id,
      req.authUser!.email,
      'MUSIC_UPDATED',
      'music',
      track.id,
      `${track.title} (Active=${track.isActive}, Stories=${track.allowInStories}, Posts=${track.allowInPosts})`,
    );
    await saveDb();
    res.json({ track });
  });

  app.delete('/api/admin/music/:trackId', requireAdmin, async (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const idx = db.music_library.findIndex((t) => t.id === req.params['trackId']);
    if (idx === -1) {
      res.status(404).json({ error: 'Music track not found.' });
      return;
    }
    const [removed] = db.music_library.splice(idx, 1);
    appendAuditLog(
      req.authUser!.id,
      req.authUser!.email,
      'MUSIC_DELETED',
      'music',
      removed.id,
      `Deleted track ${removed.title}`,
    );
    await saveDb();
    res.json({ ok: true });
  });

  app.get('/api/admin/audit-logs', requireAdmin, (_req: AuthedRequest, res: Response) => {
    const db = getDb();
    res.json({
      logs: [...db.admin_audit_logs].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 250),
    });
  });
}
