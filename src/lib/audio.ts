import type { RingtoneId, StoryMusicTrack } from '../types.ts';

// Built-in synthesized royalty-free Story music loops (zero external URL failures)
export const STORY_MUSIC_LIBRARY: StoryMusicTrack[] = [
  {
    id: 'none',
    title: 'No Music',
    artist: 'Silent',
    durationSec: 0,
  },
  {
    id: 'cobalt_horizon',
    title: 'Cobalt Horizon',
    artist: 'NextGen Ambient',
    durationSec: 30,
    bpm: 92,
    scaleNotes: [261.63, 329.63, 392.0, 493.88, 392.0, 329.63, 293.66, 392.0],
  },
  {
    id: 'golden_hour',
    title: 'Golden Hour Pulse',
    artist: 'Studio Lo-Fi',
    durationSec: 30,
    bpm: 84,
    scaleNotes: [293.66, 349.23, 440.0, 523.25, 440.0, 349.23, 261.63, 329.63],
  },
  {
    id: 'dhaka_nights',
    title: 'Dhaka Midnight Breeze',
    artist: 'Acoustic Flow',
    durationSec: 30,
    bpm: 76,
    scaleNotes: [220.0, 261.63, 329.63, 392.0, 329.63, 293.66, 261.63, 246.94],
  },
  {
    id: 'electric_sky',
    title: 'Electric Sky',
    artist: 'Synth Wave',
    durationSec: 30,
    bpm: 112,
    scaleNotes: [329.63, 392.0, 493.88, 587.33, 659.25, 493.88, 440.0, 392.0],
  },
  {
    id: 'rain_window',
    title: 'Rain on Window',
    artist: 'Soft Piano',
    durationSec: 30,
    bpm: 68,
    scaleNotes: [246.94, 293.66, 369.99, 440.0, 369.99, 329.63, 293.66, 246.94],
  },
];

let activeAudioCtx: AudioContext | null = null;
let activeTimer: ReturnType<typeof setInterval> | null = null;
let activeHtmlAudio: HTMLAudioElement | null = null;
let activeMusicKey: string | null = null;
const activeMusicListeners = new Set<(key: string | null) => void>();

function notifyActiveMusic(key: string | null): void {
  activeMusicKey = key;
  for (const fn of activeMusicListeners) {
    fn(key);
  }
}

export function getActiveMusicKey(): string | null {
  return activeMusicKey;
}

export function subscribeActiveMusic(listener: (key: string | null) => void): () => void {
  activeMusicListeners.add(listener);
  return () => {
    activeMusicListeners.delete(listener);
  };
}

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext ||
    null
  );
}

export function stopStoryMusic(): void {
  if (activeTimer) {
    clearInterval(activeTimer);
    activeTimer = null;
  }
  if (activeHtmlAudio) {
    activeHtmlAudio.pause();
    activeHtmlAudio.currentTime = 0;
    activeHtmlAudio = null;
  }
  if (activeAudioCtx) {
    void activeAudioCtx.close().catch(() => {});
    activeAudioCtx = null;
  }
  if (activeMusicKey !== null) {
    notifyActiveMusic(null);
  }
}

export function playMusicWithKey(key: string, track: StoryMusicTrack | null | undefined): void {
  playStoryMusic(track);
  if (track && track.id !== 'none') {
    notifyActiveMusic(key);
  }
}

export function playStoryMusic(track: StoryMusicTrack | null | undefined): void {
  stopStoryMusic();
  if (!track || track.id === 'none') return;

  if (track.audioUrl) {
    try {
      const audio = new Audio(track.audioUrl);
      audio.loop = true;
      audio.volume = 0.6;
      audio.addEventListener('error', () => {
        if (activeHtmlAudio === audio) stopStoryMusic();
      });
      void audio.play().catch(() => {});
      activeHtmlAudio = audio;
    } catch {
      // Autoplay may be blocked before gesture
    }
    return;
  }

  if (!track.scaleNotes || track.scaleNotes.length === 0) return;

  try {
    const AudioCtx = getAudioContextCtor();
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    activeAudioCtx = ctx;
    const notes = track.scaleNotes;
    const stepMs = Math.round((60 / (track.bpm || 88)) * 1000 * 0.75);
    let idx = 0;

    const triggerNote = () => {
      if (!activeAudioCtx || activeAudioCtx.state === 'closed') return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const sub = ctx.createOscillator();
      const gain = ctx.createGain();
      const freq = notes[idx % notes.length];
      idx += 1;

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      sub.type = 'triangle';
      sub.frequency.setValueAtTime(freq * 0.5, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.06, now + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + stepMs / 1000 + 0.3);

      osc.connect(gain);
      sub.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      sub.start(now);
      osc.stop(now + stepMs / 1000 + 0.35);
      sub.stop(now + stepMs / 1000 + 0.35);
    };

    triggerNote();
    activeTimer = setInterval(triggerNote, stepMs);
  } catch {
    // Web Audio unavailable
  }
}

export function playNotificationChime(): void {
  try {
    const AudioCtx = getAudioContextCtor();
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, now);
    osc.frequency.setValueAtTime(880, now + 0.09);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.08, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.26);
    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 350);
  } catch {
    // Ignore audio errors
  }
}

// ============================================================================
// SINGLE-ACTIVE VOICE MESSAGE PLAYBACK COORDINATOR
// ============================================================================
let activeVoiceStopFn: (() => void) | null = null;
let visibilityBound = false;

function ensureVisibilityListener() {
  if (visibilityBound || typeof document === 'undefined') return;
  visibilityBound = true;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && activeVoiceStopFn) {
      activeVoiceStopFn();
      activeVoiceStopFn = null;
    }
  });
}

