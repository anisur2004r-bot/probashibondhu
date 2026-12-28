import React from 'react';
import { BadgeCheck } from 'lucide-react';

interface VerificationBadgeProps {
  size?: 'sm' | 'md';
  showLabel?: boolean;
}

export const VerificationBadge: React.FC<VerificationBadgeProps> = ({
  size = 'sm',
  showLabel = false,
}) => {
  const iconClass = size === 'sm' ? 'h-4 w-4' : 'h-4.5 w-4.5';
  return (
    <span
      title="Verified Expatriate Member"
      className="inline-flex items-center gap-1 text-[#2F7D95] shrink-0"
    >
      <BadgeCheck className={iconClass} aria-hidden="true" />
      {showLabel ? (
        <span className="font-mono text-[11px] uppercase tracking-wider font-medium text-[#2F7D95]">
          Verified
        </span>
      ) : (
        <span className="sr-only">Verified member</span>
      )}
    </span>
  );
};
