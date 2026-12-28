import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';

export const RegistrationSuccessPage: React.FC = () => {
  const { user } = useApp();

  return (
    <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center paper-surface px-4 py-12">
      <div className="w-full max-w-md rounded-xl bg-[#F2EFE5] border border-[#0B2238]/20 p-8 text-center">
        <div className="mx-auto inline-flex h-14 w-14 items-center justify-center rounded-lg bg-[#0B2238] text-[#B8E0EC]">
          <CheckCircle2 className="h-7 w-7" />
        </div>
        <h1 className="mt-5 font-display text-2xl font-bold text-[#0B2238]">
          Welcome to ProbashiBondhu{user ? `, ${user.fullName.split(' ')[0]}` : ''}
        </h1>
        <p className="mt-2.5 text-sm text-[#4A5D6E] leading-relaxed">
          Your expatriate profile is ready. You can now explore fellow Bangladeshis by country and
          city or try a one-to-one Random Chat session.
        </p>

        <div className="mt-7 space-y-2.5">
          <Link
            to="/dashboard"
            className="w-full inline-flex items-center justify-center gap-2 rounded-md bg-[#0B2238] px-5 py-2.5 font-nav text-[19px] tracking-[0.09em] text-[#E8E5D9] hover:bg-[#1D3954] transition-colors"
          >
            Open My Dashboard
            <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            to="/dashboard/members"
            className="w-full inline-flex items-center justify-center rounded-md border border-[#0B2238]/25 px-5 py-2.5 font-nav text-[18px] tracking-[0.09em] text-[#0B2238] hover:bg-[#0B2238]/6 transition-colors"
          >
            Discover Members
          </Link>
        </div>
      </div>
    </div>
  );
};
