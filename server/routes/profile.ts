import express, { type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { adminDb, isAdminConfigured } from '../firebaseAdmin.ts';
import {
  requireAuth,
  requireVerifiedEmail,
  type AuthenticatedRequest,
} from '../middleware/auth.ts';

const router = express.Router();

const profileWriteLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many profile updates. Please wait a moment and try again.' },
});

const MAX_AVATAR_BYTES = 30 * 1024; // 30 KB decoded binary limit
const ALLOWED_REGIONS = new Set([
  'Global (All Countries)',
  'Europe',
  'North America',
  'Middle East',
  'Asia-Pacific',
]);

const DEFAULT_SETTINGS = {
  showOnlineStatus: true,
  allowRandomChat: true,
  showHomeDistrict: true,
  emailDigest: true,
  chatSoundEnabled: false,
  preferredRegion: 'Global (All Countries)',
};

const DEFAULT_AVATAR_TONE = 'from-[#102A43] to-[#2563EB]';

interface PublicProfileRecord {
  fullName: string;
  country: string;
  countryCode: string;
  city: string;
  homeDistrict?: string;
  aboutMe: string;
  avatarTone: string;
  hasAvatar: boolean;
  joinedAt: number;
  verificationStatus: 'verified' | 'pending' | 'unverified';
  accountStatus: 'active' | 'suspended';
  emailVerified: boolean;
}

interface UserSettingsRecord {
  showOnlineStatus: boolean;
  allowRandomChat: boolean;
  showHomeDistrict: boolean;
  emailDigest: boolean;
  chatSoundEnabled: boolean;
  preferredRegion: string;
}

interface PrivateProfileRecord {
  email: string;
  homeDistrict?: string;
  locationCheckStatus: 'verified_abroad' | 'inside_bangladesh' | 'denied' | 'pending';
  createdAt: number;
  updatedAt: number;
  settings: UserSettingsRecord;
}

function ensureAdminDb(res: Response): boolean {
  if (!isAdminConfigured || !adminDb) {
    res.status(503).json({
      error: 'Firebase Admin SDK is not configured on this server yet.',
    });
    return false;
  }
  return true;
}

