import { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Pause, Loader2, AlertCircle } from 'lucide-react';
import { claimActiveVoicePlayer, releaseActiveVoicePlayer } from '../lib/audio.ts';

interface VoiceMessagePlayerProps {
  src: string;
  durationSec?: number;
  waveform?: number[];
  isMine?: boolean;
}

const DEFAULT_BARS = [
  0.28, 0.52, 0.72, 0.4, 0.85, 0.62, 0.35, 0.9, 0.68, 0.48, 0.78, 0.42, 0.94, 0.58,
  0.32, 0.76, 0.5, 0.84, 0.46, 0.66, 0.38, 0.74, 0.54, 0.3, 0.62, 0.44, 0.28, 0.4,
];

function formatAudioTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function VoiceMessagePlayer({
  src,
  durationSec = 0,
  waveform,
  isMine = false,
}: VoiceMessagePlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(durationSec > 0 ? durationSec : 0);

  const bars = useMemo(() => {
    if (waveform && waveform.length >= 10) {
      return waveform.slice(0, 32).map((v) => Math.max(0.15, Math.min(1, v)));
    }
    return DEFAULT_BARS;
  }, [waveform]);

  const stopSelf = useRef(() => {
    const a = audioRef.current;
    if (a) {
      a.pause();
    }
    setPlaying(false);
  });

  useEffect(() => {
    const stopFn = stopSelf.current;
    return () => {
      releaseActiveVoicePlayer(stopFn);
      if (audioRef.current) {
        audioRef.current.pause();
      }
    };
  }, []);

  async function togglePlay() {
    const audio = audioRef.current;
    if (!audio) return;
    setError('');
    if (playing) {
      audio.pause();
      setPlaying(false);
      releaseActiveVoicePlayer(stopSelf.current);
      return;
    }
    claimActiveVoicePlayer(stopSelf.current);
    setLoading(true);
    try {
      await audio.play();
      setPlaying(true);
    } catch {
      setError('Unable to play audio.');
      setPlaying(false);
      releaseActiveVoicePlayer(stopSelf.current);
    } finally {
      setLoading(false);
    }
  }

  function handleSeek(idx: number) {
    const audio = audioRef.current;
    const total = duration > 0 ? duration : audio?.duration || 0;
    if (!audio || !Number.isFinite(total) || total <= 0) return;
    const target = ((idx + 0.5) / bars.length) * total;
    audio.currentTime = Math.max(0, Math.min(total, target));
    setCurrentTime(audio.currentTime);
  }

  const totalDur = duration > 0 ? duration : 0;
  const progress = totalDur > 0 ? Math.min(1, currentTime / totalDur) : 0;

  return (
    <div className="min-w-[210px] max-w-[260px] flex items-center gap-2.5 py-0.5">
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onWaiting={() => setLoading(true)}
        onCanPlay={() => setLoading(false)}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onEnded={() => {
          setPlaying(false);
          setCurrentTime(0);
          releaseActiveVoicePlayer(stopSelf.current);
        }}
        onError={() => {
          setLoading(false);
          setPlaying(false);
          setError('Audio unavailable');
          releaseActiveVoicePlayer(stopSelf.current);
        }}
      />

      <button
        type="button"
        onClick={() => void togglePlay()}
        aria-label={playing ? 'Pause voice message' : 'Play voice message'}
        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-colors ${
          isMine
            ? 'bg-white/20 hover:bg-white/30 text-white'
            : 'bg-[#185ADB] hover:bg-[#1348B3] text-white'
        }`}
      >
        {loading ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : playing ? (
          <Pause className="w-4 h-4 fill-current" />
        ) : (
          <Play className="w-4 h-4 fill-current ml-0.5" />
        )}
      </button>

      <div className="flex-1 min-w-0 space-y-1">
        {error ? (
          <p className="text-[11px] flex items-center gap-1 opacity-90">
            <AlertCircle className="w-3 h-3 shrink-0" /> {error}
          </p>
        ) : (
          <div
            className="h-7 flex items-center gap-[2px] cursor-pointer select-none"
            role="slider"
            aria-label="Seek voice message"
            aria-valuemin={0}
            aria-valuemax={Math.round(totalDur)}
            aria-valuenow={Math.round(currentTime)}
          >
            {bars.map((amp, i) => {
              const barPct = (i + 0.5) / bars.length;
              const filled = barPct <= progress;
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => handleSeek(i)}
                  className="flex-1 h-full flex items-center justify-center"
                  aria-label={`Seek to ${Math.round(barPct * 100)}%`}
                >
                  <span
                    className={`w-full rounded-full transition-colors ${
                      filled
                        ? isMine
                          ? 'bg-white'
                          : 'bg-[#185ADB]'
                        : isMine
                        ? 'bg-white/35'
                        : 'bg-slate-300 dark:bg-slate-600'
                    }`}
                    style={{ height: `${Math.round(amp * 100)}%` }}
                  />
                </button>
              );
            })}
          </div>
        )}
        <div className="flex items-center justify-between text-[10px] font-mono tabular-nums opacity-80 leading-none">
          <span>{formatAudioTime(playing || currentTime > 0 ? currentTime : totalDur)}</span>
          <span>{playing ? 'Playing' : 'Voice'}</span>
        </div>
      </div>
    </div>
  );
}
