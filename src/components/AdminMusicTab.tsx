import { useEffect, useRef, useState } from 'react';
import {
  Music,
  Upload,
  Play,
  Square,
  Trash2,
  Edit3,
  Check,
  X,
  Plus,
  Search,
  Image as ImageIcon,
} from 'lucide-react';
import { apiFetch, uploadMediaFile, isSafeHref } from '../lib/api.ts';
import {
  playMusicWithKey,
  stopStoryMusic,
  subscribeActiveMusic,
  getActiveMusicKey,
} from '../lib/audio.ts';
import type { MusicTrackRecord } from '../types.ts';

const CATEGORIES = [
  'Trending',
  'Bangla',
  'Romantic',
  'Lo-Fi',
  'Chill',
  'Beat',
  'Islamic',
  'Acoustic',
  'Party',
  'Sad',
];

interface AdminMusicTabProps {
  onFlash: (msg: string) => void;
  onError: (err: unknown, fallback: string) => void;
}

export function AdminMusicTab({ onFlash, onError }: AdminMusicTabProps) {
  const [tracks, setTracks] = useState<MusicTrackRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'stories' | 'posts' | 'active' | 'hidden'>('all');
  const [activeKey, setActiveKey] = useState<string | null>(getActiveMusicKey());

  // Add form state
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [category, setCategory] = useState('Trending');
  const [durationSec, setDurationSec] = useState(30);
  const [audioUrl, setAudioUrl] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [allowInStories, setAllowInStories] = useState(true);
  const [allowInPosts, setAllowInPosts] = useState(true);
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [saving, setSaving] = useState(false);

  // Edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editArtist, setEditArtist] = useState('');
  const [editCategory, setEditCategory] = useState('Trending');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const audioInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);

  async function loadTracks() {
    setLoading(true);
    try {
      const res = await apiFetch<{ tracks: MusicTrackRecord[] }>('/api/admin/music');
      setTracks(res.tracks);
    } catch (err) {
      onError(err, 'Failed to load music library.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadTracks();
    const unsub = subscribeActiveMusic((key) => setActiveKey(key));
    return () => {
      unsub();
      stopStoryMusic();
    };
  }, []);

  function detectAudioDuration(file: File): Promise<number> {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const audio = new Audio();
      audio.preload = 'metadata';
      audio.onloadedmetadata = () => {
        const dur = Number.isFinite(audio.duration) ? Math.min(600, Math.max(1, Math.round(audio.duration))) : 30;
        URL.revokeObjectURL(url);
        resolve(dur);
      };
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(30);
      };
      audio.src = url;
    });
  }

  async function handleAudioUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingAudio(true);
    try {
      const [up, detectedDur] = await Promise.all([
        uploadMediaFile(file),
        detectAudioDuration(file),
      ]);
      setAudioUrl(up.url);
      setDurationSec(detectedDur);
      if (!title.trim()) {
        setTitle(file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 80));
      }
      onFlash(`Audio uploaded (${detectedDur}s). Click "Add Music" to publish.`);
    } catch (err) {
      onError(err, 'Audio upload failed. Supported: MP3, M4A, AAC, OGG, Opus, WAV, WebM.');
    } finally {
      setUploadingAudio(false);
    }
  }

  async function handleCoverUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingCover(true);
    try {
      const up = await uploadMediaFile(file);
      setCoverUrl(up.url);
      onFlash('Cover art uploaded.');
    } catch (err) {
      onError(err, 'Cover image upload failed.');
    } finally {
      setUploadingCover(false);
    }
  }

  async function handleCreateTrack(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !audioUrl.trim()) {
      onError(new Error('Track title and audio file or URL are required.'), 'Invalid music details.');
      return;
    }
    if (!allowInStories && !allowInPosts) {
      onError(new Error('Select at least Stories or Posts.'), 'Choose where this music can be used.');
      return;
    }
    setSaving(true);
    try {
      await apiFetch('/api/admin/music', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          artist: artist.trim() || 'NextGen Music',
          category,
          durationSec: Number(durationSec) || 30,
          audioUrl: audioUrl.trim(),
          coverUrl: coverUrl.trim() || null,
          allowInStories,
          allowInPosts,
          isActive: true,
        }),
      });
      setTitle('');
      setArtist('');
      setCategory('Trending');
      setDurationSec(30);
      setAudioUrl('');
      setCoverUrl('');
      setAllowInStories(true);
      setAllowInPosts(true);
      onFlash('Music track added to app library.');
      await loadTracks();
    } catch (err) {
      onError(err, 'Unable to add music track.');
    } finally {
      setSaving(false);
    }
  }

  async function updateTrack(id: string, patch: Partial<MusicTrackRecord>, message: string) {
    try {
      await apiFetch(`/api/admin/music/${id}`, {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      onFlash(message);
      await loadTracks();
    } catch (err) {
      onError(err, 'Failed to update music track.');
    }
  }

  async function deleteTrack(id: string) {
    try {
      if (activeKey === `admin:${id}`) stopStoryMusic();
      await apiFetch(`/api/admin/music/${id}`, { method: 'DELETE' });
      setConfirmDeleteId(null);
      onFlash('Music track deleted.');
      await loadTracks();
    } catch (err) {
      onError(err, 'Failed to delete music track.');
    }
  }

  function startEdit(track: MusicTrackRecord) {
    setEditingId(track.id);
    setEditTitle(track.title);
    setEditArtist(track.artist);
    setEditCategory(track.category || 'Trending');
  }

  function togglePlay(track: MusicTrackRecord) {
    const key = `admin:${track.id}`;
    if (activeKey === key) {
      stopStoryMusic();
    } else {
      playMusicWithKey(key, track);
    }
  }

  const filtered = tracks.filter((t) => {
    const q = search.trim().toLowerCase();
    if (q) {
      const match =
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        (t.category || '').toLowerCase().includes(q);
      if (!match) return false;
    }
    if (filter === 'stories') return t.allowInStories;
    if (filter === 'posts') return t.allowInPosts;
    if (filter === 'active') return t.isActive;
    if (filter === 'hidden') return !t.isActive;
    return true;
  });

  const activeCount = tracks.filter((t) => t.isActive).length;
  const storyCount = tracks.filter((t) => t.isActive && t.allowInStories).length;
  const postCount = tracks.filter((t) => t.isActive && t.allowInPosts).length;

  return (
    <div className="space-y-4">
      {/* Hidden inputs */}
      <input
        ref={audioInputRef}
        type="file"
        accept="audio/*,.mp3,.m4a,.aac,.ogg,.opus,.wav,.webm"
        className="hidden"
        onChange={(e) => void handleAudioUpload(e)}
      />
      <input
        ref={coverInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => void handleCoverUpload(e)}
      />

      {/* Quick Stats */}
      <div className="grid grid-cols-3 gap-3 tabular-nums">
        <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <p className="text-2xl font-display font-bold">{activeCount}</p>
          <p className="text-xs text-slate-500">Active Tracks</p>
        </div>
        <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <p className="text-2xl font-display font-bold">{storyCount}</p>
          <p className="text-xs text-slate-500">For Stories</p>
        </div>
        <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <p className="text-2xl font-display font-bold">{postCount}</p>
          <p className="text-xs text-slate-500">For Posts</p>
        </div>
      </div>

      {/* Add New Music Track Form */}
      <form
        onSubmit={(e) => void handleCreateTrack(e)}
        className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#185ADB]/10 text-[#185ADB] flex items-center justify-center">
              <Music className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display font-bold text-base">Add Music Track (Admin Only)</h3>
              <p className="text-xs text-slate-500">
                Only music added here will appear for users when creating Stories and Posts.
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs text-slate-500 mb-1">Track Title *</label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Amar Sonar Bangla Lofi"
              maxLength={120}
              className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Artist / Label</label>
            <input
              value={artist}
              onChange={(e) => setArtist(e.target.value)}
              placeholder="e.g. NextGen Studio"
              maxLength={120}
              className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs text-slate-500 mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full h-10 px-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Sec</label>
              <input
                type="number"
                min={1}
                max={600}
                value={durationSec}
                onChange={(e) => setDurationSec(Number(e.target.value))}
                className="w-full h-10 px-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm tabular-nums"
              />
            </div>
          </div>
        </div>

        {/* Audio File Upload / Direct Link */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="block text-xs text-slate-500">Audio File or HTTPS URL *</label>
            <div className="flex gap-2">
              <input
                value={audioUrl}
                onChange={(e) => setAudioUrl(e.target.value)}
                placeholder="Upload audio or paste https://.../song.mp3"
                className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
              />
              <button
                type="button"
                disabled={uploadingAudio}
                onClick={() => audioInputRef.current?.click()}
                className="h-10 px-3.5 rounded-xl bg-[#185ADB]/10 text-[#185ADB] dark:text-sky-400 text-xs font-semibold flex items-center gap-1.5 shrink-0 hover:bg-[#185ADB]/20 disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" />
                {uploadingAudio ? 'Uploading...' : 'Upload'}
              </button>
            </div>
            {audioUrl && isSafeHref(audioUrl) && (
              <audio controls src={audioUrl} className="w-full h-8 mt-1" />
            )}
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs text-slate-500">Cover Image (optional)</label>
            <div className="flex gap-2">
              <input
                value={coverUrl}
                onChange={(e) => setCoverUrl(e.target.value)}
                placeholder="Upload cover or paste image URL"
                className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
              />
              <button
                type="button"
                disabled={uploadingCover}
                onClick={() => coverInputRef.current?.click()}
                className="h-10 px-3.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5 shrink-0 hover:bg-slate-200/80 dark:hover:bg-slate-700 disabled:opacity-50"
              >
                <ImageIcon className="w-3.5 h-3.5" />
                {uploadingCover ? '...' : 'Cover'}
              </button>
            </div>
          </div>
        </div>

        {/* Availability Scope + Submit */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-4 text-xs font-medium">
            <label className="inline-flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={allowInStories}
                onChange={(e) => setAllowInStories(e.target.checked)}
                className="w-4 h-4 accent-[#185ADB] rounded"
              />
              <span>Available in Stories</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={allowInPosts}
                onChange={(e) => setAllowInPosts(e.target.checked)}
                className="w-4 h-4 accent-[#185ADB] rounded"
              />
              <span>Available in Posts</span>
            </label>
          </div>
          <button
            type="submit"
            disabled={saving || uploadingAudio || uploadingCover || !title.trim() || !audioUrl.trim()}
            className="h-10 px-5 rounded-xl bg-[#185ADB] hover:bg-[#1348B3] text-white text-sm font-semibold flex items-center gap-1.5 disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            {saving ? 'Saving...' : 'Add Music'}
          </button>
        </div>
      </form>

      {/* Library List */}
      <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display font-bold text-sm">
            Music Library ({filtered.length})
          </h3>
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-56">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search title, artist, category..."
                className="w-full h-9 pl-8 pr-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
              />
            </div>
            <div className="flex items-center gap-1 overflow-x-auto">
              {(
                [
                  ['all', 'All'],
                  ['stories', 'Stories'],
                  ['posts', 'Posts'],
                  ['active', 'Active'],
                  ['hidden', 'Hidden'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setFilter(id)}
                  className={`px-2.5 h-8 rounded-lg text-[11px] font-medium whitespace-nowrap ${
                    filter === id
                      ? 'bg-[#185ADB] text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {loading ? (
          <p className="text-xs text-slate-500 py-8 text-center">Loading music tracks...</p>
        ) : filtered.length === 0 ? (
          <p className="text-xs text-slate-500 py-8 text-center">
            No music tracks match your filter. Add a track above so users can attach it to Stories and Posts.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.map((track) => {
              const isPlaying = activeKey === `admin:${track.id}`;
              const isEditing = editingId === track.id;
              return (
                <div key={track.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => togglePlay(track)}
                      aria-label={isPlaying ? 'Stop preview' : 'Play preview'}
                      className={`relative w-11 h-11 rounded-xl overflow-hidden shrink-0 flex items-center justify-center transition-colors ${
                        isPlaying
                          ? 'bg-[#185ADB] text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-[#185ADB]/15 hover:text-[#185ADB]'
                      }`}
                    >
                      {track.coverUrl && isSafeHref(track.coverUrl) && !isPlaying ? (
                        <img
                          src={track.coverUrl}
                          alt={track.title}
                          className="w-full h-full object-cover"
                        />
                      ) : isPlaying ? (
                        <Square className="w-4 h-4 fill-current" />
                      ) : (
                        <Play className="w-4 h-4 ml-0.5 fill-current" />
                      )}
                    </button>

                    {isEditing ? (
                      <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[200px]">
                        <input
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          className="h-8 px-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs flex-1 min-w-[120px]"
                        />
                        <input
                          value={editArtist}
                          onChange={(e) => setEditArtist(e.target.value)}
                          className="h-8 px-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs w-32"
                        />
                        <select
                          value={editCategory}
                          onChange={(e) => setEditCategory(e.target.value)}
                          className="h-8 px-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                        >
                          {CATEGORIES.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => {
                            void updateTrack(
                              track.id,
                              {
                                title: editTitle.trim() || track.title,
                                artist: editArtist.trim() || track.artist,
                                category: editCategory,
                              },
                              'Music track updated.',
                            );
                            setEditingId(null);
                          }}
                          className="h-8 px-2.5 rounded-lg bg-emerald-600 text-white text-xs font-medium flex items-center gap-1"
                        >
                          <Check className="w-3.5 h-3.5" /> Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="h-8 px-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className={`text-sm font-semibold truncate ${!track.isActive ? 'opacity-50 line-through' : ''}`}>
                            {track.title}
                          </p>
                          <span className="text-[11px] text-slate-500">
                            {track.category || 'Trending'}
                          </span>
                          {track.isBuiltIn && (
                            <span className="text-[10px] font-medium text-slate-400">Default</span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 tabular-nums truncate">
                          {track.artist} · {track.durationSec}s · {track.audioUrl ? 'Uploaded Audio' : 'Synth Loop'} · Used {track.usageCount ?? 0}x
                        </p>
                      </div>
                    )}
                  </div>

                  {!isEditing && (
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          void updateTrack(
                            track.id,
                            { allowInStories: !track.allowInStories },
                            track.allowInStories ? 'Removed from Stories.' : 'Enabled for Stories.',
                          )
                        }
                        className={`h-8 px-2.5 rounded-lg text-[11px] font-medium transition-colors ${
                          track.allowInStories
                            ? 'bg-[#185ADB]/15 text-[#185ADB] dark:text-sky-400'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-400'
                        }`}
                      >
                        Stories
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void updateTrack(
                            track.id,
                            { allowInPosts: !track.allowInPosts },
                            track.allowInPosts ? 'Removed from Posts.' : 'Enabled for Posts.',
                          )
                        }
                        className={`h-8 px-2.5 rounded-lg text-[11px] font-medium transition-colors ${
                          track.allowInPosts
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-400'
                        }`}
                      >
                        Posts
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void updateTrack(
                            track.id,
                            { isActive: !track.isActive },
                            track.isActive ? 'Track hidden from users.' : 'Track activated for users.',
                          )
                        }
                        className={`h-8 px-2.5 rounded-lg text-[11px] font-medium ${
                          track.isActive
                            ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                            : 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {track.isActive ? 'Active' : 'Hidden'}
                      </button>
                      <button
                        type="button"
                        onClick={() => startEdit(track)}
                        aria-label="Edit track"
                        className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      {confirmDeleteId === track.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void deleteTrack(track.id)}
                            className="h-8 px-2.5 rounded-lg bg-red-600 text-white text-[11px] font-medium"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="h-8 px-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px]"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(track.id)}
                          aria-label="Delete track"
                          className="w-8 h-8 rounded-lg bg-red-50 dark:bg-red-950/40 flex items-center justify-center text-red-600 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-950/70"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
