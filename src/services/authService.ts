import {
  createUserWithEmailAndPassword,
  getIdToken,
  getIdTokenResult,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  type User as FirebaseUser,
} from 'firebase/auth';
import { LOCATION_VERIFICATION_ENABLED } from '../config/features';
import { API_BASE_URL, auth, isFirebaseConfigured } from '../lib/firebase';
import { CurrentUser, LocationSimOutcome } from '../types';

export interface RegisterPayload {
  fullName: string;
  email: string;
  password: string;
  avatarUrl?: string;
  country: string;
  countryCode: string;
  city: string;
  homeDistrict: string;
  aboutMe?: string;
  locationOutcome?: LocationSimOutcome;
}

export const DEFAULT_USER_SETTINGS = {
  showOnlineStatus: true,
  allowRandomChat: true,
  showHomeDistrict: true,
  emailDigest: true,
  chatSoundEnabled: false,
  preferredRegion: 'Global (All Countries)',
};

export const DEMO_MEMBER_USER: CurrentUser = {
  id: 'u-demo-member',
  fullName: 'Arifur Rahman',
  avatarUrl: '/src/assets/images/member_tanvir_1798430873762.jpg',
  avatarTone: 'from-[#102A43] to-[#2563EB]',
  email: 'arif.demo@probashibondhu.org',
  country: 'United Kingdom',
  countryCode: 'GB',
  city: 'London',
  homeDistrict: 'Sylhet',
  aboutMe:
    'Living in London and always glad to meet fellow Bangladeshis around the world. Enjoy quiet coffee walks, cricket updates, and welcoming newcomers.',
  joinedDate: '2026-11-12',
  verificationStatus: 'verified',
  accountStatus: 'active',
  isOnlineForChat: true,
  emailVerified: true,
  locationCheckStatus: 'verified_abroad',
  languages: ['Bangla', 'English'],
  role: 'member',
  settings: DEFAULT_USER_SETTINGS,
};

export const DEMO_ADMIN_USER: CurrentUser = {
  ...DEMO_MEMBER_USER,
  id: 'u-demo-admin',
  fullName: 'Nusrat Admin',
  avatarUrl: '/src/assets/images/member_nusrat_1798430876137.jpg',
  email: 'admin@probashibondhu.org',
  country: 'Australia',
  countryCode: 'AU',
  city: 'Sydney',
  homeDistrict: 'Rajshahi',
  role: 'admin',
};

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function mapAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code: unknown }).code)
      : '';

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists.';
    case 'auth/weak-password':
      return 'Password should be at least 6 characters long.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    case 'auth/user-disabled':
      return 'This account has been suspended. Contact support if this is a mistake.';
    case 'auth/network-request-failed':
      return 'Network error. Please check your connection and try again.';
    default:
      return 'Unable to complete authentication right now. Please try again.';
  }
}

export async function buildCurrentUserFromFirebase(
  fbUser: FirebaseUser,
  extra?: Partial<Pick<CurrentUser, 'country' | 'countryCode' | 'city' | 'homeDistrict' | 'aboutMe' | 'locationCheckStatus'>>
): Promise<CurrentUser> {
  const tokenResult = await getIdTokenResult(fbUser, false);
  const isAdmin = tokenResult.claims.admin === true;

  return {
    id: fbUser.uid,
    fullName: fbUser.displayName?.trim() || fbUser.email?.split('@')[0] || 'Member',
    email: fbUser.email ?? '',
    avatarUrl: fbUser.photoURL ?? undefined,
    avatarTone: 'from-[#102A43] to-[#2563EB]',
    country: extra?.country ?? 'United Kingdom',
    countryCode: extra?.countryCode ?? 'GB',
    city: extra?.city ?? 'London',
    homeDistrict: extra?.homeDistrict ?? 'Dhaka',
    aboutMe: extra?.aboutMe ?? '',
    joinedDate: fbUser.metadata.creationTime
      ? new Date(fbUser.metadata.creationTime).toISOString().slice(0, 10)
      : new Date().toISOString().slice(0, 10),
    verificationStatus: fbUser.emailVerified ? 'pending' : 'unverified',
    accountStatus: 'active',
    isOnlineForChat: false,
    emailVerified: fbUser.emailVerified,
    locationCheckStatus: extra?.locationCheckStatus ?? 'pending',
    languages: ['Bangla', 'English'],
    role: isAdmin ? 'admin' : 'member',
    settings: DEFAULT_USER_SETTINGS,
  };
}

export async function authenticatedApiFetch(
  path: string,
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers);
  if (isFirebaseConfigured && auth?.currentUser && !auth.currentUser.isAnonymous) {
    const token = await getIdToken(auth.currentUser);
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(`${API_BASE_URL}${path}`, { ...init, headers });
}

