import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Clock,
  Loader2,
  LogOut,
  MessageCircle,
  Send,
  ShieldCheck,
  SkipForward,
  Users,
} from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { VerificationBadge } from '../components/VerificationBadge';
import { useApp } from '../context/AppContext';
import {
  ChatApiError,
  chatService,
  type ChatPartner,
  type LiveChatMessage,
} from '../services/chatService';
import { guestChatService } from '../services/guestChatService';
import { memberService } from '../services/memberService';
import { getCountryFlag } from '../utils/formatters';
import { GuestChatPanel } from './GuestChatPanel';

type ChatPhase = 'idle' | 'searching' | 'timeout' | 'connected';

const QUEUE_DURATION_MS = 3 * 60 * 1000;
const SEARCH_HEARTBEAT_MS = 5 * 1000;
const CONNECTED_HEARTBEAT_MS = 10 * 1000;
const MAX_HEARTBEAT_BACKOFF_MS = 20 * 1000;

function formatClock(secondsLeft: number): string {
  const s = Math.max(0, Math.floor(secondsLeft));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function formatMessageTime(ts: number): string {
  return new Date(ts).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

export const RandomChatPage: React.FC = () => {
  const { user, authLoading, isFirebaseMode, addToast } = useApp();

  const [phase, setPhase] = useState<ChatPhase>('idle');
  const [statusMessage, setStatusMessage] = useState('');
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(false);

  const [onlineCount, setOnlineCount] = useState<number | null>(null);
  const [guestOnlineCount, setGuestOnlineCount] = useState<number | null>(null);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [partner, setPartner] = useState<ChatPartner | null>(null);
  const [partnerAvatar, setPartnerAvatar] = useState<string | undefined>(undefined);
  const [lastPartnerId, setLastPartnerId] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<LiveChatMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(QUEUE_DURATION_MS / 1000);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [connectionWarning, setConnectionWarning] = useState<string | null>(null);

  const phaseRef = useRef<ChatPhase>(phase);
  const roomIdRef = useRef<string | null>(roomId);
  const sessionGenRef = useRef<number>(0);
  const heartbeatInFlightRef = useRef<boolean>(false);
  const heartbeatFailuresRef = useRef<number>(0);
  const startInFlightRef = useRef<boolean>(false);
  const timeoutHandledRef = useRef<boolean>(false);
  const lastTypingSentRef = useRef<boolean>(false);
  const prevMsgCountRef = useRef<number>(0);
  const prevTypingRef = useRef<boolean>(false);
  const typingTimeoutRef = useRef<number | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    roomIdRef.current = roomId;
  }, [roomId]);

  const isEligible = Boolean(
    isFirebaseMode &&
      user &&
      user.accountStatus === 'active' &&
      user.emailVerified &&
      user.profileInitialized !== false
  );

  // Fetch real live online/searching count (member count when signed in, guest count when logged out)
  const refreshLiveStatus = useCallback(async () => {
    if (!isFirebaseMode) return;
    if (user) {
      const status = await chatService.getLiveStatus();
      if (status) setOnlineCount(status.onlineCount);
    } else {
      const status = await guestChatService.getLiveStatus();
      if (status) setGuestOnlineCount(status.onlineCount);
    }
  }, [isFirebaseMode, user]);

  useEffect(() => {
    if (!isFirebaseMode) return;
    refreshLiveStatus();
    const id = window.setInterval(refreshLiveStatus, 15000);
    return () => window.clearInterval(id);
  }, [isFirebaseMode, refreshLiveStatus]);

  // Helper to transition into a matched live room
  const enterConnectedRoom = useCallback((nextRoomId: string, nextPartner: ChatPartner) => {
    timeoutHandledRef.current = false;
    heartbeatFailuresRef.current = 0;
    lastTypingSentRef.current = false;
    prevMsgCountRef.current = 0;
    prevTypingRef.current = false;
    setError('');
    setSessionNotice(null);
    setConnectionWarning(null);
    setStatusMessage('');
    setExpiresAt(null);
    setRoomId(nextRoomId);
    setPartner(nextPartner);
    setLastPartnerId(nextPartner.id);
    setMessages([]);
    setPartnerTyping(false);
    setPhase('connected');
  }, []);

  const resetToIdle = useCallback((notice?: string) => {
    sessionGenRef.current += 1;
    heartbeatFailuresRef.current = 0;
    timeoutHandledRef.current = false;
    lastTypingSentRef.current = false;
    prevMsgCountRef.current = 0;
    prevTypingRef.current = false;
    setRoomId(null);
    setPartner(null);
    setPartnerAvatar(undefined);
    setMessages([]);
    setPartnerTyping(false);
    setExpiresAt(null);
    setStatusMessage('');
    setInputText('');
    setConnectionWarning(null);
    setSessionNotice(notice ?? null);
    setPhase('idle');
  }, []);

  const applyServerResult = useCallback(
    (result: Awaited<ReturnType<typeof chatService.heartbeat>>) => {
      heartbeatFailuresRef.current = 0;
      setConnectionWarning(null);
      if (result.status === 'connected' && result.roomId && result.partner) {
        if (roomIdRef.current !== result.roomId || phaseRef.current !== 'connected') {
          enterConnectedRoom(result.roomId, result.partner);
        }
        return;
      }
      if (result.status === 'searching') {
        timeoutHandledRef.current = false;
        setExpiresAt(result.expiresAt);
        setStatusMessage('Nobody is online right now. Please wait while we search for someone.');
        setPhase('searching');
        return;
      }
      if (result.status === 'timeout') {
        timeoutHandledRef.current = true;
        sessionGenRef.current += 1;
        setExpiresAt(null);
        setRoomId(null);
        setPartner(null);
        setStatusMessage('No members are available right now. Please try again later.');
        setPhase('timeout');
        return;
      }
      if (result.status === 'ended') {
        const msg =
          result.endReason === 'partner_disconnected'
            ? 'Your chat partner disconnected.'
            : result.endReason === 'skipped'
              ? 'Your chat partner moved to a new conversation.'
              : 'Your chat partner left the conversation.';
        resetToIdle(msg);
        return;
      }
    },
    [enterConnectedRoom, resetToIdle]
  );

  // Lazy-load partner compressed thumbnail when connected
  useEffect(() => {
    if (!partner?.hasAvatar) {
      setPartnerAvatar(undefined);
      return;
    }
    let cancelled = false;
    memberService.getAvatar(partner.id).then((url) => {
      if (!cancelled) setPartnerAvatar(url ?? undefined);
    });
    return () => {
      cancelled = true;
    };
  }, [partner?.id, partner?.hasAvatar]);

  // Real-time RTDB listener on userActiveRoom/{uid} for instant auto-match notification
  useEffect(() => {
    if (!isEligible || !user) return;
    if (phase !== 'searching' && phase !== 'connected') return;

    const unsub = chatService.subscribeUserActiveRoom(user.id, (record) => {
      if (!record) return;
      if (record.status === 'active' && record.roomId && record.partner) {
        if (roomIdRef.current !== record.roomId || phaseRef.current !== 'connected') {
          enterConnectedRoom(record.roomId, record.partner);
        }
      } else if (record.status === 'ended' && phaseRef.current === 'connected') {
        const msg =
          record.endReason === 'partner_disconnected'
            ? 'Your chat partner disconnected.'
            : record.endReason === 'skipped'
              ? 'Your chat partner moved to a new conversation.'
              : 'Your chat partner left the conversation.';
        resetToIdle(msg);
      }
    });

    return () => unsub();
  }, [isEligible, user, phase, enterConnectedRoom, resetToIdle]);

  // Real-time RTDB listeners for room messages, room status, and partner typing
  useEffect(() => {
    if (phase !== 'connected' || !roomId || !partner || !user) return;

    chatService.registerTypingOnDisconnect(roomId, user.id);

    const unsubMessages = chatService.subscribeMessages(roomId, (list) => {
      setMessages(list);
    });
    const unsubTyping = chatService.subscribePartnerTyping(roomId, partner.id, (typing) => {
      setPartnerTyping(typing);
    });
    const unsubStatus = chatService.subscribeRoomStatus(roomId, (info) => {
      if (info?.status === 'ended' && phaseRef.current === 'connected') {
        const msg =
          info.endReason === 'partner_disconnected'
            ? 'Your chat partner disconnected.'
            : info.endReason === 'skipped'
              ? 'Your chat partner moved to a new conversation.'
              : 'Your chat partner left the conversation.';
        resetToIdle(msg);
      }
    });

    return () => {
      unsubMessages();
      unsubTyping();
      unsubStatus();
      chatService.setTyping(roomId, user.id, false);
    };
  }, [phase, roomId, partner, user, resetToIdle]);

  // Non-overlapping chained setTimeout heartbeat loop with exponential backoff on transient errors
  useEffect(() => {
    if (!isEligible || (phase !== 'searching' && phase !== 'connected')) return;
    let cancelled = false;
    let timerId: number | null = null;
    const baseInterval = phase === 'connected' ? CONNECTED_HEARTBEAT_MS : SEARCH_HEARTBEAT_MS;
    const myGen = sessionGenRef.current;

    const schedule = (delayMs: number) => {
      if (cancelled) return;
      timerId = window.setTimeout(runPoll, delayMs);
    };

    const runPoll = async () => {
      if (cancelled || myGen !== sessionGenRef.current) return;
      if (heartbeatInFlightRef.current || startInFlightRef.current) {
        schedule(800);
        return;
      }
      heartbeatInFlightRef.current = true;
      let nextDelay = baseInterval;
      try {
        const result = await chatService.heartbeat();
        if (!cancelled && myGen === sessionGenRef.current) {
          applyServerResult(result);
        }
      } catch (err) {
        if (cancelled || myGen !== sessionGenRef.current) return;
        if (err instanceof ChatApiError && err.kind === 'auth') {
          resetToIdle(err.message);
          return;
        }
        heartbeatFailuresRef.current += 1;
        const fails = heartbeatFailuresRef.current;
        nextDelay = Math.min(MAX_HEARTBEAT_BACKOFF_MS, baseInterval * Math.pow(1.6, Math.min(fails, 4)));
        if (fails >= 2) {
          setConnectionWarning(
            err instanceof ChatApiError && err.kind === 'network'
              ? 'Connection weak — retrying automatically...'
              : 'Sync briefly delayed — reconnecting...'
          );
        }
      } finally {
        heartbeatInFlightRef.current = false;
      }
      schedule(nextDelay);
    };

    schedule(baseInterval);
    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [isEligible, phase, applyServerResult, resetToIdle]);

  // 1-second UI countdown toward the 3-minute queue timeout
  useEffect(() => {
    if (phase !== 'searching' || !expiresAt) return;
    const tick = () => {
      const left = Math.ceil((expiresAt - Date.now()) / 1000);
      setRemainingSeconds(Math.max(0, left));
      if (left <= 0 && !timeoutHandledRef.current) {
        timeoutHandledRef.current = true;
        sessionGenRef.current += 1;
        chatService.leave('leave');
        setExpiresAt(null);
        setStatusMessage('No members are available right now. Please try again later.');
        setPhase('timeout');
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [phase, expiresAt]);

  // Clean up on browser tab close / navigation away
  useEffect(() => {
    if (!isEligible) return;
    const onPageHide = () => {
      if (phaseRef.current === 'searching' || phaseRef.current === 'connected') {
        chatService.sendLeaveKeepalive('disconnect');
      }
    };
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      if (phaseRef.current === 'searching' || phaseRef.current === 'connected') {
        chatService.leave('disconnect');
      }
    };
  }, [isEligible]);

  // Scroll only when messages grow or partner starts typing
  useEffect(() => {
    const msgGrew = messages.length > prevMsgCountRef.current;
    const typingStarted = partnerTyping && !prevTypingRef.current;
    prevMsgCountRef.current = messages.length;
    prevTypingRef.current = partnerTyping;
    if (msgGrew || typingStarted) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, partnerTyping]);

  const handleStartChat = async (excludeId?: string, reason: 'start' | 'next' = 'start') => {
    if (!isEligible || startInFlightRef.current) return;
    startInFlightRef.current = true;
    const myGen = ++sessionGenRef.current;
    const wasConnected = phaseRef.current === 'connected';
    setError('');
    setSessionNotice(null);
    setConnectionWarning(null);
    setStarting(true);
    try {
      const result = await chatService.startMatch(excludeId, reason);
      if (myGen !== sessionGenRef.current) return;
      applyServerResult(result);
      refreshLiveStatus();
    } catch (err) {
      if (myGen !== sessionGenRef.current) return;
      const msg =
        err instanceof Error
          ? err.message
          : 'Random Chat is temporarily busy. Please try again in a moment.';
      if (reason === 'next' && wasConnected && err instanceof ChatApiError && err.retryable) {
        addToast({
          type: 'error',
          title: 'Could not switch right now',
          description: msg,
        });
      } else {
        setError(msg);
        setPhase('idle');
      }
    } finally {
      startInFlightRef.current = false;
      setStarting(false);
    }
  };

  const handleNext = () => {
    const exclude = partner?.id ?? lastPartnerId;
    handleStartChat(exclude, 'next');
  };

  const handleLeave = async () => {
    if (typingTimeoutRef.current) {
      window.clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = null;
    }
    if (roomId && user) {
      chatService.setTyping(roomId, user.id, false);
    }
    resetToIdle();
    await chatService.leave('leave');
    refreshLiveStatus();
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setInputText(value);
    if (phase !== 'connected' || !roomId || !user) return;
    const isTyping = value.trim().length > 0;
    if (isTyping !== lastTypingSentRef.current) {
      lastTypingSentRef.current = isTyping;
      chatService.setTyping(roomId, user.id, isTyping);
    }
    if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = window.setTimeout(() => {
      if (lastTypingSentRef.current) {
        lastTypingSentRef.current = false;
        chatService.setTyping(roomId, user.id, false);
      }
    }, 2500);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = inputText.trim();
    if (!text || !roomId || !user || phase !== 'connected' || sending) return;
    setSending(true);
    setInputText('');
    if (typingTimeoutRef.current) {
      window.clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = null;
    }
    if (lastTypingSentRef.current) {
      lastTypingSentRef.current = false;
      chatService.setTyping(roomId, user.id, false);
    }
    try {
      await chatService.sendMessage(roomId, user.id, text);
    } catch (err) {
      setInputText(text);
      addToast({
        type: 'error',
        title: 'Message failed',
        description: err instanceof Error ? err.message : 'Unable to send your message right now.',
      });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="paper-surface min-h-[calc(100vh-4rem)]">
      <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 py-8 lg:py-10 space-y-4">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#2F7D95] mb-1">
              Live Matching
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#0B2238]">
              Random Chat
            </h1>
            <p className="text-sm text-[#4A5D6E]">
              {!user && isFirebaseMode
                ? 'Click Start Chat to chat anonymously with another guest visitor.'
                : 'Click Start Chat to go online automatically and match with another verified member.'}
            </p>
          </div>

          {isFirebaseMode && user && onlineCount !== null && (
            <span className="inline-flex items-center gap-1.5 font-mono text-xs text-[#0B2238] tabular-nums shrink-0">
              <Users className="h-4 w-4 text-[#2F7D95]" />
              {onlineCount} {onlineCount === 1 ? 'member' : 'members'} online now
            </span>
          )}
          {isFirebaseMode && !user && guestOnlineCount !== null && (
            <span className="inline-flex items-center gap-1.5 font-mono text-xs text-[#0B2238] tabular-nums shrink-0">
              <Users className="h-4 w-4 text-[#2F7D95]" />
              {guestOnlineCount} {guestOnlineCount === 1 ? 'guest' : 'guests'} online now
            </span>
          )}
        </div>

        {error && (
          <div className="rounded-lg bg-rose-100/75 border border-rose-800/25 px-4 py-3 text-sm text-rose-900 flex items-start gap-2.5">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Main Chat Surface */}
        <div className="rounded-xl bg-[#F2EFE5] border border-[#0B2238]/20 overflow-hidden flex flex-col h-[calc(100vh-14.5rem)] min-h-[500px] max-h-[680px]">
          {authLoading ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 font-mono text-xs uppercase tracking-wider text-[#4A5D6E]">
              <Loader2 className="h-5 w-5 animate-spin text-[#0B2238]" />
              Checking your session...
            </div>
          ) : !isFirebaseMode ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 sm:p-10 text-center">
              <div className="h-14 w-14 rounded-full bg-[#0B2238] text-[#B8E0EC] flex items-center justify-center mb-5">
                <MessageCircle className="h-6 w-6" />
              </div>
              <h2 className="font-display text-2xl font-bold text-[#0B2238]">
                Firebase connection required
              </h2>
              <p className="mt-2.5 text-sm text-[#4A5D6E] max-w-md leading-relaxed">
                Real-time Random Chat requires live Firebase Authentication and Realtime Database
                configuration. No simulated users or fake matches are displayed.
              </p>
            </div>
          ) : !user ? (
            <GuestChatPanel onOnlineCountChange={setGuestOnlineCount} />
          ) : user.accountStatus === 'suspended' ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 sm:p-10 text-center">
              <h2 className="font-display text-2xl font-bold text-[#0B2238]">Account Suspended</h2>
              <p className="mt-2.5 text-sm text-[#4A5D6E] max-w-md leading-relaxed">
                Your account is currently suspended and cannot join Random Chat.
              </p>
            </div>
          ) : !user.emailVerified ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 sm:p-10 text-center">
              <div className="h-14 w-14 rounded-full bg-[#0B2238] text-[#B8E0EC] flex items-center justify-center mb-5">
                <ShieldCheck className="h-6 w-6" />
              </div>
              <h2 className="font-display text-2xl font-bold text-[#0B2238]">
                Verify your email first
              </h2>
              <p className="mt-2.5 text-sm text-[#4A5D6E] max-w-md leading-relaxed">
                Random Chat is reserved for email-verified members. Please confirm your email
                address to start matching with others automatically.
              </p>
              <Link
                to="/verify-email"
                className="mt-7 inline-flex items-center justify-center rounded-md bg-[#0B2238] px-6 py-2.5 font-nav text-[19px] tracking-[0.09em] text-[#E8E5D9] hover:bg-[#1D3954] transition-colors"
              >
                Verify Email
              </Link>
            </div>
          ) : user.profileInitialized === false ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 sm:p-10 text-center">
              <h2 className="font-display text-2xl font-bold text-[#0B2238]">
                Complete your profile first
              </h2>
              <p className="mt-2.5 text-sm text-[#4A5D6E] max-w-md leading-relaxed">
                Save your name, country, city, and home district once in Profile Settings so other
                members know who they are chatting with.
              </p>
              <Link
                to="/dashboard/profile"
                className="mt-7 inline-flex items-center justify-center rounded-md bg-[#0B2238] px-6 py-2.5 font-nav text-[19px] tracking-[0.09em] text-[#E8E5D9] hover:bg-[#1D3954] transition-colors"
              >
                Open Profile Settings
              </Link>
            </div>
          ) : phase === 'idle' ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 sm:p-10 text-center">
              {sessionNotice && (
                <div className="mb-6 rounded-md bg-[#E8E5D9] border border-[#0B2238]/20 px-4 py-2.5 font-mono text-xs text-[#0B2238]">
                  {sessionNotice}
                </div>
              )}

              <div className="h-16 w-16 rounded-full bg-[#0B2238] text-[#B8E0EC] flex items-center justify-center mb-5">
                <MessageCircle className="h-7 w-7" />
              </div>

              <h2 className="font-display text-2xl font-bold text-[#0B2238]">
                Meet a fellow Bangladeshi worldwide
              </h2>
              <p className="mt-2.5 text-sm text-[#4A5D6E] max-w-md leading-relaxed">
                Clicking Start Chat automatically sets you online and connects you instantly with
                another verified member who is searching right now.
              </p>

              <button
                type="button"
                disabled={starting}
                onClick={() => handleStartChat(undefined, 'start')}
                className="mt-7 inline-flex items-center justify-center gap-2 rounded-md bg-[#0B2238] px-7 py-3 font-nav text-[20px] tracking-[0.09em] text-[#E8E5D9] hover:bg-[#1D3954] disabled:opacity-60 transition-colors"
              >
                {starting ? (
                  <Loader2 className="h-4.5 w-4.5 animate-spin" />
                ) : (
                  <MessageCircle className="h-4.5 w-4.5" />
                )}
                {starting ? 'Connecting...' : 'Start Chat'}
              </button>

              <p className="mt-8 font-mono text-[11px] text-[#4A5D6E] flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-[#2F7D95] shrink-0" />
                Real-time matching powered by Firebase · Your email is never shared.
              </p>
            </div>
          ) : phase === 'searching' ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 sm:p-10 text-center">
              <div className="relative h-24 w-24 flex items-center justify-center mb-6">
                <span className="animate-pulse-ring absolute inset-0 rounded-full border-2 border-[#B8E0EC]" />
                <span
                  className="animate-pulse-ring absolute inset-2 rounded-full border-2 border-[#0B2238]"
                  style={{ animationDelay: '0.45s' }}
                />
                <div className="relative z-10 h-14 w-14 rounded-full bg-[#0B2238] text-[#E8E5D9] flex items-center justify-center">
                  <MessageCircle className="h-6 w-6 text-[#B8E0EC]" />
                </div>
              </div>
              <h2 className="font-display text-xl font-semibold text-[#0B2238] max-w-md">
                {statusMessage ||
                  'Nobody is online right now. Please wait while we search for someone.'}
              </h2>
              <p className="mt-3 inline-flex items-center gap-1.5 font-mono text-xs text-[#4A5D6E] tabular-nums">
                <Clock className="h-3.5 w-3.5 text-[#2F7D95]" />
                Waiting up to {formatClock(remainingSeconds)}
              </p>
              {connectionWarning && (
                <p className="mt-2 font-mono text-[11px] text-amber-800">{connectionWarning}</p>
              )}
              <button
                type="button"
                onClick={handleLeave}
                className="mt-6 rounded-md border border-[#0B2238]/25 px-5 py-2 text-sm font-medium text-[#0B2238] hover:bg-[#0B2238]/6 transition-colors"
              >
                Cancel Searching
              </button>
            </div>
          ) : phase === 'timeout' ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 sm:p-10 text-center">
              <div className="h-14 w-14 rounded-full bg-[#DCD7C6] text-[#0B2238] flex items-center justify-center mb-5">
                <Clock className="h-6 w-6" />
              </div>
              <h2 className="font-display text-xl font-semibold text-[#0B2238] max-w-md">
                {statusMessage || 'No members are available right now. Please try again later.'}
              </h2>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  disabled={starting}
                  onClick={() => handleStartChat(undefined, 'start')}
                  className="inline-flex items-center justify-center gap-2 rounded-md bg-[#0B2238] px-6 py-2.5 font-nav text-[19px] tracking-[0.09em] text-[#E8E5D9] hover:bg-[#1D3954] disabled:opacity-60 transition-colors"
                >
                  <MessageCircle className="h-4 w-4" />
                  Try Again
                </button>
                <button
                  type="button"
                  onClick={() => resetToIdle()}
                  className="rounded-md border border-[#0B2238]/25 px-5 py-2.5 text-sm font-medium text-[#4A5D6E] hover:text-[#0B2238] hover:bg-[#0B2238]/6 transition-colors"
                >
                  Back
                </button>
              </div>
            </div>
          ) : partner ? (
            <>
              {/* Active Chat Header */}
              <div className="px-4 sm:px-5 py-3.5 border-b border-[#0B2238]/15 bg-[#F2EFE5] flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="relative shrink-0">
                    <Avatar
                      name={partner.fullName}
                      src={partnerAvatar}
                      tone={partner.avatarTone}
                      size="md"
                    />
                    <span
                      title="Online"
                      className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-emerald-600 ring-2 ring-[#F2EFE5]"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <h2 className="font-display text-sm sm:text-base font-semibold text-[#0B2238] truncate">
                        {partner.fullName}
                      </h2>
                      {partner.verificationStatus === 'verified' && <VerificationBadge />}
                    </div>
                    <p className="font-mono text-[11px] text-[#4A5D6E] truncate">
                      {partner.countryCode && (
                        <span aria-hidden="true" className="mr-1">
                          {getCountryFlag(partner.countryCode)}
                        </span>
                      )}
                      {[partner.city, partner.country].filter(Boolean).join(', ') ||
                        'Location not set'}
                      {partner.homeDistrict ? ` · From ${partner.homeDistrict}` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={starting}
                    onClick={handleNext}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#0B2238] px-3 sm:px-3.5 py-2 font-nav text-[17px] tracking-[0.08em] text-[#E8E5D9] hover:bg-[#1D3954] disabled:opacity-60 transition-colors whitespace-nowrap"
                  >
                    <SkipForward className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                    Next
                  </button>
                  <button
                    type="button"
                    onClick={handleLeave}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#0B2238]/20 px-3 sm:px-3.5 py-2 text-xs sm:text-sm font-medium text-[#4A5D6E] hover:text-rose-800 hover:border-rose-800/35 hover:bg-rose-100/50 transition-colors whitespace-nowrap"
                  >
                    <LogOut className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                    <span className="hidden sm:inline">Leave</span>
                  </button>
                </div>
              </div>

              {/* Messages Area */}
              <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-3.5 bg-[#E8E5D9]/60">
                {connectionWarning && (
                  <div className="text-center">
                    <p className="inline-block font-mono text-[11px] text-amber-900 bg-amber-100/80 border border-amber-800/20 rounded-md px-3 py-1">
                      {connectionWarning}
                    </p>
                  </div>
                )}
                <div className="text-center py-1">
                  <p className="inline-block font-mono text-[11px] text-[#4A5D6E] bg-[#F2EFE5] border border-[#0B2238]/15 rounded-md px-3.5 py-1.5">
                    Connected with {partner.fullName} from {partner.city}, {partner.country}. Say
                    hello!
                  </p>
                </div>

                {messages.map((msg) => {
                  const isMe = msg.senderId === user.id;
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`max-w-[82%] sm:max-w-[70%] rounded-xl px-4 py-2.5 text-sm leading-relaxed break-words ${
                          isMe
                            ? 'bg-[#0B2238] text-[#E8E5D9] rounded-br-sm'
                            : 'bg-[#F2EFE5] border border-[#0B2238]/15 text-[#0B2238] rounded-bl-sm'
                        }`}
                      >
                        {msg.text}
                      </div>
                      <span className="mt-1 px-1 font-mono text-[10px] text-[#4A5D6E] tabular-nums">
                        {formatMessageTime(msg.createdAt)}
                      </span>
                    </div>
                  );
                })}

                {partnerTyping && (
                  <div className="flex items-start">
                    <div className="rounded-xl rounded-bl-sm bg-[#F2EFE5] border border-[#0B2238]/15 px-4 py-3 flex items-center gap-1.5">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#4A5D6E] animate-bounce" />
                      <span
                        className="h-1.5 w-1.5 rounded-full bg-[#4A5D6E] animate-bounce"
                        style={{ animationDelay: '0.15s' }}
                      />
                      <span
                        className="h-1.5 w-1.5 rounded-full bg-[#4A5D6E] animate-bounce"
                        style={{ animationDelay: '0.3s' }}
                      />
                      <span className="sr-only">{partner.fullName} is typing</span>
                    </div>
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>

              {/* Message Input Bar */}
              <form
                onSubmit={handleSend}
                className="p-3 sm:p-4 border-t border-[#0B2238]/15 bg-[#F2EFE5] flex items-center gap-2.5 shrink-0"
              >
                <input
                  type="text"
                  maxLength={1000}
                  value={inputText}
                  onChange={handleInputChange}
                  placeholder={`Message ${partner.fullName.split(' ')[0]}...`}
                  aria-label="Type your message"
                  className="flex-1 rounded-md border border-[#0B2238]/25 bg-[#E8E5D9]/65 px-4 py-2.5 text-sm text-[#0B2238] placeholder:text-[#4A5D6E]/60 focus:bg-[#F2EFE5] focus:border-[#0B2238] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!inputText.trim() || sending}
                  className="inline-flex items-center justify-center gap-1.5 rounded-md bg-[#0B2238] px-4 sm:px-5 py-2.5 font-nav text-[18px] tracking-[0.08em] text-[#E8E5D9] hover:bg-[#1D3954] disabled:opacity-45 disabled:cursor-not-allowed transition-colors shrink-0"
                >
                  <Send className="h-4 w-4" />
                  <span className="hidden sm:inline">Send</span>
                </button>
              </form>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};
