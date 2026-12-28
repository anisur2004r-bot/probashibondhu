import React, { useEffect, useState } from 'react';
import { getInitials } from '../utils/formatters';

interface AvatarProps {
  name: string;
  src?: string;
  tone?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  rounded?: 'full' | 'xl';
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'h-7 w-7 text-[11px]',
  sm: 'h-9 w-9 text-xs',
  md: 'h-11 w-11 text-sm',
  lg: 'h-16 w-16 text-lg',
  xl: 'h-24 w-24 text-2xl',
};

export const Avatar: React.FC<AvatarProps> = ({
  name,
  src,
  tone = 'from-[#0B2238] to-[#1D3954]',
  size = 'md',
  className = '',
  rounded = 'full',
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [src]);

  const radiusClass = rounded === 'full' ? 'rounded-full' : 'rounded-xl';

  if (src && !imgFailed) {
    return (
      <img
        src={src}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`${SIZE_CLASSES[size]} ${radiusClass} object-cover object-top shrink-0 bg-[#DCD7C6] border border-[#0B2238]/12 ${className}`}
      />
    );
  }

  return (
    <div
      role="img"
      aria-label={name}
      className={`${SIZE_CLASSES[size]} ${radiusClass} bg-gradient-to-br ${tone} text-[#E8E5D9] font-display font-semibold inline-flex items-center justify-center shrink-0 select-none border border-[#0B2238]/15 ${className}`}
    >
      {getInitials(name)}
    </div>
  );
};
