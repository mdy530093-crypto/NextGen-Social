import { useState, useEffect, useRef } from 'react';
import {
  Send,
  Paperclip,
  Search,
  Users,
  Plus,
  Trash2,
  CornerUpLeft,
  Check,
  CheckCheck,
  ArrowLeft,
  X,
  Mic,
  Square,
  Phone,
  Video,
  Settings,
  MoreVertical,
  Pin,
  BellOff,
  Archive,
  Copy,
  Forward,
  Smile,
  ShieldBan,
  Flag,
  User as UserIcon,
  History,
  Share2,
  Pause,
  Play,
  PhoneIncoming,
  PhoneOutgoing,
  PhoneMissed,
  Volume2,
  AlertCircle,
} from 'lucide-react';
import { apiFetch, uploadMediaFile, formatTimeAgo } from '../lib/api.ts';
import {
  pickSupportedAudioMime,
  playIncomingRingtone,
  queryMicrophonePermission,
  stopCallRingtone,
} from '../lib/audio.ts';
import { Avatar } from './Avatar.tsx';
import { VoiceMessagePlayer } from './VoiceMessagePlayer.tsx';
import type {
  CallHistoryItem,
  CallPrivacy,
  ConversationSummary,
  MessageItem,
  MessengerSettings,
  PublicUser,
  RingtoneId,
} from '../types.ts';

interface MessengerViewProps {
  currentUser: PublicUser;
  socket: WebSocket | null;
  onUnreadChange: (count: number) => void;
  initialUserId?: string | null;
  initialConversationId?: string | null;
  onOpenProfile?: (username: string) => void;
  onStartCall?: (peer: {
    conversationId: string;
    peerUserId: string;
    peerName: string;
    peerAvatar: string;
    callType: 'audio' | 'video';
  }) => void;
  allowVoiceCalls?: boolean;
  allowGroupChats?: boolean;
}

const THEME_STYLES: Record<MessengerSettings['chatTheme'], string> = {
  cobalt: 'bg-[#185ADB] text-white',
  slate: 'bg-slate-800 text-white',
  ocean: 'bg-cyan-700 text-white',
  emerald: 'bg-emerald-700 text-white',
  sunset: 'bg-rose-600 text-white',
};

const QUICK_EMOJIS = ['😀', '❤️', '👍', '😂', '🔥', '😮', '🎉', '🙏', '🥰', '😎'];

