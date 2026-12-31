import { useState, useEffect, useRef } from 'react';
import {
  ShieldCheck,
  Trash2,
  Check,
  X,
  Ban,
  RefreshCw,
  Upload,
  Eye,
  StopCircle,
  CalendarPlus,
  Megaphone,
  CreditCard,
  Palette,
  Users,
  PhoneCall,
  TrendingUp,
} from 'lucide-react';
import { apiFetch, formatTimeAgo, isSafeHref, uploadMediaFile } from '../lib/api.ts';
import { AdminMusicTab } from './AdminMusicTab.tsx';
import type {
  AppSettingsPublic,
  BoostPackage,
  BoostRequestItem,
  PaymentSettings,
  PublicUser,
} from '../types.ts';

interface AdminDashboardProps {
  onSettingsUpdated: () => void;
}

type AdminTab =
  | 'overview'
  | 'users'
  | 'content'
  | 'music'
  | 'boosts'
  | 'referrals'
  | 'monetization'
  | 'withdrawals'
  | 'groups'
  | 'ads'
  | 'broadcast'
  | 'customization'
  | 'payments'
  | 'logs';

type AdminSettingsState = AppSettingsPublic;

const INITIAL_SETTINGS: AdminSettingsState = {
  appName: 'NEXTGEN SOCIAL',
  appLogoUrl: '',
  appIconUrl: '',
  splashScreenUrl: '',
  primaryColor: '#185ADB',
  secondaryColor: '#0A1931',
  backgroundColor: '#F2F4F8',
  appDescription: 'Global social media platform with real-time messaging, stories, and creator monetization.',
  websiteUrl: '',
  supportEmail: '',
  contactNumber: '',
  defaultProfilePicUrl: '',
  defaultCoverPhotoUrl: '',
  loginHeadline: 'Connect with your world.',
  loginSubtitle: 'Sign in with your verified email or mobile number.',
  registerHeadline: 'Create your account',
  registerSubtitle: 'Join with real email or phone verification.',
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
  communityGuidelines: '',
  announcementBanner: '',
};

