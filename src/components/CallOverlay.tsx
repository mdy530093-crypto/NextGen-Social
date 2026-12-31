import { useEffect, useRef, useState } from 'react';
import {
  Phone,
  PhoneOff,
  Video,
  VideoOff,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Bluetooth,
  AlertCircle,
  Wifi,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import {
  playIncomingRingtone,
  playOutgoingRingback,
  stopCallRingtone,
} from '../lib/audio.ts';
import { Avatar } from './Avatar.tsx';
import type { MessengerSettings } from '../types.ts';

export interface ActiveCallSession {
  callId?: string;
  direction: 'outgoing' | 'incoming';
  conversationId: string;
  peerUserId: string;
  peerName: string;
  peerAvatar: string;
  callType: 'audio' | 'video';
  offer?: RTCSessionDescriptionInit;
}

interface CallOverlayProps {
  session: ActiveCallSession;
  audioSettings?: Partial<MessengerSettings> | null;
  sendSignal: (event: string, payload: Record<string, unknown>) => void;
  incomingSignal: { event: string; payload: Record<string, unknown> } | null;
  onClose: () => void;
}

const FALLBACK_RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

type CallStatus =
  | 'calling'
  | 'ringing'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'unavailable'
  | 'ended';

export function CallOverlay({
  session,
  audioSettings,
  sendSignal,
  incomingSignal,
  onClose,
}: CallOverlayProps) {
  const [status, setStatus] = useState<CallStatus>(
    session.direction === 'incoming' ? 'ringing' : 'calling',
  );
  const [statusDetail, setStatusDetail] = useState('');
  const [durationSec, setDurationSec] = useState(0);
  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(session.callType === 'audio');
  const [speakerMode, setSpeakerMode] = useState<'speaker' | 'earpiece'>(
    audioSettings?.speakerPreference || 'speaker',
  );
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [audioOutputs, setAudioOutputs] = useState<MediaDeviceInfo[]>([]);
  const [selectedSinkId, setSelectedSinkId] = useState('');
  const [showDeviceMenu, setShowDeviceMenu] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [permissionDenied, setPermissionDenied] = useState(false);

  const callIdRef = useRef<string>(session.callId || '');
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const startedAtRef = useRef<number | null>(null);
  const loggedRef = useRef(false);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const ringTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rtcConfigRef = useRef<RTCConfiguration>(FALLBACK_RTC_CONFIG);
  const iceRestartTriedRef = useRef(false);

  function cleanupAll() {
    stopCallRingtone();
    if (ringTimeoutRef.current) {
      clearTimeout(ringTimeoutRef.current);
      ringTimeoutRef.current = null;
    }
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
  }

  async function logCall(finalStatus: 'answered' | 'missed' | 'rejected' | 'ended') {
    if (loggedRef.current) return;
    loggedRef.current = true;
    const secs = startedAtRef.current
      ? Math.floor((Date.now() - startedAtRef.current) / 1000)
      : durationSec;
    try {
      await apiFetch('/api/calls/log', {
        method: 'POST',
        body: JSON.stringify({
          conversationId: session.conversationId,
          receiverId: session.peerUserId,
          callType: session.callType,
          status: finalStatus,
          durationSec: secs,
        }),
      });
    } catch {
      // Non-fatal
    }
  }

  async function refreshAudioOutputs() {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const outs = devices.filter((d) => d.kind === 'audiooutput');
      setAudioOutputs(outs);
      if (audioSettings?.bluetoothPreferred) {
        const bt = outs.find((d) => /bluetooth|headset|airpod|buds|hands-free/i.test(d.label));
        if (bt && bt.deviceId) {
          void applySinkId(bt.deviceId);
        }
      }
    } catch {
      // Ignore enumerate failure
    }
  }

  async function applySinkId(sinkId: string) {
    setSelectedSinkId(sinkId);
    setShowDeviceMenu(false);
    const applyTo = async (el: HTMLMediaElement | null) => {
      if (!el) return;
      const sinkEl = el as HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> };
      if (typeof sinkEl.setSinkId === 'function') {
        try {
          await sinkEl.setSinkId(sinkId);
        } catch {
          // Device routing unsupported on this browser
        }
      }
    };
    await applyTo(remoteAudioRef.current);
    await applyTo(remoteVideoRef.current);
  }

  async function loadRtcConfig(): Promise<RTCConfiguration> {
    try {
      const res = await apiFetch<{ iceServers: RTCIceServer[] }>('/api/calls/rtc-config');
      if (Array.isArray(res.iceServers) && res.iceServers.length > 0) {
        rtcConfigRef.current = { iceServers: res.iceServers };
      }
    } catch {
      rtcConfigRef.current = FALLBACK_RTC_CONFIG;
    }
    return rtcConfigRef.current;
  }

  function createPeerConnection(): RTCPeerConnection {
    const pc = new RTCPeerConnection(rtcConfigRef.current);
    pc.onicecandidate = (e) => {
      if (e.candidate) {
        sendSignal('call:ice', {
          callId: callIdRef.current,
          toUserId: session.peerUserId,
          conversationId: session.conversationId,
          candidate: e.candidate.toJSON(),
        });
      }
    };
    pc.ontrack = (e) => {
      const stream = e.streams[0];
      if (!stream) return;
      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = stream;
      }
      if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = stream;
        void remoteAudioRef.current.play().catch(() => {});
      }
    };
    pc.oniceconnectionstatechange = () => {
      const st = pc.iceConnectionState;
      if (st === 'connected' || st === 'completed') {
        stopCallRingtone();
        iceRestartTriedRef.current = false;
        setStatus('connected');
        setStatusDetail('');
        if (!startedAtRef.current) startedAtRef.current = Date.now();
        void refreshAudioOutputs();
      } else if (st === 'disconnected') {
        setStatus('reconnecting');
        setStatusDetail('Network unstable — trying to reconnect...');
        if (!iceRestartTriedRef.current && typeof pc.restartIce === 'function') {
          iceRestartTriedRef.current = true;
          try {
            pc.restartIce();
          } catch {
            // Ignore
          }
        }
      } else if (st === 'failed') {
        setErrorMsg('Call connection lost due to network error.');
        endCall('ended');
      }
    };
    pcRef.current = pc;
    return pc;
  }

  async function acquireMedia(): Promise<MediaStream | null> {
    if (!navigator.mediaDevices?.getUserMedia) {
      setPermissionDenied(true);
      setErrorMsg('Microphone access is unavailable in this browser.');
      return null;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: session.callType === 'video' ? { facingMode: 'user' } : false,
      });
      setPermissionDenied(false);
      localStreamRef.current = stream;
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
      }
      return stream;
    } catch {
      setPermissionDenied(true);
      setErrorMsg(
        session.callType === 'video'
          ? 'Camera or Microphone permission denied. Enable it in browser/Android Settings to call.'
          : 'Microphone permission denied. Enable Microphone in browser/Android Settings to call.',
      );
      return null;
    }
  }

  // Ringtone + background notification for incoming call
  useEffect(() => {
    if (session.direction !== 'incoming' || status !== 'ringing') return;
    playIncomingRingtone({
      soundEnabled: audioSettings?.incomingCallSound !== false,
      ringtoneId: audioSettings?.ringtoneId || 'classic',
      volume: audioSettings?.ringtoneVolume ?? 0.75,
      vibrate: audioSettings?.vibrationEnabled !== false,
    });

    if (
      document.hidden &&
      typeof Notification !== 'undefined' &&
      Notification.permission === 'granted'
    ) {
      try {
        new Notification(`Incoming ${session.callType === 'video' ? 'Video' : 'Voice'} Call`, {
          body: `${session.peerName} is calling you on NextGen Social`,
          tag: `call_${session.callId || session.peerUserId}`,
        });
      } catch {
        // Ignore notification error
      }
    }

    return () => {
      stopCallRingtone();
    };
  }, [session.direction, status]);

  // Start outgoing call offer
  useEffect(() => {
    if (session.direction !== 'outgoing') return;
    let cancelled = false;
    (async () => {
      await loadRtcConfig();
      const stream = await acquireMedia();
      if (!stream || cancelled) return;
      const pc = createPeerConnection();
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));
      const offer = await pc.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: session.callType === 'video' });
      await pc.setLocalDescription(offer);
      playOutgoingRingback(0.35);
      sendSignal('call:offer', {
        toUserId: session.peerUserId,
        conversationId: session.conversationId,
        callType: session.callType,
        offer,
      });

      // 35s ring timeout so unanswered calls cleanly become missed
      ringTimeoutRef.current = setTimeout(() => {
        if (!startedAtRef.current) {
          setStatusDetail('No answer');
          endCall('missed');
        }
      }, 35_000);
    })();
    return () => {
      cancelled = true;
      cleanupAll();
    };
  }, []);

  // Handle incoming signaling events
  useEffect(() => {
    if (!incomingSignal) return;
    const { event, payload } = incomingSignal;
    if (String(payload['fromUserId']) !== session.peerUserId) return;

    if (event === 'call:ringing' && payload['callId']) {
      callIdRef.current = String(payload['callId']);
    } else if (event === 'call:unavailable') {
      stopCallRingtone();
      if (ringTimeoutRef.current) clearTimeout(ringTimeoutRef.current);
      loggedRef.current = true; // Server already logged offline missed call
      setStatus('unavailable');
      setStatusDetail(String(payload['reason'] || 'User is currently offline.'));
      cleanupAll();
      setTimeout(onClose, 2600);
    } else if (event === 'call:answer' && payload['answer'] && pcRef.current) {
      stopCallRingtone();
      if (ringTimeoutRef.current) clearTimeout(ringTimeoutRef.current);
      setStatus('connecting');
      void pcRef.current
        .setRemoteDescription(new RTCSessionDescription(payload['answer'] as RTCSessionDescriptionInit))
        .then(async () => {
          for (const c of pendingIceRef.current) {
            await pcRef.current?.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
          }
          pendingIceRef.current = [];
        })
        .catch(() => {
          setErrorMsg('Failed to finalize audio connection.');
        });
    } else if (event === 'call:ice' && payload['candidate']) {
      const candidate = payload['candidate'] as RTCIceCandidateInit;
      if (pcRef.current && pcRef.current.remoteDescription) {
        void pcRef.current.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
      } else {
        pendingIceRef.current.push(candidate);
      }
    } else if (event === 'call:reject' || event === 'call:end' || event === 'call:busy') {
      stopCallRingtone();
      if (ringTimeoutRef.current) clearTimeout(ringTimeoutRef.current);
      setStatus('ended');
      setStatusDetail(
        event === 'call:reject'
          ? 'Call declined'
          : event === 'call:busy'
          ? 'User is busy on another call'
          : 'Call ended',
      );
      cleanupAll();
      void logCall(event === 'call:reject' ? 'rejected' : 'ended');
      setTimeout(onClose, 900);
    }
  }, [incomingSignal]);

  // Call duration timer
  useEffect(() => {
    if (status !== 'connected') return;
    const timer = setInterval(() => {
      if (startedAtRef.current) {
        setDurationSec(Math.floor((Date.now() - startedAtRef.current) / 1000));
      } else {
        setDurationSec((s) => s + 1);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [status]);

  async function acceptIncoming() {
    stopCallRingtone();
    await loadRtcConfig();
    const stream = await acquireMedia();
    if (!stream || !session.offer) return;
    setStatus('connecting');
    const pc = createPeerConnection();
    stream.getTracks().forEach((t) => pc.addTrack(t, stream));
    await pc.setRemoteDescription(new RTCSessionDescription(session.offer));
    for (const c of pendingIceRef.current) {
      await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
    }
    pendingIceRef.current = [];
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    sendSignal('call:answer', {
      callId: callIdRef.current,
      toUserId: session.peerUserId,
      conversationId: session.conversationId,
      answer,
    });
    void refreshAudioOutputs();
  }

  function rejectIncoming() {
    sendSignal('call:reject', {
      callId: callIdRef.current,
      toUserId: session.peerUserId,
      conversationId: session.conversationId,
    });
    cleanupAll();
    void logCall('rejected');
    onClose();
  }

  function endCall(reason: 'ended' | 'missed' = 'ended') {
    sendSignal('call:end', {
      callId: callIdRef.current,
      toUserId: session.peerUserId,
      conversationId: session.conversationId,
    });
    setStatus('ended');
    cleanupAll();
    void logCall(startedAtRef.current ? 'ended' : reason);
    setTimeout(onClose, 500);
  }

  function toggleMic() {
    const next = !micMuted;
    setMicMuted(next);
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
  }

  function toggleCam() {
    const next = !camOff;
    setCamOff(next);
    localStreamRef.current?.getVideoTracks().forEach((t) => {
      t.enabled = !next;
    });
  }

  function toggleSpeaker() {
    if (speakerMuted) {
      setSpeakerMuted(false);
      if (remoteAudioRef.current) remoteAudioRef.current.muted = false;
      if (remoteVideoRef.current) remoteVideoRef.current.muted = false;
      setSpeakerMode('speaker');
      return;
    }
    const nextMode = speakerMode === 'speaker' ? 'earpiece' : 'speaker';
    setSpeakerMode(nextMode);
    if (remoteAudioRef.current) {
      remoteAudioRef.current.volume = nextMode === 'speaker' ? 1.0 : 0.45;
    }
  }

  const mins = String(Math.floor(durationSec / 60)).padStart(2, '0');
  const secs = String(durationSec % 60).padStart(2, '0');

  return (
    <div className="fixed inset-0 z-[70] bg-slate-950/95 backdrop-blur-md flex flex-col items-center justify-between p-6 text-white">
      <audio ref={remoteAudioRef} autoPlay playsInline />

      {/* Top info */}
      <div className="text-center space-y-1.5 mt-4">
        <p className="text-[11px] uppercase tracking-widest text-white/60">
          {session.callType === 'video' ? 'Video Call' : 'Voice Call'}
        </p>
        <h3 className="font-display font-bold text-2xl">{session.peerName}</h3>
        <p className="text-sm text-white/80 font-mono tabular-nums flex items-center justify-center gap-1.5">
          {status === 'connected' && <Wifi className="w-3.5 h-3.5 text-emerald-400" />}
          {status === 'calling'
            ? 'Calling...'
            : status === 'ringing'
            ? 'Incoming call...'
            : status === 'connecting'
            ? 'Connecting audio...'
            : status === 'reconnecting'
            ? 'Reconnecting...'
            : status === 'unavailable'
            ? 'Unavailable'
            : status === 'connected'
            ? `${mins}:${secs}`
            : 'Call ended'}
        </p>
        {statusDetail && <p className="text-xs text-amber-300 max-w-xs mx-auto">{statusDetail}</p>}
        {errorMsg && (
          <div className="max-w-sm mx-auto mt-2 px-3 py-2 rounded-xl bg-rose-950/70 border border-rose-700/60 text-xs text-rose-200 flex items-start gap-2 text-left">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <p>{errorMsg}</p>
              {permissionDenied && (
                <p className="text-[11px] text-rose-300/90 mt-1">
                  Android: Settings → Apps → Browser / NextGen Social → Permissions → Microphone → Allow.
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Center video / avatar */}
      <div className="relative w-full max-w-2xl flex-1 my-5 rounded-3xl overflow-hidden bg-slate-900/70 flex items-center justify-center border border-white/10">
        {session.callType === 'video' ? (
          <>
            <video ref={remoteVideoRef} autoPlay playsInline className="w-full h-full object-cover" />
            <video
              ref={localVideoRef}
              autoPlay
              playsInline
              muted
              className="w-28 sm:w-36 aspect-[3/4] object-cover rounded-2xl border border-white/25 absolute bottom-4 right-4 bg-slate-800"
            />
          </>
        ) : (
          <div className="flex flex-col items-center gap-3">
            <Avatar src={session.peerAvatar} name={session.peerName} size="xl" />
            <p className="text-xs text-white/60">
              {status === 'connected'
                ? speakerMode === 'speaker'
                  ? 'Speaker On'
                  : 'Earpiece Volume'
                : status === 'ringing'
                ? audioSettings?.incomingCallSound === false || audioSettings?.ringtoneId === 'silent'
                  ? 'Silent Ring'
                  : 'Ringing...'
                : ''}
            </p>
          </div>
        )}

        {/* Audio Output / Bluetooth picker */}
        {showDeviceMenu && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 w-64 rounded-2xl bg-slate-900 border border-white/15 shadow-2xl p-2 text-xs space-y-1 z-10">
            <p className="px-2 py-1 text-[10px] uppercase tracking-wider text-white/50">Audio Route</p>
            {audioOutputs.length === 0 ? (
              <p className="px-2 py-2 text-white/60">
                Using system default speaker / Bluetooth device.
              </p>
            ) : (
              audioOutputs.map((dev, i) => (
                <button
                  key={dev.deviceId || i}
                  type="button"
                  onClick={() => void applySinkId(dev.deviceId)}
                  className={`w-full text-left px-2.5 py-2 rounded-lg truncate ${
                    selectedSinkId === dev.deviceId
                      ? 'bg-[#185ADB] text-white'
                      : 'hover:bg-white/10 text-white/90'
                  }`}
                >
                  {dev.label || `Audio Output ${i + 1}`}
                </button>
              ))
            )}
          </div>
        )}
      </div>

      {/* Controls */}
      <div className="flex items-center gap-3 sm:gap-4 mb-3">
        {status === 'ringing' ? (
          <>
            <button
              onClick={rejectIncoming}
              aria-label="Reject call"
              className="w-14 h-14 rounded-full bg-rose-600 hover:bg-rose-700 flex items-center justify-center"
            >
              <PhoneOff className="w-6 h-6" />
            </button>
            <button
              onClick={() => void acceptIncoming()}
              aria-label="Accept call"
              className="w-14 h-14 rounded-full bg-emerald-600 hover:bg-emerald-700 flex items-center justify-center"
            >
              {session.callType === 'video' ? <Video className="w-6 h-6" /> : <Phone className="w-6 h-6" />}
            </button>
          </>
        ) : (
          <>
            <button
              onClick={toggleMic}
              aria-label={micMuted ? 'Unmute microphone' : 'Mute microphone'}
              title={micMuted ? 'Unmute' : 'Mute'}
              className={`w-12 h-12 rounded-full flex items-center justify-center ${
                micMuted ? 'bg-rose-600' : 'bg-white/15 hover:bg-white/25'
              }`}
            >
              {micMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>
            {session.callType === 'video' && (
              <button
                onClick={toggleCam}
                aria-label={camOff ? 'Turn camera on' : 'Turn camera off'}
                className={`w-12 h-12 rounded-full flex items-center justify-center ${
                  camOff ? 'bg-rose-600' : 'bg-white/15 hover:bg-white/25'
                }`}
              >
                {camOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
              </button>
            )}
            <button
              onClick={toggleSpeaker}
              aria-label={speakerMode === 'speaker' ? 'Switch to earpiece volume' : 'Switch to speaker'}
              title={speakerMode === 'speaker' ? 'Speaker On' : 'Earpiece'}
              className={`w-12 h-12 rounded-full flex items-center justify-center ${
                speakerMuted
                  ? 'bg-amber-600'
                  : speakerMode === 'speaker'
                  ? 'bg-[#185ADB]'
                  : 'bg-white/15 hover:bg-white/25'
              }`}
            >
              {speakerMuted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
            </button>
            <button
              onClick={() => {
                void refreshAudioOutputs();
                setShowDeviceMenu((v) => !v);
              }}
              aria-label="Bluetooth / audio output route"
              title="Audio Route / Bluetooth"
              className={`w-12 h-12 rounded-full flex items-center justify-center ${
                showDeviceMenu ? 'bg-[#185ADB]' : 'bg-white/15 hover:bg-white/25'
              }`}
            >
              <Bluetooth className="w-5 h-5" />
            </button>
            <button
              onClick={() => endCall('missed')}
              aria-label="End call"
              className="w-14 h-14 rounded-full bg-rose-600 hover:bg-rose-700 flex items-center justify-center"
            >
              <PhoneOff className="w-6 h-6" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
