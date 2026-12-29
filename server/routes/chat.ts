import express, { type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { adminDb, isAdminConfigured } from '../firebaseAdmin.ts';
import {
  requireAuth,
  type AuthenticatedRequest,
} from '../middleware/auth.ts';

const router = express.Router();

const QUEUE_TIMEOUT_MS = 3 * 60 * 1000; // 3 minutes max queue wait
const QUEUE_STALE_MS = 45 * 1000; // Remove searching user if no heartbeat for 45s
const ACTIVE_STALE_MS = 55 * 1000; // End room if partner has no heartbeat for 55s
const LOCK_STALE_MS = 5 * 1000; // Recover lock automatically if a worker crashes

const chatLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 90,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many chat requests. Please wait a moment.' },
});

interface StoredPublicProfile {
  fullName?: string;
  country?: string;
  countryCode?: string;
  city?: string;
  homeDistrict?: string;
  avatarTone?: string;
  hasAvatar?: boolean;
  verificationStatus?: 'verified' | 'pending' | 'unverified';
  accountStatus?: 'active' | 'suspended';
  emailVerified?: boolean;
}

interface QueueEntry {
  uid: string;
  joinedAt: number;
  lastHeartbeatAt: number;
  expiresAt: number;
  excludeId?: string;
}

interface ActiveEntry {
  roomId: string;
  partnerId: string;
  joinedAt: number;
  lastHeartbeatAt: number;
}

interface SanitizedPartner {
  id: string;
  fullName: string;
  country: string;
  countryCode: string;
  city: string;
  homeDistrict: string;
  avatarTone: string;
  hasAvatar: boolean;
  verificationStatus: 'verified' | 'pending' | 'unverified';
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

function sanitizePartner(uid: string, raw: StoredPublicProfile): SanitizedPartner {
  return {
    id: uid,
    fullName:
      typeof raw.fullName === 'string' && raw.fullName.trim() ? raw.fullName.trim() : 'Member',
    country: typeof raw.country === 'string' ? raw.country : '',
    countryCode: typeof raw.countryCode === 'string' ? raw.countryCode : '',
    city: typeof raw.city === 'string' ? raw.city : '',
    homeDistrict: typeof raw.homeDistrict === 'string' ? raw.homeDistrict : '',
    avatarTone:
      typeof raw.avatarTone === 'string' && raw.avatarTone.trim()
        ? raw.avatarTone
        : 'from-[#0B2238] to-[#2F7D95]',
    hasAvatar: Boolean(raw.hasAvatar),
    verificationStatus: raw.verificationStatus ?? 'pending',
  };
}

function isEligibleProfile(profile: StoredPublicProfile | null | undefined): boolean {
  return Boolean(profile && profile.accountStatus === 'active' && profile.emailVerified === true);
}

async function acquireMatchLock(): Promise<number | null> {
  if (!adminDb) return null;
  const lockRef = adminDb.ref('matchState/lock');
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const token = Date.now() + Math.floor(Math.random() * 997);
    const now = Date.now();
    const res = await lockRef.transaction((current: number | null) => {
      if (current && now - current < LOCK_STALE_MS) {
        return; // abort
      }
      return token;
    });
    if (res.committed && res.snapshot.val() === token) {
      return token;
    }
    await new Promise((r) => setTimeout(r, 120 + attempt * 60));
  }
  return null;
}

async function releaseMatchLock(token: number | null): Promise<void> {
  if (!adminDb || token === null) return;
  try {
    await adminDb.ref('matchState/lock').transaction((current: number | null) => {
      if (current === token) return null;
      return;
    });
  } catch {
    // Lock self-heals after LOCK_STALE_MS
  }
}