function sanitizeKey(raw: string): string {
  return raw.trim().replace(/[.#$[\]/]/g, '_');
}

function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function sanitizeCountryCode(value: unknown): string {
  if (typeof value !== 'string') return '';
  const code = value.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(code) ? code : '';
}

function validateAvatarDataUrl(
  raw: unknown
): { ok: true; dataUrl: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Profile picture must be a valid image data URL.' };
  }
  const trimmed = raw.trim();
  const match = /^data:(image\/(?:jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(trimmed);
  if (!match) {
    return {
      ok: false,
      error: 'Only compressed JPEG or WebP profile pictures are allowed.',
    };
  }
  const base64Payload = match[2];
  let buffer: Buffer;
  try {
    buffer = Buffer.from(base64Payload, 'base64');
  } catch {
    return { ok: false, error: 'Invalid base64 image encoding.' };
  }
  if (buffer.length === 0 || buffer.length > MAX_AVATAR_BYTES) {
    return {
      ok: false,
      error: 'Profile picture exceeds the 30 KB compressed thumbnail limit.',
    };
  }
  return { ok: true, dataUrl: trimmed };
}

function normalizeSettings(input: unknown, fallback: UserSettingsRecord): UserSettingsRecord {
  const obj = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {};
  const preferredRegion =
    typeof obj.preferredRegion === 'string' && ALLOWED_REGIONS.has(obj.preferredRegion)
      ? obj.preferredRegion
      : fallback.preferredRegion;

  return {
    showOnlineStatus:
      typeof obj.showOnlineStatus === 'boolean' ? obj.showOnlineStatus : fallback.showOnlineStatus,
    allowRandomChat:
      typeof obj.allowRandomChat === 'boolean' ? obj.allowRandomChat : fallback.allowRandomChat,
    showHomeDistrict:
      typeof obj.showHomeDistrict === 'boolean' ? obj.showHomeDistrict : fallback.showHomeDistrict,
    emailDigest: typeof obj.emailDigest === 'boolean' ? obj.emailDigest : fallback.emailDigest,
    chatSoundEnabled:
      typeof obj.chatSoundEnabled === 'boolean' ? obj.chatSoundEnabled : fallback.chatSoundEnabled,
    preferredRegion,
  };
}

async function recomputeCountryAndGlobalStats(countryCodes: string[]): Promise<void> {
  if (!adminDb) return;
  const uniqueCodes = Array.from(new Set(countryCodes.filter((c) => /^[A-Z]{2}$/.test(c))));
  for (const code of uniqueCodes) {
    const snap = await adminDb.ref(`indexes/byCountry/${code}`).once('value');
    const val = snap.val() as Record<string, boolean> | null;
    const count = val ? Object.keys(val).length : 0;
    await adminDb.ref(`stats/byCountry/${code}`).set(count > 0 ? count : null);
  }
  const allCountriesSnap = await adminDb.ref('stats/byCountry').once('value');
  const allCountriesVal = (allCountriesSnap.val() as Record<string, number> | null) ?? {};
  let totalMembers = 0;
  let totalCountries = 0;
  for (const count of Object.values(allCountriesVal)) {
    if (typeof count === 'number' && count > 0) {
      totalMembers += count;
      totalCountries += 1;
    }
  }
  await adminDb.ref('stats/global').set({ totalMembers, totalCountries, updatedAt: Date.now() });
}

// GET /api/profile/me — Returns the authenticated user's own public, private, and avatar records
router.get('/me', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!ensureAdminDb(res) || !adminDb) return;
  const uid = req.user!.uid;
  const tokenEmailVerified = Boolean(req.user!.email_verified);
  const tokenEmail = req.user!.email ?? '';

  try {
    const [pubSnap, privSnap, avatarSnap] = await Promise.all([
      adminDb.ref(`publicProfiles/${uid}`).once('value'),
      adminDb.ref(`privateProfiles/${uid}`).once('value'),
      adminDb.ref(`avatars/${uid}/dataUrl`).once('value'),
    ]);

    if (!pubSnap.exists()) {
      if (tokenEmailVerified) {
        const rawDisplay =
          typeof req.user!.name === 'string' && req.user!.name.trim()
            ? req.user!.name.trim()
            : tokenEmail.split('@')[0]?.replace(/[._-]+/g, ' ').trim() || 'Member';
        const fullName = rawDisplay.slice(0, 80);
        const now = Date.now();
        const autoPublic: PublicProfileRecord = {
          fullName,
          country: '',
          countryCode: '',
          city: '',
          homeDistrict: '',
          aboutMe: '',
          avatarTone: DEFAULT_AVATAR_TONE,
          hasAvatar: false,
          joinedAt: now,
          verificationStatus: 'pending',
          accountStatus: 'active',
          emailVerified: true,
        };
        const autoPrivate: PrivateProfileRecord = {
          email: tokenEmail,
          homeDistrict: '',
          locationCheckStatus: 'pending',
          createdAt: now,
          updatedAt: now,
          settings: DEFAULT_SETTINGS,
        };
        await adminDb.ref().update({
          [`publicProfiles/${uid}`]: autoPublic,
          [`privateProfiles/${uid}`]: autoPrivate,
        });
        res.json({
          exists: true,
          uid,
          email: tokenEmail,
          emailVerified: true,
          publicProfile: autoPublic,
          privateProfile: autoPrivate,
          avatarDataUrl: null,
        });
        return;
      }

      res.json({
        exists: false,
        email: tokenEmail,
        emailVerified: tokenEmailVerified,
      });
      return;
    }

    const publicProfile = pubSnap.val() as PublicProfileRecord;
    const privateProfile = (privSnap.val() as PrivateProfileRecord | null) ?? {
      email: tokenEmail,
      homeDistrict: publicProfile.homeDistrict ?? '',
      locationCheckStatus: 'pending' as const,
      createdAt: publicProfile.joinedAt,
      updatedAt: Date.now(),
      settings: DEFAULT_SETTINGS,
    };

    // Keep emailVerified and private email in sync with the verified Firebase Auth token
    if (publicProfile.emailVerified !== tokenEmailVerified) {
      publicProfile.emailVerified = tokenEmailVerified;
      await adminDb.ref(`publicProfiles/${uid}/emailVerified`).set(tokenEmailVerified);
    }
    if (tokenEmail && privateProfile.email !== tokenEmail) {
      privateProfile.email = tokenEmail;
      await adminDb.ref(`privateProfiles/${uid}/email`).set(tokenEmail);
    }

    res.json({
      exists: true,
      uid,
      publicProfile,
      privateProfile: {
        ...privateProfile,
        settings: normalizeSettings(privateProfile.settings, DEFAULT_SETTINGS),
      },
      avatarDataUrl: typeof avatarSnap.val() === 'string' ? (avatarSnap.val() as string) : null,
    });
  } catch (err) {
    console.error('Error loading member profile:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'Unable to load your profile right now.' });
  }
});

// POST /api/profile/init — Creates the authenticated user's initial public & private profile records
router.post('/init', profileWriteLimiter, requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!ensureAdminDb(res) || !adminDb) return;
  const uid = req.user!.uid;
  const body = (req.body ?? {}) as Record<string, unknown>;

  try {
    const existingSnap = await adminDb.ref(`publicProfiles/${uid}`).once('value');
    if (existingSnap.exists()) {
      const existingPub = existingSnap.val() as PublicProfileRecord;
      const existingPrivSnap = await adminDb.ref(`privateProfiles/${uid}`).once('value');
      const avatarSnap = await adminDb.ref(`avatars/${uid}/dataUrl`).once('value');
      res.json({
        created: false,
        uid,
        publicProfile: existingPub,
        privateProfile: existingPrivSnap.val() ?? null,
        avatarDataUrl: typeof avatarSnap.val() === 'string' ? (avatarSnap.val() as string) : null,
      });
      return;
    }

    const fullName = sanitizeText(body.fullName, 80);
    const country = sanitizeText(body.country, 60);
    const countryCode = sanitizeCountryCode(body.countryCode);
    const city = sanitizeText(body.city, 60);
    const homeDistrict = sanitizeText(body.homeDistrict, 60);
    const aboutMe = sanitizeText(body.aboutMe, 280);

    if (fullName.length < 2) {
      res.status(400).json({ error: 'Full name must be at least 2 characters.' });
      return;
    }
    if (!country || !countryCode) {
      res.status(400).json({ error: 'Please select a valid current country.' });
      return;
    }
    if (!city) {
      res.status(400).json({ error: 'Please select a valid current city.' });
      return;
    }
    if (!homeDistrict) {
      res.status(400).json({ error: 'Please select your home district in Bangladesh.' });
      return;
    }

    let validAvatarDataUrl: string | null = null;
    if (body.avatarDataUrl !== undefined && body.avatarDataUrl !== null && body.avatarDataUrl !== '') {
      const avatarCheck = validateAvatarDataUrl(body.avatarDataUrl);
      if (!avatarCheck.ok) {
        res.status(400).json({ error: avatarCheck.error });
        return;
      }
      validAvatarDataUrl = avatarCheck.dataUrl;
    }

    const now = Date.now();
    const email = req.user!.email ?? '';
    const emailVerified = Boolean(req.user!.email_verified);

    const publicProfile: PublicProfileRecord = {
      fullName,
      country,
      countryCode,
      city,
      homeDistrict,
      aboutMe,
      avatarTone: DEFAULT_AVATAR_TONE,
      hasAvatar: Boolean(validAvatarDataUrl),
      joinedAt: now,
      verificationStatus: 'pending',
      accountStatus: 'active',
      emailVerified,
    };

    const privateProfile: PrivateProfileRecord = {
      email,
      homeDistrict,
      locationCheckStatus: 'pending',
      createdAt: now,
      updatedAt: now,
      settings: DEFAULT_SETTINGS,
    };

    const updates: Record<string, unknown> = {
      [`publicProfiles/${uid}`]: publicProfile,
      [`privateProfiles/${uid}`]: privateProfile,
      [`indexes/byCountry/${countryCode}/${uid}`]: true,
      [`indexes/byDistrict/${sanitizeKey(homeDistrict)}/${uid}`]: true,
    };

    if (validAvatarDataUrl) {
      updates[`avatars/${uid}`] = {
        dataUrl: validAvatarDataUrl,
        updatedAt: now,
      };
    }

    await adminDb.ref().update(updates);
    await recomputeCountryAndGlobalStats([countryCode]);

    res.status(201).json({
      created: true,
      uid,
      publicProfile,
      privateProfile,
      avatarDataUrl: validAvatarDataUrl,
    });
  } catch (err) {
    console.error('Error initializing member profile:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'Unable to save your profile right now.' });
  }
});

// PUT /api/profile/me — Updates editable fields for the authenticated, active user only
router.put('/me', profileWriteLimiter, requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!ensureAdminDb(res) || !adminDb) return;
  const uid = req.user!.uid;
  const body = (req.body ?? {}) as Record<string, unknown>;

  try {
    const [pubSnap, privSnap] = await Promise.all([
      adminDb.ref(`publicProfiles/${uid}`).once('value'),
      adminDb.ref(`privateProfiles/${uid}`).once('value'),
    ]);

    if (!pubSnap.exists()) {
      res.status(404).json({ error: 'Profile not found. Please initialize your profile first.' });
      return;
    }

    const existingPub = pubSnap.val() as PublicProfileRecord;
    if (existingPub.accountStatus === 'suspended') {
      res.status(403).json({ error: 'Suspended accounts cannot modify profile details.' });
      return;
    }

    const existingPriv = (privSnap.val() as PrivateProfileRecord | null) ?? {
      email: req.user!.email ?? '',
      homeDistrict: existingPub.homeDistrict ?? '',
      locationCheckStatus: 'pending' as const,
      createdAt: existingPub.joinedAt,
      updatedAt: Date.now(),
      settings: DEFAULT_SETTINGS,
    };
    const settings = normalizeSettings(existingPriv.settings, DEFAULT_SETTINGS);

    const fullName =
      body.fullName !== undefined ? sanitizeText(body.fullName, 80) : existingPub.fullName;
    const country =
      body.country !== undefined ? sanitizeText(body.country, 60) : existingPub.country;
    const countryCode =
      body.countryCode !== undefined
        ? sanitizeCountryCode(body.countryCode)
        : existingPub.countryCode;
    const city = body.city !== undefined ? sanitizeText(body.city, 60) : existingPub.city;
    const homeDistrict =
      body.homeDistrict !== undefined
        ? sanitizeText(body.homeDistrict, 60)
        : existingPriv.homeDistrict || existingPub.homeDistrict || '';
    const aboutMe =
      body.aboutMe !== undefined ? sanitizeText(body.aboutMe, 280) : existingPub.aboutMe;

    if (fullName.length < 2) {
      res.status(400).json({ error: 'Full name must be at least 2 characters.' });
      return;
    }
    if (!country || !countryCode || !city || !homeDistrict) {
      res.status(400).json({ error: 'Country, city, and home district are required.' });
      return;
    }

    const now = Date.now();
    const oldCountryCode = existingPub.countryCode;
    const oldPublicDistrict = existingPub.homeDistrict;
    const emailVerified = Boolean(req.user!.email_verified);

    const nextPublic: Record<string, unknown> = {
      ...existingPub,
      fullName,
      country,
      countryCode,
      city,
      homeDistrict,
      aboutMe,
      emailVerified,
    };

    const updates: Record<string, unknown> = {
      [`publicProfiles/${uid}`]: nextPublic,
      [`privateProfiles/${uid}/homeDistrict`]: homeDistrict,
      [`privateProfiles/${uid}/updatedAt`]: now,
      [`privateProfiles/${uid}/email`]: req.user!.email ?? existingPriv.email,
    };

    // Update country index if country changed
    if (oldCountryCode && oldCountryCode !== countryCode) {
      updates[`indexes/byCountry/${oldCountryCode}/${uid}`] = null;
    }
    updates[`indexes/byCountry/${countryCode}/${uid}`] = true;

    // Update district index
    if (oldPublicDistrict && oldPublicDistrict !== homeDistrict) {
      updates[`indexes/byDistrict/${sanitizeKey(oldPublicDistrict)}/${uid}`] = null;
    }
    updates[`indexes/byDistrict/${sanitizeKey(homeDistrict)}/${uid}`] = true;

    await adminDb.ref().update(updates);
    if (oldCountryCode !== countryCode) {
      await recomputeCountryAndGlobalStats([oldCountryCode, countryCode]);
    }

    res.json({
      uid,
      publicProfile: {
        ...existingPub,
        fullName,
        country,
        countryCode,
        city,
        homeDistrict,
        aboutMe,
        emailVerified,
      },
      privateProfile: {
        ...existingPriv,
        homeDistrict,
        email: req.user!.email ?? existingPriv.email,
        updatedAt: now,
        settings,
      },
    });
  } catch (err) {
    console.error('Error updating member profile:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'Unable to update your profile right now.' });
  }
});

