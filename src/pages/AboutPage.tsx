import React, { useState } from 'react';
import { CheckCircle2, Globe2, Lock, MessageSquare } from 'lucide-react';
import { LOCATION_VERIFICATION_ENABLED } from '../config/features';
import { useApp } from '../context/AppContext';
import { isValidEmail } from '../utils/formatters';

export const AboutPage: React.FC = () => {
  const { addToast } = useApp();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !isValidEmail(email) || message.trim().length < 10) {
      setError('Please enter your name, a valid email address, and a brief message.');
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
      <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 space-y-14">
        <section className="space-y-4">
          <p className="font-mono text-xs uppercase tracking-[0.16em] text-[#2F7D95]">
            About ProbashiBondhu
          </p>
          <h1
            className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-[#0B2238] leading-[1.08]"
            style={{ textWrap: 'balance' }}
          >
            A calmer way for Bangladeshi expatriates to stay connected.
          </h1>
          <p className="text-base text-[#4A5D6E] leading-relaxed max-w-2xl">
            Millions of Bangladeshis build lives across Europe, North America, the Middle East,
            Asia-Pacific, and beyond. Yet traditional social networks bury real people under
            algorithms, news feeds, and viral noise. ProbashiBondhu takes the opposite approach:
            simple member discovery by country, city, and home district, paired with respectful
            one-to-one random chat.
          </p>
        </section>

        <section className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {[
            {
              icon: Globe2,
              title: 'Expatriate Focus',
              text: 'Every member lists where they live abroad and their home district in Bangladesh — making meaningful introductions effortless.',
            },
            {
              icon: Lock,
              title: 'Privacy by Design',
              text: 'Email addresses and exact residential details are never shown on public profile cards or during Random Chat conversations.',
            },
            {
              icon: MessageSquare,
              title: 'No Feeds or Algorithms',
              text: 'Zero timelines, likes, comments, stories, or reels. Visit when you want to discover people or have a real conversation.',
            },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="rounded-lg bg-[#F2EFE5] border border-[#0B2238]/15 p-6"
              >
                <Icon className="h-5 w-5 text-[#2F7D95]" />
                <h2 className="mt-4 font-display text-lg font-semibold text-[#0B2238]">
                  {item.title}
                </h2>
                <p className="mt-2 text-sm text-[#4A5D6E] leading-relaxed">{item.text}</p>
              </div>
            );
          })}
        </section>

        <section className="rounded-xl bg-[#0B2238] text-[#E8E5D9] p-6 sm:p-8 space-y-3">
          <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#B8E0EC]">
            Platform Note
          </p>
          <h2 className="font-display text-xl font-semibold text-[#E8E5D9]">
            Testing & Demonstration Notice
          </h2>
          <p className="text-sm text-[#E8E5D9]/80 leading-relaxed">
            {LOCATION_VERIFICATION_ENABLED
              ? 'This version of ProbashiBondhu includes interactive onboarding eligibility checks alongside member discovery, profile management, and community tools.'
              : 'This version of ProbashiBondhu is running in temporary testing mode with location verification paused. Account registration, email verification, member profiles, directory search, and community tools remain available for testing.'}
          </p>
        </section>

        <section
          id="contact"
          className="rounded-xl bg-[#F2EFE5] border border-[#0B2238]/15 p-6 sm:p-8"
        >
          <h2 className="font-display text-2xl font-semibold text-[#0B2238]">Contact Us</h2>
          <p className="mt-1.5 text-sm text-[#4A5D6E]">
            Questions, community suggestions, or partnership inquiries.
          </p>

          {submitted ? (
            <div className="mt-6 rounded-lg bg-[#B8E0EC]/35 border border-[#2F7D95]/30 p-5 flex items-start gap-3">
              <CheckCircle2 className="h-5 w-5 text-[#2F7D95] shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-[#0B2238]">
                  Thank you — your message was logged locally.
                </p>
                <p className="text-xs text-[#4A5D6E] mt-1">
                  Because this is a local contact form preview, no external email was sent.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSubmitted(false);
                    setName('');
                    setEmail('');
                    setMessage('');
                  }}
                  className="mt-3 font-mono text-xs font-medium text-[#0B2238] underline"
                >
                  Send another message
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
              {error && (
                <p className="text-sm text-rose-800 bg-rose-100/70 border border-rose-800/20 rounded-md px-3.5 py-2.5">
                  {error}
                </p>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="contact-name"
                    className="block font-mono text-[11px] uppercase tracking-wider text-[#4A5D6E] mb-1.5"
                  >
                    Your Name
                  </label>
                  <input
                    id="contact-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Tanvir Ahmed"
                    className="w-full rounded-md border border-[#0B2238]/25 bg-[#E8E5D9]/60 px-3.5 py-2.5 text-sm text-[#0B2238] placeholder:text-[#4A5D6E]/60 focus:border-[#0B2238] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="contact-email"
                    className="block font-mono text-[11px] uppercase tracking-wider text-[#4A5D6E] mb-1.5"
                  >
                    Email Address
                  </label>
                  <input
                    id="contact-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full rounded-md border border-[#0B2238]/25 bg-[#E8E5D9]/60 px-3.5 py-2.5 text-sm text-[#0B2238] placeholder:text-[#4A5D6E]/60 focus:border-[#0B2238] focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label
                  htmlFor="contact-msg"
                  className="block font-mono text-[11px] uppercase tracking-wider text-[#4A5D6E] mb-1.5"
                >
                  Message
                </label>
                <textarea
                  id="contact-msg"
                  rows={4}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="How can we help?"
                  className="w-full rounded-md border border-[#0B2238]/25 bg-[#E8E5D9]/60 px-3.5 py-2.5 text-sm text-[#0B2238] placeholder:text-[#4A5D6E]/60 focus:border-[#0B2238] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="rounded-md bg-[#0B2238] px-6 py-2.5 font-nav text-[18px] tracking-[0.08em] text-[#E8E5D9] hover:bg-[#1D3954] transition-colors"
              >
                Send Message
              </button>
            </form>
          )}
        </section>
      </div>
    </div>
  );
};
