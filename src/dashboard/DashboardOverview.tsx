import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, MailWarning, UserPen } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { DEMO_MEMBER_USER } from '../services/authService';
import { calculateProfileCompletion } from '../utils/formatters';

export const DashboardOverview: React.FC = () => {
  const { user, isFirebaseMode } = useApp();
  const activeUser = user ?? DEMO_MEMBER_USER;
  const completion = calculateProfileCompletion(activeUser);
  const emailVerified = Boolean(activeUser.emailVerified);

  return (
    <div className="space-y-6">
      {/* Welcome Banner */}
      <div className="rounded-xl bg-[#0B2238] text-[#E8E5D9] p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#B8E0EC]">
            Member Dashboard
          </p>
          <h1 className="mt-1.5 font-display text-2xl sm:text-3xl font-bold tracking-tight">
            Welcome back, {activeUser.fullName.split(' ')[0]}
          </h1>
          <p className="mt-2 text-sm text-[#E8E5D9]/80 max-w-xl leading-relaxed">
            Keep your profile details up to date so fellow Bangladeshis around the world can easily
            recognize and connect with you.
          </p>
        </div>

        <Link
          to="/dashboard/profile"
          className="inline-flex items-center justify-center gap-2 rounded-md bg-[#E8E5D9] px-5 py-2.5 font-nav text-[19px] tracking-[0.08em] text-[#0B2238] hover:bg-[#B8E0EC] transition-colors whitespace-nowrap shrink-0"
        >
          <UserPen className="h-4 w-4" />
          Edit Profile
        </Link>
      </div>

      {/* ONLY Profile Completion & Email Verification Status */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="rounded-xl bg-[#F2EFE5] border border-[#0B2238]/15 p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between font-mono text-[11px] uppercase tracking-wider text-[#4A5D6E]">
              <span>Profile Completion</span>
              <span className="text-base font-bold text-[#0B2238] tabular-nums">{completion}%</span>
            </div>
            <div className="mt-4 h-2.5 w-full rounded-sm bg-[#DCD7C6] overflow-hidden">
              <div
                className="h-full rounded-sm bg-[#0B2238] transition-all duration-300"
                style={{ width: `${completion}%` }}
              />
            </div>
            <p className="mt-3 text-sm text-[#4A5D6E]">
              {completion === 100
                ? 'Your profile is complete and up to date.'
                : 'Add your photo, location, home district, and bio to complete your profile.'}
            </p>
          </div>

          <Link
            to="/dashboard/profile"
            className="mt-5 inline-flex items-center gap-1.5 font-mono text-xs font-medium text-[#2F7D95] hover:text-[#0B2238] hover:underline w-fit"
          >
            {completion === 100 ? 'Update Profile Settings' : 'Complete Your Profile'}
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="rounded-xl bg-[#F2EFE5] border border-[#0B2238]/15 p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <p className="font-mono text-[11px] uppercase tracking-wider text-[#4A5D6E]">
                Email Verification Status
              </p>
              {emailVerified ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-700" />
              ) : (
                <MailWarning className="h-5 w-5 text-amber-700" />
              )}
            </div>

            <p className="mt-3 font-display text-2xl font-bold text-[#0B2238]">
              {emailVerified ? 'Verified' : 'Not Verified'}
            </p>
            <p className="mt-2 text-sm text-[#4A5D6E]">
              {emailVerified
                ? isFirebaseMode
                  ? `Your email (${activeUser.email}) is confirmed. You have full access to Members and Random Chat.`
                  : 'Your email verification status is confirmed.'
                : 'Please verify your email address to appear in the Member Directory and join Random Chat.'}
            </p>
          </div>

          {!emailVerified && (
            <Link
              to="/verify-email"
              className="mt-5 inline-flex items-center gap-1.5 font-mono text-xs font-medium text-amber-800 hover:text-[#0B2238] hover:underline w-fit"
            >
              Verify Email Now
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>
      </div>
    </div>
  );
};