// PUT /api/profile/settings — Updates privacy & chat settings and enforces showHomeDistrict in publicProfiles
router.put('/settings', profileWriteLimiter, requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!ensureAdminDb(res) || !adminDb) return;
  const uid = req.user!.uid;

  try {
    const [pubSnap, privSnap] = await Promise.all([
      adminDb.ref(`publicProfiles/${uid}`).once('value'),
      adminDb.ref(`privateProfiles/${uid}`).once('value'),
    ]);

    if (!pubSnap.exists()) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }

    const existingPub = pubSnap.val() as PublicProfileRecord;
    if (existingPub.accountStatus === 'suspended') {
      res.status(403).json({ error: 'Suspended accounts cannot modify settings.' });
      return;
    }

    const existingPriv = (privSnap.val() as PrivateProfileRecord | null) ?? {
      email: req.user!.email ?? '',
      homeDistrict: existingPub.homeDistrict ?? '',
      locationCheckStatus: 'pending' as const,
      createdAt: existingPub.joinedAt,
      updatedAt: Date.now(),
      settings: DEFAULT_SETTINGS,
    };

    const nextSettings = normalizeSettings(
      req.body,
      normalizeSettings(existingPriv.settings, DEFAULT_SETTINGS)
    );
    const savedDistrict = existingPriv.homeDistrict || existingPub.homeDistrict || '';
    const now = Date.now();

    const updates: Record<string, unknown> = {
      [`privateProfiles/${uid}/settings`]: nextSettings,
      [`privateProfiles/${uid}/updatedAt`]: now,
    };

    if (savedDistrict) {
      updates[`privateProfiles/${uid}/homeDistrict`] = savedDistrict;
      if (nextSettings.showHomeDistrict) {
        updates[`publicProfiles/${uid}/homeDistrict`] = savedDistrict;
        updates[`indexes/byDistrict/${sanitizeKey(savedDistrict)}/${uid}`] = true;
      } else {
        updates[`publicProfiles/${uid}/homeDistrict`] = null;
        updates[`indexes/byDistrict/${sanitizeKey(savedDistrict)}/${uid}`] = null;
      }
    }

    await adminDb.ref().update(updates);

    res.json({
      settings: nextSettings,
      homeDistrictVisible: nextSettings.showHomeDistrict,
    });
  } catch (err) {
    console.error('Error saving settings:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'Unable to save settings right now.' });
  }
});

