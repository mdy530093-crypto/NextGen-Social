import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Home,
  Users,
  Bell,
  MessageCircle,
  Gift,
  DollarSign,
  Bookmark,
  Settings,
  ShieldCheck,
  Image as ImageIcon,
  TrendingUp,
  ExternalLink,
  X,
  Wrench,
} from 'lucide-react';
import { apiFetch, getAuthToken, isSafeHref, setAuthToken } from './lib/api.ts';
import { playNotificationChime } from './lib/audio.ts';
import { AuthScreen } from './components/AuthScreen.tsx';
import { TopNav } from './components/TopNav.tsx';
import { BottomNav } from './components/BottomNav.tsx';
import { Avatar, VerifiedIcon } from './components/Avatar.tsx';
import { StoriesBar } from './components/StoriesBar.tsx';
import { CreatePostModal } from './components/CreatePostModal.tsx';
import { PostCard } from './components/PostCard.tsx';
import { BoostPostModal } from './components/BoostPostModal.tsx';
import { SharePostModal } from './components/SharePostModal.tsx';
import { CallOverlay, type ActiveCallSession } from './components/CallOverlay.tsx';
import { MessengerView } from './components/MessengerView.tsx';
import { FriendsView } from './components/FriendsView.tsx';
import { NotificationsView } from './components/NotificationsView.tsx';
import { ProfileView } from './components/ProfileView.tsx';
import { ReferralsView } from './components/ReferralsView.tsx';
import { MonetizationView } from './components/MonetizationView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { AdminLoginModal } from './components/AdminLoginModal.tsx';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import type {
  AdvertisementItem,
  AppSettingsPublic,
  AppView,
  MessengerSettings,
  NotificationItem,
  PostItem,
  PublicUser,
  StoryItem,
} from './types.ts';

const DEFAULT_SETTINGS: AppSettingsPublic = {
  appName: 'NEXTGEN SOCIAL',
  appLogoUrl: '/src/assets/images/nextgen_app_icon_1798696435214.jpg',
  appIconUrl: '/src/assets/images/nextgen_app_icon_1798696435214.jpg',
  splashScreenUrl: '/src/assets/images/nextgen_hero_social_1798696436096.jpg',
  primaryColor: '#185ADB',
  secondaryColor: '#0A1931',
  backgroundColor: '#F2F4F8',
  appDescription:
    'Global social media platform with real-time messaging, stories with music, paid post boost, and creator monetization.',
  websiteUrl: '',
  supportEmail: '',
  contactNumber: '',
  defaultProfilePicUrl: '',
  defaultCoverPhotoUrl: '/src/assets/images/nextgen_cover_default_1798696434108.jpg',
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
  communityGuidelines:
    'Be respectful, share original content, and avoid spam or duplicate accounts.',
  announcementBanner: '',
};

