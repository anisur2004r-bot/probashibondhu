import { get, ref } from 'firebase/database';
import { API_BASE_URL, isFirebaseConfigured, rtdb } from '../lib/firebase';
import { Member, UserSettings } from '../types';
import { isRecentlyJoined } from '../utils/formatters';
import { authenticatedApiFetch } from './authService';

export interface MemberFilterParams {
  search?: string;
  country?: string;
  city?: string;
  homeDistrict?: string;
  recentlyJoinedOnly?: boolean;
  includeSuspended?: boolean;
}

export interface RemotePublicProfile {
  fullName: string;
  country: string;
  countryCode: string;
  city: string;
  homeDistrict?: string;
  aboutMe?: string;
  avatarTone?: string;
  hasAvatar?: boolean;
  joinedAt: number;
  verificationStatus: 'verified' | 'pending' | 'unverified';
  accountStatus: 'active' | 'suspended';
  emailVerified?: boolean;
}

export interface RemotePrivateProfile {
  email: string;
  homeDistrict?: string;
  locationCheckStatus: 'verified_abroad' | 'inside_bangladesh' | 'denied' | 'pending';
  createdAt: number;
  updatedAt: number;
  settings: UserSettings;
}

export interface MyProfileResponse {
  exists: boolean;
  uid?: string;
  email?: string;
  emailVerified?: boolean;
  publicProfile?: RemotePublicProfile;
  privateProfile?: RemotePrivateProfile;
  avatarDataUrl?: string | null;
}

export interface InitProfilePayload {
  fullName: string;
  country: string;
  countryCode: string;
  city: string;
  homeDistrict: string;
  aboutMe?: string;
  avatarDataUrl?: string;
}

export interface UpdateProfilePayload {
  fullName: string;
  country: string;
  countryCode: string;
  city: string;
  homeDistrict: string;
  aboutMe?: string;
}

export interface PlatformStats {
  totalMembers: number;
  totalCountries: number;
}

// Lightweight in-memory cache so avatars are fetched at most once per session per member
const avatarCache = new Map<string, string | null>();
const pendingAvatarRequests = new Map<string, Promise<string | null>>();

export function mapPublicProfileToMember(uid: string, raw: RemotePublicProfile): Member {
  const joinedAt = typeof raw.joinedAt === 'number' ? raw.joinedAt : Date.now();
  return {
    id: uid,
    fullName: raw.fullName || 'Member',
    avatarUrl: avatarCache.get(uid) ?? undefined,
    avatarTone: raw.avatarTone || 'from-[#102A43] to-[#2563EB]',
    hasAvatar: Boolean(raw.hasAvatar),
    country: raw.country || '',
    countryCode: raw.countryCode || '',
    city: raw.city || '',
    homeDistrict: raw.homeDistrict ?? '',
    aboutMe: raw.aboutMe ?? '',
    joinedDate: new Date(joinedAt).toISOString().slice(0, 10),
    joinedAt,
    verificationStatus: raw.verificationStatus ?? 'pending',
    accountStatus: raw.accountStatus ?? 'active',
    isOnlineForChat: false,
    emailVerified: Boolean(raw.emailVerified),
  };
}

async function readApiJson<T>(res: Response, fallbackError: string): Promise<T> {
  const contentType = res.headers.get('content-type') ?? '';
  let payload: Record<string, unknown> | null = null;
  if (contentType.includes('application/json')) {
    try {
      payload = (await res.json()) as Record<string, unknown>;
    } catch {
      payload = null;
    }
  }

  if (!res.ok) {
    if (payload && typeof payload.error === 'string' && payload.error.trim()) {
      throw new Error(payload.error);
    }
    throw new Error(`${fallbackError} (HTTP ${res.status} — API server unavailable or misconfigured.)`);
  }

  if (!payload) {
    throw new Error(
      `${fallbackError} (API endpoint returned HTML instead of JSON. Please verify Netlify Functions deployment.)`
    );
  }

  return payload as T;
}

