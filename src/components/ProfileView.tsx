import { useState, useEffect, useRef } from 'react';
import {
  MapPin,
  Camera,
  Edit3,
  MessageCircle,
  UserPlus,
  Lock,
  Globe,
  ShieldBan,
  X,
  Copy,
  Check,
  Share2,
  Search,
} from 'lucide-react';
import { apiFetch, uploadMediaFile } from '../lib/api.ts';
import { Avatar, VerifiedIcon } from './Avatar.tsx';
import { PostCard } from './PostCard.tsx';
import { DEFAULT_COVER_IMAGE, type PostItem, type PublicUser } from '../types.ts';

interface ProfileViewProps {
  username: string;
  currentUser: PublicUser;
  onUserUpdated: (user: PublicUser) => void;
  onMessageUser: (userId: string) => void;
  onHashtagClick: (tag: string) => void;
  onOpenProfile: (username: string) => void;
  onBoostPost?: (post: PostItem) => void;
  onSharePost?: (post: PostItem) => void;
  allowBoost?: boolean;
}

export function ProfileView({
  username,
  currentUser,
  onUserUpdated,
  onMessageUser,
  onHashtagClick,
  onOpenProfile,
  onBoostPost,
  onSharePost,
  allowBoost = true,
}: ProfileViewProps) {
  const [profileUser, setProfileUser] = useState<PublicUser | null>(null);
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [tab, setTab] = useState<'posts' | 'photos' | 'videos' | 'about'>('posts');
  const [editOpen, setEditOpen] = useState(false);
  const [name, setName] = useState('');
  const [bio, setBio] = useState('');
  const [location, setLocation] = useState('');
  const [isPrivate, setIsPrivate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // Profile picture upload modal with optional caption -> timeline post
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoCaption, setPhotoCaption] = useState('');
  const [publishPhotoPost, setPublishPhotoPost] = useState(true);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  // Connections modal (Friends / Followers / Following)
  const [connType, setConnType] = useState<'followers' | 'following' | 'friends' | null>(null);
  const [connList, setConnList] = useState<PublicUser[]>([]);
  const [connQuery, setConnQuery] = useState('');
  const [connLoading, setConnLoading] = useState(false);

  const avatarRef = useRef<HTMLInputElement>(null);
  const coverRef = useRef<HTMLInputElement>(null);

  const isMe = profileUser?.id === currentUser.id;
  const profileUrl = profileUser
    ? `${window.location.origin}/@${profileUser.username}`
    : '';

  async function loadProfile() {
    try {
      const res = await apiFetch<{ user: PublicUser; posts: PostItem[] }>(
        `/api/profile/${encodeURIComponent(username)}`,
      );
      setProfileUser(res.user);
      setPosts(res.posts);
      setName(res.user.name);
      setBio(res.user.bio);
      setLocation(res.user.location);
      setIsPrivate(res.user.isPrivate);
    } catch {
      setProfileUser(null);
    }
  }

  useEffect(() => {
    void loadProfile();
  }, [username]);

  async function openConnections(type: 'followers' | 'following' | 'friends') {
    if (!profileUser) return;
    setConnType(type);
    setConnQuery('');
    setConnLoading(true);
    try {
      const res = await apiFetch<{ users: PublicUser[] }>(
        `/api/profile/${encodeURIComponent(profileUser.username)}/connections?type=${type}`,
      );
      setConnList(res.users);
    } catch {
      setConnList([]);
    } finally {
      setConnLoading(false);
    }
  }

  useEffect(() => {
    if (!connType || !profileUser) return;
    const t = setTimeout(() => {
      apiFetch<{ users: PublicUser[] }>(
        `/api/profile/${encodeURIComponent(profileUser.username)}/connections?type=${connType}&q=${encodeURIComponent(connQuery)}`,
      )
        .then((res) => setConnList(res.users))
        .catch(() => {});
    }, 200);
    return () => clearTimeout(t);
  }, [connQuery, connType]);

  async function handleToggleConnectionFollow(targetId: string) {
    try {
      const res = await apiFetch<{ user: PublicUser }>(`/api/users/${targetId}/follow`, {
        method: 'POST',
      });
      setConnList((prev) => prev.map((u) => (u.id === targetId ? res.user : u)));
      void loadProfile();
    } catch {
      // Ignore
    }
  }

  async function handleUploadCover(file: File | undefined) {
    if (!file) return;
    const up = await uploadMediaFile(file);
    const res = await apiFetch<{ user: PublicUser }>('/api/profile', {
      method: 'PUT',
      body: JSON.stringify({ coverUrl: up.url }),
    });
    setProfileUser(res.user);
    onUserUpdated(res.user);
  }

  async function handleSaveProfilePhoto(e: React.FormEvent) {
    e.preventDefault();
    if (!photoFile) return;
    setUploadingPhoto(true);
    try {
      const up = await uploadMediaFile(photoFile);
      const res = await apiFetch<{ user: PublicUser; post: PostItem | null }>('/api/profile/photo', {
        method: 'POST',
        body: JSON.stringify({
          url: up.url,
          caption: photoCaption.trim(),
          createPost: publishPhotoPost,
          mimeType: up.mimeType,
          sizeBytes: up.sizeBytes,
        }),
      });
      setProfileUser(res.user);
      onUserUpdated(res.user);
      if (res.post) setPosts((prev) => [res.post!, ...prev]);
      setPhotoFile(null);
      setPhotoPreview(null);
      setPhotoCaption('');
      setPublishPhotoPost(true);
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch<{ user: PublicUser }>('/api/profile', {
        method: 'PUT',
        body: JSON.stringify({ name, bio, location, isPrivate }),
      });
      setProfileUser(res.user);
      onUserUpdated(res.user);
      setEditOpen(false);
    } finally {
      setSaving(false);
    }
  }

  async function handleCopyProfileLink() {
    if (!profileUrl) return;
    navigator.clipboard?.writeText(profileUrl).catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
  }

  async function handleShareProfileLink() {
    if (!profileUrl || !profileUser) return;
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${profileUser.name} (@${profileUser.username})`,
          url: profileUrl,
        });
        return;
      } catch {
        // Cancelled
      }
    }
    void handleCopyProfileLink();
  }

  async function handleFollow() {
    if (!profileUser) return;
    const res = await apiFetch<{ user: PublicUser }>(`/api/users/${profileUser.id}/follow`, {
      method: 'POST',
    });
    setProfileUser(res.user);
  }

  async function handleFriendRequest() {
    if (!profileUser) return;
    await apiFetch(`/api/users/${profileUser.id}/friend-request`, { method: 'POST' });
    await loadProfile();
  }

  async function handleBlock() {
    if (!profileUser) return;
    await apiFetch(`/api/users/${profileUser.id}/block`, { method: 'POST' });
    await loadProfile();
  }

  if (!profileUser) {
    return (
      <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-10 text-center text-sm text-slate-500">
        Loading profile...
      </div>
    );
  }

  const photos = posts.flatMap((p) => p.media.filter((m) => m.mediaType === 'image'));
  const videos = posts.flatMap((p) => p.media.filter((m) => m.mediaType === 'video'));

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        {/* Cover */}
        <div className="relative h-44 sm:h-56 bg-slate-200 dark:bg-slate-900">
          <img
            src={profileUser.coverUrl || DEFAULT_COVER_IMAGE}
            alt="Cover"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          {isMe && (
            <>
              <input
                ref={coverRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => void handleUploadCover(e.target.files?.[0])}
              />
              <button
                onClick={() => coverRef.current?.click()}
                className="absolute bottom-3 right-3 px-3 py-1.5 rounded-xl bg-black/60 hover:bg-black/75 text-white text-xs font-medium flex items-center gap-1.5"
              >
                <Camera className="w-3.5 h-3.5" /> Edit Cover
              </button>
            </>
          )}
        </div>

        {/* Profile info */}
        <div className="px-5 pb-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 -mt-12 mb-4">
            <div className="relative inline-block">
              <Avatar
                src={profileUser.avatarUrl}
                name={profileUser.name}
                size="xl"
                isOnline={profileUser.isOnline}
                className="ring-4 ring-white dark:ring-[#131A26] rounded-full"
              />
              {isMe && (
                <>
                  <input
                    ref={avatarRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      setPhotoFile(f);
                      setPhotoPreview(URL.createObjectURL(f));
                      setPhotoCaption('');
                      setPublishPhotoPost(true);
                    }}
                  />
                  <button
                    onClick={() => avatarRef.current?.click()}
                    aria-label="Update profile photo"
                    className="absolute bottom-0 right-0 w-8 h-8 rounded-full bg-[#185ADB] text-white flex items-center justify-center ring-2 ring-white dark:ring-[#131A26]"
                  >
                    <Camera className="w-4 h-4" />
                  </button>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => void handleCopyProfileLink()}
                className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium flex items-center gap-1.5"
                title="Copy profile link"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedLink ? 'Copied' : 'Copy Link'}
              </button>
              <button
                onClick={() => void handleShareProfileLink()}
                aria-label="Share profile"
                className="h-9 w-9 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-center"
              >
                <Share2 className="w-3.5 h-3.5" />
              </button>
              {isMe ? (
                <button
                  onClick={() => setEditOpen(true)}
                  className="h-9 px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-medium flex items-center gap-1.5"
                >
                  <Edit3 className="w-3.5 h-3.5" /> Edit Profile
                </button>
              ) : (
                <>
                  <button
                    onClick={handleFollow}
                    className={`h-9 px-4 rounded-xl text-xs font-medium ${
                      profileUser.isFollowing
                        ? 'bg-slate-100 dark:bg-slate-800'
                        : 'bg-[#185ADB] text-white'
                    }`}
                  >
                    {profileUser.isFollowing ? 'Following' : 'Follow'}
                  </button>
                  {profileUser.friendStatus !== 'friends' && (
                    <button
                      onClick={handleFriendRequest}
                      className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium flex items-center gap-1"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      {profileUser.friendStatus === 'sent' ? 'Pending' : 'Add Friend'}
                    </button>
                  )}
                  <button
                    onClick={() => onMessageUser(profileUser.id)}
                    className="h-9 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-medium flex items-center gap-1"
                  >
                    <MessageCircle className="w-3.5 h-3.5" /> Message
                  </button>
                  <button
                    onClick={handleBlock}
                    aria-label="Block user"
                    className="h-9 w-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-red-500 flex items-center justify-center"
                  >
                    <ShieldBan className="w-4 h-4" />
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <h1 className="font-display font-bold text-2xl flex items-center gap-1.5">
              {profileUser.name}
              {profileUser.isVerified && <VerifiedIcon className="w-5 h-5" />}
            </h1>
            <p className="text-xs text-slate-500 flex flex-wrap items-center gap-2">
              <span className="font-mono">/@{profileUser.username}</span>
              <span>·</span>
              <span className="inline-flex items-center gap-1">
                {profileUser.isPrivate ? <Lock className="w-3 h-3" /> : <Globe className="w-3 h-3" />}
                {profileUser.isPrivate ? 'Private' : 'Public'}
              </span>
              {profileUser.location && (
                <>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3 h-3" /> {profileUser.location}
                  </span>
                </>
              )}
              {profileUser.activityLabel && (
                <>
                  <span>·</span>
                  <span className={profileUser.isOnline ? 'text-emerald-600 dark:text-emerald-400 font-medium' : ''}>
                    {profileUser.activityLabel}
                  </span>
                </>
              )}
            </p>
            {profileUser.bio && (
              <p className="text-sm text-slate-700 dark:text-slate-300 pt-1 max-w-2xl">
                {profileUser.bio}
              </p>
            )}
          </div>

          {/* Clickable Numeric Stats (Followers, Following, Friends) */}
          <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-4 gap-3 text-center sm:text-left tabular-nums">
            <button
              type="button"
              onClick={() => void openConnections('followers')}
              className="rounded-xl p-1.5 -m-1.5 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors"
            >
              <p className="font-display font-bold text-lg">{profileUser.followersCount}</p>
              <p className="text-xs text-[#185ADB] dark:text-sky-400 font-medium">Followers</p>
            </button>
            <button
              type="button"
              onClick={() => void openConnections('following')}
              className="rounded-xl p-1.5 -m-1.5 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors"
            >
              <p className="font-display font-bold text-lg">{profileUser.followingCount}</p>
              <p className="text-xs text-[#185ADB] dark:text-sky-400 font-medium">Following</p>
            </button>
            <button
              type="button"
              onClick={() => void openConnections('friends')}
              className="rounded-xl p-1.5 -m-1.5 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors"
            >
              <p className="font-display font-bold text-lg">{profileUser.friendsCount}</p>
              <p className="text-xs text-[#185ADB] dark:text-sky-400 font-medium">Friends</p>
            </button>
            <div className="p-1.5 -m-1.5">
              <p className="font-display font-bold text-lg">{profileUser.postsCount}</p>
              <p className="text-xs text-slate-500">Posts</p>
            </div>
          </div>

          {/* Tabs */}
          <div className="mt-4 flex items-center gap-1 border-t border-slate-100 dark:border-slate-800 pt-2">
            {(['posts', 'photos', 'videos', 'about'] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`px-4 py-2 rounded-xl text-xs font-medium capitalize transition-colors ${
                  tab === t
                    ? 'bg-[#EBF1FC] dark:bg-blue-950/40 text-[#185ADB] dark:text-sky-400'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
      </div>

      {tab === 'posts' && (
        <div className="space-y-4">
          {posts.map((p) => (
            <PostCard
              key={p.id}
              post={p}
              currentUser={currentUser}
              onUpdated={(updated) => setPosts((prev) => prev.map((x) => (x.id === updated.id ? updated : x)))}
              onDeleted={(id) => setPosts((prev) => prev.filter((x) => x.id !== id))}
              onHashtagClick={onHashtagClick}
              onAuthorClick={onOpenProfile}
              onBoostClick={onBoostPost}
              onShareClick={onSharePost}
              allowBoost={allowBoost}
            />
          ))}
          {posts.length === 0 && (
            <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-10 text-center text-sm text-slate-500">
              No posts yet.
            </div>
          )}
        </div>
      )}

      {tab === 'photos' && (
        <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-4 grid grid-cols-2 sm:grid-cols-3 gap-2">
          {photos.map((m) => (
            <img key={m.id} src={m.url} alt="Uploaded photo" className="w-full aspect-square object-cover rounded-xl" />
          ))}
          {photos.length === 0 && (
            <p className="col-span-full text-center text-sm text-slate-500 py-8">No photos uploaded yet.</p>
          )}
        </div>
      )}

      {tab === 'videos' && (
        <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
          {videos.map((m) => (
            <video key={m.id} src={m.url} controls className="w-full rounded-xl bg-black max-h-72" />
          ))}
          {videos.length === 0 && (
            <p className="col-span-full text-center text-sm text-slate-500 py-8">No videos uploaded yet.</p>
          )}
        </div>
      )}

      {tab === 'about' && (
        <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3 text-sm">
          <h3 className="font-display font-bold text-base">About</h3>
          <p className="text-slate-600 dark:text-slate-400">
            {profileUser.bio || 'No bio added yet.'}
          </p>
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs text-slate-500">
            <p>Profile Link: <span className="font-mono text-slate-700 dark:text-slate-300">{profileUrl}</span></p>
            <p>Username: @{profileUser.username}</p>
            {profileUser.location && <p>Location: {profileUser.location}</p>}
            <p>Joined: {new Date(profileUser.createdAt).toLocaleDateString()}</p>
            <p>Account status: {profileUser.isVerified ? 'Verified' : 'Unverified'}</p>
          </div>
        </div>
      )}

      {/* Profile Picture Caption Modal (publishes timeline post with caption BELOW image) */}
      {photoPreview && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveProfilePhoto}
            className="w-full max-w-md bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Update Profile Picture</h3>
              <button
                type="button"
                onClick={() => { setPhotoFile(null); setPhotoPreview(null); }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-col items-center gap-3">
              <img
                src={photoPreview}
                alt="Preview"
                className="w-32 h-32 rounded-full object-cover ring-4 ring-slate-100 dark:ring-slate-800"
              />
              <p className="text-[11px] text-slate-500 text-center">
                Your caption appears below the image in the timeline post, never inside the avatar circle.
              </p>
            </div>
            <textarea
              value={photoCaption}
              onChange={(e) => setPhotoCaption(e.target.value)}
              placeholder="Write a caption for your new profile photo (optional)..."
              rows={2}
              maxLength={1000}
              className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
            />
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={publishPhotoPost}
                onChange={(e) => setPublishPhotoPost(e.target.checked)}
              />
              <span>Share this update as a post on my timeline</span>
            </label>
            <button
              type="submit"
              disabled={uploadingPhoto}
              className="w-full h-10 rounded-xl bg-[#185ADB] text-white text-sm font-medium disabled:opacity-50"
            >
              {uploadingPhoto ? 'Uploading...' : 'Save Profile Picture'}
            </button>
          </form>
        </div>
      )}

      {/* Searchable Connections Modal (Followers / Following / Friends) */}
      {connType && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden max-h-[80vh] flex flex-col">
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <h3 className="font-display font-bold text-base capitalize">{connType}</h3>
              <button onClick={() => setConnType(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 border-b border-slate-100 dark:border-slate-800">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={connQuery}
                  onChange={(e) => setConnQuery(e.target.value)}
                  placeholder={`Search ${connType}...`}
                  className="w-full h-9 pl-8 pr-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                />
              </div>
            </div>
            <div className="overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 flex-1">
              {connLoading ? (
                <p className="p-6 text-center text-xs text-slate-500">Loading...</p>
              ) : connList.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-500">No users found.</p>
              ) : (
                connList.map((u) => (
                  <div key={u.id} className="px-4 py-2.5 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setConnType(null);
                        onOpenProfile(u.username);
                      }}
                      className="flex items-center gap-2.5 min-w-0 text-left"
                    >
                      <Avatar src={u.avatarUrl} name={u.name} size="sm" isOnline={u.isOnline} />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold truncate">{u.name}</p>
                        <p className="text-xs text-slate-500 truncate">@{u.username}</p>
                      </div>
                    </button>
                    {u.id !== currentUser.id && (
                      <button
                        type="button"
                        onClick={() => void handleToggleConnectionFollow(u.id)}
                        className={`px-3 h-8 rounded-lg text-xs font-medium shrink-0 ${
                          u.isFollowing
                            ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                            : 'bg-[#185ADB] text-white'
                        }`}
                      >
                        {u.isFollowing ? 'Following' : 'Follow'}
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Edit Profile Modal */}
      {editOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-md bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Edit Profile</h3>
              <button type="button" onClick={() => setEditOpen(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Full name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Bio</label>
              <textarea
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                rows={3}
                maxLength={320}
                className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Location (optional)</label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Dhaka, Bangladesh"
                className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
              />
            </div>
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={isPrivate}
                onChange={(e) => setIsPrivate(e.target.checked)}
              />
              <span>Private account (restrict posts to approved friends)</span>
            </label>
            <button
              type="submit"
              disabled={saving}
              className="w-full h-10 rounded-xl bg-[#185ADB] text-white text-sm font-medium"
            >
              {saving ? 'Saving...' : 'Save Profile'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