async function closeActiveRoomForUser(
  uid: string,
  endReason: 'partner_left' | 'partner_disconnected' | 'skipped'
): Promise<string | null> {
  if (!adminDb) return null;
  const activeSnap = await adminDb.ref(`matchState/active/${uid}`).once('value');
  const active = activeSnap.val() as ActiveEntry | null;
  if (!active?.roomId) {
    await adminDb.ref(`userActiveRoom/${uid}`).set(null);
    return null;
  }

  const now = Date.now();
  const { roomId, partnerId } = active;
  const updates: Record<string, unknown> = {
    [`matchState/active/${uid}`]: null,
    [`userActiveRoom/${uid}`]: null,
    [`chatRooms/${roomId}/status`]: 'ended',
    [`chatRooms/${roomId}/endReason`]: endReason,
    [`chatRooms/${roomId}/endedAt`]: now,
    [`chatRooms/${roomId}/endedBy`]: uid,
    [`chatRooms/${roomId}/typing/${uid}`]: false,
  };

  if (partnerId) {
    updates[`matchState/active/${partnerId}`] = null;
    updates[`userActiveRoom/${partnerId}/status`] = 'ended';
    updates[`userActiveRoom/${partnerId}/endReason`] = endReason;
    updates[`userActiveRoom/${partnerId}/updatedAt`] = now;
  }

  await adminDb.ref().update(updates);
  return partnerId || null;
}

async function pruneStaleQueueAndActive(now: number): Promise<Record<string, QueueEntry>> {
  if (!adminDb) return {};
  const [queueSnap, activeSnap] = await Promise.all([
    adminDb.ref('matchState/queue').once('value'),
    adminDb.ref('matchState/active').once('value'),
  ]);

  const queue = (queueSnap.val() as Record<string, QueueEntry> | null) ?? {};
  const active = (activeSnap.val() as Record<string, ActiveEntry> | null) ?? {};
  const updates: Record<string, unknown> = {};
  const liveQueue: Record<string, QueueEntry> = {};

  for (const [entryUid, entry] of Object.entries(queue)) {
    if (
      !entry ||
      typeof entry.lastHeartbeatAt !== 'number' ||
      typeof entry.expiresAt !== 'number' ||
      now - entry.lastHeartbeatAt > QUEUE_STALE_MS ||
      now >= entry.expiresAt
    ) {
      updates[`matchState/queue/${entryUid}`] = null;
    } else {
      liveQueue[entryUid] = entry;
    }
  }

  for (const [activeUid, entry] of Object.entries(active)) {
    if (!entry || typeof entry.lastHeartbeatAt !== 'number') {
      updates[`matchState/active/${activeUid}`] = null;
      continue;
    }
    if (now - entry.lastHeartbeatAt > ACTIVE_STALE_MS) {
      updates[`matchState/active/${activeUid}`] = null;
      updates[`userActiveRoom/${activeUid}`] = null;
      if (entry.roomId) {
        updates[`chatRooms/${entry.roomId}/status`] = 'ended';
        updates[`chatRooms/${entry.roomId}/endReason`] = 'partner_disconnected';
        updates[`chatRooms/${entry.roomId}/endedAt`] = now;
      }
      if (entry.partnerId && active[entry.partnerId]) {
        updates[`matchState/active/${entry.partnerId}`] = null;
        updates[`userActiveRoom/${entry.partnerId}/status`] = 'ended';
        updates[`userActiveRoom/${entry.partnerId}/endReason`] = 'partner_disconnected';
        updates[`userActiveRoom/${entry.partnerId}/updatedAt`] = now;
      }
    }
  }

  if (Object.keys(updates).length > 0) {
    await adminDb.ref().update(updates);
  }

  return liveQueue;
}

async function tryMatchUserWithQueue(
  uid: string,
  myProfile: StoredPublicProfile,
  excludeId?: string,
  forceJoinQueue = true
): Promise<
  | { status: 'connected'; roomId: string; partner: SanitizedPartner; startedAt: number }
  | { status: 'searching'; joinedAt: number; expiresAt: number }
  | { status: 'timeout'; message: string }
