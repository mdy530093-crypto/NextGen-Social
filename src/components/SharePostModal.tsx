import { useEffect, useState } from 'react';
import {
  X,
  Search,
  Send,
  Copy,
  Check,
  Share2,
  Repeat2,
  Users,
  ExternalLink,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { Avatar } from './Avatar.tsx';
import type { ConversationSummary, PostItem, PublicUser } from '../types.ts';

interface SharePostModalProps {
  post: PostItem;
  currentUser: PublicUser;
  onClose: () => void;
  onShared?: (newShareCount: number, timelinePost?: PostItem) => void;
}

export function SharePostModal({ post, currentUser, onClose, onShared }: SharePostModalProps) {
  const [note, setNote] = useState('');
  const [search, setSearch] = useState('');
  const [people, setPeople] = useState<PublicUser[]>([]);
  const [groups, setGroups] = useState<ConversationSummary[]>([]);
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState('');

  const postUrl = `${window.location.origin}/?post=${encodeURIComponent(post.id)}`;

  useEffect(() => {
    let active = true;
    Promise.all([
      apiFetch<{ friends: PublicUser[]; followers: PublicUser[]; following: PublicUser[]; suggestions: PublicUser[] }>('/api/network'),
      apiFetch<{ conversations: ConversationSummary[] }>('/api/conversations'),
    ])
      .then(([net, convs]) => {
        if (!active) return;
        const map = new Map<string, PublicUser>();
        for (const u of [...net.friends, ...net.following, ...net.followers, ...net.suggestions]) {
          if (u.id !== currentUser.id) map.set(u.id, u);
        }
        setPeople(Array.from(map.values()));
        setGroups(convs.conversations.filter((c) => c.isGroup));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [currentUser.id]);

  const filteredPeople = people.filter(
    (u) =>
      !search.trim() ||
      u.name.toLowerCase().includes(search.toLowerCase()) ||
      u.username.toLowerCase().includes(search.toLowerCase()),
  );

  function toggleUser(id: string) {
    setSelectedUserIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  async function handleCopyLink() {
    navigator.clipboard?.writeText(postUrl).catch(() => {});
    setCopied(true);
    setFeedback('Post link copied to clipboard.');
    setTimeout(() => setCopied(false), 1800);
    try {
      await apiFetch(`/api/posts/${post.id}/share-direct`, {
        method: 'POST',
        body: JSON.stringify({ channel: 'copy_link' }),
      });
    } catch {
      // Non-fatal
    }
  }

  async function handleShareTimeline() {
    setBusy(true);
    setFeedback('');
    try {
      const res = await apiFetch<{ post: PostItem }>('/api/posts', {
        method: 'POST',
        body: JSON.stringify({
          content: note.trim(),
          visibility: 'public',
          shareOfPostId: post.id,
        }),
      });
      setFeedback('Shared to your timeline!');
      onShared?.(post.shareCount + 1, res.post);
      setTimeout(onClose, 700);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to share.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSendMessenger() {
    if (selectedUserIds.length === 0) return;
    setBusy(true);
    setFeedback('');
    try {
      const res = await apiFetch<{ shareCount: number; deliveries: number }>(
        `/api/posts/${post.id}/share-direct`,
        {
          method: 'POST',
          body: JSON.stringify({
            channel: 'messenger',
            recipientUserIds: selectedUserIds,
            note: note.trim(),
          }),
        },
      );
      onShared?.(res.shareCount);
      setFeedback(`Sent to ${res.deliveries} chat${res.deliveries === 1 ? '' : 's'}!`);
      setSelectedUserIds([]);
      setTimeout(onClose, 700);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to send.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSendGroup(groupId: string, title: string) {
    setBusy(true);
    setFeedback('');
    try {
      const res = await apiFetch<{ shareCount: number }>(`/api/posts/${post.id}/share-direct`, {
        method: 'POST',
        body: JSON.stringify({
          channel: 'group',
          groupConversationId: groupId,
          note: note.trim(),
        }),
      });
      onShared?.(res.shareCount);
      setFeedback(`Shared to group "${title}"!`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to share to group.');
    } finally {
      setBusy(false);
    }
  }

  async function handleNativeShare() {
    try {
      await apiFetch(`/api/posts/${post.id}/share-direct`, {
        method: 'POST',
        body: JSON.stringify({ channel: 'external' }),
      });
      onShared?.(post.shareCount + 1);
    } catch {
      // Non-fatal
    }
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${post.author.name} on NEXTGEN SOCIAL`,
          text: post.content.slice(0, 140),
          url: postUrl,
        });
      } catch {
        // User cancelled share sheet
      }
    } else {
      void handleCopyLink();
    }
  }

  const shareTextEncoded = encodeURIComponent(`${post.content.slice(0, 120)} ${postUrl}`);
  const urlEncoded = encodeURIComponent(postUrl);

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2">
            <Share2 className="w-4 h-4 text-[#185ADB]" />
            <h3 className="font-display font-bold text-base">Share Post</h3>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-4">
          {feedback && (
            <div className="px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-700 dark:text-emerald-300 font-medium">
              {feedback}
            </div>
          )}

          {/* Optional note + Share to Timeline */}
          <div className="space-y-2.5">
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Write something about this post (optional)..."
              rows={2}
              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm resize-none"
            />
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={handleShareTimeline}
                className="h-9 rounded-xl bg-[#185ADB] text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <Repeat2 className="w-3.5 h-3.5" /> Share to Timeline
              </button>
              <button
                type="button"
                onClick={handleCopyLink}
                className="h-9 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied Link' : 'Copy Post Link'}
              </button>
            </div>
          </div>

          {/* Send in Messenger (multi-select) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Send in Messenger
              </span>
              {selectedUserIds.length > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSendMessenger}
                  className="px-3 h-7 rounded-lg bg-[#185ADB] text-white text-[11px] font-semibold flex items-center gap-1"
                >
                  <Send className="w-3 h-3" /> Send ({selectedUserIds.length})
                </button>
              )}
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search friends, followers, users..."
                className="w-full h-9 pl-8 pr-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
              />
            </div>
            <div className="max-h-40 overflow-y-auto space-y-1">
              {filteredPeople.length === 0 ? (
                <p className="text-xs text-slate-500 py-3 text-center">No matching users found.</p>
              ) : (
                filteredPeople.map((person) => {
                  const selected = selectedUserIds.includes(person.id);
                  return (
                    <button
                      key={person.id}
                      type="button"
                      onClick={() => toggleUser(person.id)}
                      className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-left transition-colors ${
                        selected
                          ? 'bg-[#185ADB]/10 dark:bg-[#185ADB]/20'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-900'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Avatar src={person.avatarUrl} name={person.name} size="sm" isOnline={person.isOnline} />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold truncate">{person.name}</p>
                          <p className="text-[11px] text-slate-500 truncate">@{person.username}</p>
                        </div>
                      </div>
                      <span
                        className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                          selected ? 'bg-[#185ADB] border-[#185ADB] text-white' : 'border-slate-300 dark:border-slate-600'
                        }`}
                      >
                        {selected && <Check className="w-3 h-3" />}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Share to Group Chats */}
          {groups.length > 0 && (
            <div className="space-y-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5" /> Share to Group
              </span>
              <div className="flex flex-wrap gap-2">
                {groups.map((grp) => (
                  <button
                    key={grp.id}
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSendGroup(grp.id, grp.title)}
                    className="px-3 h-8 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium flex items-center gap-1.5"
                  >
                    <Send className="w-3 h-3 text-[#185ADB]" /> {grp.title}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Share outside app */}
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Share Outside App
            </span>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleNativeShare()}
                className="px-3 h-8 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium flex items-center gap-1.5"
              >
                <ExternalLink className="w-3 h-3" /> Device Share
              </button>
              <a
                href={`https://wa.me/?text=${shareTextEncoded}`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 h-8 rounded-lg bg-emerald-600 text-white text-xs font-medium flex items-center"
              >
                WhatsApp
              </a>
              <a
                href={`https://www.facebook.com/sharer/sharer.php?u=${urlEncoded}`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 h-8 rounded-lg bg-[#1877F2] text-white text-xs font-medium flex items-center"
              >
                Facebook
              </a>
              <a
                href={`https://t.me/share/url?url=${urlEncoded}&text=${encodeURIComponent(post.content.slice(0, 120))}`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 h-8 rounded-lg bg-sky-500 text-white text-xs font-medium flex items-center"
              >
                Telegram
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