// PUT /api/profile/avatar — Stores a validated compressed thumbnail (<= 30 KB) in avatars/{uid}
router.put('/avatar', profileWriteLimiter, requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!ensureAdminDb(res) || !adminDb) return;
  const uid = req.user!.uid;

  try {
    const pubSnap = await adminDb.ref(`publicProfiles/${uid}`).once('value');
    if (!pubSnap.exists()) {
      res.status(404).json({ error: 'Profile not found. Save your profile first.' });
      return;
    }
    const existingPub = pubSnap.val() as PublicProfileRecord;
    if (existingPub.accountStatus === 'suspended') {
      res.status(403).json({ error: 'Suspended accounts cannot change profile pictures.' });
      return;
    }

    const avatarCheck = validateAvatarDataUrl(req.body?.dataUrl);
    if (!avatarCheck.ok) {
      res.status(400).json({ error: avatarCheck.error });
      return;
    }

    const now = Date.now();
    await adminDb.ref().update({
      [`avatars/${uid}`]: {
        dataUrl: avatarCheck.dataUrl,
        updatedAt: now,
      },
      [`publicProfiles/${uid}/hasAvatar`]: true,
    });

    res.json({ ok: true, hasAvatar: true, updatedAt: now });
  } catch (err) {
    console.error('Error uploading avatar:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'Unable to save profile picture right now.' });
  }
});

