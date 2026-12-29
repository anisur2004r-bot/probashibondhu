import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  Globe2,
  Lock,
  Mail,
  MessageSquare,
  Users,
} from 'lucide-react';
import { LOCATION_VERIFICATION_ENABLED } from '../config/features';
import { useApp } from '../context/AppContext';
import { isValidEmail } from '../utils/formatters';

const PILLARS = [
  {
    icon: Globe2,
    title: 'Expatriate Focus',
    text: 'Every member shares their current country, city, and Bangladesh home district — making introductions natural and meaningful.',
  },
  {
    icon: Lock,
    title: 'Privacy by Design',
    text: 'Email addresses and private account details are never displayed on public profile cards or during Random Chat sessions.',
  },
  {
    icon: MessageSquare,
    title: 'No Feeds or Noise',
    text: 'Zero timelines, likes, reels, or algorithms. Visit whenever you want to find fellow Bangladeshis or have a real conversation.',
  },
];

const HOW_IT_WORKS = [
  {
    step: '01',
    title: 'Create & Verify',
    text: 'Register with your email and verify your account to unlock Random Chat and full community access.',
  },
  {
    step: '02',
    title: 'Set Your Profile',
    text: 'Add your name, photo, current location abroad, home district in Bangladesh, and a short About Me note.',
  },
  {
    step: '03',
    title: 'Discover & Chat',
    text: 'Browse the public member directory by country or district, or match instantly for one-to-one Random Chat.',
  },
];

