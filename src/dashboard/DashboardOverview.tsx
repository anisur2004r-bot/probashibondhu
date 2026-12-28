import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, MessageCircle, ShieldCheck, Users } from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { CountryBarChart } from '../components/CountryBarChart';
import { VerificationBadge } from '../components/VerificationBadge';
import { useApp } from '../context/AppContext';
import { COUNTRY_SUMMARIES, DEMO_PLATFORM_STATS } from '../data/mockData';
import { DEMO_MEMBER_USER } from '../services/authService';
import {
  calculateProfileCompletion,
  formatJoinDate,
  getCountryFlag,
} from '../utils/formatters';

export const DashboardOverview: React.FC = () => {
  const { user, members, platformStats, isFirebaseMode } = useApp();
  const activeUser = user ?? DEMO_MEMBER_USER;
  const completion = calculateProfileCompletion(activeUser);

  const recentlyJoined = useMemo(
    () =>
      [...members]
        .filter((m) => m.accountStatus === 'active')
        .sort(
          (a, b) =>
            (b.joinedAt ?? new Date(b.joinedDate).getTime()) -
            (a.joinedAt ?? new Date(a.joinedDate).getTime())
        )
        .slice(0, 5),
    [members]
  );

  const totalMembersDisplay = isFirebaseMode
    ? platformStats?.totalMembers ?? members.length
    : DEMO_PLATFORM_STATS.totalMembers;
  const totalCountriesDisplay = isFirebaseMode
    ? platformStats?.totalCountries ??
      new Set(members.map((m) => m.countryCode).filter(Boolean)).size
    : DEMO_PLATFORM_STATS.countriesCount;

  return (
    <div className="space-y-6">
      {/* Welcome Banner */}
      <div className="rounded-xl bg-[#0B2238] text-[#E8E5D9] p-6 sm:p-7 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#B8E0EC]">
            {activeUser.city}, {activeUser.country} · From {activeUser.homeDistrict}
          </p>
          <h1 className="mt-1.5 font-display text-2xl sm:text-3xl font-bold tracking-tight">
            Welcome back, {activeUser.fullName.split(' ')[0]}
          </h1>
          <p className="mt-1.5 text-sm text-[#E8E5D9]/75 max-w-xl">
            Discover fellow Bangladeshis across 64 countries or jump into a friendly one-to-one
            conversation whenever you are free.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <Link
            to="/dashboard/chat"
            className="inline-flex items-center gap-2 rounded-md bg-[#E8E5D9] px-4 py-2 font-nav text-[18px] tracking-[0.08em] text-[#0B2238] hover:bg-[#B8E0EC] transition-colors whitespace-nowrap"
          >
            <MessageCircle className="h-4 w-4" />
            Start Random Chat
          </Link>
          <Link
            to="/dashboard/members"
            className="inline-flex items-center gap-2 rounded-md border border-[#E8E5D9]/30 px-4 py-2 font-nav text-[18px] tracking-[0.08em] text-[#E8E5D9] hover:bg-[#E8E5D9]/10 transition-colors whitespace-nowrap"
          >
            Explore Members
          </Link>
        </div>
      </div>

      {/* Key Metrics Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl bg-[#F2EFE5] border border-[#0B2238]/15 p-5">
          <div className="flex items-center justify-between font-mono text-[11px] uppercase tracking-wider text-[#4A5D6E]">
            <span>Profile</span>
            <span className="font-medium text-[#0B2238] tabular-nums">{completion}%</span>
          </div>
          <div className="mt-3 h-2 w-full rounded-sm bg-[#DCD7C6] overflow-hidden">
            <div
              className="h-full rounded-sm bg-[#0B2238] transition-all duration-300"
              style={{ width: `${completion}%` }}
            />
          </div>
          <Link
            to="/dashboard/profile"
            className="mt-3 inline-flex items-center gap-1 font-mono text-[11px] font-medium text-[#2F7D95] hover:text-[#0B2238] hover:underline"
          >
            {completion === 100 ? 'View profile' : 'Complete profile'}
            <ArrowRight className="h-3 w-3" />
          </Link>
        </div>

        <div className="rounded-xl bg-[#F2EFE5] border border-[#0B2238]/15 p-5">
          <div className="flex items-center justify-between">
            <p className="font-mono text-[11px] uppercase tracking-wider text-[#4A5D6E]">
              Verification
            </p>
            <ShieldCheck className="h-4 w-4 text-[#2F7D95]" />
          </div>
          <p className="mt-2 font-display text-xl font-bold text-[#0B2238] capitalize">
            {activeUser.verificationStatus === 'verified'
              ? 'Verified'
              : activeUser.emailVerified && isFirebaseMode
                ? 'Email Verified'
                : activeUser.verificationStatus}
          </p>
          <p className="mt-1 text-xs text-[#4A5D6E]">
            {isFirebaseMode
              ? activeUser.emailVerified
                ? 'Directory access active'
                : 'Verify email to unlock directory'
              : 'Simulated demo status'}
          </p>
        </div>

        <div className="rounded-xl bg-[#F2EFE5] border border-[#0B2238]/15 p-5">
          <div className="flex items-center justify-between">
            <p className="font-mono text-[11px] uppercase tracking-wider text-[#4A5D6E]">
              {isFirebaseMode ? 'Total Members' : 'Members (Demo)'}
            </p>
            <Users className="h-4 w-4 text-[#4A5D6E]" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-[#0B2238] tabular-nums">
            {totalMembersDisplay.toLocaleString()}
          </p>
          <p className="mt-1 text-xs text-[#4A5D6E] tabular-nums">
            Across {totalCountriesDisplay} {totalCountriesDisplay === 1 ? 'country' : 'countries'}
          </p>
        </div>

        <div className="rounded-xl bg-[#F2EFE5] border border-[#0B2238]/15 p-5">
          <div className="flex items-center justify-between">
            <p className="font-mono text-[11px] uppercase tracking-wider text-[#4A5D6E]">
              Active Chat (Demo)
            </p>
            <MessageCircle className="h-4 w-4 text-[#2F7D95]" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-[#2F7D95] tabular-nums">
            {DEMO_PLATFORM_STATS.activeChatMembers}
          </p>
          <p className="mt-1 text-xs text-[#4A5D6E]">Available for matching</p>
        </div>
      </div>

      {/* Bottom 2-column grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 rounded-xl bg-[#F2EFE5] border border-[#0B2238]/15 overflow-hidden">
          <div className="px-6 py-4 border-b border-[#0B2238]/12 flex items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-semibold text-[#0B2238]">
                Recently Joined Members
              </h2>
              <p className="font-mono text-[11px] text-[#4A5D6E]">
                {isFirebaseMode ? 'Active community profiles' : 'Latest demonstration profiles'}
              </p>
            </div>
            <Link
              to="/dashboard/members"
              className="font-mono text-[11px] uppercase tracking-wider text-[#0B2238] underline underline-offset-4 hover:text-[#2F7D95] whitespace-nowrap"
            >
              View all
            </Link>
          </div>

          <div className="divide-y divide-[#0B2238]/10">
            {recentlyJoined.length === 0 ? (
              <p className="px-6 py-6 text-sm text-[#4A5D6E]">
                {isFirebaseMode && !activeUser.emailVerified
                  ? 'Verify your email address to view fellow members.'
                  : 'No member profiles to display yet.'}
              </p>
            ) : (
              recentlyJoined.map((member) => (
                <Link
                  key={member.id}
                  to={`/dashboard/members/${member.id}`}
                  className="px-6 py-3.5 flex items-center justify-between gap-4 hover:bg-[#E8E5D9]/70 transition-colors"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <Avatar
                      name={member.fullName}
                      src={member.avatarUrl}
                      tone={member.avatarTone}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <p className="text-sm font-semibold text-[#0B2238] truncate">
                          {member.fullName}
                        </p>
                        {member.verificationStatus === 'verified' && <VerificationBadge />}
                      </div>
                      <p className="text-xs text-[#4A5D6E] truncate">
                        {getCountryFlag(member.countryCode)} {member.city}, {member.country}
                        {member.homeDistrict ? ` · From ${member.homeDistrict}` : ''}
                      </p>
                    </div>
                  </div>
                  <span className="font-mono text-[11px] text-[#4A5D6E] whitespace-nowrap shrink-0 tabular-nums">
                    {formatJoinDate(member.joinedAt ?? member.joinedDate)}
                  </span>
                </Link>
              ))
            )}
          </div>
        </section>

        <section className="lg:col-span-5 rounded-xl bg-[#F2EFE5] border border-[#0B2238]/15 p-6">
          <div className="flex items-center justify-between gap-4 mb-5">
            <div>
              <h2 className="font-display text-base font-semibold text-[#0B2238]">
                Popular Countries
              </h2>
              <p className="font-mono text-[11px] text-[#4A5D6E]">Mock diaspora distribution</p>
            </div>
            <Link
              to="/dashboard/members"
              className="font-mono text-[11px] uppercase tracking-wider text-[#0B2238] underline underline-offset-4 hover:text-[#2F7D95] whitespace-nowrap"
            >
              Filter
            </Link>
          </div>
          <CountryBarChart data={COUNTRY_SUMMARIES} limit={6} showActiveChat />
        </section>
      </div>
    </div>
  );
};
