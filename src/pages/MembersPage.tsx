import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { LayoutGrid, List, Loader2, RefreshCw, Search, SlidersHorizontal, X } from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { VerificationBadge } from '../components/VerificationBadge';
import { useApp } from '../context/AppContext';
import { memberService } from '../services/memberService';
import { formatJoinDate, getCountryFlag } from '../utils/formatters';

interface MembersPageProps {
  basePath?: string; // '/members' for public, '/dashboard/members' inside dashboard
  embedded?: boolean;
}

const PAGE_SIZE = 8;

export const MembersPage: React.FC<MembersPageProps> = ({
  basePath = '/members',
  embedded = false,
}) => {
  const {
    user,
    members,
    membersLoading,
    membersError,
    platformStats,
    refreshMembers,
    isFirebaseMode,
  } = useApp();
  const totalRegistered = isFirebaseMode
    ? Math.max(platformStats?.totalMembers ?? 0, members.length)
    : members.length;
  const [searchParams, setSearchParams] = useSearchParams();
  const [avatarMap, setAvatarMap] = useState<Record<string, string | null>>({});

  const [search, setSearch] = useState(searchParams.get('q') ?? '');
  const [country, setCountry] = useState(searchParams.get('country') ?? '');
  const [city, setCity] = useState(searchParams.get('city') ?? '');
  const [homeDistrict, setHomeDistrict] = useState(searchParams.get('district') ?? '');
  const [recentlyJoined, setRecentlyJoined] = useState(false);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [showMobileFilters, setShowMobileFilters] = useState(false);

  // Sync URL ?country= if navigated from landing page map or preview cards
  useEffect(() => {
    const paramCountry = searchParams.get('country');
    if (paramCountry !== null && paramCountry !== country) {
      setCountry(paramCountry);
      setCity('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const activeMembers = useMemo(
    () =>
      members.filter((m) => {
        if (m.accountStatus !== 'active') return false;
        if (isFirebaseMode && m.emailVerified !== true) return false;
        return true;
      }),
    [members, isFirebaseMode]
  );

  const countryOptions = useMemo(
    () => memberService.getUniqueCountries(activeMembers),
    [activeMembers]
  );
  const cityOptions = useMemo(
    () => memberService.getCitiesForCountry(activeMembers, country || undefined),
    [activeMembers, country]
  );
  const districtOptions = useMemo(
    () => memberService.getUniqueDistricts(activeMembers),
    [activeMembers]
  );

  const filtered = useMemo(
    () =>
      memberService.filterMembers(activeMembers, {
        search,
        country,
        city,
        homeDistrict,
        recentlyJoinedOnly: recentlyJoined,
      }),
    [activeMembers, search, country, city, homeDistrict, recentlyJoined]
  );

  const displayed = filtered.slice(0, visibleCount);
  const hasFilters = Boolean(search || country || city || homeDistrict || recentlyJoined);

  // Lazy-load compressed thumbnails only for currently visible cards in Firebase mode
  useEffect(() => {
    if (!isFirebaseMode) return;
    let cancelled = false;
    const toFetch = displayed.filter((m) => m.hasAvatar && !m.avatarUrl && !(m.id in avatarMap));
    if (toFetch.length === 0) return;

    toFetch.forEach((m) => {
      memberService.getAvatar(m.id).then((url) => {
        if (!cancelled) {
          setAvatarMap((prev) => (m.id in prev ? prev : { ...prev, [m.id]: url }));
        }
      });
    });

    return () => {
      cancelled = true;
    };
  }, [displayed, isFirebaseMode, avatarMap]);

  const clearFilters = () => {
    setSearch('');
    setCountry('');
    setCity('');
    setHomeDistrict('');
    setRecentlyJoined(false);
    setVisibleCount(PAGE_SIZE);
    if (searchParams.toString()) {
      setSearchParams({});
    }
  };

  const containerClass = embedded ? 'space-y-6' : 'mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-10 lg:py-12 space-y-6';

  return (
    <div className={embedded ? '' : 'paper-surface min-h-[calc(100vh-4rem)]'}>
      <div className={containerClass}>
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-2 border-b border-[#0B2238]/12">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#2F7D95] mb-1">
              Global Directory
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#0B2238]">
              Discover Members
            </h1>
            <p className="mt-1.5 text-sm text-[#4A5D6E]">
              Browse Bangladeshi expatriates by country, city, and home district. Private contact
              details are never displayed publicly.
            </p>
          </div>
          <div className="shrink-0 text-left sm:text-right">
            <p className="font-mono text-xs text-[#0B2238] font-semibold tabular-nums">
              {totalRegistered.toLocaleString()} registered{' '}
              {totalRegistered === 1 ? 'member' : 'members'}
            </p>
            <p className="font-mono text-[11px] text-[#4A5D6E] tabular-nums">
              Showing {displayed.length} of {filtered.length}
            </p>
          </div>
        </div>

        {/* Search & Filters Bar */}
        <div className="rounded-xl bg-[#F2EFE5] border border-[#0B2238]/15 p-4 sm:p-5 space-y-4">
          <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
            <div className="relative flex-1">
              <Search className="h-4 w-4 text-[#4A5D6E] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setVisibleCount(PAGE_SIZE);
                }}
                placeholder="Search by full name..."
                aria-label="Search members by full name"
                className="w-full rounded-md border border-[#0B2238]/25 bg-[#E8E5D9]/65 pl-10 pr-4 py-2.5 text-sm text-[#0B2238] placeholder:text-[#4A5D6E]/65 focus:bg-[#F2EFE5] focus:border-[#0B2238] focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-between md:justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowMobileFilters((v) => !v)}
                className="md:hidden inline-flex items-center gap-2 rounded-md border border-[#0B2238]/25 px-3.5 py-2.5 text-sm font-medium text-[#0B2238] hover:bg-[#0B2238]/6"
              >
                <SlidersHorizontal className="h-4 w-4" />
                Filters
              </button>

              <button
                type="button"
                onClick={() => {
                  setRecentlyJoined((v) => !v);
                  setVisibleCount(PAGE_SIZE);
                }}
                className={`px-3.5 py-2.5 rounded-md border font-mono text-xs uppercase tracking-wider transition-colors whitespace-nowrap shrink-0 ${
                  recentlyJoined
                    ? 'border-[#0B2238] bg-[#0B2238] text-[#E8E5D9]'
                    : 'border-[#0B2238]/20 bg-[#E8E5D9]/60 text-[#4A5D6E] hover:text-[#0B2238] hover:border-[#0B2238]/40'
                }`}
              >
                Recently Joined
              </button>

              {/* Segmented Grid/List Toggle */}
              <div
                className="inline-flex items-center rounded-md bg-[#DCD7C6] p-1 shrink-0"
                role="group"
                aria-label="View mode"
              >
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  aria-label="Grid view"
                  aria-pressed={viewMode === 'grid'}
                  className={`p-1.5 rounded-sm transition-colors ${
                    viewMode === 'grid'
                      ? 'bg-[#0B2238] text-[#E8E5D9]'
                      : 'text-[#4A5D6E] hover:text-[#0B2238]'
                  }`}
                >
                  <LayoutGrid className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  aria-label="List view"
                  aria-pressed={viewMode === 'list'}
                  className={`p-1.5 rounded-sm transition-colors ${
                    viewMode === 'list'
                      ? 'bg-[#0B2238] text-[#E8E5D9]'
                      : 'text-[#4A5D6E] hover:text-[#0B2238]'
                  }`}
                >
                  <List className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          <div
            className={`${
              showMobileFilters ? 'grid' : 'hidden md:grid'
            } grid-cols-1 sm:grid-cols-3 lg:grid-cols-4 gap-3 pt-1`}
          >
            <select
              value={country}
              onChange={(e) => {
                setCountry(e.target.value);
                setCity('');
                setVisibleCount(PAGE_SIZE);
              }}
              aria-label="Filter by country"
              className="rounded-md border border-[#0B2238]/25 bg-[#E8E5D9]/65 px-3 py-2 text-sm text-[#0B2238] focus:border-[#0B2238] focus:outline-none"
            >
              <option value="">All Countries</option>
              {countryOptions.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              value={city}
              onChange={(e) => {
                setCity(e.target.value);
                setVisibleCount(PAGE_SIZE);
              }}
              aria-label="Filter by city"
              className="rounded-md border border-[#0B2238]/25 bg-[#E8E5D9]/65 px-3 py-2 text-sm text-[#0B2238] focus:border-[#0B2238] focus:outline-none"
            >
              <option value="">All Cities</option>
              {cityOptions.map((ct) => (
                <option key={ct} value={ct}>
                  {ct}
                </option>
              ))}
            </select>

            <select
              value={homeDistrict}
              onChange={(e) => {
                setHomeDistrict(e.target.value);
                setVisibleCount(PAGE_SIZE);
              }}
              aria-label="Filter by home district"
              className="rounded-md border border-[#0B2238]/25 bg-[#E8E5D9]/65 px-3 py-2 text-sm text-[#0B2238] focus:border-[#0B2238] focus:outline-none"
            >
              <option value="">All Home Districts</option>
              {districtOptions.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={clearFilters}
              disabled={!hasFilters}
              className="inline-flex items-center justify-center gap-1.5 rounded-md border border-[#0B2238]/20 px-3 py-2 font-mono text-xs uppercase tracking-wider text-[#4A5D6E] hover:text-[#0B2238] hover:bg-[#0B2238]/6 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              <X className="h-3.5 w-3.5" />
              Clear Filters
            </button>
          </div>
        </div>

        {/* Loading / Error / Empty State */}
        {isFirebaseMode && membersLoading ? (
          <div className="rounded-xl bg-[#F2EFE5] border border-[#0B2238]/15 p-12 flex flex-col items-center justify-center gap-3 font-mono text-xs uppercase tracking-wider text-[#4A5D6E]">
            <Loader2 className="h-5 w-5 animate-spin text-[#0B2238]" />
            Loading members...
          </div>
        ) : isFirebaseMode && membersError ? (
          <div className="rounded-xl bg-[#F2EFE5] border border-rose-800/25 p-10 text-center space-y-4">
            <p className="font-display text-base font-semibold text-[#0B2238]">{membersError}</p>
            <button
              type="button"
              onClick={() => refreshMembers()}
              className="inline-flex items-center gap-2 rounded-md bg-[#0B2238] px-4 py-2 font-nav text-lg tracking-[0.08em] text-[#E8E5D9] hover:bg-[#1D3954] transition-colors"
            >
              <RefreshCw className="h-4 w-4" />
              Retry
            </button>
          </div>
        ) : displayed.length === 0 ? (
          <div className="rounded-xl bg-[#F2EFE5] border border-[#0B2238]/15 p-12 text-center">
            <p className="font-display text-lg font-semibold text-[#0B2238]">
              {isFirebaseMode && activeMembers.length === 0
                ? 'No verified members yet'
                : 'No matching members'}
            </p>
            <p className="mt-1.5 text-sm text-[#4A5D6E] max-w-sm mx-auto">
              {isFirebaseMode && activeMembers.length === 0
                ? 'Once members register, verify their email address, and save their profile, they will appear here.'
                : 'Try adjusting your search query or clearing one of the country, city, or district filters.'}
            </p>
            {hasFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="mt-5 rounded-md bg-[#0B2238] px-5 py-2 font-nav text-lg tracking-[0.08em] text-[#E8E5D9] hover:bg-[#1D3954] transition-colors"
              >
                Clear All Filters
              </button>
            )}
          </div>
        ) : viewMode === 'grid' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {displayed.map((member) => (
              <article
                key={member.id}
                className="rounded-xl bg-[#F2EFE5] border border-[#0B2238]/15 p-5 flex flex-col justify-between hover:border-[#0B2238]/45 transition-colors"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <Avatar
                      name={member.fullName}
                      src={member.avatarUrl || avatarMap[member.id] || undefined}
                      tone={member.avatarTone}
                      size="lg"
                    />
                    <span
                      className="text-xl leading-none"
                      title={member.country}
                      aria-label={member.country}
                    >
                      {getCountryFlag(member.countryCode)}
                    </span>
                  </div>

                  <div className="mt-4 flex items-center gap-1.5 min-w-0">
                    <h2 className="font-display text-base font-semibold text-[#0B2238] truncate">
                      {member.fullName}
                    </h2>
                    {member.verificationStatus === 'verified' && <VerificationBadge />}
                    {user && member.id === user.id && (
                      <span className="font-mono text-[10px] uppercase tracking-wider text-[#2F7D95] shrink-0">
                        You
                      </span>
                    )}
                  </div>

                  <p className="mt-1 text-sm text-[#4A5D6E] truncate">
                    {[member.city, member.country].filter(Boolean).join(', ') || 'Location not set'}
                  </p>
                  <p className="mt-1 font-mono text-[11px] text-[#4A5D6E]/85 truncate">
                    {member.homeDistrict ? `From ${member.homeDistrict} · ` : ''}Joined{' '}
                    {formatJoinDate(member.joinedAt ?? member.joinedDate)}
                  </p>
                </div>

                <div className="mt-5 pt-4 border-t border-[#0B2238]/10">
                  <Link
                    to={`${basePath}/${member.id}`}
                    className="block w-full text-center rounded-md border border-[#0B2238]/25 py-2 font-nav text-[17px] tracking-[0.08em] text-[#0B2238] hover:bg-[#0B2238] hover:text-[#E8E5D9] transition-colors"
                  >
                    View Profile
                  </Link>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="rounded-xl bg-[#F2EFE5] border border-[#0B2238]/15 divide-y divide-[#0B2238]/10 overflow-hidden">
            {displayed.map((member) => (
              <div
                key={member.id}
                className="p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[#E8E5D9]/65 transition-colors"
              >
                <div className="flex items-center gap-4 min-w-0">
                  <Avatar
                    name={member.fullName}
                    src={member.avatarUrl || avatarMap[member.id] || undefined}
                    tone={member.avatarTone}
                    size="md"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <h2 className="font-display text-base font-semibold text-[#0B2238] truncate">
                        {member.fullName}
                      </h2>
                      {member.verificationStatus === 'verified' && <VerificationBadge />}
                      {user && member.id === user.id && (
                        <span className="font-mono text-[10px] uppercase tracking-wider text-[#2F7D95] shrink-0">
                          You
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-[#4A5D6E] truncate mt-0.5">
                      {member.countryCode && (
                        <span aria-hidden="true" className="mr-1.5">
                          {getCountryFlag(member.countryCode)}
                        </span>
                      )}
                      {[member.city, member.country].filter(Boolean).join(', ') || 'Location not set'}
                      {member.homeDistrict && (
                        <>
                          <span aria-hidden="true" className="mx-2 text-[#0B2238]/25">
                            ·
                          </span>
                          From {member.homeDistrict}
                        </>
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-5 shrink-0">
                  <span className="font-mono text-[11px] text-[#4A5D6E] whitespace-nowrap">
                    Joined {formatJoinDate(member.joinedAt ?? member.joinedDate)}
                  </span>
                  <Link
                    to={`${basePath}/${member.id}`}
                    className="rounded-md border border-[#0B2238]/25 px-4 py-1.5 font-nav text-[17px] tracking-[0.08em] text-[#0B2238] hover:bg-[#0B2238] hover:text-[#E8E5D9] transition-colors whitespace-nowrap"
                  >
                    View Profile
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Load More Pagination */}
        {visibleCount < filtered.length && (
          <div className="flex justify-center pt-2">
            <button
              type="button"
              onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
              className="rounded-md border border-[#0B2238]/30 bg-[#F2EFE5] px-6 py-2.5 font-nav text-[18px] tracking-[0.08em] text-[#0B2238] hover:bg-[#0B2238] hover:text-[#E8E5D9] transition-colors"
            >
              Load More ({filtered.length - visibleCount} remaining)
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