export function claimActiveVoicePlayer(stopFn: () => void): void {
  ensureVisibilityListener();
  if (activeVoiceStopFn && activeVoiceStopFn !== stopFn) {
    activeVoiceStopFn();
  }
  activeVoiceStopFn = stopFn;
}

export function releaseActiveVoicePlayer(stopFn: () => void): void {
  if (activeVoiceStopFn === stopFn) {
    activeVoiceStopFn = null;
  }
}

export function stopAllVoicePlayback(): void {
  if (activeVoiceStopFn) {
    activeVoiceStopFn();
    activeVoiceStopFn = null;
  }
}

// ============================================================================
// INCOMING RINGTONE & OUTGOING RINGBACK ENGINE
// ============================================================================
let ringCtx: AudioContext | null = null;
let ringInterval: ReturnType<typeof setInterval> | null = null;
let vibInterval: ReturnType<typeof setInterval> | null = null;

export function stopCallRingtone(): void {
  if (ringInterval) {
    clearInterval(ringInterval);
    ringInterval = null;
  }
  if (vibInterval) {
    clearInterval(vibInterval);
    vibInterval = null;
  }
  if (typeof navigator !== 'undefined' && navigator.vibrate) {
    try {
      navigator.vibrate(0);
    } catch {
      // Ignore
    }
  }
  if (ringCtx) {
    void ringCtx.close().catch(() => {});
    ringCtx = null;
  }
}

export function playIncomingRingtone(options: {
  ringtoneId?: RingtoneId;
  volume?: number;
  vibrate?: boolean;
  soundEnabled?: boolean;
}): void {
  stopCallRingtone();
  const {
    ringtoneId = 'classic',
    volume = 0.75,
    vibrate = true,
    soundEnabled = true,
  } = options;

  if (vibrate && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    const buzz = () => {
      try {
        navigator.vibrate([450, 200, 450, 700]);
      } catch {
        // Ignore blocked vibrate
      }
    };
    buzz();
    vibInterval = setInterval(buzz, 2000);
  }

  if (!soundEnabled || ringtoneId === 'silent' || volume <= 0) return;

  const AudioCtx = getAudioContextCtor();
  if (!AudioCtx) return;

  try {
    const ctx = new AudioCtx();
    ringCtx = ctx;
    const vol = Math.min(1, Math.max(0.05, volume)) * 0.22;

    const triggerPattern = () => {
      if (!ringCtx || ringCtx.state === 'closed') return;
      if (ringCtx.state === 'suspended') {
        void ringCtx.resume().catch(() => {});
      }
      const now = ctx.currentTime;

      const scheduleTone = (freq: number, startOffset: number, dur: number, type: OscillatorType = 'sine') => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now + startOffset);
        gain.gain.setValueAtTime(0.0001, now + startOffset);
        gain.gain.exponentialRampToValueAtTime(vol, now + startOffset + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + startOffset);
        osc.stop(now + startOffset + dur + 0.02);
      };

      if (ringtoneId === 'classic') {
        scheduleTone(523.25, 0, 0.22);
        scheduleTone(659.25, 0.12, 0.22);
        scheduleTone(783.99, 0.26, 0.28);
        scheduleTone(659.25, 0.65, 0.2);
        scheduleTone(783.99, 0.8, 0.35);
      } else if (ringtoneId === 'pulse') {
        scheduleTone(440, 0, 0.18, 'triangle');
        scheduleTone(440, 0.25, 0.18, 'triangle');
        scheduleTone(554.37, 0.55, 0.25, 'triangle');
      } else {
        scheduleTone(659.25, 0, 0.25);
        scheduleTone(987.77, 0.18, 0.38);
      }
    };

    triggerPattern();
    ringInterval = setInterval(triggerPattern, 2200);
  } catch {
    // Autoplay policy may block until gesture
  }
}

export function playOutgoingRingback(volume = 0.4): void {
  stopCallRingtone();
  const AudioCtx = getAudioContextCtor();
  if (!AudioCtx) return;

  try {
    const ctx = new AudioCtx();
    ringCtx = ctx;
    const vol = Math.min(1, Math.max(0.05, volume)) * 0.08;

    const trigger = () => {
      if (!ringCtx || ringCtx.state === 'closed') return;
      const now = ctx.currentTime;
      for (const freq of [440, 480]) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(vol, now + 0.05);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.0);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 1.05);
      }
    };

    trigger();
    ringInterval = setInterval(trigger, 3200);
  } catch {
    // Ignore
  }
}

// ============================================================================
// MICROPHONE FORMAT & PERMISSION HELPERS
// ============================================================================
export function pickSupportedAudioMime(): { mimeType: string; ext: string } {
  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: 'audio/webm', ext: 'webm' };
  }
  const candidates: Array<{ mimeType: string; ext: string }> = [
    { mimeType: 'audio/webm;codecs=opus', ext: 'webm' },
    { mimeType: 'audio/ogg;codecs=opus', ext: 'ogg' },
    { mimeType: 'audio/mp4', ext: 'm4a' },
    { mimeType: 'audio/aac', ext: 'aac' },
    { mimeType: 'audio/webm', ext: 'webm' },
  ];
  for (const c of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(c.mimeType)) return c;
    } catch {
      // Skip unsupported
    }
  }
  return { mimeType: 'audio/webm', ext: 'webm' };
}

export async function queryMicrophonePermission(): Promise<'granted' | 'denied' | 'prompt' | 'unknown'> {
  try {
    if (!navigator.permissions?.query) return 'unknown';
    const res = await navigator.permissions.query({ name: 'microphone' as PermissionName });
    if (res.state === 'granted' || res.state === 'denied' || res.state === 'prompt') {
      return res.state;
    }
    return 'unknown';
  } catch {
    return 'unknown';
  }
}
