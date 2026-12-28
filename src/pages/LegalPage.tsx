import React from 'react';
import { Link } from 'react-router-dom';
import { LOCATION_VERIFICATION_ENABLED } from '../config/features';

interface LegalPageProps {
  type: 'privacy' | 'terms';
}

export const LegalPage: React.FC<LegalPageProps> = ({ type }) => {
  const isPrivacy = type === 'privacy';

  return (
    <div className="paper-surface py-12 lg:py-16">
      <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
        <div className="rounded-xl bg-[#F2EFE5] border border-[#0B2238]/15 p-7 sm:p-10 space-y-6">
          <div className="pb-5 border-b border-[#0B2238]/12">
            <p className="font-mono text-xs uppercase tracking-[0.16em] text-[#2F7D95]">Legal</p>
            <h1 className="mt-2 font-display text-3xl font-bold text-[#0B2238]">
              {isPrivacy ? 'Privacy Policy' : 'Terms of Service'}
            </h1>
            <p className="mt-2 font-mono text-[11px] text-[#4A5D6E]">
              Effective date: December 2026
            </p>
          </div>

          {isPrivacy ? (
            <div className="space-y-5 text-sm text-[#4A5D6E] leading-relaxed">
              <section>
                <h2 className="font-display text-base font-semibold text-[#0B2238] mb-1.5">
                  1. Information Stored in This App
                </h2>
                <p>
                  Profile preferences, authentication state, and public community details are
                  protected so private contact information stays hidden from public views.
                </p>
              </section>
              <section>
                <h2 className="font-display text-base font-semibold text-[#0B2238] mb-1.5">
                  2. Public vs. Private Fields
                </h2>
                <p>
                  Member directory profiles are designed to display only your name, profile photo,
                  current country, city, home district in Bangladesh (if enabled), and optional About
                  Me text. Email addresses and exact residential addresses are never publicly
                  displayed.
                </p>
              </section>
              {LOCATION_VERIFICATION_ENABLED && (
                <section>
                  <h2 className="font-display text-base font-semibold text-[#0B2238] mb-1.5">
                    3. Location Eligibility Preview
                  </h2>
                  <p>
                    The onboarding location step simulates an initial eligibility check locally in
                    your browser. In a live production release, verification methods would be backed
                    by transparent consent controls and server-side validation.
                  </p>
                </section>
              )}
            </div>
          ) : (
            <div className="space-y-5 text-sm text-[#4A5D6E] leading-relaxed">
              <section>
                <h2 className="font-display text-base font-semibold text-[#0B2238] mb-1.5">
                  1. Respectful Community Conduct
                </h2>
                <p>
                  ProbashiBondhu is dedicated to respectful discovery and one-to-one text
                  conversations among Bangladeshi expatriates worldwide. Harassment, spam, and
                  unsolicited promotions are prohibited.
                </p>
              </section>
              <section>
                <h2 className="font-display text-base font-semibold text-[#0B2238] mb-1.5">
                  2. Random Chat Expectations
                </h2>
                <p>
                  Avoid sharing financial details, passwords, or exact home addresses during random
                  chat sessions. Use the Next or Leave button anytime you wish to exit a
                  conversation.
                </p>
              </section>
              <section>
                <h2 className="font-display text-base font-semibold text-[#0B2238] mb-1.5">
                  3. Community Standards
                </h2>
                <p>
                  Accounts found engaging in abusive behavior or privacy violations may be suspended
                  to keep the community calm, welcoming, and safe.
                </p>
              </section>
            </div>
          )}

          <div className="pt-5 border-t border-[#0B2238]/12">
            <Link
              to="/"
              className="font-nav text-lg tracking-[0.08em] text-[#0B2238] hover:text-[#2F7D95] transition-colors"
            >
              ← Return to Home
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};