// DELETE /api/profile/avatar — Removes the authenticated user's profile picture
router.delete('/avatar', profileWriteLimiter, requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!ensureAdminDb(res) || !adminDb) return;
  const uid = req.user!.uid;

  try {
    const pubSnap = await adminDb.ref(`publicProfiles/${uid}`).once('value');
    if (!pubSnap.exists()) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }
    const existingPub = pubSnap.val() as PublicProfileRecord;
    if (existingPub.accountStatus === 'suspended') {
      res.status(403).json({ error: 'Suspended accounts cannot modify profile pictures.' });
      return;
    }

    await adminDb.ref().update({
      [`avatars/${uid}`]: null,
      [`publicProfiles/${uid}/hasAvatar`]: false,
    });

    res.json({ ok: true, hasAvatar: false });
  } catch (err) {
    console.error('Error removing avatar:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'Unable to remove profile picture right now.' });
  }
});

// POST /api/profile/sync-email-verified — Confirms fresh verified email claim server-side and updates profile
router.post(
  '/sync-email-verified',
  profileWriteLimiter,
  requireAuth,
  requireVerifiedEmail,
  async (req: AuthenticatedRequest, res: Response) => {
    if (!ensureAdminDb(res) || !adminDb) return;
    const uid = req.user!.uid;

    try {
      const pubSnap = await adminDb.ref(`publicProfiles/${uid}`).once('value');
      if (pubSnap.exists()) {
        await adminDb.ref().update({
          [`publicProfiles/${uid}/emailVerified`]: true,
          [`privateProfiles/${uid}/email`]: req.user!.email ?? '',
          [`privateProfiles/${uid}/updatedAt`]: Date.now(),
        });
      }
      res.json({ ok: true, emailVerified: true });
    } catch (err) {
      console.error('Error syncing email verification:', err instanceof Error ? err.message : 'unknown');
      res.status(500).json({ error: 'Unable to update verification status.' });
    }
  }
);

export default router;
