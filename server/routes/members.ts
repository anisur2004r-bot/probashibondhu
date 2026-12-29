import express, { type Request, type Response } from 'express';
import { adminDb, isAdminConfigured } from '../firebaseAdmin.ts';

const router = express.Router();

interface StoredPublicProfile {
  fullName?: string;
  country?: string;
  countryCode?: string;
  city?: string;
  homeDistrict?: string;
  aboutMe?: string;
  avatarTone?: string;
  hasAvatar?: boolean;
  joinedAt?: number;
  verificationStatus?: 'verified' | 'pending' | 'unverified';
  accountStatus?: 'active' | 'suspended';
  emailVerified?: boolean;
}

function sanitizePublicMember(uid: string, raw: StoredPublicProfile) {
  return {
    id: uid,
    fullName: typeof raw.fullName === 'string' && raw.fullName.trim() ? raw.fullName.trim() : 'Member',
    country: typeof raw.country === 'string' ? raw.country : '',
    countryCode: typeof raw.countryCode === 'string' ? raw.countryCode : '',
    city: typeof raw.city === 'string' ? raw.city : '',
    homeDistrict: typeof raw.homeDistrict === 'string' ? raw.homeDistrict : '',
    aboutMe: typeof raw.aboutMe === 'string' ? raw.aboutMe : '',
    avatarTone:
      typeof raw.avatarTone === 'string' && raw.avatarTone.trim()
        ? raw.avatarTone
        : 'from-[#0B2238] to-[#2F7D95]',
    hasAvatar: Boolean(raw.hasAvatar),
    joinedAt: typeof raw.joinedAt === 'number' ? raw.joinedAt : Date.now(),
    verificationStatus: raw.verificationStatus ?? 'pending',
    accountStatus: 'active' as const,
    emailVerified: true,
  };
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

// GET /api/members — Public sanitized directory of active, email-verified members (never exposes emails/private data)
router.get('/', async (_req: Request, res: Response) => {
  if (!ensureAdminDb(res) || !adminDb) return;
  try {
    const snap = await adminDb.ref('publicProfiles').once('value');
    if (!snap.exists()) {
      res.json({ members: [] });
      return;
    }
    const records = snap.val() as Record<string, StoredPublicProfile>;
    const members = Object.entries(records)
      .filter(
        ([, profile]) =>
          profile && profile.accountStatus === 'active' && profile.emailVerified === true
      )
      .map(([uid, profile]) => sanitizePublicMember(uid, profile))
      .sort((a, b) => b.joinedAt - a.joinedAt);

    res.setHeader('Cache-Control', 'public, max-age=15');
    res.json({ members });
  } catch (err) {
    console.error('Error listing public members:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'Unable to load the member directory right now.' });
  }
});

// GET /api/members/:uid — Single public member profile (never exposes emails/private data)
router.get('/:uid', async (req: Request, res: Response) => {
  if (!ensureAdminDb(res) || !adminDb) return;
  const uid = String(req.params.uid ?? '').trim();
  if (!uid || /[.#$[\]/]/.test(uid)) {
    res.status(400).json({ error: 'Invalid member ID.' });
    return;
  }
  try {
    const snap = await adminDb.ref(`publicProfiles/${uid}`).once('value');
    if (!snap.exists()) {
      res.status(404).json({ error: 'Member not found.' });
      return;
    }
    const profile = snap.val() as StoredPublicProfile;
    if (profile.accountStatus !== 'active' || profile.emailVerified !== true) {
      res.status(404).json({ error: 'Member not found.' });
      return;
    }
    res.setHeader('Cache-Control', 'public, max-age=30');
    res.json({ member: sanitizePublicMember(uid, profile) });
  } catch (err) {
    console.error('Error fetching public member:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'Unable to load this profile right now.' });
  }
});

// GET /api/members/:uid/avatar — Compressed avatar thumbnail for active, verified members only
router.get('/:uid/avatar', async (req: Request, res: Response) => {
  if (!ensureAdminDb(res) || !adminDb) return;
  const uid = String(req.params.uid ?? '').trim();
  if (!uid || /[.#$[\]/]/.test(uid)) {
    res.status(400).json({ error: 'Invalid member ID.' });
    return;
  }
  try {
    const pubSnap = await adminDb.ref(`publicProfiles/${uid}`).once('value');
    if (!pubSnap.exists()) {
      res.status(404).json({ error: 'Avatar not found.' });
      return;
    }
    const profile = pubSnap.val() as StoredPublicProfile;
    if (profile.accountStatus !== 'active' || profile.emailVerified !== true || !profile.hasAvatar) {
      res.json({ dataUrl: null });
      return;
    }
    const avatarSnap = await adminDb.ref(`avatars/${uid}/dataUrl`).once('value');
    const dataUrl = typeof avatarSnap.val() === 'string' ? (avatarSnap.val() as string) : null;
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json({ dataUrl });
  } catch (err) {
    console.error('Error fetching public avatar:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'Unable to load avatar right now.' });
  }
});

export default router;
