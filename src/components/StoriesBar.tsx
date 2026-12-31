import { useState, useRef, useEffect } from 'react';
import {
  Plus,
  X,
  Eye,
  Send,
  Image as ImageIcon,
  Music,
  Volume2,
  VolumeX,
  Lock,
  Users,
  Globe,
  Check,
  Search,
} from 'lucide-react';
import { apiFetch, uploadMediaFile, formatTimeAgo } from '../lib/api.ts';
import { playStoryMusic, stopStoryMusic } from '../lib/audio.ts';
import { Avatar } from './Avatar.tsx';
import type { PublicUser, StoryItem, StoryMusicTrack, StoryPrivacy } from '../types.ts';

const NO_MUSIC_TRACK: StoryMusicTrack = {
  id: 'none',
  title: 'No Music',
  artist: 'Silent',
  durationSec: 0,
};

interface StoriesBarProps {
  currentUser: PublicUser;
  stories: StoryItem[];
  onRefresh: () => void;
  onOpenConversation?: (conversationId: string) => void;
}

const STORY_GRADIENTS = [
  'from-[#185ADB] to-[#0A2B6B]',
  'from-sky-600 to-indigo-700',
  'from-slate-800 to-slate-950',
  'from-emerald-600 to-teal-800',
  'from-amber-500 to-rose-600',
];

