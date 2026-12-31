import { useState, useEffect } from 'react';
import { UserPlus, UserCheck, MessageCircle, ShieldBan, Check, X } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { Avatar, VerifiedIcon } from './Avatar.tsx';
import type { PublicUser } from '../types.ts';

interface FriendsViewProps {
  onOpenProfile: (username: string) => void;
  onMessageUser: (userId: string) => void;
}

interface NetworkData {
  incomingRequests: Array<{ id: string; user: PublicUser; createdAt: string }>;
  friends: PublicUser[];
  followers: PublicUser[];
  following: PublicUser[];
  blocked: PublicUser[];
  suggestions: PublicUser[];
}

export function FriendsView({ onOpenProfile, onMessageUser }: FriendsViewProps) {
  const [data, setData] = useState<NetworkData | null>(null);
  const [tab, setTab] = useState<'requests' | 'friends' | 'discover' | 'followers' | 'blocked'>('discover');

  async function loadNetwork() {
    try {
      const res = await apiFetch<NetworkData>('/api/network');
      setData(res);
    } catch {
      // Ignore
    }
  }

  useEffect(() => {
    void loadNetwork();
  }, []);

  async function toggleFollow(userId: string) {
    await apiFetch(`/api/users/${userId}/follow`, { method: 'POST' });
    await loadNetwork();
  }

  async function sendFriendRequest(userId: string) {
    await apiFetch(`/api/users/${userId}/friend-request`, { method: 'POST' });
    await loadNetwork();
  }

  async function respondRequest(requestId: string, action: 'accept' | 'reject') {
    await apiFetch(`/api/friend-requests/${requestId}/respond`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    });
    await loadNetwork();
  }

  async function removeFriend(userId: string) {
    await apiFetch(`/api/friends/${userId}`, { method: 'DELETE' });
    await loadNetwork();
  }

  async function toggleBlock(userId: string) {
    await apiFetch(`/api/users/${userId}/block`, { method: 'POST' });
    await loadNetwork();
  }

  if (!data) {
    return (
      <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-500">
        Loading connections...
      </div>
    );
  }

  const tabs: Array<{ id: typeof tab; label: string; count: number }> = [
    { id: 'discover', label: 'Discover', count: data.suggestions.length },
    { id: 'requests', label: 'Requests', count: data.incomingRequests.length },
    { id: 'friends', label: 'Friends', count: data.friends.length },
    { id: 'followers', label: 'Followers', count: data.followers.length },
    { id: 'blocked', label: 'Blocked', count: data.blocked.length },
  ];

  const listForTab =
    tab === 'friends'
      ? data.friends
      : tab === 'followers'
      ? data.followers
      : tab === 'blocked'
      ? data.blocked
      : data.suggestions;

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
        <h2 className="font-display font-bold text-xl mb-3">Friends &amp; Network</h2>
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 transition-colors tabular-nums ${
                tab === t.id
                  ? 'bg-[#185ADB] text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {t.label} ({t.count})
            </button>
          ))}
        </div>
      </div>

      {tab === 'requests' ? (
        <div className="space-y-3">
          {data.incomingRequests.map((req) => (
            <div
              key={req.id}
              className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex items-center justify-between gap-4"
            >
              <button onClick={() => onOpenProfile(req.user.username)} className="flex items-center gap-3 text-left min-w-0">
                <Avatar src={req.user.avatarUrl} name={req.user.name} size="md" />
                <div className="min-w-0">
                  <p className="font-semibold text-sm truncate flex items-center gap-1">
                    {req.user.name} {req.user.isVerified && <VerifiedIcon className="w-3.5 h-3.5" />}
                  </p>
                  <p className="text-xs text-slate-500">
                    @{req.user.username} · {req.user.mutualFriendsCount ?? 0} mutual friends
                  </p>
                </div>
              </button>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => respondRequest(req.id, 'accept')}
                  className="h-9 px-3 rounded-xl bg-[#185ADB] text-white text-xs font-medium flex items-center gap-1"
                >
                  <Check className="w-3.5 h-3.5" /> Accept
                </button>
                <button
                  onClick={() => respondRequest(req.id, 'reject')}
                  className="h-9 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-medium flex items-center gap-1"
                >
                  <X className="w-3.5 h-3.5" /> Decline
                </button>
              </div>
            </div>
          ))}
          {data.incomingRequests.length === 0 && (
            <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-10 text-center text-sm text-slate-500">
              No pending friend requests right now.
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {listForTab.map((u) => (
            <div
              key={u.id}
              className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col gap-3"
            >
              <button
                onClick={() => onOpenProfile(u.username)}
                className="flex items-center gap-3 text-left min-w-0"
              >
                <Avatar src={u.avatarUrl} name={u.name} size="lg" isOnline={u.isOnline} />
                <div className="min-w-0">
                  <p className="font-semibold text-sm truncate flex items-center gap-1">
                    {u.name} {u.isVerified && <VerifiedIcon className="w-3.5 h-3.5" />}
                  </p>
                  <p className="text-xs text-slate-500 truncate">@{u.username}</p>
                  <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                    {u.followersCount} followers · {u.mutualFriendsCount ?? 0} mutual
                  </p>
                </div>
              </button>

              {tab === 'blocked' ? (
                <button
                  onClick={() => toggleBlock(u.id)}
                  className="h-9 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium"
                >
                  Unblock User
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => toggleFollow(u.id)}
                    className={`flex-1 h-9 rounded-xl text-xs font-medium transition-colors ${
                      u.isFollowing
                        ? 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200'
                        : 'bg-[#185ADB] text-white'
                    }`}
                  >
                    {u.isFollowing ? 'Following' : 'Follow'}
                  </button>

                  {u.friendStatus === 'friends' ? (
                    <button
                      onClick={() => removeFriend(u.id)}
                      className="h-9 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-medium flex items-center gap-1"
                    >
                      <UserCheck className="w-3.5 h-3.5" /> Friends
                    </button>
                  ) : u.friendStatus === 'sent' ? (
                    <span className="h-9 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs text-slate-500 flex items-center">
                      Requested
                    </span>
                  ) : (
                    <button
                      onClick={() => sendFriendRequest(u.id)}
                      title="Add friend"
                      className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium flex items-center gap-1"
                    >
                      <UserPlus className="w-3.5 h-3.5" /> Add
                    </button>
                  )}

                  <button
                    onClick={() => onMessageUser(u.id)}
                    title="Message"
                    className="h-9 w-9 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0"
                  >
                    <MessageCircle className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => toggleBlock(u.id)}
                    title="Block user"
                    className="h-9 w-9 rounded-xl hover:bg-red-50 dark:hover:bg-red-950/40 text-slate-400 hover:text-red-500 flex items-center justify-center shrink-0"
                  >
                    <ShieldBan className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          ))}

          {listForTab.length === 0 && (
            <div className="sm:col-span-2 bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-10 text-center text-sm text-slate-500">
              No members in this list yet. Share your referral link to invite your community.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
