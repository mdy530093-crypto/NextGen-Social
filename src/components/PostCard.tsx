import { useEffect, useRef, useState } from 'react';
import {
  ThumbsUp,
  MessageSquare,
  Share2,
  Bookmark,
  MoreHorizontal,
  Globe,
  Users,
  Lock,
  Trash2,
  Edit3,
  Flag,
  Send,
  TrendingUp,
  Eye,
  Music,
  Play,
  Square,
} from 'lucide-react';
import { apiFetch, formatTimeAgo, getBgClass } from '../lib/api.ts';
import {
  getActiveMusicKey,
  playMusicWithKey,
  stopStoryMusic,
  subscribeActiveMusic,
} from '../lib/audio.ts';
import { Avatar, VerifiedIcon } from './Avatar.tsx';
import type { CommentItem, PostItem, PublicUser, ReactionType } from '../types.ts';

interface PostCardProps {
  post: PostItem;
  currentUser: PublicUser;
  onUpdated: (post: PostItem) => void;
  onDeleted: (postId: string) => void;
  onHashtagClick: (tag: string) => void;
  onAuthorClick: (username: string) => void;
  onBoostClick?: (post: PostItem) => void;
  onShareClick?: (post: PostItem) => void;
  allowBoost?: boolean;
}

const REACTIONS: Array<{ type: ReactionType; emoji: string; label: string; color: string }> = [
  { type: 'like', emoji: '👍', label: 'Like', color: 'text-[#185ADB] dark:text-sky-400' },
  { type: 'love', emoji: '❤️', label: 'Love', color: 'text-rose-600 dark:text-rose-400' },
  { type: 'haha', emoji: '😂', label: 'Haha', color: 'text-amber-600 dark:text-amber-400' },
  { type: 'wow', emoji: '😮', label: 'Wow', color: 'text-amber-600 dark:text-amber-400' },
  { type: 'sad', emoji: '😢', label: 'Sad', color: 'text-sky-600 dark:text-sky-400' },
  { type: 'angry', emoji: '😡', label: 'Angry', color: 'text-orange-600 dark:text-orange-400' },
];