> {
  if (!adminDb) throw new Error('Admin DB unavailable');
  const now = Date.now();
  const lockToken = await acquireMatchLock();
  try {
    // Re-check if another concurrent request already matched us!
    const myActiveSnap = await adminDb.ref(`userActiveRoom/${uid}`).once('value');
    const myActive = myActiveSnap.val() as {
      roomId?: string;
      status?: string;
      partner?: SanitizedPartner;
      startedAt?: number;
    } | null;
    if (myActive?.status === 'active' && myActive.roomId && myActive.partner) {
      await adminDb.ref(`matchState/active/${uid}/lastHeartbeatAt`).set(now);
      return {
        status: 'connected',
        roomId: myActive.roomId,
        partner: myActive.partner,
        startedAt: myActive.startedAt ?? now,
      };
    }

    const liveQueue = await pruneStaleQueueAndActive(now);
    const existingMyEntry = liveQueue[uid];

    // Gather eligible candidates excluding self
    const candidateIds = Object.keys(liveQueue)
      .filter((cid) => cid !== uid)
      .sort((a, b) => (liveQueue[a]?.joinedAt ?? 0) - (liveQueue[b]?.joinedAt ?? 0));

    // Prefer someone other than excludeId if more than one person is waiting
    const orderedCandidates = excludeId
      ? [
          ...candidateIds.filter((cid) => cid !== excludeId),
          ...candidateIds.filter((cid) => cid === excludeId),
        ]
      : candidateIds;

    let matchedUid: string | null = null;
    let matchedProfile: StoredPublicProfile | null = null;

    for (const candidateUid of orderedCandidates) {
      // Avoid instantly rematching someone who explicitly excluded us when they are the only pair
      const candEntry = liveQueue[candidateUid];
      if (!candEntry) continue;
      if (excludeId && candidateUid === excludeId && orderedCandidates.length === 1) {
        // Still allow rematch ONLY after 8s so two testing users aren't permanently stuck alone,
        // while instant Next avoids looping within the first few seconds if desired
        if (now - candEntry.joinedAt < 6000) continue;
      }

      const [candPubSnap, candActiveSnap] = await Promise.all([
        adminDb.ref(`publicProfiles/${candidateUid}`).once('value'),
        adminDb.ref(`matchState/active/${candidateUid}`).once('value'),
      ]);
      const candProfile = candPubSnap.val() as StoredPublicProfile | null;
      if (!isEligibleProfile(candProfile) || candActiveSnap.exists()) {
        await adminDb.ref(`matchState/queue/${candidateUid}`).set(null);
        continue;
      }

      matchedUid = candidateUid;
      matchedProfile = candProfile;
      break;
    }

    if (matchedUid && matchedProfile) {
      const roomRef = adminDb.ref('chatRooms').push();
      const roomId = roomRef.key!;
      const partnerForMe = sanitizePartner(matchedUid, matchedProfile);
      const partnerForThem = sanitizePartner(uid, myProfile);

      const updates: Record<string, unknown> = {
        [`matchState/queue/${uid}`]: null,
        [`matchState/queue/${matchedUid}`]: null,
        [`matchState/active/${uid}`]: {
          roomId,
          partnerId: matchedUid,
          joinedAt: now,
          lastHeartbeatAt: now,
        },
        [`matchState/active/${matchedUid}`]: {
          roomId,
          partnerId: uid,
          joinedAt: now,
          lastHeartbeatAt: now,
        },
        [`chatRooms/${roomId}`]: {
          roomId,
          participants: {
            [uid]: true,
            [matchedUid]: true,
          },
          status: 'active',
          createdAt: now,
        },
        [`userActiveRoom/${uid}`]: {
          roomId,
          partnerId: matchedUid,
          status: 'active',
          partner: partnerForMe,
          startedAt: now,
          updatedAt: now,
        },
        [`userActiveRoom/${matchedUid}`]: {
          roomId,
          partnerId: uid,
          status: 'active',
          partner: partnerForThem,
          startedAt: now,
          updatedAt: now,
        },
      };

      await adminDb.ref().update(updates);
      return {
        status: 'connected',
        roomId,
        partner: partnerForMe,
        startedAt: now,
      };
    }

    // Nobody available right now
    if (!forceJoinQueue) {
      if (!existingMyEntry) {
        return {
          status: 'timeout',
          message: 'No members are available right now. Please try again later.',
        };
      }
      await adminDb.ref(`matchState/queue/${uid}/lastHeartbeatAt`).set(now);
      return {
        status: 'searching',
        joinedAt: existingMyEntry.joinedAt,
        expiresAt: existingMyEntry.expiresAt,
      };
    }

    const joinedAt = now;
    const expiresAt = now + QUEUE_TIMEOUT_MS;
    const nextEntry: QueueEntry = {
      uid,
      joinedAt,
      lastHeartbeatAt: now,
      expiresAt,
      ...(excludeId ? { excludeId } : {}),
    };

    await adminDb.ref().update({
      [`matchState/queue/${uid}`]: nextEntry,
      [`userActiveRoom/${uid}`]: null,
    });

    return { status: 'searching', joinedAt, expiresAt };
  } finally {
    await releaseMatchLock(lockToken);
  }
}