export function AdminDashboard({ onSettingsUpdated }: AdminDashboardProps) {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [overview, setOverview] = useState<Record<string, number> | null>(null);
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [posts, setPosts] = useState<
    Array<{
      id: string;
      authorName: string;
      authorUsername?: string;
      content: string;
      uniqueViews?: number;
      reportsCount: number;
      createdAt: string;
    }>
  >([]);
  const [reports, setReports] = useState<
    Array<{ id: string; reporterName: string; targetType: string; reason: string; status: string; createdAt: string }>
  >([]);
  const [boostRequests, setBoostRequests] = useState<BoostRequestItem[]>([]);
  const [boostPackages, setBoostPackages] = useState<BoostPackage[]>([]);
  const [rejectingBoostId, setRejectingBoostId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [referrals, setReferrals] = useState<
    Array<{
      id: string;
      referrerName: string;
      referredName: string;
      status: string;
      fraudFlag: string | null;
      rewardAmount: number;
      rewardStatus: string;
      createdAt: string;
    }>
  >([]);
  const [monetization, setMonetization] = useState<
    Array<{
      id: string;
      userId: string;
      name: string;
      currentFollowers: number;
      isVerified: boolean;
      status: string;
      totalEarnings: number;
    }>
  >([]);
  const [withdrawals, setWithdrawals] = useState<
    Array<{
      id: string;
      source?: 'creator' | 'referral';
      creatorName: string;
      amount: number;
      method: string;
      accountDetails: string;
      status: string;
      transactionRef?: string;
      createdAt: string;
    }>
  >([]);
  const [groups, setGroups] = useState<
    Array<{
      id: string;
      title: string;
      description: string;
      memberCount: number;
      messageCount: number;
      createdAt: string;
    }>
  >([]);
  const [totalCalls, setTotalCalls] = useState(0);
  const [campaigns, setCampaigns] = useState<
    Array<{ id: string; advertiserName: string; title: string; budget: number; status: string }>
  >([]);
  const [ads, setAds] = useState<
    Array<{ id: string; campaignId: string; title: string; placement: string; impressions: number; clicks: number; status: string }>
  >([]);
  const [auditLogs, setAuditLogs] = useState<
    Array<{ id: string; adminEmail: string; action: string; targetType: string; details: string; createdAt: string }>
  >([]);
  const [settings, setSettings] = useState<AdminSettingsState>(INITIAL_SETTINGS);
  const [paymentSettings, setPaymentSettings] = useState<PaymentSettings>({
    bkashNumber: '01930230434',
    nagadNumber: '01930230434',
    instructions: 'Send Money to the number below, then enter your sender number and unique Transaction ID.',
    updatedAt: '',
  });
  const [notice, setNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [uploadingField, setUploadingField] = useState<string | null>(null);
  const [broadcastTitle, setBroadcastTitle] = useState('');
  const [broadcastBody, setBroadcastBody] = useState('');

  // New campaign / ad form state
  const [campAdv, setCampAdv] = useState('');
  const [campTitle, setCampTitle] = useState('');
  const [campBudget, setCampBudget] = useState('100');
  const [adTitle, setAdTitle] = useState('');
  const [adBody, setAdBody] = useState('');
  const [adUrl, setAdUrl] = useState('https://');
  const [adPlacement, setAdPlacement] = useState<'feed' | 'banner' | 'sponsored' | 'video'>('feed');
  const [adCampaignId, setAdCampaignId] = useState('');

  const uploadTargetRef = useRef<keyof AdminSettingsState | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function refreshAll() {
    setErrorMsg('');
    try {
      const [ov, u, p, r, b, ref, m, w, g, a, s, ps, l] = await Promise.all([
        apiFetch<Record<string, number>>('/api/admin/overview'),
        apiFetch<{ users: PublicUser[] }>('/api/admin/users'),
        apiFetch<{ posts: typeof posts }>('/api/admin/posts'),
        apiFetch<{ reports: typeof reports }>('/api/admin/reports'),
        apiFetch<{ requests: BoostRequestItem[]; packages: BoostPackage[] }>('/api/admin/boosts'),
        apiFetch<{ referrals: typeof referrals }>('/api/admin/referrals'),
        apiFetch<{ applications: typeof monetization }>('/api/admin/monetization'),
        apiFetch<{ withdrawals: typeof withdrawals }>('/api/admin/withdrawals'),
        apiFetch<{ groups: typeof groups; totalCalls: number }>('/api/admin/groups'),
        apiFetch<{ campaigns: typeof campaigns; ads: typeof ads }>('/api/admin/ads'),
        apiFetch<{ settings: Partial<AdminSettingsState> }>('/api/admin/settings'),
        apiFetch<{ paymentSettings: PaymentSettings }>('/api/admin/payment-settings'),
        apiFetch<{ logs: typeof auditLogs }>('/api/admin/audit-logs'),
      ]);
      setOverview(ov);
      setUsers(u.users);
      setPosts(p.posts);
      setReports(r.reports);
      setBoostRequests(b.requests);
      setBoostPackages(b.packages);
      setReferrals(ref.referrals);
      setMonetization(m.applications);
      setWithdrawals(w.withdrawals);
      setGroups(g.groups);
      setTotalCalls(g.totalCalls);
      setCampaigns(a.campaigns);
      setAds(a.ads);
      if (a.campaigns[0] && !adCampaignId) setAdCampaignId(a.campaigns[0].id);
      setSettings((prev) => ({
        ...INITIAL_SETTINGS,
        ...prev,
        ...s.settings,
        features: {
          ...INITIAL_SETTINGS.features,
          ...(s.settings.features ?? {}),
        },
      }));
      setPaymentSettings(ps.paymentSettings);
      setAuditLogs(l.logs);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load admin panel data.');
    }
  }

  useEffect(() => {
    void refreshAll();
  }, []);

  function flash(text: string) {
    setErrorMsg('');
    setNotice(text);
    setTimeout(() => setNotice(''), 2800);
  }

  function flashErr(err: unknown, fallback: string) {
    setNotice('');
    setErrorMsg(err instanceof Error ? err.message : fallback);
  }

  function triggerAssetUpload(field: keyof AdminSettingsState) {
    uploadTargetRef.current = field;
    fileInputRef.current?.click();
  }

  async function handleAssetFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    const target = uploadTargetRef.current;
    e.target.value = '';
    if (!file || !target) return;
    setUploadingField(String(target));
    try {
      const up = await uploadMediaFile(file);
      setSettings((prev) => ({ ...prev, [target]: up.url }));
      flash(`Uploaded image for ${String(target)}. Save App Customization to apply.`);
    } catch (err) {
      flashErr(err, 'Image upload failed.');
    } finally {
      setUploadingField(null);
      uploadTargetRef.current = null;
    }
  }

  async function userAction(userId: string, action: 'suspend' | 'restore' | 'verify' | 'unverify') {
    try {
      await apiFetch(`/api/admin/users/${userId}/action`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      flash(`User updated (${action}).`);
      await refreshAll();
    } catch (err) {
      flashErr(err, 'User update failed.');
    }
  }

  async function removePost(postId: string) {
    try {
      await apiFetch(`/api/admin/posts/${postId}`, { method: 'DELETE' });
      flash('Post removed.');
      await refreshAll();
    } catch (err) {
      flashErr(err, 'Failed to remove post.');
    }
  }

  async function resolveReport(reportId: string, status: 'resolved' | 'dismissed') {
    try {
      await apiFetch(`/api/admin/reports/${reportId}/resolve`, {
        method: 'POST',
        body: JSON.stringify({ status }),
      });
      flash(`Report ${status}.`);
      await refreshAll();
    } catch (err) {
      flashErr(err, 'Failed to resolve report.');
    }
  }

  async function boostAction(
    boostId: string,
    action: 'approve' | 'reject' | 'stop' | 'extend',
    reason = '',
    extendDays = 7,
  ) {
    try {
      await apiFetch(`/api/admin/boosts/${boostId}/action`, {
        method: 'POST',
        body: JSON.stringify({ action, reason, extendDays }),
      });
      setRejectingBoostId(null);
      setRejectReason('');
      flash(`Boost request ${action === 'extend' ? 'extended by 7 days' : `${action}d`}.`);
      await refreshAll();
    } catch (err) {
      flashErr(err, 'Boost action failed.');
    }
  }

  async function referralAction(referralId: string, action: 'approve' | 'reject' | 'flag_fraud') {
    try {
      await apiFetch(`/api/admin/referrals/${referralId}/action`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      flash(`Referral ${action}.`);
      await refreshAll();
    } catch (err) {
      flashErr(err, 'Referral action failed.');
    }
  }

  async function reviewMonetization(
    appId: string,
    status: 'approved' | 'rejected' | 'needs_info' | 'suspended',
  ) {
    try {
      await apiFetch(`/api/admin/monetization/${appId}/review`, {
        method: 'POST',
        body: JSON.stringify({ status }),
      });
      flash(`Monetization marked ${status}.`);
      await refreshAll();
    } catch (err) {
      flashErr(err, 'Failed to review monetization.');
    }
  }

  async function reviewWithdrawal(
    id: string,
    status: 'approved' | 'paid' | 'rejected',
    source?: 'creator' | 'referral',
  ) {
    try {
      await apiFetch(`/api/admin/withdrawals/${id}/review`, {
        method: 'POST',
        body: JSON.stringify({
          status,
          source,
          transactionRef: status === 'paid' ? `TX-${Date.now()}` : '',
        }),
      });
      flash(`Withdrawal marked ${status}.`);
      await refreshAll();
    } catch (err) {
      flashErr(err, 'Withdrawal action failed.');
    }
  }

  async function createCampaign(e: React.FormEvent) {
    e.preventDefault();
    try {
      const today = new Date().toISOString().slice(0, 10);
      const nextMonth = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
      const res = await apiFetch<{ campaign: { id: string } }>('/api/admin/campaigns', {
        method: 'POST',
        body: JSON.stringify({
          advertiserName: campAdv,
          title: campTitle,
          budget: Number(campBudget) || 0,
          startDate: today,
          endDate: nextMonth,
        }),
      });
      setCampAdv('');
      setCampTitle('');
      setAdCampaignId(res.campaign.id);
      flash('Campaign created.');
      await refreshAll();
    } catch (err) {
      flashErr(err, 'Failed to create campaign.');
    }
  }

  async function createAd(e: React.FormEvent) {
    e.preventDefault();
    if (!adCampaignId) return;
    try {
      await apiFetch('/api/admin/ads', {
        method: 'POST',
        body: JSON.stringify({
          campaignId: adCampaignId,
          placement: adPlacement,
          title: adTitle,
          body: adBody,
          ctaLabel: 'Visit',
          ctaUrl: adUrl,
        }),
      });
      setAdTitle('');
      setAdBody('');
      flash('Advertisement published.');
      await refreshAll();
    } catch (err) {
      flashErr(err, 'Failed to publish ad.');
    }
  }

  async function sendBroadcast(e: React.FormEvent) {
    e.preventDefault();
    if (!broadcastTitle.trim() || !broadcastBody.trim()) return;
    try {
      const res = await apiFetch<{ sent: number }>('/api/admin/notifications/broadcast', {
        method: 'POST',
        body: JSON.stringify({ title: broadcastTitle.trim(), body: broadcastBody.trim() }),
      });
      setBroadcastTitle('');
      setBroadcastBody('');
      flash(`Broadcast sent to ${res.sent} user${res.sent === 1 ? '' : 's'}.`);
      await refreshAll();
    } catch (err) {
      flashErr(err, 'Broadcast failed.');
    }
  }

  async function saveSettings(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({
          ...settings,
          referralRewardAmount: Number(settings.referralRewardAmount),
          monetizationMinFollowers: Number(settings.monetizationMinFollowers),
        }),
      });
      onSettingsUpdated();
      flash('App customization & platform settings saved.');
      await refreshAll();
    } catch (err) {
      flashErr(err, 'Only Super Admin can save App Customization settings.');
    }
  }

  async function savePaymentSettings(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/payment-settings', {
        method: 'PUT',
        body: JSON.stringify({
          bkashNumber: paymentSettings.bkashNumber.trim(),
          nagadNumber: paymentSettings.nagadNumber.trim(),
          instructions: paymentSettings.instructions.trim(),
        }),
      });
      flash('bKash & Nagad payment settings updated.');
      await refreshAll();
    } catch (err) {
      flashErr(err, 'Only Super Admin can update payment settings.');
    }
  }

  const tabs: Array<{ id: AdminTab; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'users', label: 'Users' },
    { id: 'content', label: 'Content' },
    { id: 'music', label: 'Music Library' },
    { id: 'boosts', label: 'Boosts' },
    { id: 'referrals', label: 'Referrals' },
    { id: 'monetization', label: 'Monetization' },
    { id: 'withdrawals', label: 'Withdrawals' },
    { id: 'groups', label: 'Groups & Calls' },
    { id: 'ads', label: 'Ads' },
    { id: 'broadcast', label: 'Broadcast' },
    { id: 'customization', label: 'App Customization' },
    { id: 'payments', label: 'Payment Settings' },
    { id: 'logs', label: 'Audit Logs' },
  ];

  const filteredUsers = users.filter((u) => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      u.name.toLowerCase().includes(q) ||
      u.username.toLowerCase().includes(q) ||
      (u.email ?? '').toLowerCase().includes(q) ||
      (u.phone ?? '').toLowerCase().includes(q)
    );
  });

  const featureLabels: Array<{ key: keyof AdminSettingsState['features']; label: string; desc: string }> = [
    { key: 'stories', label: 'Stories & Music', desc: 'Allow 24h stories with audio tracks and privacy settings.' },
    { key: 'postBoost', label: 'Paid Post Boost', desc: 'Enable bKash/Nagad boost requests on user posts.' },
    { key: 'referrals', label: 'Referral Ecosystem', desc: 'Show referral links, dollar earnings, and withdrawals.' },
    { key: 'monetization', label: 'Creator Monetization', desc: 'Allow eligible creators to apply for ad-share payouts.' },
    { key: 'voiceCalls', label: 'Voice & Video Calls', desc: 'Enable WebRTC calling inside Messenger conversations.' },
    { key: 'groupChats', label: 'Group Chats', desc: 'Allow creating and managing multi-admin Messenger groups.' },
  ];

  return (
    <div className="space-y-4">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => void handleAssetFile(e)}
      />

      {/* Header & Tabs */}
      <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-6 h-6 text-[#185ADB]" />
            <div>
              <h2 className="font-display font-bold text-xl">Admin Control Panel</h2>
              <p className="text-xs text-slate-500">All actions are recorded in the immutable audit log.</p>
            </div>
          </div>
          <button
            onClick={() => void refreshAll()}
            className="h-9 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-medium flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>

        {notice && (
          <div className="px-3.5 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-700 dark:text-emerald-300 font-medium">
            {notice}
          </div>
        )}
        {errorMsg && (
          <div className="px-3.5 py-2 rounded-xl bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300 font-medium">
            {errorMsg}
          </div>
        )}

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                tab === t.id
                  ? 'bg-[#185ADB] text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700'
              }`}
            >
              {t.label}
              {t.id === 'boosts' && overview && overview.pendingBoosts > 0
                ? ` (${overview.pendingBoosts})`
                : ''}
            </button>
          ))}
        </div>
      </div>

      {/* OVERVIEW */}
      {tab === 'overview' && overview && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 tabular-nums">
          {[
            ['Total Users', overview.totalUsers],
            ['Active (24h)', overview.activeUsers],
            ['New Signups', overview.newRegistrations],
            ['Total Posts', overview.totalPosts],
            ['Followers', overview.totalFollowers],
            ['Messages', overview.totalMessages],
            ['Group Chats', overview.totalGroups],
            ['Total Calls', overview.totalCalls],
            ['Referrals', overview.totalReferrals],
            ['Open Reports', overview.openReports],
            ['Pending Boosts', overview.pendingBoosts],
            ['Active Boosts', overview.activeBoosts],
            ['Boost Revenue (BDT)', overview.totalBoostRevenue],
            ['Ad Impressions', overview.totalAdImpressions],
            ['Ad Clicks', overview.totalAdClicks],
            ['Pending Creators', overview.pendingMonetization],
            ['Pending Payouts', overview.pendingWithdrawals],
          ].map(([label, val]) => (
            <div
              key={String(label)}
              className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-4"
            >
              <p className="text-2xl font-display font-bold">{Number(val ?? 0).toLocaleString()}</p>
              <p className="text-xs text-slate-500 mt-0.5">{label}</p>
            </div>
          ))}
        </div>
      )}

      {/* USERS */}
      {tab === 'users' && (
        <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="p-3 border-b border-slate-100 dark:border-slate-800">
            <input
              type="text"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Search users by name, @username, email or phone..."
              className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 dark:bg-slate-900/60 text-xs text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-medium">User</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium text-right">Followers</th>
                  <th className="px-4 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredUsers.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-3">
                      <p className="font-medium">{u.name}</p>
                      <p className="text-xs text-slate-500">
                        @{u.username} · {u.email || u.phone}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {u.isSuspended ? 'Suspended' : u.isVerified ? 'Verified' : 'Unverified'} · {u.role}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-xs">{u.followersCount}</td>
                    <td className="px-4 py-3 text-right space-x-1 whitespace-nowrap">
                      <button
                        onClick={() => void userAction(u.id, u.isVerified ? 'unverify' : 'verify')}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs"
                      >
                        {u.isVerified ? 'Unverify' : 'Verify'}
                      </button>
                      <button
                        onClick={() => void userAction(u.id, u.isSuspended ? 'restore' : 'suspend')}
                        className="px-2.5 py-1 rounded-lg bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 text-xs"
                      >
                        {u.isSuspended ? 'Restore' : 'Suspend'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* CONTENT & REPORTS */}
      {tab === 'content' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
            <h3 className="font-display font-bold text-sm mb-3">Reports ({reports.length})</h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {reports.map((r) => (
                <div key={r.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <p className="font-medium">
                      {r.targetType} · {r.reason}
                    </p>
                    <p className="text-slate-500">
                      By {r.reporterName} · {r.status}
                    </p>
                  </div>
                  {r.status === 'open' && (
                    <div className="flex gap-1.5">
                      <button
                        onClick={() => void resolveReport(r.id, 'resolved')}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white"
                      >
                        Resolve
                      </button>
                      <button
                        onClick={() => void resolveReport(r.id, 'dismissed')}
                        className="px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-slate-700"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}
                </div>
              ))}
              {reports.length === 0 && <p className="text-slate-500 py-4 text-center">No reports submitted.</p>}
            </div>
          </div>

          <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
            <h3 className="font-display font-bold text-sm mb-3">Recent Posts ({posts.length})</h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {posts.map((p) => (
                <div key={p.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold">
                      {p.authorName}{' '}
                      <span className="font-normal text-slate-400 tabular-nums">
                        · {p.uniqueViews ?? 0} unique views
                      </span>
                    </p>
                    <p className="text-slate-500 truncate">{p.content || '[Media post]'}</p>
                  </div>
                  <button
                    onClick={() => void removePost(p.id)}
                    className="px-2.5 py-1 rounded-lg bg-red-50 dark:bg-red-950/40 text-red-600 flex items-center gap-1 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Remove
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* MUSIC LIBRARY (Admin Only — controls music for Stories & Posts) */}
      {tab === 'music' && <AdminMusicTab onFlash={flash} onError={flashErr} />}

      {/* BOOST MANAGEMENT */}
      {tab === 'boosts' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 tabular-nums">
            {[
              ['Total', overview?.totalBoostRequests ?? boostRequests.length],
              ['Pending', overview?.pendingBoosts ?? 0],
              ['Approved', overview?.approvedBoosts ?? 0],
              ['Rejected', overview?.rejectedBoosts ?? 0],
              ['Active', overview?.activeBoosts ?? 0],
              ['Expired', overview?.expiredBoosts ?? 0],
              ['Revenue (BDT)', overview?.totalBoostRevenue ?? 0],
            ].map(([label, val]) => (
              <div
                key={String(label)}
                className="bg-white dark:bg-[#131A26] rounded-xl border border-slate-200 dark:border-slate-800 p-3"
              >
                <p className="text-lg font-display font-bold">{Number(val).toLocaleString()}</p>
                <p className="text-[11px] text-slate-500">{label}</p>
              </div>
            ))}
          </div>

          <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#185ADB]" />
              <h3 className="font-display font-bold text-sm">
                Paid Boost Requests ({boostRequests.length})
              </h3>
            </div>

            {boostRequests.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">No boost requests submitted yet.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {boostRequests.map((req) => (
                  <div key={req.id} className="py-4 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        {req.postImage && (
                          <img
                            src={req.postImage}
                            alt="Post thumbnail"
                            className="w-14 h-14 rounded-lg object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                          />
                        )}
                        <div className="min-w-0 space-y-1 text-xs">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="font-mono font-bold">{req.requestCode}</span>
                            <span className="font-semibold">{req.userName}</span>
                            <span className="text-slate-500">@{req.username}</span>
                            <span
                              className={`font-semibold uppercase text-[11px] ${
                                req.status === 'approved'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : req.status === 'pending'
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-red-600 dark:text-red-400'
                              }`}
                            >
                              {req.status}
                            </span>
                          </div>
                          <p className="text-slate-600 dark:text-slate-300 truncate max-w-md">
                            {req.postPreview}
                          </p>
                          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500 tabular-nums">
                            <span>
                              Package: <strong>{req.packageName}</strong> ({req.durationDays}d)
                            </span>
                            <span>
                              Method: <strong>{req.paymentMethod}</strong> · {req.amount} {req.currency}
                            </span>
                            <span>
                              Sender: <strong className="font-mono">{req.senderNumber}</strong>
                            </span>
                            <span>
                              TrxID: <strong className="font-mono text-slate-900 dark:text-slate-100">{req.transactionId}</strong>
                            </span>
                          </div>
                          {req.expiresAt && (
                            <p className="text-[11px] text-slate-400 tabular-nums">
                              Expires: {new Date(req.expiresAt).toLocaleString()}
                            </p>
                          )}
                          {req.rejectionReason && (
                            <p className="text-[11px] text-red-500">Reason: {req.rejectionReason}</p>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {req.screenshotUrl && (
                          <button
                            type="button"
                            onClick={() => setPreviewImage(req.screenshotUrl)}
                            className="px-2.5 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-medium flex items-center gap-1"
                          >
                            <Eye className="w-3.5 h-3.5" /> Proof
                          </button>
                        )}
                        {req.status === 'pending' && (
                          <>
                            <button
                              type="button"
                              onClick={() => void boostAction(req.id, 'approve')}
                              className="px-2.5 h-8 rounded-lg bg-emerald-600 text-white text-xs font-medium flex items-center gap-1"
                            >
                              <Check className="w-3.5 h-3.5" /> Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRejectingBoostId(req.id);
                                setRejectReason('');
                              }}
                              className="px-2.5 h-8 rounded-lg bg-red-600 text-white text-xs font-medium flex items-center gap-1"
                            >
                              <X className="w-3.5 h-3.5" /> Reject
                            </button>
                          </>
                        )}
                        {req.status === 'approved' && (
                          <>
                            <button
                              type="button"
                              onClick={() => void boostAction(req.id, 'extend', '', 7)}
                              className="px-2.5 h-8 rounded-lg bg-[#185ADB] text-white text-xs font-medium flex items-center gap-1"
                            >
                              <CalendarPlus className="w-3.5 h-3.5" /> +7d
                            </button>
                            <button
                              type="button"
                              onClick={() => void boostAction(req.id, 'stop')}
                              className="px-2.5 h-8 rounded-lg bg-slate-700 text-white text-xs font-medium flex items-center gap-1"
                            >
                              <StopCircle className="w-3.5 h-3.5" /> Stop
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {rejectingBoostId === req.id && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <input
                          type="text"
                          value={rejectReason}
                          onChange={(e) => setRejectReason(e.target.value)}
                          placeholder="Rejection reason (e.g. TrxID not matched in bKash)..."
                          className="flex-1 min-w-[200px] h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => void boostAction(req.id, 'reject', rejectReason.trim())}
                          className="px-3 h-9 rounded-xl bg-red-600 text-white text-xs font-medium"
                        >
                          Confirm Reject
                        </button>
                        <button
                          type="button"
                          onClick={() => setRejectingBoostId(null)}
                          className="px-3 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {boostPackages.length > 0 && (
            <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
              <h4 className="font-display font-bold text-sm mb-2">Active Boost Packages</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
                {boostPackages.map((p) => (
                  <div key={p.id} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-1">
                    <p className="font-semibold">{p.name}</p>
                    <p className="font-mono font-bold text-[#185ADB] tabular-nums">
                      {p.price} {p.currency} · {p.durationDays}d
                    </p>
                    <p className="text-slate-500">Est. reach: {p.estimatedReach}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* REFERRALS */}
      {tab === 'referrals' && (
        <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 dark:bg-slate-900/60 text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3 font-medium">Referrer → Invited</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium text-right">Reward</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {referrals.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-3">
                    <p className="font-medium">
                      {r.referrerName} → {r.referredName}
                    </p>
                    {r.fraudFlag && <p className="text-red-500">{r.fraudFlag}</p>}
                  </td>
                  <td className="px-4 py-3">{r.status}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">
                    {r.rewardAmount.toFixed(2)} ({r.rewardStatus})
                  </td>
                  <td className="px-4 py-3 text-right space-x-1 whitespace-nowrap">
                    <button
                      onClick={() => void referralAction(r.id, 'approve')}
                      className="p-1.5 rounded-lg bg-emerald-600 text-white"
                      title="Approve"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => void referralAction(r.id, 'flag_fraud')}
                      className="p-1.5 rounded-lg bg-amber-500 text-white"
                      title="Flag Fraud"
                    >
                      <Ban className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => void referralAction(r.id, 'reject')}
                      className="p-1.5 rounded-lg bg-red-600 text-white"
                      title="Reject"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
              {referrals.length === 0 && (
                <tr>
                  <td colSpan={4} className="p-8 text-center text-slate-500">
                    No referral records yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* MONETIZATION */}
      {tab === 'monetization' && (
        <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-4 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
          {monetization.map((m) => (
            <div key={m.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-semibold text-sm">{m.name}</p>
                <p className="text-slate-500">
                  {m.currentFollowers} followers · {m.status} · Earned {m.totalEarnings.toFixed(2)}
                </p>
              </div>
              <div className="flex gap-1.5">
                <button
                  onClick={() => void reviewMonetization(m.id, 'approved')}
                  className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white"
                >
                  Approve
                </button>
                <button
                  onClick={() => void reviewMonetization(m.id, 'needs_info')}
                  className="px-2.5 py-1 rounded-lg bg-amber-500 text-white"
                >
                  Need Info
                </button>
                <button
                  onClick={() => void reviewMonetization(m.id, 'rejected')}
                  className="px-2.5 py-1 rounded-lg bg-red-600 text-white"
                >
                  Reject
                </button>
                <button
                  onClick={() => void reviewMonetization(m.id, 'suspended')}
                  className="px-2.5 py-1 rounded-lg bg-slate-700 text-white"
                >
                  Suspend
                </button>
              </div>
            </div>
          ))}
          {monetization.length === 0 && (
            <p className="text-slate-500 py-8 text-center">No creator monetization applications yet.</p>
          )}
        </div>
      )}

      {/* COMBINED WITHDRAWALS (CREATOR + REFERRAL) */}
      {tab === 'withdrawals' && (
        <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-4 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
          {withdrawals.map((w) => (
            <div key={w.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <p className="font-semibold text-sm flex items-center gap-2">
                  <span>{w.creatorName}</span>
                  <span className="font-mono tabular-nums">{w.amount.toFixed(2)}</span>
                  <span className="text-[11px] uppercase font-medium text-[#185ADB]">
                    {w.source === 'referral' ? 'Referral' : 'Creator'}
                  </span>
                </p>
                <p className="text-slate-500">
                  {w.method} · <span className="font-mono">{w.accountDetails}</span> · {w.status}
                  {w.transactionRef ? ` · Ref: ${w.transactionRef}` : ''}
                </p>
              </div>
              <div className="flex gap-1.5">
                <button
                  onClick={() => void reviewWithdrawal(w.id, 'approved', w.source)}
                  className="px-2.5 py-1 rounded-lg bg-[#185ADB] text-white"
                >
                  Approve
                </button>
                <button
                  onClick={() => void reviewWithdrawal(w.id, 'paid', w.source)}
                  className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white"
                >
                  Mark Paid
                </button>
                <button
                  onClick={() => void reviewWithdrawal(w.id, 'rejected', w.source)}
                  className="px-2.5 py-1 rounded-lg bg-red-600 text-white"
                >
                  Reject
                </button>
              </div>
            </div>
          ))}
          {withdrawals.length === 0 && (
            <p className="text-slate-500 py-8 text-center">No withdrawal requests yet.</p>
          )}
        </div>
      )}

      {/* GROUPS & CALLS */}
      {tab === 'groups' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 tabular-nums">
            <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex items-center gap-3">
              <Users className="w-6 h-6 text-[#185ADB]" />
              <div>
                <p className="text-2xl font-display font-bold">{groups.length}</p>
                <p className="text-xs text-slate-500">Active Group Chats</p>
              </div>
            </div>
            <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex items-center gap-3">
              <PhoneCall className="w-6 h-6 text-emerald-600" />
              <div>
                <p className="text-2xl font-display font-bold">{totalCalls}</p>
                <p className="text-xs text-slate-500">Logged Voice &amp; Video Calls</p>
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-4 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {groups.map((g) => (
              <div key={g.id} className="py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-sm">{g.title}</p>
                  {g.description && <p className="text-slate-500 truncate">{g.description}</p>}
                  <p className="text-slate-400 tabular-nums mt-0.5">
                    {g.memberCount} members · {g.messageCount} messages · Created {formatTimeAgo(g.createdAt)}
                  </p>
                </div>
              </div>
            ))}
            {groups.length === 0 && (
              <p className="text-slate-500 py-8 text-center">No group conversations created yet.</p>
            )}
          </div>
        </div>
      )}

      {/* ADS */}
      {tab === 'ads' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <form
              onSubmit={(e) => void createCampaign(e)}
              className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5"
            >
              <h3 className="font-display font-bold text-sm">New Ad Campaign</h3>
              <input
                required
                value={campAdv}
                onChange={(e) => setCampAdv(e.target.value)}
                placeholder="Advertiser Name"
                className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
              />
              <input
                required
                value={campTitle}
                onChange={(e) => setCampTitle(e.target.value)}
                placeholder="Campaign Title"
                className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
              />
              <input
                type="number"
                value={campBudget}
                onChange={(e) => setCampBudget(e.target.value)}
                placeholder="Budget"
                className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
              />
              <button
                type="submit"
                className="h-9 px-4 rounded-xl bg-[#185ADB] text-white text-xs font-medium"
              >
                Create Campaign
              </button>
            </form>

            <form
              onSubmit={(e) => void createAd(e)}
              className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5"
            >
              <h3 className="font-display font-bold text-sm">Publish Advertisement</h3>
              <select
                value={adCampaignId}
                onChange={(e) => setAdCampaignId(e.target.value)}
                className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
              >
                <option value="">Select campaign...</option>
                {campaigns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
              <select
                value={adPlacement}
                onChange={(e) => setAdPlacement(e.target.value as typeof adPlacement)}
                className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
              >
                <option value="feed">Feed Ad</option>
                <option value="sponsored">Sponsored Post</option>
                <option value="banner">Banner Ad</option>
                <option value="video">Video Ad</option>
              </select>
              <input
                required
                value={adTitle}
                onChange={(e) => setAdTitle(e.target.value)}
                placeholder="Ad headline"
                className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
              />
              <input
                value={adBody}
                onChange={(e) => setAdBody(e.target.value)}
                placeholder="Ad description"
                className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
              />
              <input
                required
                value={adUrl}
                onChange={(e) => setAdUrl(e.target.value)}
                placeholder="https://example.com"
                className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
              />
              <button
                type="submit"
                disabled={!adCampaignId}
                className="h-9 px-4 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium disabled:opacity-40"
              >
                Create Ad
              </button>
            </form>
          </div>

          <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-4 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {ads.map((a) => (
              <div key={a.id} className="py-2.5 flex items-center justify-between gap-2">
                <div>
                  <p className="font-semibold">
                    {a.title} ({a.placement})
                  </p>
                  <p className="text-slate-500 tabular-nums">
                    {a.impressions} impressions · {a.clicks} clicks
                  </p>
                </div>
                <button
                  onClick={async () => {
                    await apiFetch(`/api/admin/ads/${a.id}`, { method: 'DELETE' });
                    await refreshAll();
                  }}
                  className="text-red-500 hover:underline"
                >
                  Delete
                </button>
              </div>
            ))}
            {ads.length === 0 && <p className="text-slate-500 py-4 text-center">No active ads yet.</p>}
          </div>
        </div>
      )}

      {/* NOTIFICATION BROADCAST */}
      {tab === 'broadcast' && (
        <form
          onSubmit={(e) => void sendBroadcast(e)}
          className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3"
        >
          <div className="flex items-center gap-2">
            <Megaphone className="w-5 h-5 text-[#185ADB]" />
            <div>
              <h3 className="font-display font-bold text-base">Broadcast Push Notification</h3>
              <p className="text-xs text-slate-500">
                Send a real-time announcement notification to all registered accounts.
              </p>
            </div>
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Notification Title</label>
            <input
              required
              value={broadcastTitle}
              onChange={(e) => setBroadcastTitle(e.target.value)}
              placeholder="e.g. Scheduled Maintenance or New Feature Launch"
              className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Message</label>
            <textarea
              required
              rows={3}
              value={broadcastBody}
              onChange={(e) => setBroadcastBody(e.target.value)}
              placeholder="Write the message users will receive in their notification center..."
              className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
            />
          </div>
          <button
            type="submit"
            className="h-10 px-5 rounded-xl bg-[#185ADB] text-white text-sm font-medium"
          >
            Send to All Users
          </button>
        </form>
      )}

      {/* APP CUSTOMIZATION (SUPER ADMIN ONLY) */}
      {tab === 'customization' && (
        <form
          onSubmit={(e) => void saveSettings(e)}
          className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-6"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Palette className="w-5 h-5 text-[#185ADB]" />
              <div>
                <h3 className="font-display font-bold text-base">App Customization</h3>
                <p className="text-xs text-slate-500">
                  Super Admin only. Branding, colors, media assets, auth screens, maintenance mode, and feature flags.
                </p>
              </div>
            </div>
          </div>

          {/* Branding & Contact */}
          <div className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Identity &amp; Contact
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-500 mb-1">App Name</label>
                <input
                  value={settings.appName}
                  onChange={(e) => setSettings({ ...settings, appName: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Website Link</label>
                <input
                  value={settings.websiteUrl}
                  onChange={(e) => setSettings({ ...settings, websiteUrl: e.target.value })}
                  placeholder="https://nextgensocial.app"
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Support Email</label>
                <input
                  type="email"
                  value={settings.supportEmail}
                  onChange={(e) => setSettings({ ...settings, supportEmail: e.target.value })}
                  placeholder="support@nextgensocial.app"
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Contact Number</label>
                <input
                  value={settings.contactNumber}
                  onChange={(e) => setSettings({ ...settings, contactNumber: e.target.value })}
                  placeholder="01930230434"
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">App Description</label>
              <textarea
                rows={2}
                value={settings.appDescription}
                onChange={(e) => setSettings({ ...settings, appDescription: e.target.value })}
                className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
              />
            </div>
          </div>

          {/* Colors */}
          <div className="space-y-3 pt-4 border-t border-slate-100 dark:border-slate-800">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Theme Colors
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {(
                [
                  ['primaryColor', 'Primary Color'],
                  ['secondaryColor', 'Secondary Color'],
                  ['backgroundColor', 'Background Color'],
                ] as const
              ).map(([field, label]) => (
                <div key={field} className="space-y-1">
                  <label className="block text-xs text-slate-500">{label}</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={settings[field]}
                      onChange={(e) => setSettings({ ...settings, [field]: e.target.value })}
                      className="w-10 h-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent cursor-pointer"
                    />
                    <input
                      type="text"
                      value={settings[field]}
                      onChange={(e) => setSettings({ ...settings, [field]: e.target.value })}
                      className="flex-1 h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Media Assets */}
          <div className="space-y-3 pt-4 border-t border-slate-100 dark:border-slate-800">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Logos, Splash &amp; Default Images
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(
                [
                  ['appLogoUrl', 'App Logo URL'],
                  ['appIconUrl', 'App Icon URL'],
                  ['splashScreenUrl', 'Splash / Auth Hero Image URL'],
                  ['defaultProfilePicUrl', 'Default Profile Picture URL'],
                  ['defaultCoverPhotoUrl', 'Default Cover Photo URL'],
                ] as const
              ).map(([field, label]) => (
                <div key={field} className="space-y-1">
                  <label className="block text-xs text-slate-500">{label}</label>
                  <div className="flex items-center gap-2">
                    <input
                      value={settings[field]}
                      onChange={(e) => setSettings({ ...settings, [field]: e.target.value })}
                      placeholder="https://... or upload"
                      className="flex-1 h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                    />
                    <button
                      type="button"
                      disabled={uploadingField === field}
                      onClick={() => triggerAssetUpload(field)}
                      className="px-2.5 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-medium flex items-center gap-1 shrink-0"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {uploadingField === field ? '...' : 'Upload'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Login & Registration Copy */}
          <div className="space-y-3 pt-4 border-t border-slate-100 dark:border-slate-800">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Login &amp; Registration Screen Text
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-500 mb-1">Login Headline</label>
                <input
                  value={settings.loginHeadline}
                  onChange={(e) => setSettings({ ...settings, loginHeadline: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Login Subtitle</label>
                <input
                  value={settings.loginSubtitle}
                  onChange={(e) => setSettings({ ...settings, loginSubtitle: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Register Headline</label>
                <input
                  value={settings.registerHeadline}
                  onChange={(e) => setSettings({ ...settings, registerHeadline: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Register Subtitle</label>
                <input
                  value={settings.registerSubtitle}
                  onChange={(e) => setSettings({ ...settings, registerSubtitle: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
                />
              </div>
            </div>
          </div>

          {/* Economy & Guidelines */}
          <div className="space-y-3 pt-4 border-t border-slate-100 dark:border-slate-800">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Platform Economy &amp; Policies
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-slate-500 mb-1">Currency</label>
                <input
                  value={settings.monetizationCurrency}
                  onChange={(e) => setSettings({ ...settings, monetizationCurrency: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Referral Reward</label>
                <input
                  type="number"
                  step="0.01"
                  value={settings.referralRewardAmount}
                  onChange={(e) =>
                    setSettings({ ...settings, referralRewardAmount: Number(e.target.value) })
                  }
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Min Followers for Monetization</label>
                <input
                  type="number"
                  value={settings.monetizationMinFollowers}
                  onChange={(e) =>
                    setSettings({ ...settings, monetizationMinFollowers: Number(e.target.value) })
                  }
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm tabular-nums"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">
                Announcement Banner (triggers notification when changed)
              </label>
              <input
                value={settings.announcementBanner}
                onChange={(e) => setSettings({ ...settings, announcementBanner: e.target.value })}
                className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Community Guidelines</label>
              <textarea
                rows={3}
                value={settings.communityGuidelines}
                onChange={(e) => setSettings({ ...settings, communityGuidelines: e.target.value })}
                className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
              />
            </div>
          </div>

          {/* Maintenance Mode & Feature Toggles */}
          <div className="space-y-3 pt-4 border-t border-slate-100 dark:border-slate-800">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Maintenance Mode &amp; Feature Toggles
            </h4>
            <label className="flex items-center justify-between gap-3 p-3 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/20 cursor-pointer">
              <div>
                <p className="text-sm font-semibold text-amber-900 dark:text-amber-300">
                  App Maintenance Mode
                </p>
                <p className="text-xs text-amber-800/80 dark:text-amber-400/80">
                  Temporarily pause access for regular users while admins continue working.
                </p>
              </div>
              <input
                type="checkbox"
                checked={settings.maintenanceMode}
                onChange={(e) => setSettings({ ...settings, maintenanceMode: e.target.checked })}
                className="w-4 h-4 accent-amber-600"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {featureLabels.map((feat) => (
                <label
                  key={feat.key}
                  className="flex items-start justify-between gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800 cursor-pointer"
                >
                  <div>
                    <p className="text-xs font-semibold">{feat.label}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">{feat.desc}</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.features[feat.key]}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        features: { ...settings.features, [feat.key]: e.target.checked },
                      })
                    }
                    className="w-4 h-4 accent-[#185ADB] mt-0.5 shrink-0"
                  />
                </label>
              ))}
            </div>
          </div>

          <button
            type="submit"
            className="h-10 px-6 rounded-xl bg-[#185ADB] text-white text-sm font-semibold"
          >
            Save App Customization
          </button>
        </form>
      )}

      {/* PAYMENT SETTINGS (SUPER ADMIN ONLY) */}
      {tab === 'payments' && (
        <form
          onSubmit={(e) => void savePaymentSettings(e)}
          className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
        >
          <div className="flex items-center gap-2">
            <CreditCard className="w-5 h-5 text-[#185ADB]" />
            <div>
              <h3 className="font-display font-bold text-base">bKash &amp; Nagad Payment Settings</h3>
              <p className="text-xs text-slate-500">
                Super Admin only. Displayed to users on the Boost Post payment screen.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-500 mb-1">Admin bKash Number</label>
              <input
                required
                value={paymentSettings.bkashNumber}
                onChange={(e) =>
                  setPaymentSettings({ ...paymentSettings, bkashNumber: e.target.value })
                }
                placeholder="01930230434"
                className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Admin Nagad Number</label>
              <input
                required
                value={paymentSettings.nagadNumber}
                onChange={(e) =>
                  setPaymentSettings({ ...paymentSettings, nagadNumber: e.target.value })
                }
                placeholder="01930230434"
                className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Payment Instructions</label>
            <textarea
              rows={3}
              value={paymentSettings.instructions}
              onChange={(e) =>
                setPaymentSettings({ ...paymentSettings, instructions: e.target.value })
              }
              className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
            />
          </div>
          <button
            type="submit"
            className="h-10 px-6 rounded-xl bg-[#185ADB] text-white text-sm font-semibold"
          >
            Save Payment Settings
          </button>
        </form>
      )}

      {/* AUDIT LOGS */}
      {tab === 'logs' && (
        <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-4 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
          {auditLogs.map((l) => (
            <div key={l.id} className="py-2.5 flex items-start justify-between gap-2">
              <div>
                <p className="font-mono font-semibold">{l.action}</p>
                <p className="text-slate-500">
                  {l.adminEmail} · {l.details}
                </p>
              </div>
              <span className="text-slate-400 tabular-nums shrink-0">{formatTimeAgo(l.createdAt)}</span>
            </div>
          ))}
        </div>
      )}

      {/* Screenshot Proof Modal */}
      {previewImage && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPreviewImage(null)}
        >
          <div
            className="bg-white dark:bg-[#131A26] rounded-2xl p-3 max-w-lg w-full space-y-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-semibold">Payment Proof Screenshot</span>
              <button
                onClick={() => setPreviewImage(null)}
                className="w-7 h-7 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {isSafeHref(previewImage) ? (
              <img
                src={previewImage}
                alt="Payment screenshot"
                className="w-full max-h-[70vh] object-contain rounded-xl bg-slate-100 dark:bg-slate-900"
              />
            ) : (
              <p className="text-xs text-slate-500 p-4 text-center">Invalid image URL.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