export function PostCard({
  post,
  currentUser,
  onUpdated,
  onDeleted,
  onHashtagClick,
  onAuthorClick,
  onBoostClick,
  onShareClick,
  allowBoost = true,
}: PostCardProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [showPicker, setShowPicker] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState(post.content);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [commentText, setCommentText] = useState('');
  const [replyTo, setReplyTo] = useState<CommentItem | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('Spam or misleading');
  const [notice, setNotice] = useState('');
  const [viewCounts, setViewCounts] = useState({
    total: post.viewCount,
    unique: post.uniqueViewCount,
  });
  const [activeMusicKey, setActiveMusicKey] = useState<string | null>(getActiveMusicKey());
  const viewLoggedRef = useRef(false);

  const isOwner = post.authorId === currentUser.id;
  const myReactionObj = REACTIONS.find((r) => r.type === post.myReaction);
  const bgClass = getBgClass(post.backgroundStyle);
  const isProfilePhotoPost = post.postType === 'profile_photo';
  const postMusicKey = `post:${post.id}`;
  const isPostMusicPlaying = activeMusicKey === postMusicKey;

  useEffect(() => {
    if (!post.musicTrack) return;
    return subscribeActiveMusic((key) => setActiveMusicKey(key));
  }, [post.musicTrack?.id]);

  // Record unique view once per mount
  useEffect(() => {
    if (viewLoggedRef.current) return;
    viewLoggedRef.current = true;
    apiFetch<{ viewCount: number; uniqueViewCount: number }>(`/api/posts/${post.id}/view`, {
      method: 'POST',
    })
      .then((res) => {
        if (typeof res.uniqueViewCount === 'number') {
          setViewCounts({ total: res.viewCount, unique: res.uniqueViewCount });
        }
      })
      .catch(() => {});
  }, [post.id]);

  async function handleReact(type: ReactionType) {
    setShowPicker(false);
    try {
      const res = await apiFetch<{ post: PostItem }>(`/api/posts/${post.id}/react`, {
        method: 'POST',
        body: JSON.stringify({ type }),
      });
      onUpdated(res.post);
    } catch {
      // Ignore
    }
  }

  async function handleSaveToggle() {
    try {
      const res = await apiFetch<{ isSaved: boolean }>(`/api/posts/${post.id}/save`, {
        method: 'POST',
      });
      onUpdated({ ...post, isSaved: res.isSaved });
    } catch {
      // Ignore
    }
  }

  async function handleShareClick() {
    if (onShareClick) {
      onShareClick(post);
      return;
    }
    try {
      await apiFetch<{ post: PostItem }>('/api/posts', {
        method: 'POST',
        body: JSON.stringify({
          content: '',
          visibility: 'public',
          shareOfPostId: post.shareOfPostId || post.id,
        }),
      });
      onUpdated({ ...post, shareCount: post.shareCount + 1 });
      setNotice('Shared to your feed.');
      setTimeout(() => setNotice(''), 2500);
    } catch {
      // Ignore
    }
  }

  async function handleEditSave(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await apiFetch<{ post: PostItem }>(`/api/posts/${post.id}`, {
        method: 'PUT',
        body: JSON.stringify({ content: editText.trim() }),
      });
      onUpdated(res.post);
      setEditing(false);
    } catch {
      // Ignore
    }
  }

  async function handleDelete() {
    setMenuOpen(false);
    try {
      await apiFetch(`/api/posts/${post.id}`, { method: 'DELETE' });
      onDeleted(post.id);
    } catch {
      // Ignore
    }
  }

  async function toggleComments() {
    const next = !commentsOpen;
    setCommentsOpen(next);
    if (next) {
      try {
        const res = await apiFetch<{ comments: CommentItem[] }>(`/api/posts/${post.id}/comments`);
        setComments(res.comments);
      } catch {
        // Ignore
      }
    }
  }

  async function handleAddComment(e: React.FormEvent) {
    e.preventDefault();
    if (!commentText.trim()) return;
    try {
      const res = await apiFetch<{ comments: CommentItem[] }>(`/api/posts/${post.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({
          content: commentText.trim(),
          parentCommentId: replyTo?.id ?? null,
        }),
      });
      setComments(res.comments);
      setCommentText('');
      setReplyTo(null);
      onUpdated({ ...post, commentCount: post.commentCount + 1 });
    } catch {
      // Ignore
    }
  }

  async function handleReport(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/reports', {
        method: 'POST',
        body: JSON.stringify({ targetType: 'post', targetId: post.id, reason: reportReason }),
      });
      setReportOpen(false);
      setNotice('Report submitted to moderators.');
      setTimeout(() => setNotice(''), 3000);
    } catch {
      // Ignore
    }
  }

  const renderContent = (text: string, isStyledBg: boolean) => {
    const parts = text.split(/(#[a-zA-Z0-9_]{2,40})/g);
    return parts.map((part, idx) =>
      part.startsWith('#') ? (
        <button
          key={idx}
          type="button"
          onClick={() => onHashtagClick(part.slice(1).toLowerCase())}
          className={
            isStyledBg
              ? 'underline font-semibold'
              : 'text-[#185ADB] dark:text-sky-400 hover:underline font-medium'
          }
        >
          {part}
        </button>
      ) : (
        <span key={idx}>{part}</span>
      ),
    );
  };

  const fullDate = new Date(post.createdAt).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  return (
    <article className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
      {/* Header */}
      <div className="p-4 pb-3 flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button onClick={() => onAuthorClick(post.author.username)}>
            <Avatar
              src={post.author.avatarUrl}
              name={post.author.name}
              size="md"
              isOnline={post.author.isOnline}
            />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                onClick={() => onAuthorClick(post.author.username)}
                className="font-semibold text-sm text-slate-900 dark:text-slate-100 hover:underline flex items-center gap-1 truncate"
              >
                <span className="truncate">{post.author.name}</span>
                {post.author.isVerified && <VerifiedIcon className="w-3.5 h-3.5" />}
              </button>
              {isProfilePhotoPost && (
                <span className="text-xs text-slate-500">updated their profile picture</span>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-xs text-slate-500 flex-wrap">
              <span>@{post.author.username}</span>
              <span aria-hidden="true">·</span>
              <span title={fullDate}>{formatTimeAgo(post.createdAt)}</span>
              <span aria-hidden="true">·</span>
              {post.visibility === 'public' ? (
                <Globe className="w-3 h-3" aria-label="Public" />
              ) : post.visibility === 'friends' ? (
                <Users className="w-3 h-3" aria-label="Friends" />
              ) : (
                <Lock className="w-3 h-3" aria-label="Private" />
              )}
              {post.isBoosted && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-[#185ADB] dark:text-sky-400 font-semibold">
                    <TrendingUp className="w-3 h-3" /> Sponsored
                  </span>
                </>
              )}
              {!post.isBoosted && post.boostStatus === 'pending' && isOwner && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-600 dark:text-amber-400 font-medium">Boost Pending</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="relative">
          <button
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="Post options"
            className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>
          {menuOpen && (
            <>
              <div className="fixed inset-0 z-20" onClick={() => setMenuOpen(false)} />
              <div className="absolute right-0 mt-1 w-48 rounded-xl bg-white dark:bg-[#1A2333] border border-slate-200 dark:border-slate-700 shadow-lg z-30 p-1">
                <button
                  onClick={() => { setMenuOpen(false); handleSaveToggle(); }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Bookmark className="w-3.5 h-3.5" /> {post.isSaved ? 'Unsave Post' : 'Save Post'}
                </button>
                {isOwner && allowBoost && onBoostClick && (
                  <button
                    onClick={() => { setMenuOpen(false); onBoostClick(post); }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs text-[#185ADB] dark:text-sky-400 hover:bg-blue-50 dark:hover:bg-blue-950/40"
                  >
                    <TrendingUp className="w-3.5 h-3.5" /> Boost Post
                  </button>
                )}
                {isOwner && (
                  <>
                    <button
                      onClick={() => { setMenuOpen(false); setEditing(true); setEditText(post.content); }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Edit Post
                    </button>
                    <button
                      onClick={handleDelete}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete Post
                    </button>
                  </>
                )}
                {!isOwner && (
                  <button
                    onClick={() => { setMenuOpen(false); setReportOpen(true); }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40"
                  >
                    <Flag className="w-3.5 h-3.5" /> Report Post
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Body text (for standard posts shown above media; for profile_photo shown BELOW image) */}
      {editing ? (
        <form onSubmit={handleEditSave} className="px-4 pb-3 space-y-2">
          <textarea
            value={editText}
            onChange={(e) => setEditText(e.target.value)}
            rows={3}
            className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-[#185ADB]"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[#185ADB] text-white"
            >
              Save Changes
            </button>
          </div>
        </form>
      ) : !isProfilePhotoPost && post.content ? (
        bgClass && post.media.length === 0 ? (
          <div className={`${bgClass} px-6 py-12 text-center font-display font-bold text-xl sm:text-2xl leading-snug whitespace-pre-wrap break-words`}>
            {renderContent(post.content, true)}
          </div>
        ) : (
          <p className="px-4 pb-3 text-[15px] leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words">
            {renderContent(post.content, false)}
          </p>
        )
      ) : null}

      {/* Media grid */}
      {post.media.length > 0 && (
        <div
          className={`grid gap-0.5 bg-slate-200 dark:bg-slate-800 ${
            post.media.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
          }`}
        >
          {post.media.slice(0, 4).map((m) =>
            m.mediaType === 'video' ? (
              <video
                key={m.id}
                src={m.url}
                controls
                className="w-full max-h-[460px] object-contain bg-black"
              />
            ) : (
              <img
                key={m.id}
                src={m.url}
                alt={isProfilePhotoPost ? 'Updated profile picture' : 'Post media'}
                referrerPolicy="no-referrer"
                className={`w-full object-cover bg-slate-100 dark:bg-slate-900 ${
                  post.media.length === 1 ? 'max-h-[480px]' : 'aspect-square'
                }`}
              />
            ),
          )}
        </div>
      )}

      {/* Profile picture post caption strictly BELOW image */}
      {isProfilePhotoPost && !editing && post.content && (
        <p className="px-4 pt-3 text-[15px] leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words">
          {renderContent(post.content, false)}
        </p>
      )}

      {/* Attached Admin-curated Music Bar */}
      {post.musicTrack && post.musicTrack.id !== 'none' && (
        <div className="mx-4 mt-2.5 mb-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => {
                if (isPostMusicPlaying) stopStoryMusic();
                else playMusicWithKey(postMusicKey, post.musicTrack);
              }}
              aria-label={isPostMusicPlaying ? 'Stop post music' : 'Play post music'}
              className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                isPostMusicPlaying
                  ? 'bg-[#185ADB] text-white'
                  : 'bg-[#185ADB]/15 text-[#185ADB] dark:text-sky-400 hover:bg-[#185ADB]/25'
              }`}
            >
              {isPostMusicPlaying ? (
                <Square className="w-3 h-3 fill-current" />
              ) : (
                <Play className="w-3.5 h-3.5 ml-0.5 fill-current" />
              )}
            </button>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate flex items-center gap-1.5">
                <Music className="w-3 h-3 text-[#185ADB] shrink-0" />
                <span className="truncate">{post.musicTrack.title}</span>
              </p>
              <p className="text-[11px] text-slate-500 truncate">
                {post.musicTrack.artist}
                {post.musicTrack.category ? ` · ${post.musicTrack.category}` : ''}
              </p>
            </div>
          </div>
          <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
            {isPostMusicPlaying ? 'Playing' : `${post.musicTrack.durationSec}s`}
          </span>
        </div>
      )}

      {/* Shared post embed */}
      {post.sharedPost && (
        <div className="mx-4 my-2 p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/50">
          <div className="flex items-center gap-2 mb-1.5">
            <Avatar src={post.sharedPost.author.avatarUrl} name={post.sharedPost.author.name} size="xs" />
            <span className="text-xs font-semibold">{post.sharedPost.author.name}</span>
            <span className="text-xs text-slate-500">· {formatTimeAgo(post.sharedPost.createdAt)}</span>
          </div>
          {post.sharedPost.content && (
            <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
              {post.sharedPost.content}
            </p>
          )}
          {post.sharedPost.media[0]?.mediaType === 'image' && (
            <img
              src={post.sharedPost.media[0].url}
              alt="Shared media"
              className="mt-2 rounded-lg max-h-60 w-full object-cover"
            />
          )}
        </div>
      )}

      {notice && (
        <div className="mx-4 mt-2 px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {/* Stats row: reactions, comments, shares, total & unique views */}
      <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 tabular-nums border-b border-slate-100 dark:border-slate-800/80">
        <div className="flex items-center gap-1.5">
          {post.totalReactions > 0 ? (
            <>
              <span>
                {REACTIONS.filter((r) => post.reactionCounts[r.type] > 0)
                  .slice(0, 3)
                  .map((r) => r.emoji)
                  .join('')}
              </span>
              <span>{post.totalReactions}</span>
            </>
          ) : (
            <span>No reactions yet</span>
          )}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button onClick={toggleComments} className="hover:underline">
            {post.commentCount} comments
          </button>
          <span aria-hidden="true">·</span>
          <span>{post.shareCount} shares</span>
          <span aria-hidden="true">·</span>
          <span
            className="inline-flex items-center gap-1"
            title={`${viewCounts.unique} unique ${viewCounts.unique === 1 ? 'viewer' : 'viewers'} (counted once per person)`}
          >
            <Eye className="w-3 h-3" />
            {viewCounts.unique} {viewCounts.unique === 1 ? 'view' : 'views'}
          </span>
        </div>
      </div>

      {/* Action buttons */}
      <div
        className={`px-2 py-1 grid gap-1 relative ${
          isOwner && allowBoost && onBoostClick ? 'grid-cols-4' : 'grid-cols-4'
        }`}
      >
        <div className="relative" onMouseLeave={() => setShowPicker(false)}>
          <button
            onClick={() => handleReact(post.myReaction || 'like')}
            onMouseEnter={() => setShowPicker(true)}
            className={`w-full h-10 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center gap-1.5 text-xs sm:text-sm font-medium transition-colors ${
              myReactionObj ? myReactionObj.color : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {myReactionObj ? <span>{myReactionObj.emoji}</span> : <ThumbsUp className="w-4 h-4" />}
            <span>{myReactionObj ? myReactionObj.label : 'Like'}</span>
          </button>
          {showPicker && (
            <div className="absolute bottom-full left-0 mb-1.5 bg-white dark:bg-[#1A2333] border border-slate-200 dark:border-slate-700 rounded-full shadow-lg px-2 py-1 flex items-center gap-1 z-20">
              {REACTIONS.map((r) => (
                <button
                  key={r.type}
                  onClick={() => handleReact(r.type)}
                  title={r.label}
                  className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-lg flex items-center justify-center transition-transform hover:scale-125"
                >
                  {r.emoji}
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          onClick={toggleComments}
          className="h-10 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center gap-1.5 text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300 transition-colors"
        >
          <MessageSquare className="w-4 h-4" />
          <span>Comment</span>
        </button>

        <button
          onClick={() => void handleShareClick()}
          className="h-10 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center gap-1.5 text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300 transition-colors"
        >
          <Share2 className="w-4 h-4" />
          <span>Share</span>
        </button>

        {isOwner && allowBoost && onBoostClick ? (
          <button
            onClick={() => onBoostClick(post)}
            className={`h-10 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center gap-1.5 text-xs sm:text-sm font-medium transition-colors ${
              post.isBoosted ? 'text-emerald-600 dark:text-emerald-400' : 'text-[#185ADB] dark:text-sky-400'
            }`}
          >
            <TrendingUp className="w-4 h-4" />
            <span>{post.isBoosted ? 'Boosted' : 'Boost'}</span>
          </button>
        ) : (
          <button
            onClick={handleSaveToggle}
            className={`h-10 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center gap-1.5 text-xs sm:text-sm font-medium transition-colors ${
              post.isSaved ? 'text-[#185ADB] dark:text-sky-400' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Bookmark className="w-4 h-4" />
            <span>{post.isSaved ? 'Saved' : 'Save'}</span>
          </button>
        )}
      </div>

      {/* Comments Drawer */}
      {commentsOpen && (
        <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 space-y-3 bg-slate-50/50 dark:bg-slate-900/30">
          {comments.map((c) => (
            <div key={c.id} className="space-y-2">
              <div className="flex items-start gap-2.5">
                <Avatar src={c.author.avatarUrl} name={c.author.name} size="xs" />
                <div className="flex-1 min-w-0">
                  <div className="inline-block max-w-full rounded-2xl bg-slate-100 dark:bg-slate-800 px-3 py-2">
                    <p className="text-xs font-semibold">{c.author.name}</p>
                    <p className="text-sm text-slate-800 dark:text-slate-200 break-words">{c.content}</p>
                  </div>
                  <div className="flex items-center gap-3 px-2 mt-1 text-[11px] text-slate-500">
                    <span>{formatTimeAgo(c.createdAt)}</span>
                    <button onClick={() => setReplyTo(c)} className="font-medium hover:underline">
                      Reply
                    </button>
                  </div>
                </div>
              </div>

              {c.replies.length > 0 && (
                <div className="pl-9 space-y-2">
                  {c.replies.map((r) => (
                    <div key={r.id} className="flex items-start gap-2">
                      <Avatar src={r.author.avatarUrl} name={r.author.name} size="xs" />
                      <div className="rounded-2xl bg-slate-100 dark:bg-slate-800 px-3 py-1.5 max-w-full">
                        <p className="text-xs font-semibold">{r.author.name}</p>
                        <p className="text-xs text-slate-800 dark:text-slate-200 break-words">{r.content}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}

          {comments.length === 0 && (
            <p className="text-xs text-slate-500 text-center py-1">Be the first to comment.</p>
          )}

          <form onSubmit={handleAddComment} className="flex items-center gap-2 pt-1">
            <Avatar src={currentUser.avatarUrl} name={currentUser.name} size="xs" />
            <div className="flex-1">
              {replyTo && (
                <div className="flex items-center justify-between text-[11px] text-[#185ADB] dark:text-sky-400 px-2 pb-1">
                  <span>Replying to {replyTo.author.name}</span>
                  <button type="button" onClick={() => setReplyTo(null)}>Cancel</button>
                </div>
              )}
              <input
                type="text"
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder={replyTo ? 'Write a reply...' : 'Write a comment...'}
                className="w-full h-9 px-3 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-[#185ADB]"
              />
            </div>
            <button
              type="submit"
              disabled={!commentText.trim()}
              className="w-9 h-9 rounded-full bg-[#185ADB] text-white flex items-center justify-center disabled:opacity-40"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}

      {/* Report Modal */}
      {reportOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleReport}
            className="w-full max-w-sm bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
          >
            <h4 className="font-display font-bold text-base">Report Post</h4>
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
            >
              <option>Spam or misleading</option>
              <option>Harassment or hate speech</option>
              <option>Impersonation or fraud</option>
              <option>Inappropriate content</option>
              <option>Copyright violation</option>
            </select>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300"
              >
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl text-xs font-medium bg-red-600 text-white">
                Submit Report
              </button>
            </div>
          </form>
        </div>
      )}
    </article>
  );
}