function getInitialRouteParams() {
  try {
    const params = new URLSearchParams(window.location.search);
    const ref = params.get('ref') || '';
    const queryUser = params.get('u') || '';
    const pathMatch = window.location.pathname.match(/^\/@([a-zA-Z0-9_.-]+)$/);
    const profileFromUrl = pathMatch?.[1] || queryUser || '';
    return { ref, profileFromUrl };
  } catch {
    return { ref: '', profileFromUrl: '' };
  }
}

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('nxg_theme') === 'dark';
    } catch {
      return false;
    }
  });
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [settings, setSettings] = useState<AppSettingsPublic>(DEFAULT_SETTINGS);
  const [activeView, setActiveView] = useState<AppView>('feed');
  const [profileUsername, setProfileUsername] = useState<string>('');
  const [messageTargetId, setMessageTargetId] = useState<string | null>(null);
  const [messageConvId, setMessageConvId] = useState<string | null>(null);
  const [adminLoginOpen, setAdminLoginOpen] = useState(false);
  const [createPostOpen, setCreatePostOpen] = useState(false);
  const [boostTargetPost, setBoostTargetPost] = useState<PostItem | null>(null);
  const [shareTargetPost, setShareTargetPost] = useState<PostItem | null>(null);
  const [devOtpPreview, setDevOtpPreview] = useState<string | undefined>(undefined);

  // WebRTC Calling state
  const [activeCall, setActiveCall] = useState<ActiveCallSession | null>(null);
  const [audioSettings, setAudioSettings] = useState<Partial<MessengerSettings> | null>(null);
  const [incomingSignal, setIncomingSignal] = useState<{
    event: string;
    payload: Record<string, unknown>;
  } | null>(null);
  const activeCallRef = useRef<ActiveCallSession | null>(null);
  useEffect(() => {
    activeCallRef.current = activeCall;
  }, [activeCall]);

  // Feed & discovery state
  const [feedSort, setFeedSort] = useState<'recent' | 'popular' | 'trending'>('recent');
  const [activeTag, setActiveTag] = useState<string>('');
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [trendingHashtags, setTrendingHashtags] = useState<Array<{ tag: string; count: number }>>([]);
  const [stories, setStories] = useState<StoryItem[]>([]);
  const [ads, setAds] = useState<AdvertisementItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<{
    users: PublicUser[];
    posts: PostItem[];
  } | null>(null);

  const [socket, setSocket] = useState<WebSocket | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const impressedAdsRef = useRef<Set<string>>(new Set());

  const [{ ref: initialRefCode, profileFromUrl }] = useState(getInitialRouteParams);

  // Sync Tailwind dark mode class
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem('nxg_theme', darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage error
    }
  }, [darkMode]);

  // Apply dynamic App Customization CSS variables & title
  useEffect(() => {
    document.title = settings.appName || 'NEXTGEN SOCIAL';
    const root = document.documentElement;
    if (settings.primaryColor) root.style.setProperty('--nxg-primary', settings.primaryColor);
    if (settings.secondaryColor) root.style.setProperty('--nxg-secondary', settings.secondaryColor);
    if (settings.backgroundColor) root.style.setProperty('--nxg-bg', settings.backgroundColor);
  }, [settings.appName, settings.primaryColor, settings.secondaryColor, settings.backgroundColor]);

  const loadSettings = useCallback(async () => {
    try {
      const s = await apiFetch<Partial<AppSettingsPublic>>('/api/settings/public');
      setSettings((prev) => ({
        ...DEFAULT_SETTINGS,
        ...prev,
        ...s,
        features: {
          ...DEFAULT_SETTINGS.features,
          ...(s.features ?? {}),
        },
      }));
    } catch {
      // Keep default settings
    }
  }, []);

  const loadPosts = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      params.set('sort', activeView === 'saved' ? 'recent' : feedSort);
      if (activeTag) params.set('tag', activeTag);
      if (activeView === 'saved') params.set('saved', '1');
      const res = await apiFetch<{
        posts: PostItem[];
        trendingHashtags: Array<{ tag: string; count: number }>;
      }>(`/api/posts?${params.toString()}`);
      setPosts(res.posts);
      setTrendingHashtags(res.trendingHashtags);
    } catch {
      // Ignore
    }
  }, [feedSort, activeTag, activeView]);

  const loadStories = useCallback(async () => {
    if (!user || settings.features?.stories === false) return;
    try {
      const res = await apiFetch<{ stories: StoryItem[] }>('/api/stories');
      setStories(res.stories);
    } catch {
      // Ignore
    }
  }, [user, settings.features?.stories]);

  const loadNotifications = useCallback(async () => {
    if (!user) return;
    try {
      const res = await apiFetch<{ notifications: NotificationItem[]; unreadCount: number }>(
        '/api/notifications',
      );
      setNotifications(res.notifications);
      setUnreadNotifications(res.unreadCount);
    } catch {
      // Ignore
    }
  }, [user]);

  const loadAds = useCallback(async () => {
    try {
      const res = await apiFetch<{ ads: AdvertisementItem[] }>('/api/ads');
      setAds(res.ads);
      for (const ad of res.ads) {
        if (!impressedAdsRef.current.has(ad.id)) {
          impressedAdsRef.current.add(ad.id);
          void apiFetch(`/api/ads/${ad.id}/event`, {
            method: 'POST',
            body: JSON.stringify({ type: 'impression' }),
          }).catch(() => {});
        }
      }
    } catch {
      // Ignore
    }
  }, []);

  // Bootstrap session on load
  useEffect(() => {
    void (async () => {
      await loadSettings();
      try {
        const res = await apiFetch<{ user: PublicUser }>('/api/auth/me');
        setUser(res.user);
        if (profileFromUrl) {
          setProfileUsername(profileFromUrl);
          setActiveView('profile');
        } else {
          setProfileUsername(res.user.username);
        }
      } catch {
        setUser(null);
      } finally {
        setBooting(false);
      }
    })();
  }, [loadSettings, profileFromUrl]);

  const sendSignal = useCallback((event: string, payload: Record<string, unknown>) => {
    const ws = socketRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ event, payload }));
    }
  }, []);

  // Connect WebSocket when authenticated
  useEffect(() => {
    if (!user) {
      if (socketRef.current) {
        socketRef.current.close();
        socketRef.current = null;
        setSocket(null);
      }
      return;
    }

    let cancelled = false;
    let heartbeat: ReturnType<typeof setInterval> | null = null;

    const connect = () => {
      if (cancelled) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      ws.addEventListener('open', () => {
        const tok = getAuthToken();
        if (tok) ws.send(JSON.stringify({ event: 'auth', token: tok }));
        if (heartbeat) clearInterval(heartbeat);
        heartbeat = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ event: 'presence:heartbeat' }));
          }
        }, 45_000);
      });
      ws.addEventListener('message', (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as {
            event: string;
            payload?: Record<string, unknown>;
          };
          if (msg.event === 'notification:new') {
            playNotificationChime();
            void loadNotifications();
          } else if (msg.event === 'message:new') {
            setUnreadMessages((c) => c + 1);
          } else if (msg.event === 'call:offer' && msg.payload) {
            const fromUserId = String(msg.payload['fromUserId'] || '');
            const convId = String(msg.payload['conversationId'] || '');
            const callId = msg.payload['callId'] ? String(msg.payload['callId']) : undefined;
            const callType = msg.payload['callType'] === 'video' ? 'video' : 'audio';
            if (activeCallRef.current) {
              ws.send(
                JSON.stringify({
                  event: 'call:busy',
                  payload: { callId, toUserId: fromUserId, conversationId: convId },
                }),
              );
              return;
            }
            setActiveCall({
              callId,
              direction: 'incoming',
              conversationId: convId,
              peerUserId: fromUserId,
              peerName: String(msg.payload['fromName'] || 'User'),
              peerAvatar: String(msg.payload['fromAvatar'] || ''),
              callType,
              offer: msg.payload['offer'] as RTCSessionDescriptionInit | undefined,
            });
          } else if (
            [
              'call:ringing',
              'call:unavailable',
              'call:answer',
              'call:ice',
              'call:reject',
              'call:end',
              'call:busy',
            ].includes(msg.event) &&
            msg.payload
          ) {
            setIncomingSignal({ event: msg.event, payload: msg.payload });
          }
        } catch {
          // Ignore malformed frame
        }
      });
      ws.addEventListener('close', () => {
        if (heartbeat) {
          clearInterval(heartbeat);
          heartbeat = null;
        }
        if (!cancelled) {
          reconnectTimerRef.current = setTimeout(connect, 3000);
        }
      });
      socketRef.current = ws;
      setSocket(ws);
    };
    connect();

    return () => {
      cancelled = true;
      if (heartbeat) clearInterval(heartbeat);
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
    };
  }, [user?.id, loadNotifications]);

  // Load workspace data when signed in or filters change
  useEffect(() => {
    if (!user) return;
    void loadPosts();
    void loadStories();
    void loadNotifications();
    void loadAds();
    void apiFetch<{ settings: MessengerSettings }>('/api/messenger/settings')
      .then((res) => setAudioSettings(res.settings))
      .catch(() => {});
  }, [user?.id, feedSort, activeTag, activeView, loadPosts, loadStories, loadNotifications, loadAds]);

  async function handleSearch(q: string) {
    setSearchQuery(q);
    if (!q) {
      setSearchResults(null);
      return;
    }
    try {
      const res = await apiFetch<{ users: PublicUser[]; posts: PostItem[] }>(
        `/api/search?q=${encodeURIComponent(q)}`,
      );
      setSearchResults(res);
    } catch {
      // Ignore
    }
  }

  async function handleLogout() {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore
    }
    setAuthToken(null);
    setUser(null);
    setSearchResults(null);
    setActiveCall(null);
    setActiveView('feed');
  }

  function openProfile(username: string) {
    setProfileUsername(username);
    setSearchResults(null);
    setSearchQuery('');
    setActiveView('profile');
  }

  function openMessengerWith(targetUserId: string) {
    setMessageConvId(null);
    setMessageTargetId(targetUserId);
    setActiveView('messenger');
  }

  function openConversation(convId: string) {
    setMessageTargetId(null);
    setMessageConvId(convId);
    setUnreadMessages(0);
    setActiveView('messenger');
  }

  function startOutgoingCall(peer: {
    conversationId: string;
    peerUserId: string;
    peerName: string;
    peerAvatar: string;
    callType: 'audio' | 'video';
  }) {
    if (settings.features?.voiceCalls === false) return;
    setActiveCall({
      direction: 'outgoing',
      ...peer,
    });
  }

  function handleSelectNotification(n: NotificationItem) {
    if (!user) return;
    if (n.entityType === 'conversation' && n.entityId) {
      openConversation(n.entityId);
    } else if (n.entityType === 'referral') {
      setActiveView('referrals');
    } else if (n.entityType === 'monetization' || n.entityType === 'withdrawal') {
      setActiveView('monetization');
    } else if (n.entityType === 'boost') {
      setActiveView(user.role === 'admin' ? 'admin' : 'feed');
    } else if (n.entityType === 'user' && n.actor?.username) {
      openProfile(n.actor.username);
    } else if (n.entityType === 'post') {
      setActiveView('feed');
      void loadPosts();
    } else if (n.actor?.username) {
      openProfile(n.actor.username);
    } else {
      setActiveView('feed');
    }
  }

  function handleHashtag(tag: string) {
    setActiveTag(tag);
    setSearchResults(null);
    setActiveView('feed');
  }

  function handleNavigate(view: AppView) {
    setSearchResults(null);
    if (view === 'profile' && user) setProfileUsername(user.username);
    if (view === 'messenger') setUnreadMessages(0);
    setActiveView(view);
  }

  function updatePostInState(updated: PostItem) {
    setPosts((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
  }

  if (booting) {
    return (
      <div className="min-h-screen bg-[#F2F4F8] dark:bg-[#0B0F17] flex items-center justify-center">
        <div className="text-center space-y-2">
          <div className="w-10 h-10 rounded-xl bg-[#185ADB] mx-auto animate-pulse" />
          <p className="text-xs text-slate-500 font-medium">{settings.appName}</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <AuthScreen
          appName={settings.appName}
          settings={settings}
          initialReferralCode={initialRefCode}
          darkMode={darkMode}
          onToggleDark={() => setDarkMode((d) => !d)}
          onAuthenticated={(authedUser, otp) => {
            setUser(authedUser);
            if (profileFromUrl) {
              setProfileUsername(profileFromUrl);
              setActiveView('profile');
            } else {
              setProfileUsername(authedUser.username);
            }
            if (otp) setDevOtpPreview(otp);
          }}
          onOpenAdminLogin={() => setAdminLoginOpen(true)}
        />
        {adminLoginOpen && (
          <AdminLoginModal
            onClose={() => setAdminLoginOpen(false)}
            onAdminAuthenticated={(adminUser) => {
              setUser(adminUser);
              setProfileUsername(adminUser.username);
              setActiveView('admin');
            }}
          />
        )}
      </>
    );
  }

  // Maintenance mode gate for non-admin users
  if (settings.maintenanceMode && user.role !== 'admin') {
    return (
      <div className="min-h-screen bg-[#F2F4F8] dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-8 text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center">
            <Wrench className="w-6 h-6" />
          </div>
          <h1 className="font-display font-bold text-xl">{settings.appName} is under maintenance</h1>
          <p className="text-sm text-slate-500">
            We are upgrading the platform right now. Please check back shortly.
          </p>
          {settings.supportEmail && (
            <p className="text-xs text-slate-400">Support: {settings.supportEmail}</p>
          )}
          <div className="flex items-center justify-center gap-2 pt-2">
            <button
              onClick={() => void handleLogout()}
              className="px-4 h-9 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium"
            >
              Sign Out
            </button>
            <button
              onClick={() => setAdminLoginOpen(true)}
              className="px-4 h-9 rounded-xl bg-[#185ADB] text-white text-xs font-medium"
            >
              Admin Portal
            </button>
          </div>
        </div>
        {adminLoginOpen && (
          <AdminLoginModal
            onClose={() => setAdminLoginOpen(false)}
            onAdminAuthenticated={(adminUser) => {
              setUser(adminUser);
              setProfileUsername(adminUser.username);
              setActiveView('admin');
            }}
          />
        )}
      </div>
    );
  }

  const sidebarItems: Array<{ id: AppView; label: string; icon: typeof Home; badge?: number }> = [
    { id: 'feed', label: 'Home Feed', icon: Home },
    { id: 'friends', label: 'Friends', icon: Users },
    { id: 'messenger', label: 'Messenger', icon: MessageCircle, badge: unreadMessages },
    { id: 'notifications', label: 'Notifications', icon: Bell, badge: unreadNotifications },
    ...(settings.features?.referrals !== false
      ? [{ id: 'referrals' as AppView, label: 'Referrals', icon: Gift }]
      : []),
    ...(settings.features?.monetization !== false
      ? [{ id: 'monetization' as AppView, label: 'Monetization', icon: DollarSign }]
      : []),
    { id: 'saved', label: 'Saved Posts', icon: Bookmark },
    { id: 'settings', label: 'Privacy & Verify', icon: Settings },
  ];

  const allowBoost = settings.features?.postBoost !== false;

  return (
    <div className="min-h-screen bg-[#F2F4F8] dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 pb-20 lg:pb-8">
      <TopNav
        appName={settings.appName}
        user={user}
        unreadMessages={unreadMessages}
        darkMode={darkMode}
        onToggleDark={() => setDarkMode((d) => !d)}
        onNavigate={handleNavigate}
        onSearch={handleSearch}
        onTriggerAdminLogin={() => setAdminLoginOpen(true)}
        onLogout={handleLogout}
      />

      {settings.announcementBanner && (
        <div
          className="text-white text-xs text-center py-2 px-4"
          style={{ backgroundColor: settings.primaryColor || '#185ADB' }}
        >
          {settings.announcementBanner}
        </div>
      )}

      {/* Main 3-column responsive grid */}
      <div className="max-w-[1440px] mx-auto px-3 sm:px-5 pt-4 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Navigation Rail (Desktop) */}
        <aside className="hidden lg:block lg:col-span-3 sticky top-[72px] space-y-1">
          <button
            onClick={() => openProfile(user.username)}
            className="w-full flex items-center gap-3 p-2.5 rounded-xl hover:bg-white dark:hover:bg-[#131A26] transition-colors text-left"
          >
            <Avatar src={user.avatarUrl} name={user.name} size="sm" isOnline />
            <div className="min-w-0">
              <p className="text-sm font-semibold truncate flex items-center gap-1">
                {user.name} {user.isVerified && <VerifiedIcon className="w-3.5 h-3.5" />}
              </p>
              <p className="text-xs text-slate-500 truncate">@{user.username}</p>
            </div>
          </button>

          <div className="pt-2 space-y-0.5">
            {sidebarItems.map((item) => {
              const Icon = item.icon;
              const active = activeView === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => handleNavigate(item.id)}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                    active
                      ? 'bg-[#EBF1FC] dark:bg-blue-950/40 text-[#185ADB] dark:text-sky-400'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-white/80 dark:hover:bg-[#131A26]'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="w-5 h-5" />
                    {item.label}
                  </span>
                  {item.badge && item.badge > 0 ? (
                    <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#185ADB] text-white text-[11px] font-bold flex items-center justify-center tabular-nums">
                      {item.badge > 99 ? '99+' : item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}

            {user.role === 'admin' && (
              <button
                onClick={() => handleNavigate('admin')}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                  activeView === 'admin'
                    ? 'bg-[#185ADB] text-white'
                    : 'text-[#185ADB] dark:text-sky-400 hover:bg-white/80 dark:hover:bg-[#131A26]'
                }`}
              >
                <ShieldCheck className="w-5 h-5" />
                Admin Dashboard
              </button>
            )}
          </div>
        </aside>

        {/* Center Main Column */}
        <main
          className={`${
            activeView === 'messenger' || activeView === 'admin'
              ? 'lg:col-span-9'
              : 'lg:col-span-6'
          } space-y-4 min-w-0`}
        >
          {/* Unverified OTP banner */}
          {!user.isVerified && activeView === 'feed' && (
            <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-amber-200 dark:border-amber-900/60 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <span className="font-semibold text-amber-800 dark:text-amber-300">
                  Verify your account
                </span>
                <span className="text-slate-600 dark:text-slate-400 ml-1.5">
                  to qualify referrals and unlock creator monetization eligibility.
                  {devOtpPreview && (
                    <strong className="font-mono ml-1.5 text-slate-900 dark:text-white">
                      Code: {devOtpPreview}
                    </strong>
                  )}
                </span>
              </div>
              <button
                onClick={() => handleNavigate('settings')}
                className="px-3 py-1.5 rounded-lg bg-[#185ADB] text-white font-medium"
              >
                Verify Now
              </button>
            </div>
          )}

          {/* Global Search Results Overlay */}
          {searchResults && (
            <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display font-bold text-base">
                  Search results for &ldquo;{searchQuery}&rdquo;
                </h2>
                <button
                  onClick={() => {
                    setSearchResults(null);
                    setSearchQuery('');
                  }}
                  className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {searchResults.users.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-slate-500">People</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {searchResults.users.map((u) => (
                      <button
                        key={u.id}
                        onClick={() => openProfile(u.username)}
                        className="flex items-center gap-2.5 p-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 text-left"
                      >
                        <Avatar src={u.avatarUrl} name={u.name} size="sm" />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold truncate">{u.name}</p>
                          <p className="text-xs text-slate-500 truncate">@{u.username}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {searchResults.posts.length > 0 && (
                <div className="space-y-3">
                  <p className="text-xs font-medium text-slate-500">Posts</p>
                  {searchResults.posts.map((p) => (
                    <PostCard
                      key={p.id}
                      post={p}
                      currentUser={user}
                      onUpdated={updatePostInState}
                      onDeleted={(id) => setPosts((prev) => prev.filter((x) => x.id !== id))}
                      onHashtagClick={handleHashtag}
                      onAuthorClick={openProfile}
                      onBoostClick={setBoostTargetPost}
                      onShareClick={setShareTargetPost}
                      allowBoost={allowBoost}
                    />
                  ))}
                </div>
              )}
              {searchResults.users.length === 0 && searchResults.posts.length === 0 && (
                <p className="text-xs text-slate-500 text-center py-6">
                  No matching people or posts found.
                </p>
              )}
            </div>
          )}

          {/* View Switcher */}
          {!searchResults && (activeView === 'feed' || activeView === 'saved') && (
            <>
              {activeView === 'feed' && (
                <>
                  {settings.features?.stories !== false && (
                    <StoriesBar
                      currentUser={user}
                      stories={stories}
                      onRefresh={loadStories}
                      onOpenConversation={openConversation}
                    />
                  )}

                  {/* Composer prompt */}
                  <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
                    <div className="flex items-center gap-3">
                      <Avatar src={user.avatarUrl} name={user.name} size="md" />
                      <button
                        onClick={() => setCreatePostOpen(true)}
                        className="flex-1 h-10 px-4 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/70 dark:hover:bg-slate-700 text-left text-sm text-slate-500 transition-colors"
                      >
                        What&apos;s on your mind, {user.name.split(' ')[0]}?
                      </button>
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                      <button
                        onClick={() => setCreatePostOpen(true)}
                        className="flex-1 h-9 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium flex items-center justify-center gap-1.5 text-slate-600 dark:text-slate-300"
                      >
                        <ImageIcon className="w-4 h-4 text-emerald-500" /> Photo / Video
                      </button>
                      <button
                        onClick={() => setCreatePostOpen(true)}
                        className="flex-1 h-9 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium flex items-center justify-center gap-1.5 text-[#185ADB] dark:text-sky-400"
                      >
                        Create Text Post
                      </button>
                    </div>
                  </div>

                  {/* Sort controls */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1 p-1 bg-white dark:bg-[#131A26] border border-slate-200/80 dark:border-slate-800 rounded-xl">
                      {(['recent', 'trending', 'popular'] as const).map((s) => (
                        <button
                          key={s}
                          onClick={() => setFeedSort(s)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition-colors ${
                            feedSort === s
                              ? 'bg-[#185ADB] text-white'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          {s}
                        </button>
                      ))}
                    </div>

                    {activeTag && (
                      <button
                        onClick={() => setActiveTag('')}
                        className="text-xs font-medium text-[#185ADB] dark:text-sky-400 flex items-center gap-1 hover:underline"
                      >
                        #{activeTag} <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </>
              )}

              {activeView === 'saved' && (
                <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
                  <h2 className="font-display font-bold text-xl">Saved Posts</h2>
                </div>
              )}

              {/* Posts stream */}
              <div className="space-y-4">
                {posts.map((post) => (
                  <PostCard
                    key={post.id}
                    post={post}
                    currentUser={user}
                    onUpdated={updatePostInState}
                    onDeleted={(id) => setPosts((prev) => prev.filter((x) => x.id !== id))}
                    onHashtagClick={handleHashtag}
                    onAuthorClick={openProfile}
                    onBoostClick={setBoostTargetPost}
                    onShareClick={setShareTargetPost}
                    allowBoost={allowBoost}
                  />
                ))}

                {posts.length === 0 && (
                  <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-10 text-center space-y-3">
                    <h3 className="font-display font-bold text-lg">
                      {activeView === 'saved' ? 'No saved posts yet' : 'Start the conversation'}
                    </h3>
                    <p className="text-xs text-slate-500 max-w-sm mx-auto">
                      {activeView === 'saved'
                        ? 'Bookmark posts from your feed to read them anytime.'
                        : 'Share your first text update, photo, or video post to populate the live NextGen Social news feed.'}
                    </p>
                    {activeView === 'feed' && (
                      <button
                        onClick={() => setCreatePostOpen(true)}
                        className="h-10 px-5 rounded-xl bg-[#185ADB] text-white text-xs font-medium"
                      >
                        Create First Post
                      </button>
                    )}
                  </div>
                )}
              </div>
            </>
          )}

          {!searchResults && activeView === 'friends' && (
            <FriendsView onOpenProfile={openProfile} onMessageUser={openMessengerWith} />
          )}

          {!searchResults && activeView === 'messenger' && (
            <MessengerView
              currentUser={user}
              socket={socket}
              onUnreadChange={setUnreadMessages}
              initialUserId={messageTargetId}
              initialConversationId={messageConvId}
              onOpenProfile={openProfile}
              onStartCall={startOutgoingCall}
              allowVoiceCalls={settings.features?.voiceCalls !== false}
              allowGroupChats={settings.features?.groupChats !== false}
            />
          )}

          {!searchResults && activeView === 'notifications' && (
            <NotificationsView
              notifications={notifications}
              onRefresh={loadNotifications}
              onSelectNotification={handleSelectNotification}
            />
          )}

          {!searchResults && activeView === 'profile' && (
            <ProfileView
              username={profileUsername || user.username}
              currentUser={user}
              onUserUpdated={setUser}
              onMessageUser={openMessengerWith}
              onHashtagClick={handleHashtag}
              onOpenProfile={openProfile}
              onBoostPost={setBoostTargetPost}
              onSharePost={setShareTargetPost}
              allowBoost={allowBoost}
            />
          )}

          {!searchResults && activeView === 'referrals' && <ReferralsView />}

          {!searchResults && activeView === 'monetization' && <MonetizationView />}

          {!searchResults && activeView === 'settings' && (
            <SettingsView
              user={user}
              guidelines={settings.communityGuidelines}
              devOtpPreview={devOtpPreview}
              onUserUpdated={setUser}
              onAccountDeleted={() => {
                setAuthToken(null);
                setUser(null);
              }}
            />
          )}

          {!searchResults && activeView === 'admin' && user.role === 'admin' && (
            <AdminDashboard onSettingsUpdated={() => void loadSettings()} />
          )}
        </main>

        {/* Right Contextual Rail (Desktop) */}
        {activeView !== 'messenger' && activeView !== 'admin' && (
          <aside className="hidden lg:block lg:col-span-3 sticky top-[72px] space-y-4">
            {/* Trending hashtags */}
            <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
              <div className="flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-[#185ADB]" />
                <h3 className="font-display font-bold text-sm">Trending Hashtags</h3>
              </div>
              {trendingHashtags.length > 0 ? (
                <div className="space-y-1.5">
                  {trendingHashtags.map((item) => (
                    <button
                      key={item.tag}
                      onClick={() => handleHashtag(item.tag)}
                      className="w-full flex items-center justify-between text-xs py-1 hover:text-[#185ADB] dark:hover:text-sky-400"
                    >
                      <span className="font-medium">#{item.tag}</span>
                      <span className="text-slate-500 tabular-nums">{item.count} posts</span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500">
                  Add #hashtags to your posts to surface trending topics.
                </p>
              )}
            </div>

            {/* Active Sponsored Ads from database */}
            {ads.map((ad) => (
              <div
                key={ad.id}
                className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 space-y-2"
              >
                <p className="text-[11px] text-slate-500">Sponsored · {ad.advertiserName}</p>
                <p className="font-display font-bold text-sm">{ad.title}</p>
                {ad.body && <p className="text-xs text-slate-600 dark:text-slate-400">{ad.body}</p>}
                {isSafeHref(ad.ctaUrl) && (
                  <a
                    href={ad.ctaUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      void apiFetch(`/api/ads/${ad.id}/event`, {
                        method: 'POST',
                        body: JSON.stringify({ type: 'click' }),
                      }).catch(() => {});
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#185ADB] dark:text-sky-400 hover:underline pt-1"
                  >
                    {ad.ctaLabel} <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            ))}

            {/* Referral quick invite */}
            {settings.features?.referrals !== false && (
              <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 space-y-2">
                <p className="font-display font-bold text-sm">Invite &amp; Grow</p>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Share your unique code{' '}
                  <strong className="font-mono text-slate-800 dark:text-slate-200">
                    {user.referralCode}
                  </strong>{' '}
                  to track verified referrals.
                </p>
                <button
                  onClick={() => handleNavigate('referrals')}
                  className="text-xs font-medium text-[#185ADB] dark:text-sky-400 hover:underline"
                >
                  Open Referral Dashboard
                </button>
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Mobile Bottom Nav */}
      <BottomNav
        activeView={activeView}
        unreadNotifications={unreadNotifications}
        onNavigate={handleNavigate}
        onCreatePost={() => setCreatePostOpen(true)}
      />

      {/* Create Post Modal */}
      {createPostOpen && (
        <CreatePostModal
          user={user}
          onClose={() => setCreatePostOpen(false)}
          onCreated={(newPost) => {
            setPosts((prev) => [newPost, ...prev]);
            setActiveView('feed');
          }}
        />
      )}

      {/* Paid Post Boost Modal */}
      {boostTargetPost && (
        <BoostPostModal
          post={boostTargetPost}
          onClose={() => setBoostTargetPost(null)}
          onSubmitted={() => {
            setBoostTargetPost((p) => (p ? { ...p, boostStatus: 'pending' } : p));
            void loadPosts();
          }}
        />
      )}

      {/* Advanced Share Post Modal */}
      {shareTargetPost && (
        <SharePostModal
          post={shareTargetPost}
          currentUser={user}
          onClose={() => setShareTargetPost(null)}
          onShared={(newShareCount, timelinePost) => {
            setPosts((prev) => {
              const updated = prev.map((p) =>
                p.id === shareTargetPost.id ? { ...p, shareCount: newShareCount } : p,
              );
              return timelinePost ? [timelinePost, ...updated] : updated;
            });
          }}
        />
      )}

      {/* WebRTC Voice & Video Call Overlay */}
      {activeCall && (
        <CallOverlay
          session={activeCall}
          audioSettings={audioSettings}
          sendSignal={sendSignal}
          incomingSignal={incomingSignal}
          onClose={() => {
            setActiveCall(null);
            setIncomingSignal(null);
          }}
        />
      )}

      {/* Admin Login Modal */}
      {adminLoginOpen && (
        <AdminLoginModal
          onClose={() => setAdminLoginOpen(false)}
          onAdminAuthenticated={(adminUser) => {
            setUser(adminUser);
            setProfileUsername(adminUser.username);
            setActiveView('admin');
          }}
        />
      )}
    </div>
  );
}
