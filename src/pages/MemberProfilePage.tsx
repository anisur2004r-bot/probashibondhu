import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Calendar,
  Flag,
  Home,
  Loader2,
  MapPin,
  MessageCircle,
  ShieldCheck,
} from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { Modal } from '../components/Modal';
import { VerificationBadge } from '../components/VerificationBadge';
import { useApp } from '../context/AppContext';
import { memberService } from '../services/memberService';
import { Member } from '../types';
import { formatFullDate, getCountryFlag } from '../utils/formatters';

interface MemberProfilePageProps {
  backPath?: string;
  chatPath?: string;
  embedded?: boolean;
}

export const MemberProfilePage: React.FC<MemberProfilePageProps> = ({
  backPath = '/members',
  chatPath = '/chat',
  embedded = false,
}) => {
  const { id } = useParams<{ id: string }>();
  const { user, members, isFirebaseMode, addToast } = useApp();
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('Spam or promotional content');
  const [reportNote, setReportNote] = useState('');
  const [remoteMember, setRemoteMember] = useState<Member | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState<string | undefined>(undefined);

  const memberFromList = members.find((m) => m.id === id);
  const member = memberFromList ?? (remoteMember?.id === id ? remoteMember : null);

  useEffect(() => {
    if (!isFirebaseMode || !id || memberFromList) return;
    let cancelled = false;
    setLoadingProfile(true);
    memberService
      .getMemberById(id, user?.id)
      .then((found) => {
        if (!cancelled) setRemoteMember(found);
      })
      .finally(() => {
        if (!cancelled) setLoadingProfile(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id, isFirebaseMode, memberFromList, user?.id]);

  useEffect(() => {
    if (!member) {
      setAvatarUrl(undefined);
      return;
    }
    if (member.avatarUrl) {
      setAvatarUrl(member.avatarUrl);
      return;
    }
    if (!isFirebaseMode || !member.hasAvatar) {
      setAvatarUrl(undefined);
      return;
    }
    let cancelled = false;
    memberService.getAvatar(member.id).then((url) => {
      if (!cancelled) setAvatarUrl(url ?? undefined);
    });
    return () => {
      cancelled = true;
    };
  }, [member, isFirebaseMode]);

  if (loadingProfile) {
    return (
      <div className="min-h-[50vh] flex items-center justify-center gap-2.5 font-mono text-xs uppercase tracking-wider text-[#4A5D6E]">
        <Loader2 className="h-4.5 w-4.5 animate-spin text-[#0B2238]" />
        Loading profile...
      </div>
    );
  }

  if (!member) {
    return (
      <div className={embedded ? 'py-12 text-center' : 'mx-auto max-w-3xl px-4 py-20 text-center'}>
        <h1 className="font-display text-2xl font-bold text-[#0B2238]">Member not found</h1>
        <p className="mt-2 text-sm text-[#4A5D6E]">
          This profile may have been removed or the link is incorrect.
        </p>
        <Link
          to={backPath}
          className="mt-6 inline-flex items-center gap-2 rounded-md bg-[#0B2238] px-5 py-2 font-nav text-lg tracking-[0.08em] text-[#E8E5D9]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Directory
        </Link>
      </div>
    );
  }

  const handleSubmitReport = (e: React.FormEvent) => {
    e.preventDefault();
    setReportOpen(false);
    setReportNote('');
    addToast({
      type: 'success',
      title: 'Report submitted (Demo)',
      description: `Thank you. Our moderation queue would review ${member.fullName}.`,
    });
  };

  return (
    <div className={embedded ? 'space-y-6' : 'paper-surface min-h-[calc(100vh-4rem)] py-10 lg:py-12'}>
      <div className={embedded ? 'max-w-4xl' : 'mx-auto max-w-4xl px-4 sm:px-6 lg:px-8'}>
        <Link
          to={backPath}
          className="inline-flex items-center gap-1.5 font-mono text-xs uppercase tracking-wider text-[#4A5D6E] hover:text-[#0B2238] mb-6"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Discover Members
        </Link>

        <div className="rounded-xl bg-[#F2EFE5] border border-[#0B2238]/18 overflow-hidden">
          {/* Deep ink editorial banner */}
          <div className="h-24 bg-[#0B2238] relative overflow-hidden">
            <div
              aria-hidden="true"
              className="absolute inset-0 opacity-[0.08]"
              style={{
                backgroundImage:
                  'linear-gradient(to right, #B8E0EC 1px, transparent 1px), linear-gradient(to bottom, #B8E0EC 1px, transparent 1px)',
                backgroundSize: '32px 32px',
              }}
            />
          </div>

          <div className="px-6 sm:px-8 pb-8">
            <div className="-mt-12 relative z-10 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="flex items-end gap-4">
                <Avatar
                  name={member.fullName}
                  src={avatarUrl}
                  tone={member.avatarTone}
                  size="xl"
                  className="ring-4 ring-[#F2EFE5]"
                />
                <div className="pb-1">
                  <div className="flex items-center gap-2">
                    <h1 className="font-display text-2xl font-bold text-[#0B2238]">
                      {member.fullName}
                    </h1>
                    {member.verificationStatus === 'verified' && <VerificationBadge size="md" />}
                  </div>
                  <p className="text-sm text-[#4A5D6E] mt-0.5">
                    {member.countryCode && (
                      <span aria-hidden="true" className="mr-1.5">
                        {getCountryFlag(member.countryCode)}
                      </span>
                    )}
                    {[member.city, member.country].filter(Boolean).join(', ') || 'Location not set'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                <Link
                  to={chatPath}
                  className="inline-flex items-center gap-2 rounded-md bg-[#0B2238] px-4 py-2 font-nav text-[18px] tracking-[0.08em] text-[#E8E5D9] hover:bg-[#1D3954] transition-colors whitespace-nowrap"
                >
                  <MessageCircle className="h-4 w-4" />
                  Try Random Chat
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    if (!user) {
                      addToast({
                        type: 'info',
                        title: 'Sign in required',
                        description: 'Please log in to report a member profile.',
                      });
                      return;
                    }
                    setReportOpen(true);
                  }}
                  aria-label="Report account"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-[#0B2238]/20 text-[#4A5D6E] hover:text-rose-700 hover:border-rose-700/40 transition-colors"
                >
                  <Flag className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="mt-8 grid grid-cols-1 md:grid-cols-3 gap-8">
              <div className="md:col-span-2 space-y-6">
                <section>
                  <h2 className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#2F7D95]">
                    About
                  </h2>
                  <p className="mt-2 text-sm text-[#0B2238]/85 leading-relaxed">
                    {member.aboutMe || 'This member has not added a bio yet.'}
                  </p>
                </section>

                {member.languages && member.languages.length > 0 && (
                  <section className="pt-5 border-t border-[#0B2238]/10">
                    <h2 className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#2F7D95]">
                      Languages Spoken
                    </h2>
                    <p className="mt-2 text-sm text-[#0B2238]/85">{member.languages.join(' · ')}</p>
                  </section>
                )}

                <section className="pt-5 border-t border-[#0B2238]/10">
                  <p className="font-mono text-[11px] text-[#4A5D6E] leading-relaxed">
                    Privacy note: Email addresses and exact residential addresses are intentionally
                    hidden on public member profiles.
                  </p>
                </section>
              </div>

              <div className="space-y-4 md:border-l md:border-[#0B2238]/12 md:pl-7">
                <div className="flex items-start gap-3">
                  <MapPin className="h-4.5 w-4.5 text-[#2F7D95] shrink-0 mt-0.5" />
                  <div>
                    <p className="font-mono text-[10px] uppercase tracking-wider text-[#4A5D6E]">
                      Current Location
                    </p>
                    <p className="text-sm font-medium text-[#0B2238]">
                      {[member.city, member.country].filter(Boolean).join(', ') || 'Location not set'}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Home className="h-4.5 w-4.5 text-[#2F7D95] shrink-0 mt-0.5" />
                  <div>
                    <p className="font-mono text-[10px] uppercase tracking-wider text-[#4A5D6E]">
                      Home District (Bangladesh)
                    </p>
                    <p className="text-sm font-medium text-[#0B2238]">
                      {member.homeDistrict || 'Hidden by member'}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Calendar className="h-4.5 w-4.5 text-[#2F7D95] shrink-0 mt-0.5" />
                  <div>
                    <p className="font-mono text-[10px] uppercase tracking-wider text-[#4A5D6E]">
                      Member Since
                    </p>
                    <p className="text-sm font-medium text-[#0B2238]">
                      {formatFullDate(member.joinedAt ?? member.joinedDate)}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <ShieldCheck className="h-4.5 w-4.5 text-[#2F7D95] shrink-0 mt-0.5" />
                  <div>
                    <p className="font-mono text-[10px] uppercase tracking-wider text-[#4A5D6E]">
                      Verification Status
                    </p>
                    <p className="text-sm font-medium text-[#0B2238] capitalize">
                      {member.verificationStatus === 'verified'
                        ? isFirebaseMode
                          ? 'Verified Expatriate'
                          : 'Verified Expatriate (Demo)'
                        : member.emailVerified && isFirebaseMode
                          ? 'Email Verified'
                          : member.verificationStatus}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <Modal
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        title={`Report ${member.fullName}`}
        description="Flag community guideline concerns for admin review."
        maxWidth="sm"
      >
        <form onSubmit={handleSubmitReport} className="space-y-4">
          <div>
            <label
              htmlFor="report-reason"
              className="block font-mono text-[11px] uppercase tracking-wider text-[#4A5D6E] mb-1.5"
            >
              Reason
            </label>
            <select
              id="report-reason"
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="w-full rounded-md border border-[#0B2238]/25 bg-[#E8E5D9]/60 px-3 py-2 text-sm text-[#0B2238]"
            >
              <option>Spam or promotional content</option>
              <option>Disrespectful behavior</option>
              <option>Misleading profile information</option>
              <option>Other safety concern</option>
            </select>
          </div>
          <div>
            <label
              htmlFor="report-details"
              className="block font-mono text-[11px] uppercase tracking-wider text-[#4A5D6E] mb-1.5"
            >
              Details (optional)
            </label>
            <textarea
              id="report-details"
              rows={3}
              value={reportNote}
              onChange={(e) => setReportNote(e.target.value)}
              placeholder="Briefly describe the issue..."
              className="w-full rounded-md border border-[#0B2238]/25 bg-[#E8E5D9]/60 px-3 py-2 text-sm text-[#0B2238]"
            />
          </div>
          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setReportOpen(false)}
              className="rounded-md border border-[#0B2238]/25 px-4 py-2 text-sm font-medium text-[#0B2238]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-md bg-rose-700 px-4 py-2 font-nav text-base tracking-[0.08em] text-[#E8E5D9] hover:bg-rose-800"
            >
              Submit Report
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