export const AboutPage: React.FC = () => {
  const { addToast, members, platformStats, isFirebaseMode } = useApp();
  const realTotalMembers = isFirebaseMode
    ? Math.max(platformStats?.totalMembers ?? 0, members.length)
    : members.length;

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !isValidEmail(email) || message.trim().length < 10) {
      setError('Enter your name, a valid email, and at least 10 characters.');
      return;
    }
    setError('');
    setSubmitted(true);
    addToast({
      type: 'success',
      title: 'Message received',
      description: 'Thank you for reaching out to ProbashiBondhu.',
    });
  };

  return (
    <div className="paper-surface py-12 lg:py-16">
      <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 space-y-12">
        {/* Intro */}
        <section className="space-y-5 border-b border-[#0B2238]/12 pb-10">
          <p className="font-mono text-xs uppercase tracking-[0.16em] text-[#2F7D95]">
            About ProbashiBondhu
          </p>
          <h1
            className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-[#0B2238] leading-[1.08] max-w-3xl"
            style={{ textWrap: 'balance' }}
          >
            A calmer way for Bangladeshi expatriates to stay connected.
          </h1>
          <p className="text-base text-[#4A5D6E] leading-relaxed max-w-2xl">
            Millions of Bangladeshis build lives across Europe, North America, the Middle East,
            Asia-Pacific, and beyond. ProbashiBondhu replaces noisy social feeds with simple member
            discovery by country, city, and home district — paired with respectful one-to-one
            random chat.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              to="/members"
              className="inline-flex items-center gap-2 rounded-md bg-[#0B2238] px-5 py-2.5 font-nav text-[18px] tracking-[0.08em] text-[#E8E5D9] hover:bg-[#1D3954] transition-colors"
            >
              <Users className="h-4 w-4" />
              Explore Members
            </Link>
            <Link
              to="/chat"
              className="inline-flex items-center gap-2 rounded-md border border-[#0B2238]/30 bg-[#F2EFE5] px-5 py-2.5 font-nav text-[18px] tracking-[0.08em] text-[#0B2238] hover:border-[#0B2238] transition-colors"
            >
              Random Chat
              <ArrowRight className="h-4 w-4" />
            </Link>
            {realTotalMembers > 0 && (
              <span className="font-mono text-xs uppercase tracking-[0.12em] text-[#4A5D6E] sm:ml-2 tabular-nums">
                {realTotalMembers.toLocaleString()} registered{' '}
                {realTotalMembers === 1 ? 'member' : 'members'}
              </span>
            )}
          </div>
        </section>

        {/* Core Pillars */}
        <section className="space-y-4">
          <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#4A5D6E]">
            What Makes It Different
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {PILLARS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="rounded-lg bg-[#F2EFE5] border border-[#0B2238]/15 p-6"
                >
                  <div className="inline-flex h-10 w-10 items-center justify-center rounded-md bg-[#0B2238] text-[#B8E0EC]">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h2 className="mt-4 font-display text-lg font-semibold text-[#0B2238]">
                    {item.title}
                  </h2>
                  <p className="mt-2 text-sm text-[#4A5D6E] leading-relaxed">{item.text}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* How It Works */}
        <section className="rounded-xl bg-[#0B2238] text-[#E8E5D9] p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <div>
              <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#B8E0EC]">
                How It Works
              </p>
              <h2 className="mt-1 font-display text-2xl font-semibold text-[#E8E5D9]">
                Simple from day one.
              </h2>
            </div>
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#E8E5D9]/65">
              Global Bangladeshi Diaspora Community
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 border-t border-[#E8E5D9]/12 pt-6">
            {HOW_IT_WORKS.map((item) => (
              <div key={item.step} className="space-y-2">
                <span className="font-mono text-xs text-[#B8E0EC] tracking-[0.14em]">
                  {item.step}
                </span>
                <h3 className="font-display text-lg font-semibold text-[#E8E5D9]">
                  {item.title}
                </h3>
                <p className="text-sm text-[#E8E5D9]/75 leading-relaxed">{item.text}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Platform Note & Policies */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          <div className="lg:col-span-7 rounded-lg bg-[#F2EFE5] border border-[#0B2238]/15 p-5 sm:p-6 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#2F7D95]">
                Platform & Policies
              </p>
              <p className="text-sm text-[#4A5D6E] leading-relaxed">
                {LOCATION_VERIFICATION_ENABLED
                  ? 'ProbashiBondhu includes onboarding eligibility checks alongside public member discovery, profile management, and live Random Chat.'
                  : 'ProbashiBondhu is running with email verification, member profiles, public directory search, and live one-to-one Random Chat.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-5 pt-2 border-t border-[#0B2238]/10 font-mono text-xs text-[#0B2238]">
              <Link to="/privacy" className="underline underline-offset-4 hover:text-[#2F7D95]">
                Privacy Policy
              </Link>
              <Link to="/terms" className="underline underline-offset-4 hover:text-[#2F7D95]">
                Terms of Service
              </Link>
              <span className="text-[#4A5D6E]">© {new Date().getFullYear()} ProbashiBondhu</span>
            </div>
          </div>

          {/* Compact Contact Us */}
          <div
            id="contact"
            className="lg:col-span-5 rounded-lg bg-[#F2EFE5] border border-[#0B2238]/15 p-5 sm:p-6"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-semibold text-[#0B2238]">Contact Us</h2>
              <a
                href="mailto:hello@probashibondhu.org"
                className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#2F7D95] hover:underline"
              >
                <Mail className="h-3.5 w-3.5" />
                Email
              </a>
            </div>
            <p className="mt-0.5 text-xs text-[#4A5D6E]">
              Questions or suggestions — send us a quick note.
            </p>

            {submitted ? (
              <div className="mt-4 rounded-md bg-[#B8E0EC]/35 border border-[#2F7D95]/30 p-3.5 flex items-start gap-2.5">
                <CheckCircle2 className="h-4 w-4 text-[#2F7D95] shrink-0 mt-0.5" />
                <div className="text-xs text-[#0B2238]">
                  <p className="font-semibold">Message saved locally.</p>
                  <p className="text-[#4A5D6E] mt-0.5">
                    No external email was sent from this form preview.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSubmitted(false);
                      setName('');
                      setEmail('');
                      setMessage('');
                    }}
                    className="mt-2 font-mono text-[11px] underline"
                  >
                    Send another
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="mt-4 space-y-2.5" noValidate>
                {error && (
                  <p className="text-xs text-rose-800 bg-rose-100/70 border border-rose-800/20 rounded px-3 py-1.5">
                    {error}
                  </p>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    id="contact-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your name"
                    aria-label="Your name"
                    className="w-full rounded-md border border-[#0B2238]/25 bg-[#E8E5D9]/60 px-3 py-2 text-xs text-[#0B2238] placeholder:text-[#4A5D6E]/60 focus:border-[#0B2238] focus:outline-none"
                  />
                  <input
                    id="contact-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Email address"
                    aria-label="Email address"
                    className="w-full rounded-md border border-[#0B2238]/25 bg-[#E8E5D9]/60 px-3 py-2 text-xs text-[#0B2238] placeholder:text-[#4A5D6E]/60 focus:border-[#0B2238] focus:outline-none"
                  />
                </div>
                <textarea
                  id="contact-msg"
                  rows={2}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Write a brief message..."
                  aria-label="Message"
                  className="w-full rounded-md border border-[#0B2238]/25 bg-[#E8E5D9]/60 px-3 py-2 text-xs text-[#0B2238] placeholder:text-[#4A5D6E]/60 focus:border-[#0B2238] focus:outline-none resize-none"
                />
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="font-mono text-[10px] text-[#4A5D6E]">
                    hello@probashibondhu.org
                  </span>
                  <button
                    type="submit"
                    className="rounded-md bg-[#0B2238] px-4 py-1.5 font-nav text-[16px] tracking-[0.08em] text-[#E8E5D9] hover:bg-[#1D3954] transition-colors"
                  >
                    Send
                  </button>
                </div>
              </form>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
