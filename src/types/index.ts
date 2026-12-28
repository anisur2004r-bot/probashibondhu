export type VerificationStatus = 'verified' | 'pending' | 'unverified';
export type AccountStatus = 'active' | 'suspended';
export type UserRole = 'member' | 'admin';

export interface Member {
  id: string;
  fullName: string;
  avatarUrl?: string;
  avatarTone?: string;
  hasAvatar?: boolean;
  country: string;
  countryCode: string;
  city: string;
  homeDistrict: string;
  aboutMe: string;
  joinedDate: string; // ISO date string (UI display)
  joinedAt?: number; // Epoch ms stored in Firebase RTDB
  verificationStatus: VerificationStatus;
  accountStatus: AccountStatus;
  isOnlineForChat: boolean;
  emailVerified?: boolean;
  languages?: string[];
  role?: UserRole;
  // Private fields are stored solely for local mock auth / admin demo and never rendered publicly
  privateEmail?: string;
}

export interface UserSettings {
  showOnlineStatus: boolean;
  allowRandomChat: boolean;
  showHomeDistrict: boolean;
  emailDigest: boolean;
  chatSoundEnabled: boolean;
  preferredRegion: string;
}

export interface CurrentUser extends Member {
  email: string;
  emailVerified: boolean;
  profileInitialized?: boolean;
  locationCheckStatus: 'verified_abroad' | 'inside_bangladesh' | 'denied' | 'pending';
  settings: UserSettings;
}

export interface CountrySummary {
  country: string;
  countryCode: string;
  flag: string;
  memberCount: number;
  activeChatCount: number;
  majorCities: string[];
  mapX: number; // 0-1000 SVG coordinate
  mapY: number; // 0-500 SVG coordinate
}

export interface ChatMessage {
  id: string;
  sender: 'me' | 'partner' | 'system';
  text: string;
  timestamp: string;
}

export interface NotificationItem {
  id: string;
  category: 'welcome' | 'verification' | 'account' | 'announcement';
  title: string;
  message: string;
  timestamp: string;
  read: boolean;
  actionUrl?: string;
  actionLabel?: string;
}

export interface VerificationRequest {
  id: string;
  memberId: string;
  fullName: string;
  avatarUrl?: string;
  avatarTone?: string;
  country: string;
  countryCode: string;
  city: string;
  homeDistrict: string;
  submittedDate: string;
  locationCheckResult: 'Outside Bangladesh (Demo)' | 'Needs Review (Demo)' | 'Profile Submitted';
  status: 'pending' | 'approved' | 'rejected';
  notes: string;
}

export interface ReportedAccount {
  id: string;
  reportedMemberId: string;
  reportedMemberName: string;
  reportedCountry: string;
  reportedBy: string;
  reason: string;
  details: string;
  reportedDate: string;
  status: 'open' | 'resolved' | 'dismissed';
  severity: 'high' | 'medium' | 'low';
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'info' | 'warning' | 'error';
  title: string;
  description?: string;
}

export type LocationSimOutcome = 'outside_bd' | 'inside_bd' | 'denied';