export const memberService = {
  filterMembers(members: Member[], params: MemberFilterParams): Member[] {
    const query = (params.search ?? '').trim().toLowerCase();

    return members
      .filter((member) => {
        if (!params.includeSuspended && member.accountStatus === 'suspended') {
          return false;
        }
        if (query && !member.fullName.toLowerCase().includes(query)) {
          return false;
        }
        if (params.country && member.country !== params.country) {
          return false;
        }
        if (params.city && member.city !== params.city) {
          return false;
        }
        if (params.homeDistrict && member.homeDistrict !== params.homeDistrict) {
          return false;
        }
        if (params.recentlyJoinedOnly && !isRecentlyJoined(member.joinedAt ?? member.joinedDate, 45)) {
          return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          (b.joinedAt ?? new Date(b.joinedDate).getTime()) -
          (a.joinedAt ?? new Date(a.joinedDate).getTime())
      );
  },

  getUniqueCountries(members: Member[]): string[] {
    return Array.from(new Set(members.map((m) => m.country).filter(Boolean))).sort();
  },

  getCitiesForCountry(members: Member[], country?: string): string[] {
    const filtered = country ? members.filter((m) => m.country === country) : members;
    return Array.from(new Set(filtered.map((m) => m.city).filter(Boolean))).sort();
  },

  getUniqueDistricts(members: Member[]): string[] {
    return Array.from(new Set(members.map((m) => m.homeDistrict).filter(Boolean))).sort();
  },

  // --- Public Directory & Firebase RTDB Read Methods (Spark Free) ---

  async listActiveMembers(): Promise<Member[]> {
    if (!isFirebaseConfigured) return [];
    let apiError: string | null = null;
    try {
      const res = await fetch(`${API_BASE_URL}/api/members`, {
        headers: { Accept: 'application/json' },
      });
      const contentType = res.headers.get('content-type') ?? '';
      if (res.ok && contentType.includes('application/json')) {
        const data = (await res.json()) as { members?: Array<RemotePublicProfile & { id: string }> };
        if (Array.isArray(data.members)) {
          return data.members
            .filter((p) => p && p.id && p.accountStatus === 'active' && p.emailVerified === true)
            .map((p) => mapPublicProfileToMember(p.id, p))
            .sort((a, b) => (b.joinedAt ?? 0) - (a.joinedAt ?? 0));
        }
      } else if (contentType.includes('application/json')) {
        const errBody = (await res.json()) as { error?: string };
        apiError = typeof errBody.error === 'string' ? errBody.error : null;
      }
    } catch {
      // Fallback to direct RTDB read if API endpoint is temporarily unreachable
    }

    if (rtdb) {
      try {
        const snap = await get(ref(rtdb, 'publicProfiles'));
        if (!snap.exists()) return [];
        const records = snap.val() as Record<string, RemotePublicProfile>;
        return Object.entries(records)
          .filter(
            ([, profile]) =>
              profile && profile.accountStatus === 'active' && profile.emailVerified === true
          )
          .map(([uid, profile]) => mapPublicProfileToMember(uid, profile))
          .sort((a, b) => (b.joinedAt ?? 0) - (a.joinedAt ?? 0));
      } catch {
        // Ignore fallback error and throw informative error below
      }
    }

    throw new Error(
      apiError || 'Unable to load the member directory right now. Please try again.'
    );
  },

  async getMemberById(uid: string, viewerUid?: string): Promise<Member | null> {
    if (!isFirebaseConfigured || !uid) return null;
    try {
      const res = await fetch(`${API_BASE_URL}/api/members/${encodeURIComponent(uid)}`, {
        headers: { Accept: 'application/json' },
      });
      const contentType = res.headers.get('content-type') ?? '';
      if (res.ok && contentType.includes('application/json')) {
        const data = (await res.json()) as { member?: RemotePublicProfile & { id: string } };
        if (data.member && data.member.id) {
          return mapPublicProfileToMember(data.member.id, data.member);
        }
      }
    } catch {
      // Fall back to direct RTDB read (also supports owner preview when unverified)
    }

    if (!rtdb) return null;
    try {
      const snap = await get(ref(rtdb, `publicProfiles/${uid}`));
      if (!snap.exists()) return null;
      const profile = snap.val() as RemotePublicProfile;
      const isOwner = Boolean(viewerUid && viewerUid === uid);
      if (profile.accountStatus !== 'active') return null;
      if (!isOwner && profile.emailVerified !== true) return null;
      return mapPublicProfileToMember(uid, profile);
    } catch {
      return null;
    }
  },

  async getAvatar(uid: string): Promise<string | null> {
    if (!isFirebaseConfigured || !uid) return null;
    if (avatarCache.has(uid)) {
      return avatarCache.get(uid) ?? null;
    }
    const existing = pendingAvatarRequests.get(uid);
    if (existing) return existing;

    const promise = (async () => {
      try {
        try {
          const res = await fetch(
            `${API_BASE_URL}/api/members/${encodeURIComponent(uid)}/avatar`,
            { headers: { Accept: 'application/json' } }
          );
          const contentType = res.headers.get('content-type') ?? '';
          if (res.ok && contentType.includes('application/json')) {
            const data = (await res.json()) as { dataUrl?: string | null };
            const url = typeof data.dataUrl === 'string' ? data.dataUrl : null;
            avatarCache.set(uid, url);
            return url;
          }
        } catch {
          // Fall back to direct RTDB read below
        }

        if (rtdb) {
          const snap = await get(ref(rtdb, `avatars/${uid}/dataUrl`));
          const url = typeof snap.val() === 'string' ? (snap.val() as string) : null;
          avatarCache.set(uid, url);
          return url;
        }
        return null;
      } catch {
        return null;
      } finally {
        pendingAvatarRequests.delete(uid);
      }
    })();

    pendingAvatarRequests.set(uid, promise);
    return promise;
  },

  setCachedAvatar(uid: string, dataUrl: string | null): void {
    avatarCache.set(uid, dataUrl);
  },

  clearAvatarCache(): void {
    avatarCache.clear();
    pendingAvatarRequests.clear();
  },

  async getGlobalStats(): Promise<PlatformStats | null> {
    if (!isFirebaseConfigured || !rtdb) return null;
    try {
      const snap = await get(ref(rtdb, 'stats/global'));
      if (!snap.exists()) return { totalMembers: 0, totalCountries: 0 };
      const val = snap.val() as Record<string, unknown>;
      return {
        totalMembers: typeof val.totalMembers === 'number' ? val.totalMembers : 0,
        totalCountries: typeof val.totalCountries === 'number' ? val.totalCountries : 0,
      };
    } catch {
      return null;
    }
  },

  // --- Express Admin SDK Write Methods (Option A) ---

  async fetchMyProfile(): Promise<MyProfileResponse> {
    const res = await authenticatedApiFetch('/api/profile/me');
    return readApiJson<MyProfileResponse>(res, 'Unable to load your profile.');
  },

  async initProfile(payload: InitProfilePayload): Promise<{
    created: boolean;
    uid: string;
    publicProfile: RemotePublicProfile;
    privateProfile: RemotePrivateProfile;
    avatarDataUrl: string | null;
  }> {
    const res = await authenticatedApiFetch('/api/profile/init', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = await readApiJson<{
      created: boolean;
      uid: string;
      publicProfile: RemotePublicProfile;
      privateProfile: RemotePrivateProfile;
      avatarDataUrl: string | null;
    }>(res, 'Unable to save your profile.');
    avatarCache.set(data.uid, data.avatarDataUrl ?? null);
    return data;
  },

  async updateMyProfile(payload: UpdateProfilePayload): Promise<{
    uid: string;
    publicProfile: RemotePublicProfile;
    privateProfile: RemotePrivateProfile;
  }> {
    const res = await authenticatedApiFetch('/api/profile/me', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    return readApiJson(res, 'Unable to update your profile.');
  },

  async saveMySettings(settings: UserSettings): Promise<{
    settings: UserSettings;
    homeDistrictVisible: boolean;
  }> {
    const res = await authenticatedApiFetch('/api/profile/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    });
    return readApiJson(res, 'Unable to save settings.');
  },

  async uploadAvatar(dataUrl: string): Promise<{ ok: boolean; hasAvatar: boolean }> {
    const res = await authenticatedApiFetch('/api/profile/avatar', {
      method: 'PUT',
      body: JSON.stringify({ dataUrl }),
    });
    return readApiJson(res, 'Unable to save profile picture.');
  },

  async deleteAvatar(): Promise<{ ok: boolean; hasAvatar: boolean }> {
    const res = await authenticatedApiFetch('/api/profile/avatar', {
      method: 'DELETE',
    });
    return readApiJson(res, 'Unable to remove profile picture.');
  },

  async syncEmailVerified(): Promise<void> {
    const res = await authenticatedApiFetch('/api/profile/sync-email-verified', {
      method: 'POST',
    });
    await readApiJson(res, 'Unable to sync email verification status.');
  },
};
