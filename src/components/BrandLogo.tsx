import React from 'react';

interface BrandLogoProps {
  variant?: 'dark' | 'light' | 'diff';
  compact?: boolean;
  size?: 'default' | 'lg';
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  variant = 'dark',
  compact = false,
  size = 'default',
}) => {
  const isDiff = variant === 'diff';
  const isLight = variant === 'light';
  const isLg = size === 'lg';
  const textColor = isDiff ? 'text-[#F3FFFF]' : isLight ? 'text-[#E8E5D9]' : 'text-[#0B2238]';
  const accentColor = isDiff ? 'text-[#F3FFFF]' : isLight ? 'text-[#B8E0EC]' : 'text-[#2F7D95]';

  return (
    <span className="inline-flex items-center gap-2.5 sm:gap-3 whitespace-nowrap shrink-0 select-none">
      <svg
        viewBox="0 0 32 32"
        className={`${isLg ? 'h-8 w-8 sm:h-9 sm:w-9' : 'h-7 w-7'} shrink-0 ${textColor}`}
        fill="none"
        stroke="currentColor"
        strokeWidth={isLg ? '2.15' : '1.9'}
        strokeLinecap="round"
        aria-hidden="true"
      >
        <circle cx="16" cy="16" r="13" />
        <ellipse cx="16" cy="16" rx="6.2" ry="13" />
        <path d="M3.5 12h25M3.5 20h25" strokeWidth="1.4" />
        <path
          d="M16 16c0-2.6 2-4.6 4.4-4.6 2.6 0 4.6 2.3 4.6 5.2"
          strokeWidth="1.6"
          className={isDiff ? '' : 'text-[#B8E0EC]'}
          stroke={isDiff ? 'currentColor' : '#B8E0EC'}
        />
        <circle cx="16" cy="16" r="2.1" fill="currentColor" stroke="none" />
      </svg>
      {!compact && (
        <span
          className={`font-nav font-bold leading-none tracking-[0.09em] uppercase ${
            isLg ? 'text-[26px] sm:text-[30px]' : 'text-[23px]'
          } ${textColor}`}
        >
          Probashi<span className={accentColor}>Bondhu</span>
        </span>
      )}
    </span>
  );
};
