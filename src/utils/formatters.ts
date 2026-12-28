export const COUNTRY_FLAGS: Record<string, string> = {
  GB: '🇬🇧',
  US: '🇺🇸',
  CA: '🇨🇦',
  AE: '🇦🇪',
  SA: '🇸🇦',
  MY: '🇲🇾',
  SG: '🇸🇬',
  AU: '🇦🇺',
  JP: '🇯🇵',
  DE: '🇩🇪',
  IT: '🇮🇹',
  SE: '🇸🇪',
  QA: '🇶🇦',
  KR: '🇰🇷',
  NZ: '🇳🇿',
  FR: '🇫🇷',
  BD: '🇧🇩',
};

export function getCountryFlag(countryCode: string): string {
  return COUNTRY_FLAGS[countryCode.toUpperCase()] ?? '🌍';
}

export function getInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'PB';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function formatJoinDate(input: string | number): string {
  const date = new Date(input);
  if (Number.isNaN(date.getTime())) return String(input);
  return date.toLocaleDateString('en-US', {
    month: 'short',
    year: 'numeric',
  });
}

export function formatFullDate(input: string | number): string {
  const date = new Date(input);
  if (Number.isNaN(date.getTime())) return String(input);
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatTimeNow(): string {
  return new Date().toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function calculateProfileCompletion(user: {
  fullName?: string;
  email?: string;
  avatarUrl?: string;
  hasAvatar?: boolean;
  country?: string;
  city?: string;
  homeDistrict?: string;
  aboutMe?: string;
  emailVerified?: boolean;
  verificationStatus?: string;
}): number {
  const checks = [
    Boolean(user.fullName?.trim()),
    Boolean(user.email?.trim()),
    Boolean(user.avatarUrl?.trim() || user.hasAvatar),
    Boolean(user.country?.trim()),
    Boolean(user.city?.trim()),
    Boolean(user.homeDistrict?.trim()),
    Boolean(user.aboutMe && user.aboutMe.trim().length >= 15),
    Boolean(user.emailVerified),
    user.verificationStatus === 'verified',
  ];
  const completed = checks.filter(Boolean).length;
  return Math.round((completed / checks.length) * 100);
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function isRecentlyJoined(input: string | number, days = 45): boolean {
  const joined = new Date(input).getTime();
  const reference = Date.now();
  const diffDays = Math.abs(reference - joined) / (1000 * 60 * 60 * 24);
  return diffDays <= days;
}
