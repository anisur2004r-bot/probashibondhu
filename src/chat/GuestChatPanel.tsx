import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Clock,
  Loader2,
  LogOut,
  MessageCircle,
  Send,
  ShieldCheck,
  SkipForward,
  UserRound,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  GuestChatApiError,
  guestChatService,
  type GuestChatMatchResponse,
  type GuestChatMessage,
} from '../services/guestChatService';

type GuestPhase = 'idle' | 'searching' | 'timeout' | 'connected';

const QUEUE_DURATION_MS = 3 * 60 * 1000;
const SEARCH_POLL_MS = 2500;
const CONNECTED_POLL_MS = 2000;
const MAX_BACKOFF_MS = 10000;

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

function formatEndReason(endReason?: string): string {
  if (endReason === 'partner_disconnected') return 'The stranger disconnected.';
  if (endReason === 'skipped') return 'The stranger moved to a new conversation.';
  return 'The stranger left the conversation.';
}

interface GuestChatPanelProps {
  onOnlineCountChange?: (count: number) => void;
}

export const GuestChatPanel: React.FC<GuestChatPanelProps> = ({ onOnlineCountChange }) => {
  const { addToast } = useApp();

  const [phase, setPhase] = useState<GuestPhase>('idle');
  const [statusMessage, setStatusMessage] = useState('');
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(false);

  const [roomId, setRoomId] = useState<string | null>(null);
  const [messages, setMessages] = useState<GuestChatMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [strangerTyping, setStrangerTyping] = useState(false);
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(QUEUE_DURATION_MS / 1000);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  const [connectionWarning, setConnectionWarning] = useState<string | null>(null);

  const phaseRef = useRef<GuestPhase>(phase);
  const roomIdRef = useRef<string | null>(roomId);
  const sessionGenRef = useRef<number>(0);
  const heartbeatInFlightRef = useRef<boolean>(false);
  const heartbeatFailuresRef = useRef<number>(0);
  const startInFlightRef = useRef<boolean>(false);
  const timeoutHandledRef = useRef<boolean>(false);
  const lastMessageTsRef = useRef<number>(0);
  const prevMsgCountRef = useRef<number>(0);
  const prevTypingRef = useRef<boolean>(false);
  const typingTimeoutRef = useRef<number | null>(null);
  const lastTypingSentRef = useRef<boolean>(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    roomIdRef.current = roomId;
  }, [roomId]);

  const refreshStatus = useCallback(async () => {
    const status = await guestChatService.getLiveStatus();
    if (status && onOnlineCountChange) {
      onOnlineCountChange(status.onlineCount);
    }
  }, [onOnlineCountChange]);

  const resetToIdle = useCallback((notice?: string) => {
    sessionGenRef.current += 1;
    heartbeatFailuresRef.current = 0;
    timeoutHandledRef.current = false;
    lastMessageTsRef.current = 0;
    prevMsgCountRef.current = 0;
    prevTypingRef.current = false;
    setRoomId(null);
    setMessages([]);
    setStrangerTyping(false);
    setExpiresAt(null);
    setStatusMessage('');
    setInputText('');
    setConnectionWarning(null);
    lastTypingSentRef.current = false;
    setSessionNotice(notice ?? null);
    setPhase('idle');
  }, []);

  const mergeMessages = useCallback((incoming: GuestChatMessage[]) => {
    if (incoming.length === 0) return;
    let maxTs = lastMessageTsRef.current;
    for (const m of incoming) {
      if (m.createdAt > maxTs) maxTs = m.createdAt;
    }
    lastMessageTsRef.current = maxTs;

    setMessages((prev) => {
      const existingIds = new Set(prev.map((m) => m.id));
      let hasNew = false;
      for (const m of incoming) {
        if (!existingIds.has(m.id)) {
          hasNew = true;
          break;
        }
      }
      if (!hasNew) return prev;

      const byId = new Map<string, GuestChatMessage>();
      for (const m of prev) byId.set(m.id, m);
      for (const m of incoming) byId.set(m.id, m);
      return Array.from(byId.values()).sort((a, b) => a.createdAt - b.createdAt);
    });
  }, []);

  const applyServerResult = useCallback(
    (result: GuestChatMatchResponse) => {
      heartbeatFailuresRef.current = 0;
      setConnectionWarning(null);

      if (result.status === 'connected') {
        timeoutHandledRef.current = false;
        setError('');
        setSessionNotice(null);
        setStatusMessage('');
        setExpiresAt(null);
        if (roomIdRef.current !== result.roomId || phaseRef.current !== 'connected') {
          let maxTs = 0;
          for (const m of result.messages) {
            if (m.createdAt > maxTs) maxTs = m.createdAt;
          }
          lastMessageTsRef.current = maxTs;
          prevMsgCountRef.current = result.messages.length;
          prevTypingRef.current = result.partnerTyping;
          setRoomId(result.roomId);
          setMessages(result.messages);
          setStrangerTyping(result.partnerTyping);
          setPhase('connected');
        } else {
          mergeMessages(result.messages);
          setStrangerTyping((prev) => (prev === result.partnerTyping ? prev : result.partnerTyping));
        }
        return;
      }
      if (result.status === 'searching') {
        timeoutHandledRef.current = false;
        lastMessageTsRef.current = 0;
        setRoomId(null);
        setMessages((prev) => (prev.length === 0 ? prev : []));
        setStrangerTyping(false);
        setExpiresAt(result.expiresAt);
        setStatusMessage('Nobody is online right now. Please wait while we search for someone.');
        setPhase('searching');
        return;
      }
      if (result.status === 'timeout') {
        timeoutHandledRef.current = true;
        sessionGenRef.current += 1;
        lastMessageTsRef.current = 0;
        setExpiresAt(null);
        setRoomId(null);
        setMessages([]);
        setStrangerTyping(false);
        setStatusMessage('No strangers are available right now. Please try again later.');
        setPhase('timeout');
        return;
      }
      if (result.status === 'ended') {
        resetToIdle(formatEndReason(result.endReason));
        return;
      }
      if (result.status === 'idle' && (phaseRef.current === 'searching' || phaseRef.current === 'connected')) {
        resetToIdle();
      }
    },
    [mergeMessages, resetToIdle]
  );

  // Non-overlapping chained setTimeout heartbeat loop with exponential backoff on transient errors
  useEffect(() => {
    if (phase !== 'searching' && phase !== 'connected') return;
    let cancelled = false;
    let timerId: number | null = null;
    const baseInterval = phase === 'connected' ? CONNECTED_POLL_MS : SEARCH_POLL_MS;
    const myGen = sessionGenRef.current;

    const schedule = (delayMs: number) => {
      if (cancelled) return;
      timerId = window.setTimeout(runPoll, delayMs);
    };

    const runPoll = async () => {
      if (cancelled || myGen !== sessionGenRef.current) return;
      if (heartbeatInFlightRef.current || startInFlightRef.current) {
        schedule(600);
        return;
      }
      heartbeatInFlightRef.current = true;
      let nextDelay = baseInterval;
      try {
        const since =
          phaseRef.current === 'connected' && lastMessageTsRef.current > 0
            ? Math.max(0, lastMessageTsRef.current - 500)
            : undefined;
        const result = await guestChatService.heartbeat(since);
        if (!cancelled && myGen === sessionGenRef.current) {
          applyServerResult(result);
        }
      } catch (err) {
        if (cancelled || myGen !== sessionGenRef.current) return;
        if (err instanceof GuestChatApiError && err.kind === 'auth') {
          resetToIdle(err.message);
          return;
        }
        heartbeatFailuresRef.current += 1;
        const fails = heartbeatFailuresRef.current;
        nextDelay = Math.min(MAX_BACKOFF_MS, baseInterval * Math.pow(1.6, Math.min(fails, 4)));
        if (fails >= 2) {
          setConnectionWarning(
            err instanceof GuestChatApiError && err.kind === 'network'
              ? 'Connection weak — retrying automatically...'
              : 'Chat sync is briefly delayed — reconnecting...'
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
  }, [phase, applyServerResult, resetToIdle]);

  // 1-second countdown toward the 3-minute queue timeout
  useEffect(() => {
    if (phase !== 'searching' || !expiresAt) return;
    const tick = () => {
      const left = Math.ceil((expiresAt - Date.now()) / 1000);
      setRemainingSeconds(Math.max(0, left));
      if (left <= 0 && !timeoutHandledRef.current) {
        timeoutHandledRef.current = true;
        sessionGenRef.current += 1;
        guestChatService.leave('leave');
        setExpiresAt(null);
        setStatusMessage('No strangers are available right now. Please try again later.');
        setPhase('timeout');
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [phase, expiresAt]);

  // Clean up on browser tab close / navigating away
  useEffect(() => {
    const onPageHide = () => {
      if (phaseRef.current === 'searching' || phaseRef.current === 'connected') {
        guestChatService.sendLeaveKeepalive('disconnect');
      }
    };
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
      if (phaseRef.current === 'searching' || phaseRef.current === 'connected') {
        guestChatService.leave('disconnect');
      }
    };
  }, []);

  // Scroll only when a new message arrives or stranger starts typing (avoid poll scroll-jacking)
  useEffect(() => {
    const msgGrew = messages.length > prevMsgCountRef.current;
    const typingStarted = strangerTyping && !prevTypingRef.current;
    prevMsgCountRef.current = messages.length;
    prevTypingRef.current = strangerTyping;
    if (msgGrew || typingStarted) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, strangerTyping]);

  const handleStart = async (reason: 'start' | 'next' = 'start') => {
    if (startInFlightRef.current) return;
    startInFlightRef.current = true;
    const myGen = ++sessionGenRef.current;
    const wasConnected = phaseRef.current === 'connected';
    setError('');
    setSessionNotice(null);
    setConnectionWarning(null);
    setStarting(true);
    try {
      const result = await guestChatService.startMatch(reason);
      if (myGen !== sessionGenRef.current) return;
      applyServerResult(result);
      refreshStatus();
    } catch (err) {
      if (myGen !== sessionGenRef.current) return;
      const msg =
        err instanceof Error
          ? err.message
          : 'Guest Chat is temporarily busy. Please try again in a moment.';
      if (reason === 'next' && wasConnected && err instanceof GuestChatApiError && err.retryable) {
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

  const handleLeave = async () => {
    if (typingTimeoutRef.current) {
      window.clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = null;
    }
    resetToIdle();
    await guestChatService.leave('leave');
    refreshStatus();
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setInputText(value);
    if (phase !== 'connected' || !roomId) return;

    const isTyping = value.trim().length > 0;
    if (isTyping !== lastTypingSentRef.current) {
      lastTypingSentRef.current = isTyping;
      guestChatService.setTyping(isTyping);
    }
    if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = window.setTimeout(() => {
      if (lastTypingSentRef.current) {
        lastTypingSentRef.current = false;
        guestChatService.setTyping(false);
      }
    }, 2500);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = inputText.trim();
    if (!text || !roomId || phase !== 'connected' || sending) return;
    setSending(true);
    setInputText('');
    if (typingTimeoutRef.current) {
      window.clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = null;
    }
    lastTypingSentRef.current = false;
    try {
      const saved = await guestChatService.sendMessage(text);
      mergeMessages([saved]);
      setConnectionWarning(null);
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

  if (phase === 'idle') {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 sm:p-10 text-center">
        {error && (
          <div className="mb-5 max-w-md w-full rounded-lg bg-rose-100/80 border border-rose-800/25 px-4 py-3 text-xs text-rose-900 flex items-start gap-2 text-left">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {sessionNotice && (
          <div className="mb-5 rounded-md bg-[#E8E5D9] border border-[#0B2238]/20 px-4 py-2.5 font-mono text-xs text-[#0B2238]">
            {sessionNotice}
          </div>
        )}

        <div className="h-16 w-16 rounded-full bg-[#0B2238] text-[#B8E0EC] flex items-center justify-center mb-5">
          <MessageCircle className="h-7 w-7" />
        </div>

        <h2 className="font-display text-2xl font-bold text-[#0B2238]">
          Chatting with a stranger
        </h2>
        <p className="mt-2.5 text-sm text-[#4A5D6E] max-w-md leading-relaxed">
          No account, name, or profile needed. Clicking Start Chat matches you privately with
          another guest visitor who is searching right now.
        </p>

        <button
          type="button"
          disabled={starting}
          onClick={() => handleStart('start')}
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
          Guest-to-guest only · Completely separate from member accounts.
        </p>
      </div>
    );
  }

  if (phase === 'searching') {
    return (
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
          {statusMessage || 'Nobody is online right now. Please wait while we search for someone.'}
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
    );
  }

  if (phase === 'timeout') {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 sm:p-10 text-center">
        <div className="h-14 w-14 rounded-full bg-[#DCD7C6] text-[#0B2238] flex items-center justify-center mb-5">
          <Clock className="h-6 w-6" />
        </div>
        <h2 className="font-display text-xl font-semibold text-[#0B2238] max-w-md">
          {statusMessage || 'No strangers are available right now. Please try again later.'}
        </h2>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            disabled={starting}
            onClick={() => handleStart('start')}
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
    );
  }

  return (
    <>
      {/* Active Guest Chat Header */}
      <div className="px-4 sm:px-5 py-3.5 border-b border-[#0B2238]/15 bg-[#F2EFE5] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="relative shrink-0">
            <div className="h-10 w-10 rounded-full bg-gradient-to-br from-[#0B2238] to-[#2F7D95] text-[#E8E5D9] flex items-center justify-center">
              <UserRound className="h-5 w-5" />
            </div>
            <span
              title="Connected"
              className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-emerald-600 ring-2 ring-[#F2EFE5]"
            />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-sm sm:text-base font-semibold text-[#0B2238] truncate">
              Stranger
            </h2>
            <p className="font-mono text-[11px] text-[#4A5D6E] truncate">
              Anonymous Guest Session
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={starting}
            onClick={() => handleStart('next')}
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
            You are chatting anonymously with a Stranger. Say hello!
          </p>
        </div>

        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex flex-col ${msg.isMe ? 'items-end' : 'items-start'}`}
          >
            <div
              className={`max-w-[82%] sm:max-w-[70%] rounded-xl px-4 py-2.5 text-sm leading-relaxed break-words ${
                msg.isMe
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
        ))}

        {strangerTyping && (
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
              <span className="sr-only">Stranger is typing</span>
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
          placeholder="Message Stranger..."
          aria-label="Type your message to Stranger"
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
  );
};
