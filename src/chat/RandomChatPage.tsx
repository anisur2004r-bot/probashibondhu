import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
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
import { DEMO_PLATFORM_STATS } from '../data/mockData';
import { chatService } from '../services/chatService';
import { ChatMessage, Member } from '../types';
import { formatTimeNow, getCountryFlag } from '../utils/formatters';

interface RandomChatPageProps {
  embedded?: boolean;
}

type ChatPhase = 'idle' | 'matching' | 'connected';

export const RandomChatPage: React.FC<RandomChatPageProps> = ({ embedded = false }) => {
  const { members, user, toggleOnlineForChat, addToast } = useApp();

  const [localOnline, setLocalOnline] = useState(true);
  const isAvailable = user ? user.isOnlineForChat : localOnline;

  const [phase, setPhase] = useState<ChatPhase>('idle');
  const [partner, setPartner] = useState<Member | null>(null);
  const [lastPartnerId, setLastPartnerId] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [isTyping, setIsTyping] = useState(false);

  const matchTimerRef = useRef<number | null>(null);
  const replyTimerRef = useRef<number | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const onlineMembersPreview = useMemo(
    () =>
      members
        .filter(
          (m) =>
            m.accountStatus === 'active' &&
            m.isOnlineForChat &&
            m.verificationStatus === 'verified'
        )
        .slice(0, 6),
    [members]
  );

  const clearTimers = () => {
    if (matchTimerRef.current) {
      window.clearTimeout(matchTimerRef.current);
      matchTimerRef.current = null;
    }
    if (replyTimerRef.current) {
      window.clearTimeout(replyTimerRef.current);
      replyTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearTimers();
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isTyping]);

  const handleToggleAvailability = () => {
    if (user) {
      toggleOnlineForChat();
    } else {
      setLocalOnline((prev) => {
        const next = !prev;
        addToast({
          type: 'info',
          title: next ? 'Available for Random Chat (Demo)' : 'Paused Random Chat availability',
        });
        return next;
      });
    }
  };

  const startMatching = (excludeId?: string) => {
    clearTimers();
    setPhase('matching');
    setPartner(null);
    setMessages([]);
    setIsTyping(false);

    matchTimerRef.current = window.setTimeout(() => {
      const nextPartner = chatService.pickRandomPartner(members, excludeId, user?.id);
      if (!nextPartner) {
        setPhase('idle');
        addToast({
          type: 'warning',
          title: 'No demo members available right now',
        });
        return;
      }

      setPartner(nextPartner);
      setLastPartnerId(nextPartner.id);
      setPhase('connected');

      setMessages([
        {
          id: `sys-${Date.now()}`,
          sender: 'system',
          text: `Connected with ${nextPartner.fullName} from ${nextPartner.city}, ${nextPartner.country}. (Simulated frontend demo)`,
          timestamp: formatTimeNow(),
        },
      ]);

      // Gentle simulated greeting after connecting
      setIsTyping(true);
      replyTimerRef.current = window.setTimeout(() => {
        setIsTyping(false);
        setMessages((prev) => [
          ...prev,
          {
            id: `p-${Date.now()}`,
            sender: 'partner',
            text: chatService.getOpeningMessage(nextPartner),
            timestamp: formatTimeNow(),
          },
        ]);
      }, 1100);
    }, 1450);
  };

  const handleNext = () => {
    startMatching(partner?.id ?? lastPartnerId);
  };

  const handleLeave = () => {
    clearTimers();
    setPhase('idle');
    setPartner(null);
    setMessages([]);
    setIsTyping(false);
    setInputText('');
  };

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    const text = inputText.trim();
    if (!text || !partner || phase !== 'connected') return;

    const myMsg: ChatMessage = {
      id: `me-${Date.now()}`,
      sender: 'me',
      text,
      timestamp: formatTimeNow(),
    };

    const nextMessages = [...messages, myMsg];
    setMessages(nextMessages);
    setInputText('');

    // Trigger simulated typing indicator and reply
    const turnIndex = nextMessages.filter((m) => m.sender === 'me').length - 1;
    if (replyTimerRef.current) window.clearTimeout(replyTimerRef.current);

    setIsTyping(true);
    replyTimerRef.current = window.setTimeout(() => {
      setIsTyping(false);
      setMessages((prev) => [
        ...prev,
        {
          id: `p-${Date.now()}`,
          sender: 'partner',
          text: chatService.generateDemoReply(partner, text, turnIndex),
          timestamp: formatTimeNow(),
        },
      ]);
    }, 1250 + Math.floor(Math.random() * 550));
  };

  const wrapperClass = embedded
    ? 'space-y-4'
    : 'mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 py-8 lg:py-10 space-y-4';

  return (
    <div className={embedded ? '' : 'paper-surface min-h-[calc(100vh-4rem)]'}>
      <div className={wrapperClass}>
        {/* Top bar above chat frame */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold text-[#0B2238]">Random Chat</h1>
            <p className="text-sm text-[#4A5D6E]">
              One-to-one text simulation · Click Next anytime to match someone new.
            </p>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#4A5D6E] tabular-nums">
              <Users className="h-3.5 w-3.5 text-[#2F7D95]" />
              {DEMO_PLATFORM_STATS.activeChatMembers} active (demo)
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={isAvailable}
              onClick={handleToggleAvailability}
              className="inline-flex items-center gap-2 text-xs font-medium text-[#0B2238]"
            >
              <span
                className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                  isAvailable ? 'bg-[#0B2238]' : 'bg-[#0B2238]/25'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-[#E8E5D9] transition-transform ${
                    isAvailable ? 'translate-x-4.5' : 'translate-x-1'
                  }`}
                />
              </span>
              <span>{isAvailable ? 'Available' : 'Paused'}</span>
            </button>
          </div>
        </div>

        {/* Main Chat Surface */}
        <div className="rounded-xl bg-[#F2EFE5] border border-[#0B2238]/20 overflow-hidden flex flex-col h-[calc(100vh-14.5rem)] min-h-[500px] max-h-[680px]">
          {phase === 'idle' && (
            <div className="flex-1 flex flex-col items-center justify-center p-6 sm:p-10 text-center">
              <div className="flex -space-x-3 mb-6">
                {onlineMembersPreview.slice(0, 5).map((m) => (
                  <Avatar
                    key={m.id}
                    name={m.fullName}
                    src={m.avatarUrl}
                    tone={m.avatarTone}
                    size="md"
                    className="ring-2 ring-[#F2EFE5]"
                  />
                ))}
              </div>

              <h2 className="font-display text-2xl font-bold text-[#0B2238]">
                Meet a fellow Bangladeshi worldwide
              </h2>
              <p className="mt-2.5 text-sm text-[#4A5D6E] max-w-md leading-relaxed">
                Start a relaxed, one-to-one text conversation with another verified expatriate
                member. You can switch partners anytime by clicking Next.
              </p>

              <button
                type="button"
                disabled={!isAvailable}
                onClick={() => startMatching(lastPartnerId)}
                className="mt-7 inline-flex items-center justify-center gap-2 rounded-md bg-[#0B2238] px-7 py-3 font-nav text-[20px] tracking-[0.09em] text-[#E8E5D9] hover:bg-[#1D3954] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                <MessageCircle className="h-4.5 w-4.5" />
                Start Chat
              </button>

              {!isAvailable && (
                <p className="mt-3 text-xs text-amber-800">
                  Turn on your availability toggle above to start matching.
                </p>
              )}

              <p className="mt-8 font-mono text-[11px] text-[#4A5D6E] flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-[#2F7D95] shrink-0" />
                Frontend demonstration only — messages are simulated locally in your browser.
              </p>
            </div>
          )}

          {phase === 'matching' && (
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
              <h2 className="font-display text-xl font-semibold text-[#0B2238]">
                Finding someone to chat with...
              </h2>
              <p className="mt-2 text-sm text-[#4A5D6E]">
                Simulating a match with an available verified member abroad.
              </p>
              <button
                type="button"
                onClick={handleLeave}
                className="mt-6 rounded-md border border-[#0B2238]/25 px-4 py-2 text-sm font-medium text-[#4A5D6E] hover:text-[#0B2238] hover:bg-[#0B2238]/6 transition-colors"
              >
                Cancel
              </button>
            </div>
          )}

          {phase === 'connected' && partner && (
            <>
              {/* Active Chat Header */}
              <div className="px-4 sm:px-5 py-3.5 border-b border-[#0B2238]/15 bg-[#F2EFE5] flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="relative shrink-0">
                    <Avatar
                      name={partner.fullName}
                      src={partner.avatarUrl}
                      tone={partner.avatarTone}
                      size="md"
                    />
                    <span
                      title="Online (Demo)"
                      className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-[#2F7D95] ring-2 ring-[#F2EFE5]"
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
                      <span aria-hidden="true" className="mr-1">
                        {getCountryFlag(partner.countryCode)}
                      </span>
                      {partner.city}, {partner.country} · Online (Demo)
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleNext}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#0B2238] px-3 sm:px-3.5 py-2 font-nav text-[17px] tracking-[0.08em] text-[#E8E5D9] hover:bg-[#1D3954] transition-colors whitespace-nowrap"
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
                {messages.map((msg) => {
                  if (msg.sender === 'system') {
                    return (
                      <div key={msg.id} className="text-center py-1">
                        <p className="inline-block font-mono text-[11px] text-[#4A5D6E] bg-[#F2EFE5] border border-[#0B2238]/15 rounded-md px-3.5 py-1.5">
                          {msg.text}
                        </p>
                      </div>
                    );
                  }

                  const isMe = msg.sender === 'me';
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`max-w-[82%] sm:max-w-[70%] rounded-xl px-4 py-2.5 text-sm leading-relaxed ${
                          isMe
                            ? 'bg-[#0B2238] text-[#E8E5D9] rounded-br-sm'
                            : 'bg-[#F2EFE5] border border-[#0B2238]/15 text-[#0B2238] rounded-bl-sm'
                        }`}
                      >
                        {msg.text}
                      </div>
                      <span className="mt-1 px-1 font-mono text-[10px] text-[#4A5D6E] tabular-nums">
                        {msg.timestamp}
                      </span>
                    </div>
                  );
                })}

                {isTyping && (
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
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder={`Message ${partner.fullName.split(' ')[0]}...`}
                  aria-label="Type your message"
                  className="flex-1 rounded-md border border-[#0B2238]/25 bg-[#E8E5D9]/65 px-4 py-2.5 text-sm text-[#0B2238] placeholder:text-[#4A5D6E]/60 focus:bg-[#F2EFE5] focus:border-[#0B2238] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!inputText.trim()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-md bg-[#0B2238] px-4 sm:px-5 py-2.5 font-nav text-[18px] tracking-[0.08em] text-[#E8E5D9] hover:bg-[#1D3954] disabled:opacity-45 disabled:cursor-not-allowed transition-colors shrink-0"
                >
                  <Send className="h-4 w-4" />
                  <span className="hidden sm:inline">Send</span>
                </button>
              </form>
            </>
          )}
        </div>

        <p className="font-mono text-[11px] text-[#4A5D6E] text-center">
          Note: Random Chat is a local frontend demonstration. Real-time messaging between two
          separate users requires backend integration.
        </p>
      </div>
    </div>
  );
};
