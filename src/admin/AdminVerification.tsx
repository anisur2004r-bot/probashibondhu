import React from 'react';
import { Check, X } from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { LOCATION_VERIFICATION_ENABLED } from '../config/features';
import { useApp } from '../context/AppContext';
import { formatFullDate, getCountryFlag } from '../utils/formatters';

export const AdminVerification: React.FC = () => {
  const { verificationRequests, reviewVerification } = useApp();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-nav text-3xl sm:text-4xl tracking-[0.04em] text-[#0B2238]">
          Verification Review
        </h1>
        <p className="mt-1 font-mono text-xs text-[#4A5D6E]">
          Review simulated expatriate onboarding requests and approve or reject verification.
        </p>
      </div>

      <div className="space-y-4">
        {verificationRequests.map((req) => (
          <article
            key={req.id}
            className="rounded-lg bg-[#F2EFE5] border border-[#0B2238]/15 p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-5"
          >
            <div className="flex items-start gap-4 min-w-0">
              <Avatar name={req.fullName} src={req.avatarUrl} tone={req.avatarTone} size="md" />
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <h2 className="font-nav text-xl tracking-[0.04em] text-[#0B2238]">
                    {req.fullName}
                  </h2>
                  <span className="font-mono text-[11px] text-[#4A5D6E]">
                    · {getCountryFlag(req.countryCode)} {req.city}, {req.country}
                  </span>
                </div>
                <p className="font-mono text-[11px] text-[#4A5D6E]">
                  Home District: {req.homeDistrict} · Submitted {formatFullDate(req.submittedDate)}
                  {LOCATION_VERIFICATION_ENABLED ? ` · ${req.locationCheckResult}` : ''}
                </p>
                <p className="text-sm text-[#334A5E] pt-1">{req.notes}</p>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              {req.status === 'pending' ? (
                <>
                  <button
                    type="button"
                    onClick={() => reviewVerification(req.id, 'rejected')}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#0B2238]/20 px-3.5 py-2 text-xs font-semibold text-[#4A5D6E] hover:bg-rose-700/10 hover:text-rose-700 hover:border-rose-700/30 transition-colors"
                  >
                    <X className="h-3.5 w-3.5" />
                    Reject
                  </button>
                  <button
                    type="button"
                    onClick={() => reviewVerification(req.id, 'approved')}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#0B2238] px-4 py-2 text-xs font-semibold text-[#E8E5D9] hover:bg-[#1D3954] transition-colors"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Approve
                  </button>
                </>
              ) : (
                <span
                  className={`font-mono text-[11px] uppercase tracking-wider font-medium ${
                    req.status === 'approved' ? 'text-[#2F7D95]' : 'text-rose-700'
                  }`}
                >
                  {req.status}
                </span>
              )}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
};