export const authService = {
  async login(email: string, password: string): Promise<CurrentUser> {
    if (isFirebaseConfigured && auth) {
      try {
        const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
        return await buildCurrentUserFromFirebase(cred.user);
      } catch (err) {
        throw new Error(mapAuthError(err));
      }
    }

    // Fallback demo mode when VITE_FIREBASE_* env vars are not configured yet
    await delay(500);
    const normalized = email.trim().toLowerCase();
    if (normalized.includes('admin')) {
      return { ...DEMO_ADMIN_USER, email: email.trim() };
    }
    return {
      ...DEMO_MEMBER_USER,
      email: email.trim() || DEMO_MEMBER_USER.email,
      fullName:
        normalized && !normalized.includes('arif.demo')
          ? email
              .split('@')[0]
              .replace(/[._-]+/g, ' ')
              .replace(/\b\w/g, (c) => c.toUpperCase())
          : DEMO_MEMBER_USER.fullName,
    };
  },

  async register(payload: RegisterPayload): Promise<CurrentUser> {
    const locationCheckStatus = !LOCATION_VERIFICATION_ENABLED
      ? 'pending'
      : payload.locationOutcome === 'outside_bd'
        ? 'verified_abroad'
        : payload.locationOutcome === 'inside_bd'
          ? 'inside_bangladesh'
          : 'denied';

    if (isFirebaseConfigured && auth) {
      try {
        const cred = await createUserWithEmailAndPassword(
          auth,
          payload.email.trim(),
          payload.password
        );
        await updateProfile(cred.user, { displayName: payload.fullName.trim() });
        await sendEmailVerification(cred.user);
        return await buildCurrentUserFromFirebase(cred.user, {
          country: payload.country,
          countryCode: payload.countryCode,
          city: payload.city,
          homeDistrict: payload.homeDistrict,
          aboutMe: payload.aboutMe?.trim() || '',
          locationCheckStatus,
        });
      } catch (err) {
        throw new Error(mapAuthError(err));
      }
    }

    // Fallback demo mode when VITE_FIREBASE_* env vars are not configured yet
    await delay(550);
    return {
      id: `u-${Date.now()}`,
      fullName: payload.fullName.trim(),
      email: payload.email.trim(),
      avatarUrl: payload.avatarUrl,
      avatarTone: 'from-[#102A43] to-[#2563EB]',
      country: payload.country,
      countryCode: payload.countryCode,
      city: payload.city,
      homeDistrict: payload.homeDistrict,
      aboutMe: payload.aboutMe?.trim() || '',
      joinedDate: new Date().toISOString().slice(0, 10),
      verificationStatus:
        !LOCATION_VERIFICATION_ENABLED || payload.locationOutcome === 'outside_bd'
          ? 'pending'
          : 'unverified',
      accountStatus: 'active',
      isOnlineForChat: true,
      emailVerified: false,
      locationCheckStatus,
      languages: ['Bangla', 'English'],
      role: 'member',
      settings: DEFAULT_USER_SETTINGS,
    };
  },

  async logout(): Promise<void> {
    if (isFirebaseConfigured && auth) {
      await signOut(auth);
    }
  },

  async sendPasswordReset(email: string): Promise<void> {
    if (isFirebaseConfigured && auth) {
      try {
        await sendPasswordResetEmail(auth, email.trim());
      } catch (err) {
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code: unknown }).code)
            : '';
        // Do not reveal whether an email exists in the system
        if (code === 'auth/user-not-found') return;
        throw new Error(mapAuthError(err));
      }
      return;
    }
    await delay(450);
  },

  async resendVerificationEmail(): Promise<void> {
    if (isFirebaseConfigured && auth?.currentUser) {
      try {
        await sendEmailVerification(auth.currentUser);
      } catch (err) {
        throw new Error(mapAuthError(err));
      }
      return;
    }
    await delay(400);
  },

  async refreshEmailVerification(): Promise<boolean> {
    if (isFirebaseConfigured && auth?.currentUser) {
      await auth.currentUser.reload();
      await getIdToken(auth.currentUser, true);
      return auth.currentUser.emailVerified;
    }
    return false;
  },

  async verifyEmailCode(code: string): Promise<boolean> {
    await delay(400);
    return code.trim().length >= 4;
  },

  // Phase 3 will replace this simulator with real geolocation + server point-in-polygon check
  async simulateLocationCheck(
    outcome: LocationSimOutcome,
    selectedCountry: string
  ): Promise<{
    eligible: boolean;
    detectedLocation: string;
    message: string;
    status: LocationSimOutcome;
  }> {
    await delay(1200);
    if (outcome === 'outside_bd') {
      return {
        eligible: true,
        detectedLocation: selectedCountry
          ? `${selectedCountry} (Simulated)`
          : 'United Kingdom (Simulated)',
        message:
          'Demo preview result: Real GPS eligibility checking will be wired to the Express server in Phase 3.',
        status: outcome,
      };
    }
    if (outcome === 'inside_bd') {
      return {
        eligible: false,
        detectedLocation: 'Dhaka, Bangladesh (Simulated)',
        message:
          'Demo preview result: This simulated check detected a location inside Bangladesh. ProbashiBondhu is designed for expatriates living abroad.',
        status: outcome,
      };
    }
    return {
      eligible: false,
      detectedLocation: 'Location permission denied (Simulated)',
      message:
        'Demo preview result: Location access was declined. In production, manual review will be offered if location access is unavailable.',
      status: outcome,
    };
  },
};