export function StoriesBar({ currentUser, stories, onRefresh, onOpenConversation }: StoriesBarProps) {
  const [creating, setCreating] = useState(false);
  const [viewing, setViewing] = useState<StoryItem | null>(null);
  const [caption, setCaption] = useState('');
  const [privacy, setPrivacy] = useState<StoryPrivacy>('public');
  const [bgStyle, setBgStyle] = useState(STORY_GRADIENTS[0]);
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [mediaPreview, setMediaPreview] = useState<string | null>(null);
  const [selectedTrack, setSelectedTrack] = useState<StoryMusicTrack>(NO_MUSIC_TRACK);
  const [libraryTracks, setLibraryTracks] = useState<StoryMusicTrack[]>([]);
  const [musicLoading, setMusicLoading] = useState(false);
  const [musicSearch, setMusicSearch] = useState('');
  const [previewingTrackId, setPreviewingTrackId] = useState<string | null>(null);
  const [showMusicPicker, setShowMusicPicker] = useState(false);
  const [musicMuted, setMusicMuted] = useState(false);
  const [showViewersList, setShowViewersList] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [replyText, setReplyText] = useState('');
  const [replyStatus, setReplyStatus] = useState('');
  const [myReactionEmoji, setMyReactionEmoji] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!creating) return;
    setMusicLoading(true);
    apiFetch<{ tracks: StoryMusicTrack[] }>('/api/music?scope=story')
      .then((res) => setLibraryTracks(res.tracks || []))
      .catch(() => setLibraryTracks([]))
      .finally(() => setMusicLoading(false));
  }, [creating]);

  // Clean up Web Audio whenever modals close or component unmounts
  useEffect(() => {
    if (!viewing) {
      stopStoryMusic();
      return;
    }
    if (viewing.musicTrack && viewing.musicTrack.id !== 'none' && !musicMuted) {
      playStoryMusic(viewing.musicTrack);
    } else {
      stopStoryMusic();
    }
    return () => {
      stopStoryMusic();
    };
  }, [viewing?.id, musicMuted]);

  useEffect(() => {
    return () => {
      stopStoryMusic();
    };
  }, []);

  async function openStory(story: StoryItem) {
    setViewing(story);
    setReplyText('');
    setReplyStatus('');
    setShowViewersList(false);
    setMusicMuted(false);
    const mine = story.reactions.find((r) => r.userId === currentUser.id && !r.replyText);
    setMyReactionEmoji(mine?.emoji ?? null);
    try {
      await apiFetch(`/api/stories/${story.id}/view`, { method: 'POST' });
      onRefresh();
    } catch {
      // Non-fatal
    }
  }

  function closeViewer() {
    stopStoryMusic();
    setViewing(null);
    setShowViewersList(false);
    setReplyStatus('');
  }

  function closeCreator() {
    stopStoryMusic();
    setPreviewingTrackId(null);
    setCreating(false);
    setShowMusicPicker(false);
    setError('');
  }

  function togglePreviewTrack(track: StoryMusicTrack) {
    if (previewingTrackId === track.id) {
      stopStoryMusic();
      setPreviewingTrackId(null);
      return;
    }
    setPreviewingTrackId(track.id);
    playStoryMusic(track);
  }

  async function handleCreateStory(e: React.FormEvent) {
    e.preventDefault();
    if (!caption.trim() && !mediaFile) {
      setError('Add text or attach a photo/video for your story.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      let mediaUrl: string | null = null;
      let mediaType: 'image' | 'video' | 'text' = 'text';
      if (mediaFile) {
        const up = await uploadMediaFile(mediaFile);
        mediaUrl = up.url;
        mediaType = up.mediaType === 'video' ? 'video' : 'image';
      }

      await apiFetch('/api/stories', {
        method: 'POST',
        body: JSON.stringify({
          mediaUrl,
          mediaType,
          caption: caption.trim(),
          backgroundStyle: bgStyle,
          privacy,
          musicTrackId: selectedTrack.id !== 'none' ? selectedTrack.id : null,
        }),
      });
      stopStoryMusic();
      setPreviewingTrackId(null);
      setCreating(false);
      setShowMusicPicker(false);
      setCaption('');
      setMediaFile(null);
      setMediaPreview(null);
      setMusicSearch('');
      setSelectedTrack(NO_MUSIC_TRACK);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to share story.');
    } finally {
      setBusy(false);
    }
  }

  async function sendStoryReaction(emoji: string, text = '') {
    if (!viewing || viewing.authorId === currentUser.id) return;
    try {
      const res = await apiFetch<{ story: StoryItem; conversationId?: string | null }>(
        `/api/stories/${viewing.id}/react`,
        {
          method: 'POST',
          body: JSON.stringify({ emoji, replyText: text }),
        },
      );
      setViewing(res.story);
      if (text) {
        setReplyText('');
        setReplyStatus('Reply sent to Messenger!');
        if (res.conversationId && onOpenConversation) {
          setTimeout(() => {
            setReplyStatus('Sent to Messenger');
          }, 1200);
        }
      } else {
        const mine = res.story.reactions.find((r) => r.userId === currentUser.id && !r.replyText);
        setMyReactionEmoji(mine?.emoji ?? null);
      }
      onRefresh();
    } catch (err) {
      setReplyStatus(err instanceof Error ? err.message : 'Could not send.');
    }
  }

  const isOwnerViewing = viewing ? viewing.authorId === currentUser.id : false;

  return (
    <>
      <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-3">
        <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
          {/* Create Story tile */}
          <button
            onClick={() => setCreating(true)}
            className="shrink-0 w-24 h-40 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 flex flex-col group text-left"
          >
            <div className="flex-1 w-full bg-[#185ADB]/10 dark:bg-[#185ADB]/20 flex items-center justify-center">
              <div className="w-10 h-10 rounded-full bg-[#185ADB] text-white flex items-center justify-center group-hover:scale-105 transition-transform">
                <Plus className="w-5 h-5" />
              </div>
            </div>
            <div className="px-2 py-2.5 text-center">
              <p className="text-[11px] font-semibold text-slate-800 dark:text-slate-100 leading-tight">
                Add Story
              </p>
              <p className="text-[10px] text-slate-500">Music · 24h</p>
            </div>
          </button>

          {/* Active stories */}
          {stories.map((story) => (
            <button
              key={story.id}
              onClick={() => openStory(story)}
              className={`relative shrink-0 w-24 h-40 rounded-xl overflow-hidden text-left border-2 transition-transform hover:scale-[1.02] ${
                story.hasViewed
                  ? 'border-slate-200 dark:border-slate-700'
                  : 'border-[#185ADB]'
              }`}
            >
              {story.mediaUrl && story.mediaType === 'image' ? (
                <img
                  src={story.mediaUrl}
                  alt={story.caption || story.author.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : story.mediaUrl && story.mediaType === 'video' ? (
                <video src={story.mediaUrl} className="w-full h-full object-cover" muted playsInline />
              ) : (
                <div
                  className={`w-full h-full bg-gradient-to-br ${
                    story.backgroundStyle || STORY_GRADIENTS[0]
                  } p-2 flex items-center justify-center`}
                >
                  <p className="text-[11px] text-white font-medium text-center line-clamp-4">
                    {story.caption}
                  </p>
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/30 flex flex-col justify-between p-2">
                <div className="flex items-start justify-between">
                  <Avatar src={story.author.avatarUrl} name={story.author.name} size="xs" />
                  {story.musicTrack && story.musicTrack.id !== 'none' && (
                    <span className="w-5 h-5 rounded-full bg-black/50 text-white flex items-center justify-center">
                      <Music className="w-2.5 h-2.5" />
                    </span>
                  )}
                </div>
                <div>
                  {story.privacy === 'private' && (
                    <Lock className="w-3 h-3 text-white/80 mb-0.5" />
                  )}
                  <p className="text-[11px] font-medium text-white truncate">
                    {story.authorId === currentUser.id ? 'Your Story' : story.author.name.split(' ')[0]}
                  </p>
                </div>
              </div>
            </button>
          ))}

          {stories.length === 0 && (
            <div className="flex-1 min-w-[180px] h-40 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 flex items-center justify-center px-4 text-center">
              <p className="text-xs text-slate-500">
                Share a photo, video, or text story with background music and privacy controls.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Create Story Modal */}
      {creating && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden max-h-[92vh] flex flex-col">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 dark:border-slate-800 shrink-0">
              <h3 className="font-display font-bold text-base">Create Story</h3>
              <button
                onClick={closeCreator}
                className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateStory} className="p-4 space-y-3.5 overflow-y-auto">
              {error && (
                <div className="px-3 py-2 rounded-xl bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
                  {error}
                </div>
              )}

              {mediaPreview ? (
                <div className="relative rounded-xl overflow-hidden h-52 bg-slate-900">
                  {mediaFile?.type.startsWith('video/') ? (
                    <video src={mediaPreview} controls className="w-full h-full object-contain" />
                  ) : (
                    <img src={mediaPreview} alt="Preview" className="w-full h-full object-cover" />
                  )}
                  <button
                    type="button"
                    onClick={() => { setMediaFile(null); setMediaPreview(null); }}
                    className="absolute top-2 right-2 p-1.5 rounded-full bg-black/60 text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <div className={`rounded-xl h-40 bg-gradient-to-br ${bgStyle} p-4 flex items-center justify-center`}>
                  <textarea
                    value={caption}
                    onChange={(e) => setCaption(e.target.value)}
                    placeholder="Type a story update..."
                    maxLength={280}
                    rows={3}
                    className="w-full bg-transparent text-white placeholder:text-white/70 text-center text-base font-medium resize-none focus:outline-none"
                  />
                </div>
              )}

              {mediaPreview && (
                <input
                  type="text"
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Add a caption..."
                  maxLength={280}
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
                />
              )}

              {/* Gradient & Attachment row */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {STORY_GRADIENTS.map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setBgStyle(g)}
                      aria-label="Select background gradient"
                      className={`w-6 h-6 rounded-full bg-gradient-to-br ${g} ${
                        bgStyle === g ? 'ring-2 ring-offset-2 ring-[#185ADB]' : ''
                      }`}
                    />
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/*,video/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      setMediaFile(f);
                      setMediaPreview(URL.createObjectURL(f));
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-medium flex items-center gap-1.5"
                  >
                    <ImageIcon className="w-3.5 h-3.5" /> Media
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowMusicPicker((v) => !v)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 ${
                      selectedTrack.id !== 'none'
                        ? 'bg-[#185ADB]/15 text-[#185ADB] dark:text-blue-300'
                        : 'bg-slate-100 dark:bg-slate-800'
                    }`}
                  >
                    <Music className="w-3.5 h-3.5" />
                    <span className="max-w-[90px] truncate">
                      {selectedTrack.id === 'none' ? 'Music' : selectedTrack.title}
                    </span>
                  </button>
                </div>
              </div>

              {/* Admin-Curated Music Library Picker */}
              {showMusicPicker && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 p-2.5 space-y-2">
                  <div className="flex items-center justify-between px-1">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      App Music Library
                    </span>
                    <span className="text-[10px] text-slate-400">
                      {libraryTracks.length} tracks
                    </span>
                  </div>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={musicSearch}
                      onChange={(e) => setMusicSearch(e.target.value)}
                      placeholder="Search music..."
                      className="w-full h-8 pl-8 pr-3 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs"
                    />
                  </div>
                  <div className="max-h-40 overflow-y-auto space-y-1">
                    {[NO_MUSIC_TRACK, ...libraryTracks]
                      .filter((track) => {
                        if (track.id === 'none') return true;
                        const q = musicSearch.trim().toLowerCase();
                        if (!q) return true;
                        return (
                          track.title.toLowerCase().includes(q) ||
                          track.artist.toLowerCase().includes(q) ||
                          (track.category || '').toLowerCase().includes(q)
                        );
                      })
                      .map((track) => {
                        const active = selectedTrack.id === track.id;
                        const playing = previewingTrackId === track.id;
                        return (
                          <div
                            key={track.id}
                            onClick={() => setSelectedTrack(track)}
                            className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg cursor-pointer transition-colors ${
                              active
                                ? 'bg-[#185ADB] text-white'
                                : 'hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-medium truncate">{track.title}</p>
                              <p className={`text-[10px] truncate ${active ? 'text-white/80' : 'text-slate-500'}`}>
                                {track.artist}
                                {track.category ? ` · ${track.category}` : ''}
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {track.id !== 'none' && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    togglePreviewTrack(track);
                                  }}
                                  className={`px-2 py-0.5 rounded text-[10px] font-medium ${
                                    active
                                      ? 'bg-white/20 text-white'
                                      : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                                  }`}
                                >
                                  {playing ? 'Stop' : 'Play'}
                                </button>
                              )}
                              {active && <Check className="w-3.5 h-3.5" />}
                            </div>
                          </div>
                        );
                      })}
                    {!musicLoading && libraryTracks.length === 0 && (
                      <p className="text-[11px] text-slate-500 text-center py-2">
                        No story music added by admin yet.
                      </p>
                    )}
                    {musicLoading && (
                      <p className="text-[11px] text-slate-500 text-center py-2">Loading music...</p>
                    )}
                  </div>
                </div>
              )}

              {/* Privacy Settings */}
              <div className="space-y-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Story Privacy
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'public' as StoryPrivacy, label: 'Public', icon: Globe },
                    { id: 'friends' as StoryPrivacy, label: 'Friends', icon: Users },
                    { id: 'private' as StoryPrivacy, label: 'Only Me', icon: Lock },
                  ].map((opt) => {
                    const Icon = opt.icon;
                    const active = privacy === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setPrivacy(opt.id)}
                        className={`h-9 rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                          active
                            ? 'border-[#185ADB] bg-[#185ADB]/10 text-[#185ADB] dark:text-blue-300'
                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" /> {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="submit"
                disabled={busy || (!caption.trim() && !mediaFile)}
                className="w-full h-10 rounded-xl bg-[#185ADB] hover:bg-[#1348B3] text-white text-sm font-medium disabled:opacity-50"
              >
                {busy ? 'Publishing...' : 'Share Story'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Story Viewer Modal */}
      {viewing && (
        <div className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4">
          <div className="relative w-full max-w-sm h-[82vh] max-h-[700px] rounded-2xl overflow-hidden bg-slate-950 flex flex-col">
            {/* Header */}
            <div className="absolute top-0 left-0 right-0 z-10 p-3 bg-gradient-to-b from-black/80 to-transparent flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 text-white min-w-0">
                <Avatar src={viewing.author.avatarUrl} name={viewing.author.name} size="sm" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold leading-tight truncate">{viewing.author.name}</p>
                  <p className="text-[11px] text-white/75 flex items-center gap-1.5">
                    <span>{formatTimeAgo(viewing.createdAt)}</span>
                    <span>·</span>
                    <span className="capitalize">{viewing.privacy === 'private' ? 'Only Me' : viewing.privacy}</span>
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {viewing.musicTrack && viewing.musicTrack.id !== 'none' && (
                  <button
                    onClick={() => setMusicMuted((m) => !m)}
                    aria-label={musicMuted ? 'Unmute story music' : 'Mute story music'}
                    className="p-2 rounded-full bg-white/15 hover:bg-white/25 text-white"
                  >
                    {musicMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                  </button>
                )}
                <button
                  onClick={closeViewer}
                  className="p-2 rounded-full bg-white/15 hover:bg-white/25 text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Active music banner */}
            {viewing.musicTrack && viewing.musicTrack.id !== 'none' && (
              <div className="absolute top-14 left-3 z-10 max-w-[85%] px-2.5 py-1 rounded-lg bg-black/50 backdrop-blur-sm text-white flex items-center gap-1.5 text-[11px]">
                <Music className="w-3 h-3 shrink-0" />
                <span className="truncate font-medium">{viewing.musicTrack.title}</span>
              </div>
            )}

            {/* Media content */}
            <div className="flex-1 flex items-center justify-center">
              {viewing.mediaUrl && viewing.mediaType === 'image' ? (
                <img src={viewing.mediaUrl} alt={viewing.caption} className="w-full h-full object-contain" />
              ) : viewing.mediaUrl && viewing.mediaType === 'video' ? (
                <video src={viewing.mediaUrl} controls autoPlay className="w-full h-full object-contain" />
              ) : (
                <div
                  className={`w-full h-full bg-gradient-to-br ${
                    viewing.backgroundStyle || STORY_GRADIENTS[0]
                  } flex items-center justify-center p-6`}
                >
                  <p className="text-xl text-white font-display font-semibold text-center leading-snug">
                    {viewing.caption}
                  </p>
                </div>
              )}
            </div>

            {/* Footer: STRICT owner vs viewer separation */}
            <div className="p-3.5 bg-gradient-to-t from-black/95 via-black/70 to-transparent space-y-2.5">
              {viewing.mediaUrl && viewing.caption && (
                <p className="text-xs text-white/95 text-center">{viewing.caption}</p>
              )}

              {isOwnerViewing ? (
                /* OWNER VIEW: NO reply input, NO like/reaction buttons — ONLY views & reaction counts */
                <div className="rounded-xl bg-white/10 backdrop-blur-sm border border-white/15 p-3 text-white space-y-2">
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => setShowViewersList((v) => !v)}
                      className="flex items-center gap-2 text-xs font-semibold hover:text-blue-300"
                    >
                      <Eye className="w-4 h-4" />
                      <span className="tabular-nums">{viewing.viewsCount} Views</span>
                    </button>
                    <span className="text-xs font-medium text-white/80 tabular-nums">
                      {viewing.totalReactions} Reactions
                    </span>
                  </div>

                  {viewing.reactionSummary.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {viewing.reactionSummary.map((item) => (
                        <div
                          key={item.emoji}
                          className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/15 text-xs tabular-nums"
                        >
                          <span>{item.emoji}</span>
                          <span className="font-semibold">{item.count}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-white/60">No reactions yet.</p>
                  )}

                  {showViewersList && viewing.viewers && (
                    <div className="max-h-36 overflow-y-auto pt-2 border-t border-white/15 space-y-2">
                      {viewing.viewers.length === 0 ? (
                        <p className="text-[11px] text-white/60">No viewers yet.</p>
                      ) : (
                        viewing.viewers.map((viewer) => (
                          <div key={viewer.userId} className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <Avatar src={viewer.avatarUrl} name={viewer.name} size="xs" />
                              <div className="min-w-0">
                                <p className="text-xs font-medium truncate">{viewer.name}</p>
                                <p className="text-[10px] text-white/60 truncate">@{viewer.username}</p>
                              </div>
                            </div>
                            <span className="text-[10px] text-white/60 shrink-0">
                              {formatTimeAgo(viewer.viewedAt)}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              ) : (
                /* VIEWER VIEW: Reactions + Reply directly to Messenger */
                <>
                  {replyStatus && (
                    <p className="text-[11px] text-emerald-300 text-center font-medium">{replyStatus}</p>
                  )}
                  <div className="flex items-center justify-center gap-2">
                    {['❤️', '👍', '😂', '😮', '🔥'].map((emoji) => (
                      <button
                        key={emoji}
                        onClick={() => void sendStoryReaction(emoji)}
                        className={`w-9 h-9 rounded-full text-base flex items-center justify-center transition-transform hover:scale-110 ${
                          myReactionEmoji === emoji
                            ? 'bg-[#185ADB] ring-2 ring-white'
                            : 'bg-white/15 hover:bg-white/25'
                        }`}
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!replyText.trim()) return;
                      void sendStoryReaction('💬', replyText.trim());
                    }}
                    className="flex items-center gap-2"
                  >
                    <input
                      type="text"
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder="Reply directly to Messenger..."
                      className="flex-1 h-9 px-3 rounded-full bg-white/15 text-white placeholder:text-white/60 text-xs focus:outline-none"
                    />
                    <button
                      type="submit"
                      aria-label="Send story reply to Messenger"
                      className="w-9 h-9 rounded-full bg-[#185ADB] text-white flex items-center justify-center shrink-0"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </form>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