// GET /api/chat/status — Public live count of real online/searching & chatting verified members
router.get('/status', async (_req, res: Response) => {
  if (!ensureAdminDb(res) || !adminDb) return;
  try {
    const now = Date.now();
    const [queueSnap, activeSnap] = await Promise.all([
      adminDb.ref('matchState/queue').once('value'),
      adminDb.ref('matchState/active').once('value'),
    ]);
    const queue = (queueSnap.val() as Record<string, QueueEntry> | null) ?? {};
    const active = (activeSnap.val() as Record<string, ActiveEntry> | null) ?? {};

    const uniqueOnline = new Set<string>();
    let searchingCount = 0;

    for (const [uid, entry] of Object.entries(queue)) {
      if (
        entry &&
        typeof entry.lastHeartbeatAt === 'number' &&
        typeof entry.expiresAt === 'number' &&
        now - entry.lastHeartbeatAt <= QUEUE_STALE_MS &&
        now < entry.expiresAt
      ) {
        uniqueOnline.add(uid);
        searchingCount += 1;
      }
    }
    for (const [uid, entry] of Object.entries(active)) {
      if (entry && typeof entry.lastHeartbeatAt === 'number' && now - entry.lastHeartbeatAt <= ACTIVE_STALE_MS) {
        uniqueOnline.add(uid);
      }
    }

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      onlineCount: uniqueOnline.size,
      searchingCount,
    });
  } catch (err) {
    console.error('Error reading chat status:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'Unable to read chat status.' });
  }
});

// POST /api/chat/start — Mark member online/searching and immediately auto-match if possible
router.post('/start', chatLimiter, requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!ensureAdminDb(res) || !adminDb) return;
  const uid = req.user!.uid;

  if (!req.user!.email_verified) {
    res.status(403).json({ error: 'Please verify your email address to use Random Chat.' });
    return;
  }

  try {
    const pubSnap = await adminDb.ref(`publicProfiles/${uid}`).once('value');
    const profile = pubSnap.val() as StoredPublicProfile | null;
    if (!profile) {
      res.status(403).json({ error: 'Please complete your profile before starting Random Chat.' });
      return;
    }
    if (profile.accountStatus !== 'active') {
      res.status(403).json({ error: 'Suspended accounts cannot use Random Chat.' });
      return;
    }
    if (profile.emailVerified !== true) {
      await adminDb.ref(`publicProfiles/${uid}/emailVerified`).set(true);
      profile.emailVerified = true;
    }

    const body = (req.body ?? {}) as { excludeId?: unknown; reason?: unknown };
    const excludeId =
      typeof body.excludeId === 'string' && body.excludeId.trim() ? body.excludeId.trim() : undefined;
    const isNext = body.reason === 'next';

    // Always cleanly close any prior active room when starting fresh or clicking Next
    await closeActiveRoomForUser(uid, isNext ? 'skipped' : 'partner_left');

    const result = await tryMatchUserWithQueue(uid, profile, excludeId, true);
    res.json(result);
  } catch (err) {
    console.error('Error starting random chat:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'Unable to start Random Chat right now.' });
  }
});