export function MessengerView({
  currentUser,
  socket,
  onUnreadChange,
  initialUserId,
  initialConversationId,
  onOpenProfile,
  onStartCall,
  allowVoiceCalls = true,
  allowGroupChats = true,
}: MessengerViewProps) {
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(initialConversationId ?? null);
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [text, setText] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [replyTo, setReplyTo] = useState<MessageItem | null>(null);
  const [typingUsers, setTypingUsers] = useState<Record<string, boolean>>({});
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [networkUsers, setNetworkUsers] = useState<PublicUser[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [groupTitle, setGroupTitle] = useState('');
  const [groupDesc, setGroupDesc] = useState('');
  const [busyUpload, setBusyUpload] = useState(false);
  const [listFilter, setListFilter] = useState<'chats' | 'archived' | 'calls'>('chats');
  const [callHistory, setCallHistory] = useState<CallHistoryItem[]>([]);

  // Settings & Drawers
  const [msgSettings, setMsgSettings] = useState<MessengerSettings>({
    showActiveStatus: true,
    showLastSeen: true,
    allowMessageRequests: true,
    notificationsEnabled: true,
    soundEnabled: true,
    incomingCallSound: true,
    ringtoneId: 'classic',
    ringtoneVolume: 0.75,
    vibrationEnabled: true,
    speakerPreference: 'speaker',
    bluetoothPreferred: true,
    callPrivacy: 'everyone',
    chatTheme: 'cobalt',
    pinnedConversationIds: [],
    mutedConversationIds: [],
    archivedConversationIds: [],
  });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [micPermission, setMicPermission] = useState<'granted' | 'denied' | 'prompt' | 'unknown'>('unknown');
  const [micDeniedBanner, setMicDeniedBanner] = useState(false);
  const [blockedUsers, setBlockedUsers] = useState<PublicUser[]>([]);
  const [testingRing, setTestingRing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [groupPanelOpen, setGroupPanelOpen] = useState(false);
  const [editGroupTitle, setEditGroupTitle] = useState('');
  const [editGroupDesc, setEditGroupDesc] = useState('');
  const [forwardMsg, setForwardMsg] = useState<MessageItem | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [toast, setToast] = useState('');
  const [confirmDeleteConv, setConfirmDeleteConv] = useState(false);

  // Voice Recording (start / pause / resume / stop / cancel / preview / send)
  const [recordState, setRecordState] = useState<'idle' | 'recording' | 'paused' | 'preview'>('idle');
  const [recordSec, setRecordSec] = useState(0);
  const [liveWave, setLiveWave] = useState<number[]>(() => Array(24).fill(0.18));
  const [previewBlob, setPreviewBlob] = useState<{
    blob: Blob;
    url: string;
    mimeType: string;
    ext: string;
    durationSec: number;
    waveform: number[];
  } | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordStreamRef = useRef<MediaStream | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const analyserCtxRef = useRef<AudioContext | null>(null);
  const waveFrameRef = useRef<number | null>(null);
  const capturedWaveRef = useRef<number[]>([]);
  const discardOnStopRef = useRef(false);
  const recordSecRef = useRef(0);

  const fileRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeConv = conversations.find((c) => c.id === activeId) || null;
  const otherMember = activeConv && !activeConv.isGroup
    ? activeConv.members.find((m) => m.id !== currentUser.id) || null
    : null;
  const amGroupAdmin = Boolean(activeConv?.isGroup && activeConv.adminIds.includes(currentUser.id));

  function showToast(m: string) {
    setToast(m);
    setTimeout(() => setToast(''), 2400);
  }

  async function loadConversations() {
    try {
      const res = await apiFetch<{ conversations: ConversationSummary[] }>('/api/conversations');
      setConversations(res.conversations);
      const totalUnread = res.conversations.reduce((sum, c) => sum + c.unreadCount, 0);
      onUnreadChange(totalUnread);
    } catch {
      // Ignore
    }
  }

  async function loadMessages(convId: string, q = '') {
    try {
      const url = q
        ? `/api/conversations/${convId}/messages?q=${encodeURIComponent(q)}`
        : `/api/conversations/${convId}/messages`;
      const res = await apiFetch<{ messages: MessageItem[] }>(url);
      setMessages(res.messages);
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
      void loadConversations();
    } catch {
      // Ignore
    }
  }

  async function loadCallHistory() {
    try {
      const res = await apiFetch<{ calls: CallHistoryItem[] }>('/api/calls/history');
      setCallHistory(res.calls);
    } catch {
      // Ignore
    }
  }

  useEffect(() => {
    void loadConversations();
    void apiFetch<{ settings: MessengerSettings }>('/api/messenger/settings')
      .then((res) => setMsgSettings((prev) => ({ ...prev, ...res.settings })))
      .catch(() => {});
    void queryMicrophonePermission().then(setMicPermission);
    return () => {
      cleanupRecorderResources();
      stopCallRingtone();
    };
  }, []);

  useEffect(() => {
    if (settingsOpen) {
      void queryMicrophonePermission().then(setMicPermission);
      void apiFetch<{ blocked: PublicUser[] }>('/api/messenger/blocked')
        .then((res) => setBlockedUsers(res.blocked))
        .catch(() => {});
    } else {
      stopCallRingtone();
      setTestingRing(false);
    }
  }, [settingsOpen]);

  useEffect(() => {
    if (listFilter === 'calls') void loadCallHistory();
  }, [listFilter]);

  useEffect(() => {
    if (initialConversationId) {
      setActiveId(initialConversationId);
    }
  }, [initialConversationId]);

  useEffect(() => {
    if (initialUserId) {
      void (async () => {
        try {
          const res = await apiFetch<{ conversation: ConversationSummary }>('/api/conversations', {
            method: 'POST',
            body: JSON.stringify({ participantIds: [initialUserId], isGroup: false }),
          });
          setActiveId(res.conversation.id);
          await loadConversations();
        } catch {
          // Ignore
        }
      })();
    }
  }, [initialUserId]);

  useEffect(() => {
    setMenuOpen(false);
    setConfirmDeleteConv(false);
    if (activeId) void loadMessages(activeId, searchTerm);
  }, [activeId]);

  // Listen to real-time WebSocket events
  useEffect(() => {
    if (!socket) return;
    const handleMessage = (ev: MessageEvent) => {
      try {
        const data = JSON.parse(String(ev.data)) as { event: string; payload: unknown };
        if (data.event === 'message:new') {
          const incoming = data.payload as MessageItem;
          if (incoming.conversationId === activeId) {
            setMessages((prev) => (prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]));
            setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 40);
          }
          void loadConversations();
        } else if (data.event === 'message:reaction') {
          const updated = data.payload as MessageItem;
          setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
        } else if (data.event === 'message:deleted') {
          const del = data.payload as { id: string };
          setMessages((prev) =>
            prev.map((m) => (m.id === del.id ? { ...m, deletedForAll: true, text: '', mediaUrl: null } : m)),
          );
        } else if (data.event === 'typing:update') {
          const t = data.payload as { conversationId: string; userId: string; isTyping: boolean };
          if (t.conversationId === activeId && t.userId !== currentUser.id) {
            setTypingUsers((prev) => ({ ...prev, [t.userId]: t.isTyping }));
          }
        } else if (data.event === 'message:seen') {
          const s = data.payload as { conversationId: string; userId: string };
          if (s.conversationId === activeId) {
            setMessages((prev) =>
              prev.map((m) => ({
                ...m,
                statusByUser: { ...m.statusByUser, [s.userId]: 'seen' },
              })),
            );
          }
        } else if (data.event === 'presence:update') {
          void loadConversations();
        }
      } catch {
        // Ignore
      }
    };
    socket.addEventListener('message', handleMessage);
    return () => socket.removeEventListener('message', handleMessage);
  }, [socket, activeId, currentUser.id]);

  function emitTyping(isTyping: boolean) {
    if (!socket || socket.readyState !== WebSocket.OPEN || !activeId) return;
    socket.send(JSON.stringify({ event: 'typing', payload: { conversationId: activeId, isTyping } }));
  }

  async function handleSendText(e: React.FormEvent) {
    e.preventDefault();
    if (!activeId || !text.trim()) return;
    const payload = text.trim();
    setText('');
    setEmojiOpen(false);
    emitTyping(false);
    try {
      const res = await apiFetch<{ message: MessageItem }>(`/api/conversations/${activeId}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          type: 'text',
          text: payload,
          replyToMessageId: replyTo?.id ?? null,
        }),
      });
      setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
      setReplyTo(null);
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 40);
      void loadConversations();
    } catch {
      // Ignore
    }
  }

  async function handleFileUpload(file: File | undefined) {
    if (!file || !activeId) return;
    setBusyUpload(true);
    try {
      const up = await uploadMediaFile(file);
      const res = await apiFetch<{ message: MessageItem }>(`/api/conversations/${activeId}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          type: up.mediaType,
          text: '',
          mediaUrl: up.url,
          replyToMessageId: replyTo?.id ?? null,
        }),
      });
      setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
      setReplyTo(null);
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 40);
    } finally {
      setBusyUpload(false);
    }
  }

  function cleanupRecorderResources() {
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (waveFrameRef.current) {
      cancelAnimationFrame(waveFrameRef.current);
      waveFrameRef.current = null;
    }
    if (analyserCtxRef.current) {
      void analyserCtxRef.current.close().catch(() => {});
      analyserCtxRef.current = null;
    }
    recordStreamRef.current?.getTracks().forEach((t) => t.stop());
    recordStreamRef.current = null;
  }

  function clearPreview() {
    if (previewBlob?.url) {
      URL.revokeObjectURL(previewBlob.url);
    }
    setPreviewBlob(null);
    setRecordState('idle');
    setRecordSec(0);
    recordSecRef.current = 0;
    capturedWaveRef.current = [];
  }

  async function requestMicPermissionExplicit() {
    if (!navigator.mediaDevices?.getUserMedia) {
      setMicPermission('denied');
      setMicDeniedBanner(true);
      return;
    }
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      s.getTracks().forEach((t) => t.stop());
      setMicPermission('granted');
      setMicDeniedBanner(false);
      showToast('Microphone permission granted.');
    } catch {
      setMicPermission('denied');
      setMicDeniedBanner(true);
    }
  }

  async function startVoiceRecord() {
    setMicDeniedBanner(false);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setMicDeniedBanner(true);
      showToast('Voice recording is not supported on this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      setMicPermission('granted');
      recordStreamRef.current = stream;

      const format = pickSupportedAudioMime();
      let mr: MediaRecorder;
      try {
        mr = new MediaRecorder(stream, { mimeType: format.mimeType });
      } catch {
        mr = new MediaRecorder(stream);
      }

      // Live Web Audio Analyser waveform
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          analyserCtxRef.current = ctx;
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          src.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);
          const tickWave = () => {
            if (!analyserCtxRef.current || analyserCtxRef.current.state === 'closed') return;
            analyser.getByteFrequencyData(data);
            const slice = Array.from(data.slice(0, 24)).map((v) => Math.max(0.14, v / 255));
            const avg = slice.reduce((a, b) => a + b, 0) / slice.length;
            capturedWaveRef.current.push(Number(avg.toFixed(2)));
            if (capturedWaveRef.current.length > 64) capturedWaveRef.current.shift();
            setLiveWave(slice);
            waveFrameRef.current = requestAnimationFrame(tickWave);
          };
          waveFrameRef.current = requestAnimationFrame(tickWave);
        }
      } catch {
        // Non-fatal visualizer
      }

      recordChunksRef.current = [];
      discardOnStopRef.current = false;
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordChunksRef.current.push(ev.data);
      };
      mr.onstop = () => {
        const shouldDiscard = discardOnStopRef.current;
        const duration = Math.max(1, recordSecRef.current);
        const rawWave = capturedWaveRef.current;
        const mimeUsed = mr.mimeType || format.mimeType;
        cleanupRecorderResources();
        if (shouldDiscard || recordChunksRef.current.length === 0) {
          clearPreview();
          return;
        }
        const blob = new Blob(recordChunksRef.current, { type: mimeUsed });
        if (blob.size === 0) {
          clearPreview();
          return;
        }
        // Resample waveform to 28 bars
        const waveform: number[] = [];
        const step = Math.max(1, rawWave.length / 28);
        for (let i = 0; i < 28; i++) {
          const val = rawWave[Math.min(rawWave.length - 1, Math.floor(i * step))] ?? 0.3;
          waveform.push(Number(Math.max(0.15, Math.min(1, val * 1.6)).toFixed(2)));
        }
        const url = URL.createObjectURL(blob);
        setPreviewBlob({
          blob,
          url,
          mimeType: mimeUsed,
          ext: mimeUsed.includes('mp4') ? 'm4a' : mimeUsed.includes('ogg') ? 'ogg' : mimeUsed.includes('aac') ? 'aac' : format.ext,
          durationSec: duration,
          waveform,
        });
        setRecordState('preview');
      };

      mr.start(250);
      mediaRecorderRef.current = mr;
      setRecordState('recording');
      setRecordSec(0);
      recordSecRef.current = 0;
      capturedWaveRef.current = [];
      recordTimerRef.current = setInterval(() => {
        recordSecRef.current += 1;
        setRecordSec(recordSecRef.current);
      }, 1000);
    } catch {
      setMicPermission('denied');
      setMicDeniedBanner(true);
    }
  }

  function pauseOrResumeRecord() {
    const mr = mediaRecorderRef.current;
    if (!mr) return;
    if (recordState === 'recording' && typeof mr.pause === 'function') {
      mr.pause();
      if (recordTimerRef.current) {
        clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      setRecordState('paused');
    } else if (recordState === 'paused' && typeof mr.resume === 'function') {
      mr.resume();
      recordTimerRef.current = setInterval(() => {
        recordSecRef.current += 1;
        setRecordSec(recordSecRef.current);
      }, 1000);
      setRecordState('recording');
    }
  }

  function stopVoiceRecord() {
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    } else {
      cleanupRecorderResources();
      setRecordState('idle');
    }
    mediaRecorderRef.current = null;
  }

  function cancelVoiceRecord() {
    discardOnStopRef.current = true;
    stopVoiceRecord();
    clearPreview();
  }

  async function sendVoicePreview() {
    if (!previewBlob || !activeId) return;
    setBusyUpload(true);
    try {
      const file = new File([previewBlob.blob], `voice-${Date.now()}.${previewBlob.ext}`, {
        type: previewBlob.mimeType,
      });
      const up = await uploadMediaFile(file);
      const res = await apiFetch<{ message: MessageItem }>(`/api/conversations/${activeId}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          type: 'voice',
          text: '',
          mediaUrl: up.url,
          replyToMessageId: replyTo?.id ?? null,
          voiceMeta: {
            durationSec: previewBlob.durationSec,
            waveform: previewBlob.waveform,
            mimeType: previewBlob.mimeType,
          },
        }),
      });
      setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
      setReplyTo(null);
      clearPreview();
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 40);
      void loadConversations();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Voice upload failed.');
    } finally {
      setBusyUpload(false);
    }
  }

  async function handleReact(messageId: string, emoji: string) {
    try {
      const res = await apiFetch<{ message: MessageItem }>(`/api/messages/${messageId}/react`, {
        method: 'POST',
        body: JSON.stringify({ emoji }),
      });
      setMessages((prev) => prev.map((m) => (m.id === res.message.id ? res.message : m)));
    } catch {
      // Ignore
    }
  }

  async function handleDeleteMessage(messageId: string) {
    try {
      await apiFetch(`/api/messages/${messageId}`, { method: 'DELETE' });
      setMessages((prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, deletedForAll: true, text: '', mediaUrl: null } : m)),
      );
    } catch {
      // Ignore
    }
  }

  async function handleForwardTo(targetConvId: string) {
    if (!forwardMsg) return;
    try {
      await apiFetch(`/api/messages/${forwardMsg.id}/forward`, {
        method: 'POST',
        body: JSON.stringify({ targetConversationId: targetConvId }),
      });
      setForwardMsg(null);
      showToast('Message forwarded.');
      void loadConversations();
    } catch {
      showToast('Unable to forward message.');
    }
  }

  async function updateSettings(patch: Partial<MessengerSettings>) {
    try {
      const res = await apiFetch<{ settings: MessengerSettings }>('/api/messenger/settings', {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      setMsgSettings(res.settings);
      void loadConversations();
    } catch {
      // Ignore
    }
  }

  async function toggleFlag(flag: 'pin' | 'mute' | 'archive') {
    if (!activeId) return;
    setMenuOpen(false);
    try {
      const res = await apiFetch<{ settings: MessengerSettings }>(`/api/conversations/${activeId}/flag`, {
        method: 'POST',
        body: JSON.stringify({ flag }),
      });
      setMsgSettings(res.settings);
      await loadConversations();
      showToast(`Conversation ${flag} updated.`);
    } catch {
      // Ignore
    }
  }

  async function handleDeleteConversation() {
    if (!activeId) return;
    setMenuOpen(false);
    setConfirmDeleteConv(false);
    try {
      await apiFetch(`/api/conversations/${activeId}`, { method: 'DELETE' });
      setActiveId(null);
      setMessages([]);
      await loadConversations();
      showToast('Conversation removed.');
    } catch {
      showToast('Unable to remove conversation.');
    }
  }

  async function handleBlockOther() {
    if (!otherMember) return;
    setMenuOpen(false);
    try {
      const res = await apiFetch<{ isBlocked: boolean }>(`/api/users/${otherMember.id}/block`, {
        method: 'POST',
      });
      showToast(res.isBlocked ? 'User blocked.' : 'User unblocked.');
      void loadConversations();
    } catch {
      // Ignore
    }
  }

  async function handleReportOther() {
    if (!otherMember) return;
    setMenuOpen(false);
    try {
      await apiFetch('/api/reports', {
        method: 'POST',
        body: JSON.stringify({ targetType: 'user', targetId: otherMember.id, reason: 'Reported from Messenger' }),
      });
      showToast('Report submitted to moderators.');
    } catch {
      // Ignore
    }
  }

  async function openNewChatModal() {
    setNewChatOpen(true);
    try {
      const res = await apiFetch<{ suggestions: PublicUser[]; friends: PublicUser[] }>('/api/network');
      const map = new Map<string, PublicUser>();
      for (const u of [...res.friends, ...res.suggestions]) map.set(u.id, u);
      setNetworkUsers(Array.from(map.values()));
    } catch {
      // Ignore
    }
  }

  async function createConversation() {
    if (selectedIds.length === 0) return;
    const isGroup = allowGroupChats && (selectedIds.length > 1 || Boolean(groupTitle.trim()));
    try {
      const res = await apiFetch<{ conversation: ConversationSummary }>('/api/conversations', {
        method: 'POST',
        body: JSON.stringify({
          participantIds: selectedIds,
          isGroup,
          title: groupTitle.trim(),
          description: groupDesc.trim(),
        }),
      });
      setNewChatOpen(false);
      setSelectedIds([]);
      setGroupTitle('');
      setGroupDesc('');
      setActiveId(res.conversation.id);
      await loadConversations();
    } catch {
      showToast('Unable to start conversation.');
    }
  }

  async function openGroupPanel() {
    if (!activeConv) return;
    setEditGroupTitle(activeConv.title);
    setEditGroupDesc(activeConv.description || '');
    setGroupPanelOpen(true);
    try {
      const res = await apiFetch<{ suggestions: PublicUser[]; friends: PublicUser[] }>('/api/network');
      const map = new Map<string, PublicUser>();
      for (const u of [...res.friends, ...res.suggestions]) map.set(u.id, u);
      setNetworkUsers(Array.from(map.values()));
    } catch {
      // Ignore
    }
  }

  async function saveGroupInfo(e: React.FormEvent) {
    e.preventDefault();
    if (!activeConv) return;
    try {
      await apiFetch(`/api/conversations/${activeConv.id}/group`, {
        method: 'PUT',
        body: JSON.stringify({ title: editGroupTitle.trim(), description: editGroupDesc.trim() }),
      });
      await loadConversations();
      showToast('Group info updated.');
    } catch {
      showToast('Only group admins can edit group info.');
    }
  }

  async function toggleMemberRole(userId: string, nextRole: 'admin' | 'member') {
    if (!activeConv) return;
    try {
      await apiFetch(`/api/conversations/${activeConv.id}/members/${userId}/role`, {
        method: 'POST',
        body: JSON.stringify({ role: nextRole }),
      });
      await loadConversations();
    } catch {
      // Ignore
    }
  }

  async function addGroupMember(userId: string) {
    if (!activeConv) return;
    try {
      await apiFetch(`/api/conversations/${activeConv.id}/members`, {
        method: 'POST',
        body: JSON.stringify({ userId }),
      });
      await loadConversations();
      showToast('Member added to group.');
    } catch {
      // Ignore
    }
  }

  async function removeGroupMember(userId: string) {
    if (!activeConv) return;
    try {
      await apiFetch(`/api/conversations/${activeConv.id}/members/${userId}`, {
        method: 'DELETE',
      });
      if (userId === currentUser.id) {
        setGroupPanelOpen(false);
        setActiveId(null);
      }
      await loadConversations();
    } catch {
      // Ignore
    }
  }

  const someoneTyping = Object.values(typingUsers).some(Boolean);
  const bubbleClass = THEME_STYLES[msgSettings.chatTheme] || THEME_STYLES.cobalt;

  const visibleConversations = conversations
    .filter((c) => (listFilter === 'archived' ? Boolean(c.isArchived) : !c.isArchived))
    .sort((a, b) => {
      if (Boolean(a.isPinned) !== Boolean(b.isPinned)) return a.isPinned ? -1 : 1;
      return b.updatedAt.localeCompare(a.updatedAt);
    });

  return (
    <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden grid grid-cols-1 md:grid-cols-12 h-[calc(100vh-148px)] min-h-[540px] relative">
      {toast && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[60] px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-medium shadow-lg">
          {toast}
        </div>
      )}

      {/* Left Sidebar: Conversations / Archived / Call History */}
      <aside
        className={`md:col-span-4 border-r border-slate-200 dark:border-slate-800 flex flex-col ${
          activeId ? 'hidden md:flex' : 'flex'
        }`}
      >
        <div className="p-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
          <h2 className="font-display font-bold text-lg">Messenger</h2>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setSettingsOpen(true)}
              aria-label="Messenger settings"
              className="w-9 h-9 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300"
            >
              <Settings className="w-4 h-4" />
            </button>
            <button
              onClick={() => void openNewChatModal()}
              className="h-9 px-3 rounded-xl bg-[#185ADB] text-white text-xs font-medium flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" /> New
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="grid grid-cols-3 gap-1 p-2 border-b border-slate-100 dark:border-slate-800 text-xs">
          {[
            { id: 'chats' as const, label: 'Chats' },
            { id: 'archived' as const, label: 'Archived' },
            { id: 'calls' as const, label: 'Calls' },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setListFilter(t.id)}
              className={`h-8 rounded-lg font-medium transition-colors ${
                listFilter === t.id
                  ? 'bg-[#EBF1FC] dark:bg-blue-950/40 text-[#185ADB] dark:text-sky-400'
                  : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70">
          {listFilter === 'calls' ? (
            callHistory.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <History className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto" />
                <p className="text-xs text-slate-500">No call history yet.</p>
              </div>
            ) : (
              callHistory.map((call) => {
                const outgoing = call.callerId === currentUser.id;
                const peerId = outgoing ? call.receiverId : call.callerId;
                const peerName = outgoing ? call.receiverName : call.callerName;
                const peerAvatar = (outgoing ? call.receiverAvatar : call.callerAvatar) || '';
                const missed = call.status === 'missed' || call.status === 'rejected';
                return (
                  <div key={call.id} className="p-3.5 flex items-center justify-between gap-2.5 text-xs">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar src={peerAvatar} name={peerName} size="sm" />
                      <div className="min-w-0">
                        <p className={`font-semibold truncate ${missed && !outgoing ? 'text-rose-600 dark:text-rose-400' : ''}`}>
                          {peerName}
                        </p>
                        <p className="text-slate-500 flex items-center gap-1 capitalize tabular-nums">
                          {missed && !outgoing ? (
                            <PhoneMissed className="w-3 h-3 text-rose-500 shrink-0" />
                          ) : outgoing ? (
                            <PhoneOutgoing className="w-3 h-3 text-emerald-600 shrink-0" />
                          ) : (
                            <PhoneIncoming className="w-3 h-3 text-[#185ADB] shrink-0" />
                          )}
                          <span>
                            {outgoing ? 'Outgoing' : missed ? 'Missed' : 'Incoming'} · {call.status}
                            {call.durationSec > 0
                              ? ` · ${Math.floor(call.durationSec / 60)}:${String(call.durationSec % 60).padStart(2, '0')}`
                              : ''}
                          </span>
                        </p>
                        <p className="text-[10px] text-slate-400">{formatTimeAgo(call.startedAt)}</p>
                      </div>
                    </div>
                    {allowVoiceCalls && onStartCall && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            onStartCall({
                              conversationId: call.conversationId,
                              peerUserId: peerId,
                              peerName,
                              peerAvatar,
                              callType: 'audio',
                            })
                          }
                          title="Call Again"
                          className="w-8 h-8 rounded-full bg-[#EBF1FC] dark:bg-blue-950/50 text-[#185ADB] flex items-center justify-center"
                        >
                          <Phone className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onStartCall({
                              conversationId: call.conversationId,
                              peerUserId: peerId,
                              peerName,
                              peerAvatar,
                              callType: 'video',
                            })
                          }
                          title="Video Call Again"
                          className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center"
                        >
                          <Video className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )
          ) : (
            <>
              {visibleConversations.map((conv) => {
                const other = !conv.isGroup ? conv.members.find((m) => m.id !== currentUser.id) : null;
                return (
                  <button
                    key={conv.id}
                    onClick={() => setActiveId(conv.id)}
                    className={`w-full p-3.5 flex items-center gap-3 text-left transition-colors ${
                      activeId === conv.id
                        ? 'bg-[#EBF1FC] dark:bg-blue-950/35'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    {conv.isGroup ? (
                      <div className="w-10 h-10 rounded-full bg-slate-200 dark:bg-slate-700 flex items-center justify-center shrink-0">
                        <Users className="w-5 h-5 text-slate-600 dark:text-slate-300" />
                      </div>
                    ) : (
                      <Avatar
                        src={conv.avatarUrl}
                        name={conv.title}
                        size="md"
                        isOnline={other?.isOnline}
                      />
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-semibold truncate flex items-center gap-1">
                          {conv.isPinned && <Pin className="w-3 h-3 text-[#185ADB] shrink-0" />}
                          {conv.isMuted && <BellOff className="w-3 h-3 text-slate-400 shrink-0" />}
                          <span className="truncate">{conv.title}</span>
                        </p>
                        <span className="text-[11px] text-slate-500 shrink-0 tabular-nums">
                          {formatTimeAgo(conv.updatedAt)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <p className="text-xs text-slate-500 truncate">
                          {conv.lastMessage
                            ? conv.lastMessage.deletedForAll
                              ? 'Message deleted'
                              : conv.lastMessage.type === 'story_reply'
                              ? `Story reply: ${conv.lastMessage.text}`
                              : conv.lastMessage.type === 'post_share'
                              ? 'Shared a post'
                              : conv.lastMessage.text || `[${conv.lastMessage.type}]`
                            : 'Start the conversation'}
                        </p>
                        {conv.unreadCount > 0 && (
                          <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#185ADB] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                            {conv.unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}

              {visibleConversations.length === 0 && (
                <div className="p-8 text-center space-y-2">
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                    {listFilter === 'archived' ? 'No archived chats' : 'No conversations yet'}
                  </p>
                  <p className="text-xs text-slate-500">
                    Start a 1-to-1 or group chat with any member on NextGen Social.
                  </p>
                </div>
              )}
            </>
          )}
        </div>
      </aside>

      {/* Active chat panel */}
      <section className={`md:col-span-8 flex flex-col ${activeId ? 'flex' : 'hidden md:flex'}`}>
        {activeConv ? (
          <>
            {/* Header with clickable profile, call buttons, search, and 3-dot menu */}
            <div className="px-3.5 py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  onClick={() => setActiveId(null)}
                  className="md:hidden p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (activeConv.isGroup) void openGroupPanel();
                    else if (otherMember && onOpenProfile) onOpenProfile(otherMember.username);
                  }}
                  className="flex items-center gap-2.5 min-w-0 text-left hover:opacity-85"
                >
                  <Avatar
                    src={activeConv.avatarUrl}
                    name={activeConv.title}
                    size="sm"
                    isOnline={otherMember?.isOnline}
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-bold truncate">{activeConv.title}</p>
                    <p className="text-[11px] truncate text-slate-500">
                      {someoneTyping ? (
                        <span className="text-[#185ADB] font-medium">Typing...</span>
                      ) : activeConv.isGroup ? (
                        `${activeConv.members.length} members`
                      ) : (
                        <span className={otherMember?.isOnline ? 'text-emerald-600 dark:text-emerald-400 font-medium' : ''}>
                          {otherMember?.activityLabel || (otherMember?.isOnline ? 'Active Now' : 'Offline')}
                        </span>
                      )}
                    </p>
                  </div>
                </button>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {!activeConv.isGroup && otherMember && allowVoiceCalls && onStartCall && (
                  <>
                    <button
                      onClick={() =>
                        onStartCall({
                          conversationId: activeConv.id,
                          peerUserId: otherMember.id,
                          peerName: otherMember.name,
                          peerAvatar: otherMember.avatarUrl,
                          callType: 'audio',
                        })
                      }
                      aria-label="Voice call"
                      className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-[#185ADB]"
                    >
                      <Phone className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() =>
                        onStartCall({
                          conversationId: activeConv.id,
                          peerUserId: otherMember.id,
                          peerName: otherMember.name,
                          peerAvatar: otherMember.avatarUrl,
                          callType: 'video',
                        })
                      }
                      aria-label="Video call"
                      className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-[#185ADB]"
                    >
                      <Video className="w-4 h-4" />
                    </button>
                  </>
                )}

                <div className="relative hidden sm:block w-36">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => {
                      setSearchTerm(e.target.value);
                      void loadMessages(activeConv.id, e.target.value);
                    }}
                    placeholder="Search"
                    className="w-full h-8 pl-7 pr-2 rounded-full bg-slate-100 dark:bg-slate-800 text-xs focus:outline-none"
                  />
                </div>

                {/* Three-Dot Menu */}
                <div className="relative">
                  <button
                    onClick={() => setMenuOpen((v) => !v)}
                    aria-label="Conversation options"
                    className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300"
                  >
                    <MoreVertical className="w-4 h-4" />
                  </button>
                  {menuOpen && (
                    <>
                      <div className="fixed inset-0 z-20" onClick={() => setMenuOpen(false)} />
                      <div className="absolute right-0 mt-1 w-52 rounded-xl bg-white dark:bg-[#1A2333] border border-slate-200 dark:border-slate-700 shadow-xl z-30 p-1 text-xs">
                        {activeConv.isGroup ? (
                          <button
                            onClick={() => { setMenuOpen(false); void openGroupPanel(); }}
                            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Users className="w-3.5 h-3.5" /> Group Info &amp; Admins
                          </button>
                        ) : (
                          otherMember && (
                            <>
                              <button
                                onClick={() => {
                                  setMenuOpen(false);
                                  onOpenProfile?.(otherMember.username);
                                }}
                                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <UserIcon className="w-3.5 h-3.5" /> View Profile
                              </button>
                              <button
                                onClick={() => {
                                  setMenuOpen(false);
                                  navigator.clipboard
                                    ?.writeText(`${window.location.origin}/@${otherMember.username}`)
                                    .catch(() => {});
                                  showToast('Profile link copied.');
                                }}
                                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <Copy className="w-3.5 h-3.5" /> Copy Profile Link
                              </button>
                              <button
                                onClick={() => {
                                  setMenuOpen(false);
                                  const url = `${window.location.origin}/@${otherMember.username}`;
                                  if (navigator.share) {
                                    void navigator.share({ title: otherMember.name, url }).catch(() => {});
                                  } else {
                                    navigator.clipboard?.writeText(url).catch(() => {});
                                    showToast('Profile link copied.');
                                  }
                                }}
                                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <Share2 className="w-3.5 h-3.5" /> Share Profile
                              </button>
                            </>
                          )
                        )}
                        <button
                          onClick={() => void toggleFlag('pin')}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Pin className="w-3.5 h-3.5" /> {activeConv.isPinned ? 'Unpin Chat' : 'Pin Chat'}
                        </button>
                        <button
                          onClick={() => void toggleFlag('mute')}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <BellOff className="w-3.5 h-3.5" /> {activeConv.isMuted ? 'Unmute Notifications' : 'Mute Chat'}
                        </button>
                        <button
                          onClick={() => void toggleFlag('archive')}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Archive className="w-3.5 h-3.5" /> {activeConv.isArchived ? 'Unarchive Chat' : 'Archive Chat'}
                        </button>
                        {!activeConv.isGroup && otherMember && (
                          <>
                            <button
                              onClick={() => void handleBlockOther()}
                              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40"
                            >
                              <ShieldBan className="w-3.5 h-3.5" /> {otherMember.isBlocked ? 'Unblock User' : 'Block User'}
                            </button>
                            <button
                              onClick={() => void handleReportOther()}
                              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40"
                            >
                              <Flag className="w-3.5 h-3.5" /> Report User
                            </button>
                          </>
                        )}
                        <div className="border-t border-slate-100 dark:border-slate-700 my-1" />
                        {confirmDeleteConv ? (
                          <button
                            onClick={() => void handleDeleteConversation()}
                            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg bg-red-600 text-white font-semibold"
                          >
                            <Trash2 className="w-3.5 h-3.5" /> Confirm {activeConv.isGroup && !amGroupAdmin ? 'Leave' : 'Delete'}
                          </button>
                        ) : (
                          <button
                            onClick={() => setConfirmDeleteConv(true)}
                            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                          >
                            <Trash2 className="w-3.5 h-3.5" /> {activeConv.isGroup && !amGroupAdmin ? 'Leave Group' : 'Delete Conversation'}
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Messages list */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/40 dark:bg-slate-950/20">
              {messages.map((msg) => {
                const mine = msg.senderId === currentUser.id;
                const statuses = Object.values(msg.statusByUser);
                const isSeen = statuses.includes('seen');
                const isDelivered = statuses.includes('delivered');
                const reactionValues = Object.values(msg.reactions);

                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${mine ? 'items-end' : 'items-start'} group`}
                  >
                    <div className={`flex items-end gap-2 max-w-[82%] ${mine ? 'flex-row-reverse' : ''}`}>
                      {!mine && <Avatar src={msg.senderAvatar} name={msg.senderName} size="xs" />}
                      <div className="space-y-1">
                        {msg.forwardedFrom && !msg.deletedForAll && (
                          <p className="text-[10px] text-slate-400 italic px-1">
                            Forwarded from {msg.forwardedFrom}
                          </p>
                        )}
                        {msg.replyPreview && !msg.deletedForAll && (
                          <div className="text-[11px] px-2.5 py-1 rounded-lg bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300 truncate max-w-[260px]">
                            <span className="font-semibold">{msg.replyPreview.senderName}: </span>
                            {msg.replyPreview.text}
                          </div>
                        )}
                        {msg.type === 'story_reply' && msg.storyRef && !msg.deletedForAll && (
                          <div className="text-[11px] px-2.5 py-1.5 rounded-lg bg-slate-200/70 dark:bg-slate-800 border-l-2 border-[#185ADB] text-slate-600 dark:text-slate-300 max-w-[260px]">
                            <p className="text-[10px] uppercase tracking-wide font-semibold text-[#185ADB]">
                              Replied to Story
                            </p>
                            <p className="truncate">{msg.storyRef.caption}</p>
                          </div>
                        )}
                        <div
                          className={`rounded-2xl px-3.5 py-2 text-sm break-words ${
                            msg.deletedForAll
                              ? 'bg-slate-200 dark:bg-slate-800 italic text-slate-500'
                              : mine
                              ? bubbleClass
                              : 'bg-white dark:bg-[#1A2333] text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {!msg.deletedForAll && msg.type === 'post_share' && (
                            <p className="text-[10px] uppercase tracking-wide font-semibold opacity-80 mb-1">
                              Shared Post
                            </p>
                          )}
                          {!msg.deletedForAll && msg.mediaUrl && msg.type === 'image' && (
                            <img src={msg.mediaUrl} alt="Chat media" className="rounded-xl max-h-60 mb-1.5 object-cover" />
                          )}
                          {!msg.deletedForAll && msg.mediaUrl && msg.type === 'video' && (
                            <video src={msg.mediaUrl} controls className="rounded-xl max-h-60 mb-1.5" />
                          )}
                          {!msg.deletedForAll && msg.mediaUrl && msg.type === 'voice' && (
                            <VoiceMessagePlayer
                              src={msg.mediaUrl}
                              durationSec={msg.voiceMeta?.durationSec}
                              waveform={msg.voiceMeta?.waveform}
                              isMine={mine}
                            />
                          )}
                          {msg.deletedForAll ? 'Message deleted' : msg.text}
                        </div>

                        {reactionValues.length > 0 && (
                          <div className="text-xs px-1">{reactionValues.join(' ')}</div>
                        )}
                      </div>

                      {!msg.deletedForAll && (
                        <div className="opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-0.5 text-slate-400">
                          <button
                            onClick={() => void handleReact(msg.id, '❤️')}
                            title="React"
                            className="p-1 hover:text-rose-500 text-xs"
                          >
                            ❤️
                          </button>
                          <button
                            onClick={() => setReplyTo(msg)}
                            title="Reply"
                            className="p-1 hover:text-slate-700 dark:hover:text-slate-200"
                          >
                            <CornerUpLeft className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => setForwardMsg(msg)}
                            title="Forward"
                            className="p-1 hover:text-slate-700 dark:hover:text-slate-200"
                          >
                            <Forward className="w-3.5 h-3.5" />
                          </button>
                          {msg.text && (
                            <button
                              onClick={() => {
                                navigator.clipboard?.writeText(msg.text).catch(() => {});
                                showToast('Message copied.');
                              }}
                              title="Copy"
                              className="p-1 hover:text-slate-700 dark:hover:text-slate-200"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {mine && (
                            <button
                              onClick={() => void handleDeleteMessage(msg.id)}
                              title="Delete"
                              className="p-1 hover:text-red-500"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1 text-[10px] text-slate-400 mt-0.5 px-1 tabular-nums">
                      <span>{formatTimeAgo(msg.createdAt)}</span>
                      {mine && (
                        isSeen ? (
                          <CheckCheck className="w-3 h-3 text-[#185ADB] dark:text-sky-400" />
                        ) : isDelivered ? (
                          <CheckCheck className="w-3 h-3" />
                        ) : (
                          <Check className="w-3 h-3" />
                        )
                      )}
                    </div>
                  </div>
                );
              })}
              <div ref={bottomRef} />
            </div>

            {replyTo && (
              <div className="px-4 py-1.5 bg-slate-100 dark:bg-slate-800 flex items-center justify-between text-xs">
                <span className="truncate">
                  Replying to <strong>{replyTo.senderName}</strong>: {replyTo.text || `[${replyTo.type}]`}
                </span>
                <button onClick={() => setReplyTo(null)}>
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {emojiOpen && (
              <div className="px-4 py-2 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2 overflow-x-auto bg-white dark:bg-[#131A26]">
                {QUICK_EMOJIS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => setText((prev) => prev + em)}
                    className="w-8 h-8 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-lg"
                  >
                    {em}
                  </button>
                ))}
              </div>
            )}

            {/* Mic permission denied guidance */}
            {micDeniedBanner && (
              <div className="px-4 py-2.5 bg-amber-50 dark:bg-amber-950/40 border-t border-amber-200 dark:border-amber-900/60 flex items-start justify-between gap-2 text-xs text-amber-800 dark:text-amber-200">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">Microphone permission required</p>
                    <p className="text-[11px] opacity-90">
                      Enable Microphone in Android Settings → Apps → Browser / NextGen Social → Permissions → Microphone → Allow, then tap retry.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => void requestMicPermissionExplicit()}
                    className="px-2.5 h-7 rounded-lg bg-amber-600 text-white text-[11px] font-medium"
                  >
                    Retry
                  </button>
                  <button
                    type="button"
                    onClick={() => setMicDeniedBanner(false)}
                    className="p-1"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Composer: switches between normal input, live recorder, and playback preview */}
            {recordState === 'recording' || recordState === 'paused' ? (
              <div className="p-3 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2 bg-rose-50/40 dark:bg-rose-950/20">
                <button
                  type="button"
                  onClick={cancelVoiceRecord}
                  aria-label="Cancel recording"
                  title="Cancel"
                  className="w-9 h-9 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
                <div className="flex-1 flex items-center gap-2 min-w-0 px-2">
                  <span className="font-mono text-xs font-bold text-rose-600 tabular-nums shrink-0">
                    {String(Math.floor(recordSec / 60)).padStart(2, '0')}:{String(recordSec % 60).padStart(2, '0')}
                  </span>
                  <div className="flex-1 h-7 flex items-center gap-[2px] overflow-hidden">
                    {liveWave.map((amp, i) => (
                      <span
                        key={i}
                        className={`flex-1 rounded-full transition-all ${
                          recordState === 'paused' ? 'bg-slate-400' : 'bg-rose-500'
                        }`}
                        style={{ height: `${Math.round(amp * 100)}%` }}
                      />
                    ))}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={pauseOrResumeRecord}
                  aria-label={recordState === 'paused' ? 'Resume recording' : 'Pause recording'}
                  className="w-9 h-9 rounded-full bg-slate-200 dark:bg-slate-800 flex items-center justify-center shrink-0"
                >
                  {recordState === 'paused' ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={stopVoiceRecord}
                  aria-label="Stop and preview voice message"
                  className="h-9 px-3.5 rounded-full bg-rose-600 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0"
                >
                  <Square className="w-3 h-3 fill-white" /> Preview
                </button>
              </div>
            ) : recordState === 'preview' && previewBlob ? (
              <div className="p-3 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2 bg-slate-50 dark:bg-slate-900/60">
                <button
                  type="button"
                  onClick={clearPreview}
                  disabled={busyUpload}
                  aria-label="Delete voice message before sending"
                  title="Delete"
                  className="w-9 h-9 rounded-full bg-red-100 dark:bg-red-950/50 text-red-600 flex items-center justify-center shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
                <div className="flex-1 min-w-0 bg-white dark:bg-[#1A2333] border border-slate-200 dark:border-slate-700 rounded-2xl px-3 py-1">
                  <VoiceMessagePlayer
                    src={previewBlob.url}
                    durationSec={previewBlob.durationSec}
                    waveform={previewBlob.waveform}
                  />
                </div>
                <button
                  type="button"
                  disabled={busyUpload}
                  onClick={() => void sendVoicePreview()}
                  aria-label="Send voice message"
                  className="h-10 px-4 rounded-full bg-[#185ADB] text-white text-xs font-semibold flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" /> {busyUpload ? 'Sending...' : 'Send'}
                </button>
              </div>
            ) : (
              <form
                onSubmit={handleSendText}
                className="p-3 border-t border-slate-100 dark:border-slate-800 flex items-center gap-1.5"
              >
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*,video/*,audio/*"
                  className="hidden"
                  onChange={(e) => void handleFileUpload(e.target.files?.[0])}
                />
                <button
                  type="button"
                  disabled={busyUpload}
                  onClick={() => fileRef.current?.click()}
                  aria-label="Attach photo, video, or audio"
                  className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500 shrink-0"
                >
                  <Paperclip className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setEmojiOpen((v) => !v)}
                  aria-label="Quick emojis"
                  className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500 shrink-0"
                >
                  <Smile className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={busyUpload}
                  onClick={() => void startVoiceRecord()}
                  aria-label="Record voice message"
                  title="Record voice message"
                  className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-[#185ADB] shrink-0"
                >
                  <Mic className="w-4 h-4" />
                </button>
                <input
                  type="text"
                  value={text}
                  onChange={(e) => {
                    setText(e.target.value);
                    emitTyping(true);
                    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
                    typingTimerRef.current = setTimeout(() => emitTyping(false), 1800);
                  }}
                  placeholder={busyUpload ? 'Uploading attachment...' : 'Write a message...'}
                  className="flex-1 h-10 px-4 rounded-full bg-slate-100 dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-[#185ADB]"
                />
                <button
                  type="submit"
                  disabled={!text.trim()}
                  aria-label="Send message"
                  className="w-10 h-10 rounded-full bg-[#185ADB] text-white flex items-center justify-center disabled:opacity-40 shrink-0"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            )}
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-8">
            <Users className="w-10 h-10 text-slate-300 dark:text-slate-700 mb-3" />
            <h3 className="font-display font-bold text-base">Your Real-Time Messenger</h3>
            <p className="text-xs text-slate-500 max-w-xs mt-1">
              Voice notes with waveform preview, WebRTC voice &amp; video calls, ringtones, groups, themes, and privacy controls.
            </p>
          </div>
        )}
      </section>

      {/* Messenger Audio & Calling Settings Modal */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Messenger Audio &amp; Calling Settings</h3>
              <button onClick={() => setSettingsOpen(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Audio & Calling Controls */}
            <div className="space-y-3 text-xs">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Audio &amp; Calling
              </p>

              {/* Microphone permission status */}
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div>
                  <p className="font-semibold">Microphone Permission</p>
                  <p className="text-[11px] text-slate-500 capitalize">{micPermission}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void requestMicPermissionExplicit()}
                  className="px-3 h-7 rounded-lg bg-[#185ADB] text-white text-[11px] font-medium"
                >
                  {micPermission === 'granted' ? 'Verified' : 'Allow Mic'}
                </button>
              </div>

              <label className="flex items-center justify-between cursor-pointer text-sm">
                <span>Incoming Call Sound</span>
                <input
                  type="checkbox"
                  checked={msgSettings.incomingCallSound}
                  onChange={(e) => void updateSettings({ incomingCallSound: e.target.checked })}
                />
              </label>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-600 dark:text-slate-300">Ringtone</span>
                  <button
                    type="button"
                    onClick={() => {
                      if (testingRing) {
                        stopCallRingtone();
                        setTestingRing(false);
                      } else {
                        setTestingRing(true);
                        playIncomingRingtone({
                          ringtoneId: msgSettings.ringtoneId,
                          volume: msgSettings.ringtoneVolume,
                          vibrate: msgSettings.vibrationEnabled,
                          soundEnabled: true,
                        });
                        setTimeout(() => {
                          stopCallRingtone();
                          setTestingRing(false);
                        }, 3000);
                      }
                    }}
                    className="text-[11px] font-medium text-[#185ADB] flex items-center gap-1"
                  >
                    <Volume2 className="w-3.5 h-3.5" /> {testingRing ? 'Stop' : 'Test'}
                  </button>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {(['classic', 'pulse', 'chime', 'silent'] as RingtoneId[]).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => void updateSettings({ ringtoneId: r })}
                      className={`h-8 rounded-lg border text-[11px] capitalize font-medium ${
                        msgSettings.ringtoneId === r
                          ? 'bg-[#185ADB] border-[#185ADB] text-white'
                          : 'border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-slate-500">
                  <span>Ringtone Volume</span>
                  <span className="font-mono tabular-nums">{Math.round(msgSettings.ringtoneVolume * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={msgSettings.ringtoneVolume}
                  onChange={(e) => void updateSettings({ ringtoneVolume: Number(e.target.value) })}
                  className="w-full accent-[#185ADB]"
                />
              </div>

              <label className="flex items-center justify-between cursor-pointer text-sm">
                <span>Call Vibration</span>
                <input
                  type="checkbox"
                  checked={msgSettings.vibrationEnabled}
                  onChange={(e) => void updateSettings({ vibrationEnabled: e.target.checked })}
                />
              </label>

              <label className="flex items-center justify-between cursor-pointer text-sm">
                <span>Notification Sound Chime</span>
                <input
                  type="checkbox"
                  checked={msgSettings.soundEnabled}
                  onChange={(e) => void updateSettings({ soundEnabled: e.target.checked })}
                />
              </label>

              <div className="flex items-center justify-between text-sm">
                <span>Speaker Preference</span>
                <select
                  value={msgSettings.speakerPreference}
                  onChange={(e) =>
                    void updateSettings({
                      speakerPreference: e.target.value as 'earpiece' | 'speaker',
                    })
                  }
                  className="h-8 px-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs"
                >
                  <option value="speaker">Speaker</option>
                  <option value="earpiece">Earpiece</option>
                </select>
              </div>

              <label className="flex items-center justify-between cursor-pointer text-sm">
                <span>Prefer Bluetooth Audio</span>
                <input
                  type="checkbox"
                  checked={msgSettings.bluetoothPreferred}
                  onChange={(e) => void updateSettings({ bluetoothPreferred: e.target.checked })}
                />
              </label>

              <div className="flex items-center justify-between text-sm">
                <span>Who Can Call Me</span>
                <select
                  value={msgSettings.callPrivacy}
                  onChange={(e) =>
                    void updateSettings({ callPrivacy: e.target.value as CallPrivacy })
                  }
                  className="h-8 px-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs"
                >
                  <option value="everyone">Everyone</option>
                  <option value="friends">Friends Only</option>
                  <option value="nobody">Nobody</option>
                </select>
              </div>
            </div>

            {/* Presence & Notifications */}
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5 text-sm">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Presence &amp; Privacy
              </p>
              {[
                { key: 'showActiveStatus' as const, label: 'Show Active Status' },
                { key: 'showLastSeen' as const, label: 'Show Last Seen Time' },
                { key: 'allowMessageRequests' as const, label: 'Allow Message Requests' },
                { key: 'notificationsEnabled' as const, label: 'Message Notifications' },
              ].map((item) => (
                <label key={item.key} className="flex items-center justify-between cursor-pointer">
                  <span>{item.label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(msgSettings[item.key])}
                    onChange={(e) => void updateSettings({ [item.key]: e.target.checked })}
                  />
                </label>
              ))}
            </div>

            {/* Chat Bubble Theme */}
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Chat Bubble Theme
              </p>
              <div className="grid grid-cols-5 gap-2">
                {(['cobalt', 'slate', 'ocean', 'emerald', 'sunset'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => void updateSettings({ chatTheme: t })}
                    className={`h-8 rounded-lg text-[10px] capitalize font-semibold ${THEME_STYLES[t]} ${
                      msgSettings.chatTheme === t ? 'ring-2 ring-offset-2 ring-[#185ADB]' : 'opacity-75'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            {/* Blocked Contacts */}
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Blocked Contacts ({blockedUsers.length})
              </p>
              {blockedUsers.length === 0 ? (
                <p className="text-xs text-slate-500">No blocked contacts.</p>
              ) : (
                <div className="space-y-1.5 max-h-32 overflow-y-auto">
                  {blockedUsers.map((bu) => (
                    <div key={bu.id} className="flex items-center justify-between text-xs py-1">
                      <span className="truncate font-medium">
                        {bu.name} (@{bu.username})
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/users/${bu.id}/block`, { method: 'POST' });
                          setBlockedUsers((prev) => prev.filter((x) => x.id !== bu.id));
                          void loadConversations();
                        }}
                        className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-medium"
                      >
                        Unblock
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Group Management Drawer */}
      {groupPanelOpen && activeConv?.isGroup && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4 max-h-[88vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Group Details</h3>
              <button onClick={() => setGroupPanelOpen(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            {amGroupAdmin ? (
              <form onSubmit={saveGroupInfo} className="space-y-2.5">
                <input
                  type="text"
                  value={editGroupTitle}
                  onChange={(e) => setEditGroupTitle(e.target.value)}
                  placeholder="Group Name"
                  className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
                />
                <input
                  type="text"
                  value={editGroupDesc}
                  onChange={(e) => setEditGroupDesc(e.target.value)}
                  placeholder="Group Description"
                  className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
                />
                <button
                  type="submit"
                  className="h-9 px-4 rounded-xl bg-[#185ADB] text-white text-xs font-medium"
                >
                  Save Group Info
                </button>
              </form>
            ) : (
              <div>
                <p className="font-semibold text-sm">{activeConv.title}</p>
                {activeConv.description && <p className="text-xs text-slate-500 mt-0.5">{activeConv.description}</p>}
              </div>
            )}

            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Members ({activeConv.members.length})
              </p>
              {activeConv.members.map((m) => {
                const isAdm = activeConv.adminIds.includes(m.id);
                return (
                  <div key={m.id} className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <Avatar src={m.avatarUrl} name={m.name} size="xs" />
                      <div className="min-w-0">
                        <p className="font-semibold truncate">{m.name}</p>
                        <p className="text-[10px] text-slate-500">{isAdm ? 'Group Admin' : 'Member'}</p>
                      </div>
                    </div>
                    {amGroupAdmin && m.id !== currentUser.id && (
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => void toggleMemberRole(m.id, isAdm ? 'member' : 'admin')}
                          className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-medium"
                        >
                          {isAdm ? 'Demote' : 'Make Admin'}
                        </button>
                        <button
                          onClick={() => void removeGroupMember(m.id)}
                          className="px-2 py-1 rounded bg-red-50 dark:bg-red-950/40 text-red-600 text-[10px]"
                        >
                          Remove
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {amGroupAdmin && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Add Member</p>
                <div className="max-h-36 overflow-y-auto space-y-1">
                  {networkUsers
                    .filter((u) => !activeConv.members.some((m) => m.id === u.id))
                    .map((u) => (
                      <div key={u.id} className="flex items-center justify-between text-xs py-1">
                        <span>{u.name} (@{u.username})</span>
                        <button
                          onClick={() => void addGroupMember(u.id)}
                          className="px-2 py-1 rounded bg-[#185ADB] text-white text-[10px]"
                        >
                          Add
                        </button>
                      </div>
                    ))}
                </div>
              </div>
            )}

            <button
              onClick={() => void removeGroupMember(currentUser.id)}
              className="w-full h-9 rounded-xl border border-red-300 text-red-600 text-xs font-medium"
            >
              Leave Group
            </button>
          </div>
        </div>
      )}

      {/* Forward Message Modal */}
      {forwardMsg && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-sm">Forward Message To</h3>
              <button onClick={() => setForwardMsg(null)}><X className="w-4 h-4" /></button>
            </div>
            <div className="max-h-60 overflow-y-auto space-y-1">
              {conversations.map((c) => (
                <button
                  key={c.id}
                  onClick={() => void handleForwardTo(c.id)}
                  className="w-full px-3 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-left text-xs font-medium flex items-center justify-between"
                >
                  <span className="truncate">{c.title}</span>
                  <Send className="w-3.5 h-3.5 text-[#185ADB]" />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* New Chat / Group Modal */}
      {newChatOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base">New Conversation</h3>
              <button onClick={() => setNewChatOpen(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            {allowGroupChats && selectedIds.length > 1 && (
              <div className="space-y-2">
                <input
                  type="text"
                  value={groupTitle}
                  onChange={(e) => setGroupTitle(e.target.value)}
                  placeholder="Group name"
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
                />
                <input
                  type="text"
                  value={groupDesc}
                  onChange={(e) => setGroupDesc(e.target.value)}
                  placeholder="Group description (optional)"
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm"
                />
              </div>
            )}
            <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {networkUsers.map((u) => {
                const picked = selectedIds.includes(u.id);
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() =>
                      setSelectedIds((prev) =>
                        picked ? prev.filter((id) => id !== u.id) : [...prev, u.id],
                      )
                    }
                    className={`w-full py-2.5 px-2 flex items-center justify-between rounded-lg ${
                      picked ? 'bg-[#EBF1FC] dark:bg-blue-950/40' : 'hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <Avatar src={u.avatarUrl} name={u.name} size="sm" isOnline={u.isOnline} />
                      <div className="text-left">
                        <p className="text-sm font-medium">{u.name}</p>
                        <p className="text-xs text-slate-500">@{u.username}</p>
                      </div>
                    </div>
                    {picked && <Check className="w-4 h-4 text-[#185ADB]" />}
                  </button>
                );
              })}
              {networkUsers.length === 0 && (
                <p className="text-xs text-slate-500 text-center py-6">
                  Invite friends using your referral link to start chatting!
                </p>
              )}
            </div>
            <button
              onClick={() => void createConversation()}
              disabled={selectedIds.length === 0}
              className="w-full h-10 rounded-xl bg-[#185ADB] text-white text-sm font-medium disabled:opacity-40"
            >
              {selectedIds.length > 1 ? 'Create Group Chat' : 'Start Chat'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
