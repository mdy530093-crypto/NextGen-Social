import { useState, useRef, useEffect } from 'react';
import { X, Image as ImageIcon, Video, Globe, Users, Lock, Music, Check, Search } from 'lucide-react';
import { apiFetch, uploadMediaFile, BACKGROUND_STYLES } from '../lib/api.ts';
import { playStoryMusic, stopStoryMusic } from '../lib/audio.ts';
import { Avatar } from './Avatar.tsx';
import type { PostItem, PostVisibility, PublicUser, StoryMusicTrack } from '../types.ts';

interface CreatePostModalProps {
  user: PublicUser;
  onClose: () => void;
  onCreated: (post: PostItem) => void;
}

export function CreatePostModal({ user, onClose, onCreated }: CreatePostModalProps) {
  const [content, setContent] = useState('');
  const [visibility, setVisibility] = useState<PostVisibility>('public');
  const [bgStyle, setBgStyle] = useState('none');
  const [files, setFiles] = useState<Array<{ file: File; preview: string; type: 'image' | 'video' }>>([]);
  const [showMusicPicker, setShowMusicPicker] = useState(false);
  const [musicTracks, setMusicTracks] = useState<StoryMusicTrack[]>([]);
  const [musicLoading, setMusicLoading] = useState(false);
  const [musicSearch, setMusicSearch] = useState('');
  const [selectedMusic, setSelectedMusic] = useState<StoryMusicTrack | null>(null);
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const submittingRef = useRef(false);
  const requestIdRef = useRef<string>(
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `req_${Date.now()}_${Math.random().toString(36).slice(2)}`,
  );

  useEffect(() => {
    setMusicLoading(true);
    apiFetch<{ tracks: StoryMusicTrack[] }>('/api/music?scope=post')
      .then((res) => setMusicTracks(res.tracks || []))
      .catch(() => setMusicTracks([]))
      .finally(() => setMusicLoading(false));
    return () => {
      stopStoryMusic();
    };
  }, []);

  function togglePreview(track: StoryMusicTrack) {
    if (previewingId === track.id) {
      stopStoryMusic();
      setPreviewingId(null);
      return;
    }
    setPreviewingId(track.id);
    playStoryMusic(track);
  }

  function addFiles(selected: FileList | null) {
    if (!selected) return;
    const next = [...files];
    for (const file of Array.from(selected).slice(0, 8 - next.length)) {
      if (!file.type.startsWith('image/') && !file.type.startsWith('video/')) continue;
      next.push({
        file,
        preview: URL.createObjectURL(file),
        type: file.type.startsWith('video/') ? 'video' : 'image',
      });
    }
    setFiles(next);
    if (next.length > 0) setBgStyle('none');
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submittingRef.current || busy) return;
    if (!content.trim() && files.length === 0) {
      setError('Write something or attach a photo or video.');
      return;
    }
    submittingRef.current = true;
    setBusy(true);
    setError('');
    try {
      const uploadedMedia = [];
      for (const item of files) {
        const up = await uploadMediaFile(item.file);
        uploadedMedia.push({
          url: up.url,
          mediaType: up.mediaType === 'video' ? 'video' : 'image',
          mimeType: up.mimeType,
          sizeBytes: up.sizeBytes,
        });
      }
      const res = await apiFetch<{ post: PostItem }>('/api/posts', {
        method: 'POST',
        body: JSON.stringify({
          content: content.trim(),
          backgroundStyle: files.length === 0 && bgStyle !== 'none' ? bgStyle : null,
          visibility,
          media: uploadedMedia,
          musicTrackId: selectedMusic?.id ?? null,
          clientRequestId: requestIdRef.current,
        }),
      });
      stopStoryMusic();
      onCreated(res.post);
      onClose();
    } catch (err) {
      submittingRef.current = false;
      setError(err instanceof Error ? err.message : 'Unable to publish post.');
    } finally {
      setBusy(false);
    }
  }

  const activeBg = BACKGROUND_STYLES.find((b) => b.id === bgStyle)?.className || '';

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 dark:border-slate-800">
          <h3 className="font-display font-bold text-base">Create Post</h3>
          <button
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-4">
          <div className="flex items-center gap-3">
            <Avatar src={user.avatarUrl} name={user.name} size="md" />
            <div>
              <p className="font-semibold text-sm">{user.name}</p>
              <div className="flex items-center gap-1 mt-0.5">
                {visibility === 'public' ? (
                  <Globe className="w-3 h-3 text-slate-500" />
                ) : visibility === 'friends' ? (
                  <Users className="w-3 h-3 text-slate-500" />
                ) : (
                  <Lock className="w-3 h-3 text-slate-500" />
                )}
                <select
                  value={visibility}
                  onChange={(e) => setVisibility(e.target.value as PostVisibility)}
                  className="text-xs bg-slate-100 dark:bg-slate-800 rounded-md px-2 py-0.5 text-slate-700 dark:text-slate-200 focus:outline-none"
                >
                  <option value="public">Public</option>
                  <option value="friends">Friends only</option>
                  <option value="private">Only me</option>
                </select>
              </div>
            </div>
          </div>

          {error && (
            <div className="px-3 py-2 rounded-xl bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <div
            className={`rounded-xl transition-colors ${
              bgStyle !== 'none' && files.length === 0
                ? `${activeBg} p-6 min-h-[180px] flex items-center justify-center`
                : ''
            }`}
          >
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder={`What's on your mind, ${user.name.split(' ')[0]}? Use #hashtags to reach more people.`}
              rows={bgStyle !== 'none' && files.length === 0 ? 3 : 4}
              maxLength={5000}
              className={`w-full resize-none focus:outline-none bg-transparent ${
                bgStyle !== 'none' && files.length === 0
                  ? 'text-white placeholder:text-white/75 text-center text-xl font-display font-semibold'
                  : 'text-sm sm:text-base text-slate-900 dark:text-slate-100 placeholder:text-slate-400'
              }`}
            />
          </div>

          {/* Background text style chooser */}
          {files.length === 0 && (
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-500">Background:</span>
              {BACKGROUND_STYLES.map((style) => (
                <button
                  key={style.id}
                  type="button"
                  title={style.label}
                  onClick={() => setBgStyle(style.id)}
                  className={`w-7 h-7 rounded-lg border ${
                    style.id === 'none'
                      ? 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-600'
                      : `${style.className} border-transparent`
                  } ${bgStyle === style.id ? 'ring-2 ring-offset-2 ring-[#185ADB]' : ''}`}
                />
              ))}
            </div>
          )}

          {/* Media previews */}
          {files.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-56 overflow-y-auto">
              {files.map((item, idx) => (
                <div key={item.preview} className="relative rounded-xl overflow-hidden aspect-square bg-slate-900">
                  {item.type === 'video' ? (
                    <video src={item.preview} className="w-full h-full object-cover" muted />
                  ) : (
                    <img src={item.preview} alt="Attachment" className="w-full h-full object-cover" />
                  )}
                  <button
                    type="button"
                    onClick={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                    className="absolute top-1.5 right-1.5 p-1 rounded-full bg-black/60 text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Selected Music Preview Chip */}
          {selectedMusic && (
            <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#185ADB]/10 text-[#185ADB] dark:text-sky-300 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <Music className="w-3.5 h-3.5 shrink-0" />
                <span className="font-semibold truncate">{selectedMusic.title}</span>
                <span className="opacity-75 truncate">· {selectedMusic.artist}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  stopStoryMusic();
                  setPreviewingId(null);
                  setSelectedMusic(null);
                }}
                aria-label="Remove music"
                className="p-0.5 rounded hover:bg-[#185ADB]/20"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Admin-Curated Music Picker */}
          {showMusicPicker && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 p-2.5 space-y-2">
              <div className="flex items-center justify-between px-1">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Add Music to Post
                </span>
                <span className="text-[10px] text-slate-400">{musicTracks.length} tracks</span>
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
              <div className="max-h-36 overflow-y-auto space-y-1">
                {musicTracks
                  .filter((track) => {
                    const q = musicSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      track.title.toLowerCase().includes(q) ||
                      track.artist.toLowerCase().includes(q) ||
                      (track.category || '').toLowerCase().includes(q)
                    );
                  })
                  .map((track) => {
                    const active = selectedMusic?.id === track.id;
                    const playing = previewingId === track.id;
                    return (
                      <div
                        key={track.id}
                        onClick={() => setSelectedMusic(active ? null : track)}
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
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              togglePreview(track);
                            }}
                            className={`px-2 py-0.5 rounded text-[10px] font-medium ${
                              active
                                ? 'bg-white/20 text-white'
                                : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                            }`}
                          >
                            {playing ? 'Stop' : 'Play'}
                          </button>
                          {active && <Check className="w-3.5 h-3.5" />}
                        </div>
                      </div>
                    );
                  })}
                {!musicLoading && musicTracks.length === 0 && (
                  <p className="text-[11px] text-slate-500 text-center py-2">
                    No post music added by admin yet.
                  </p>
                )}
                {musicLoading && (
                  <p className="text-[11px] text-slate-500 text-center py-2">Loading music...</p>
                )}
              </div>
            </div>
          )}

          {/* Add to post bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-400">Add to post</span>
            <div className="flex items-center gap-1.5">
              <input
                ref={fileRef}
                type="file"
                multiple
                accept="image/*,video/*"
                className="hidden"
                onChange={(e) => addFiles(e.target.files)}
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400"
              >
                <ImageIcon className="w-4 h-4" /> Photos
              </button>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium flex items-center gap-1.5 text-rose-600 dark:text-rose-400"
              >
                <Video className="w-4 h-4" /> Video
              </button>
              <button
                type="button"
                onClick={() => setShowMusicPicker((v) => !v)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 ${
                  selectedMusic || showMusicPicker
                    ? 'bg-[#185ADB]/15 text-[#185ADB] dark:text-sky-400'
                    : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-[#185ADB] dark:text-sky-400'
                }`}
              >
                <Music className="w-4 h-4" /> Music
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={busy || (!content.trim() && files.length === 0)}
            className="w-full h-11 rounded-xl bg-[#185ADB] hover:bg-[#1348B3] text-white text-sm font-medium transition-colors disabled:opacity-50"
          >
            {busy ? 'Publishing...' : 'Publish Post'}
          </button>
        </form>
      </div>
    </div>
  );
}