// POST /api/chat/heartbeat — Keep searching/active session alive, check 3-min timeout & partner disconnect
router.post('/heartbeat', chatLimiter, requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!ensureAdminDb(res) || !adminDb) return;
  const uid = req.user!.uid;
  const now = Date.now();

  try {
    // 1. Check if user is in an active room
    const [activeSnap, roomPointerSnap] = await Promise.all([
      adminDb.ref(`matchState/active/${uid}`).once('value'),
      adminDb.ref(`userActiveRoom/${uid}`).once('value'),
    ]);

    const active = activeSnap.val() as ActiveEntry | null;
    const pointer = roomPointerSnap.val() as {
      roomId?: string;
      status?: string;
      endReason?: string;
      partner?: SanitizedPartner;
      startedAt?: number;
    } | null;

    if (pointer?.status === 'ended') {
      await adminDb.ref(`matchState/active/${uid}`).set(null);
      res.json({ status: 'ended', endReason: pointer.endReason ?? 'partner_left' });
      return;
    }

    if (active?.roomId) {
      const [roomSnap, partnerActiveSnap] = await Promise.all([
        adminDb.ref(`chatRooms/${active.roomId}`).once('value'),
        adminDb.ref(`matchState/active/${active.partnerId}`).once('value'),
      ]);
      const room = roomSnap.val() as { status?: string; endReason?: string } | null;
      const partnerActive = partnerActiveSnap.val() as ActiveEntry | null;

      if (!room || room.status !== 'active') {
        await adminDb.ref(`matchState/active/${uid}`).set(null);
        res.json({ status: 'ended', endReason: room?.endReason ?? 'partner_left' });
        return;
      }

      if (
        !partnerActive ||
        typeof partnerActive.lastHeartbeatAt !== 'number' ||
        now - partnerActive.lastHeartbeatAt > ACTIVE_STALE_MS
      ) {
        await closeActiveRoomForUser(uid, 'partner_disconnected');
        res.json({ status: 'ended', endReason: 'partner_disconnected' });
        return;
      }

      await adminDb.ref(`matchState/active/${uid}/lastHeartbeatAt`).set(now);
      res.json({
        status: 'connected',
        roomId: active.roomId,
        partner: pointer?.partner ?? null,
        startedAt: pointer?.startedAt ?? active.joinedAt,
      });
      return;
    }

    // 2. Otherwise check searching queue
    const queueSnap = await adminDb.ref(`matchState/queue/${uid}`).once('value');
    const queueEntry = queueSnap.val() as QueueEntry | null;

    if (!queueEntry) {
      if (pointer?.status === 'active' && pointer.roomId && pointer.partner) {
        res.json({
          status: 'connected',
          roomId: pointer.roomId,
          partner: pointer.partner,
          startedAt: pointer.startedAt ?? now,
        });
        return;
      }
      res.json({ status: 'idle' });
      return;
    }

    if (now >= queueEntry.expiresAt) {
      await adminDb.ref(`matchState/queue/${uid}`).set(null);
      res.json({
        status: 'timeout',
        message: 'No members are available right now. Please try again later.',
      });
      return;
    }

    const pubSnap = await adminDb.ref(`publicProfiles/${uid}`).once('value');
    const profile = pubSnap.val() as StoredPublicProfile | null;
    if (!isEligibleProfile(profile)) {
      await adminDb.ref(`matchState/queue/${uid}`).set(null);
      res.status(403).json({ error: 'Account is not eligible for Random Chat.' });
      return;
    }

    const result = await tryMatchUserWithQueue(uid, profile!, queueEntry.excludeId, false);
    res.json(result);
  } catch (err) {
    console.error('Error handling chat heartbeat:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'Unable to sync chat session.' });
  }
});

// POST /api/chat/leave — Remove user from queue and end active room immediately
router.post('/leave', chatLimiter, requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!ensureAdminDb(res) || !adminDb) return;
  const uid = req.user!.uid;
  const body = (req.body ?? {}) as { reason?: unknown };
  const endReason =
    body.reason === 'disconnect'
      ? 'partner_disconnected'
      : body.reason === 'next'
        ? 'skipped'
        : 'partner_left';

  try {
    await adminDb.ref(`matchState/queue/${uid}`).set(null);
    await closeActiveRoomForUser(uid, endReason);
    res.json({ ok: true, status: 'idle' });
  } catch (err) {
    console.error('Error leaving chat:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'Unable to leave chat session cleanly.' });
  }
});

export default router;
