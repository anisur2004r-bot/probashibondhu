import { randomUUID } from 'node:crypto';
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
const LOCK_MAX_ATTEMPTS = 8;

const chatLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 90,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many chat requests. Please wait a moment.', code: 'RATE_LIMIT' },
});

class ChatQueueBusyError extends Error {
  readonly code = 'QUEUE_BUSY';
  constructor(message = 'Matching queue is briefly busy. Please try again in a moment.') {
    super(message);
    this.name = 'ChatQueueBusyError';
  }
}

function respondChatError(res: Response, routeLabel: string, err: unknown, fallback: string): void {
  if (err instanceof ChatQueueBusyError) {
    console.warn(`[chat ${routeLabel}] QUEUE_BUSY`);
    res.status(503).json({ error: err.message, code: 'QUEUE_BUSY', retryable: true });
    return;
  }
  const msg = err instanceof Error ? err.message : 'unknown';
  const lower = msg.toLowerCase();
  if (
    lower.includes('maxretry') ||
    lower.includes('timeout') ||
    lower.includes('unavailable') ||
    lower.includes('disconnected') ||
    lower.includes('econnreset')
  ) {
    console.warn(`[chat ${routeLabel}] DB_BUSY: ${msg}`);
    res.status(503).json({
      error: 'Random Chat is temporarily busy. Please try again in a moment.',
      code: 'DB_BUSY',
      retryable: true,
    });
    return;
  }
  console.error(`[chat ${routeLabel}] CHAT_ERROR: ${msg}`);
  res.status(500).json({ error: fallback, code: 'CHAT_ERROR', retryable: true });
}

interface LockRecord {
  token: string;
  acquiredAt: number;
}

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
      code: 'ADMIN_NOT_CONFIGURED',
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

async function acquireMatchLock(): Promise<string | null> {
  if (!adminDb) return null;
  const lockRef = adminDb.ref('matchState/lock');
  for (let attempt = 0; attempt < LOCK_MAX_ATTEMPTS; attempt += 1) {
    const token = randomUUID();
    const res = await lockRef.transaction((current: LockRecord | number | null) => {
      const attemptNow = Date.now();
      const lockedAt =
        typeof current === 'number'
          ? current
          : current && typeof current.acquiredAt === 'number'
            ? current.acquiredAt
            : 0;
      if (lockedAt > 0 && attemptNow - lockedAt < LOCK_STALE_MS) {
        return; // abort
      }
      return { token, acquiredAt: attemptNow };
    });
    const val = res.snapshot.val() as LockRecord | null;
    if (res.committed && val && val.token === token) {
      return token;
    }
    const jitter = Math.floor(Math.random() * 40);
    await new Promise((r) => setTimeout(r, 60 + attempt * 45 + jitter));
  }
  return null;
}

async function releaseMatchLock(token: string | null): Promise<void> {
  if (!adminDb || !token) return;
  try {
    await adminDb.ref('matchState/lock').transaction((current: LockRecord | number | null) => {
      if (current && typeof current === 'object' && current.token === token) return null;
      return;
    });
  } catch {
    // Lock self-heals after LOCK_STALE_MS
  }
}

async function closeActiveRoomForUser(
  uid: string,
  endReason: 'partner_left' | 'partner_disconnected' | 'skipped',
  knownActive?: ActiveEntry | null
): Promise<string | null> {
  if (!adminDb) return null;
  const active =
    knownActive !== undefined
      ? knownActive
      : ((await adminDb.ref(`matchState/active/${uid}`).once('value')).val() as ActiveEntry | null);
  if (!active?.roomId) {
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

async function pruneStaleQueueAndActive(
  now: number
): Promise<{ liveQueue: Record<string, QueueEntry>; liveActive: Record<string, ActiveEntry> }> {
  if (!adminDb) return { liveQueue: {}, liveActive: {} };
  const [queueSnap, activeSnap] = await Promise.all([
    adminDb.ref('matchState/queue').once('value'),
    adminDb.ref('matchState/active').once('value'),
  ]);

  const queue = (queueSnap.val() as Record<string, QueueEntry> | null) ?? {};
  const active = (activeSnap.val() as Record<string, ActiveEntry> | null) ?? {};
  const updates: Record<string, unknown> = {};
  const liveQueue: Record<string, QueueEntry> = {};
  const liveActive: Record<string, ActiveEntry> = {};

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
    } else {
      liveActive[activeUid] = entry;
    }
  }

  if (Object.keys(updates).length > 0) {
    await adminDb.ref().update(updates);
  }

  return { liveQueue, liveActive };
}

async function tryMatchUserWithQueue(
  uid: string,
  myProfile: StoredPublicProfile,
  excludeId?: string,
  forceJoinQueue = true,
  closeExistingReason?: 'partner_left' | 'skipped'
): Promise<
  | { status: 'connected'; roomId: string; partner: SanitizedPartner; startedAt: number }
  | { status: 'searching'; joinedAt: number; expiresAt: number }
  | { status: 'timeout'; message: string }
> {
  if (!adminDb) throw new Error('Admin DB unavailable');
  const lockToken = await acquireMatchLock();
  if (!lockToken) {
    throw new ChatQueueBusyError();
  }
  try {
    const now = Date.now();
    let effectiveExcludeId = excludeId;

    const [myActiveEntrySnap, myPointerSnap] = await Promise.all([
      adminDb.ref(`matchState/active/${uid}`).once('value'),
      adminDb.ref(`userActiveRoom/${uid}`).once('value'),
    ]);
    const myActiveEntry = myActiveEntrySnap.val() as ActiveEntry | null;
    const myPointer = myPointerSnap.val() as {
      roomId?: string;
      status?: string;
      partner?: SanitizedPartner;
      startedAt?: number;
    } | null;

    if (closeExistingReason) {
      if (myActiveEntry?.roomId) {
        const prevPartnerId = await closeActiveRoomForUser(uid, closeExistingReason, myActiveEntry);
        if (closeExistingReason === 'skipped' && prevPartnerId && !effectiveExcludeId) {
          effectiveExcludeId = prevPartnerId;
        }
      }
    } else if (myActiveEntry?.roomId && myPointer?.status === 'active' && myPointer.partner) {
      const roomStatusSnap = await adminDb
        .ref(`chatRooms/${myActiveEntry.roomId}/status`)
        .once('value');
      if (roomStatusSnap.val() === 'active') {
        await adminDb.ref(`matchState/active/${uid}/lastHeartbeatAt`).set(now);
        return {
          status: 'connected',
          roomId: myActiveEntry.roomId,
          partner: myPointer.partner,
          startedAt: myPointer.startedAt ?? myActiveEntry.joinedAt ?? now,
        };
      }
      await adminDb.ref().update({
        [`matchState/active/${uid}`]: null,
        [`userActiveRoom/${uid}`]: null,
      });
    }

    const { liveQueue, liveActive } = await pruneStaleQueueAndActive(now);
    const existingMyEntry = liveQueue[uid];

    // Gather eligible candidates excluding self
    const candidateIds = Object.keys(liveQueue)
      .filter((cid) => cid !== uid)
      .sort((a, b) => (liveQueue[a]?.joinedAt ?? 0) - (liveQueue[b]?.joinedAt ?? 0));

    // Prefer someone other than excludeId if more than one person is waiting
    const orderedCandidates = effectiveExcludeId
      ? [
          ...candidateIds.filter((cid) => cid !== effectiveExcludeId),
          ...candidateIds.filter((cid) => cid === effectiveExcludeId),
        ]
      : candidateIds;

    const staleQueuedIds: Record<string, null> = {};
    const eligibleToFetch: string[] = [];

    for (const candidateUid of orderedCandidates) {
      const candEntry = liveQueue[candidateUid];
      if (!candEntry) continue;
      if (effectiveExcludeId && candidateUid === effectiveExcludeId && orderedCandidates.length === 1) {
        if (now - candEntry.joinedAt < 6000) continue;
      }
      // Reuse the liveActive snapshot already read inside the lock
      if (liveActive[candidateUid]) {
        staleQueuedIds[`matchState/queue/${candidateUid}`] = null;
        continue;
      }
      eligibleToFetch.push(candidateUid);
    }

    let matchedUid: string | null = null;
    let matchedProfile: StoredPublicProfile | null = null;

    // Batch-fetch candidate publicProfiles in small parallel waves (up to 5 at a time)
    for (let i = 0; i < eligibleToFetch.length && !matchedUid; i += 5) {
      const batch = eligibleToFetch.slice(i, i + 5);
      const snaps = await Promise.all(
        batch.map((cid) => adminDb!.ref(`publicProfiles/${cid}`).once('value'))
      );
      for (let j = 0; j < batch.length; j += 1) {
        const candidateUid = batch[j];
        const candProfile = snaps[j].val() as StoredPublicProfile | null;
        if (!isEligibleProfile(candProfile)) {
          staleQueuedIds[`matchState/queue/${candidateUid}`] = null;
          continue;
        }
        matchedUid = candidateUid;
        matchedProfile = candProfile;
        break;
      }
    }

    if (matchedUid && matchedProfile) {
      const roomRef = adminDb.ref('chatRooms').push();
      const roomId = roomRef.key!;
      const partnerForMe = sanitizePartner(matchedUid, matchedProfile);
      const partnerForThem = sanitizePartner(uid, myProfile);

      const updates: Record<string, unknown> = {
        ...staleQueuedIds,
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
        if (Object.keys(staleQueuedIds).length > 0) {
          await adminDb.ref().update(staleQueuedIds);
        }
        return {
          status: 'timeout',
          message: 'No members are available right now. Please try again later.',
        };
      }
      await adminDb.ref().update({
        ...staleQueuedIds,
        [`matchState/queue/${uid}/lastHeartbeatAt`]: now,
      });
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
      ...(effectiveExcludeId ? { excludeId: effectiveExcludeId } : {}),
    };

    const updates: Record<string, unknown> = {
      ...staleQueuedIds,
      [`matchState/queue/${uid}`]: nextEntry,
    };
    if (myPointer) {
      updates[`userActiveRoom/${uid}`] = null;
    }
    await adminDb.ref().update(updates);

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
    respondChatError(res, 'status', err, 'Unable to read chat status.');
  }
});

// POST /api/chat/start — Mark member online/searching and immediately auto-match if possible
router.post('/start', chatLimiter, requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!ensureAdminDb(res) || !adminDb) return;
  const uid = req.user!.uid;

  if (!req.user!.email_verified) {
    res.status(403).json({ error: 'Please verify your email address to use Random Chat.', code: 'EMAIL_UNVERIFIED' });
    return;
  }

  try {
    const pubSnap = await adminDb.ref(`publicProfiles/${uid}`).once('value');
    const profile = pubSnap.val() as StoredPublicProfile | null;
    if (!profile) {
      res.status(403).json({ error: 'Please complete your profile before starting Random Chat.', code: 'PROFILE_INCOMPLETE' });
      return;
    }
    if (profile.accountStatus !== 'active') {
      res.status(403).json({ error: 'Suspended accounts cannot use Random Chat.', code: 'ACCOUNT_SUSPENDED' });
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

    const result = await tryMatchUserWithQueue(
      uid,
      profile,
      excludeId,
      true,
      isNext ? 'skipped' : 'partner_left'
    );
    res.json(result);
  } catch (err) {
    respondChatError(res, 'start', err, 'Unable to start Random Chat right now.');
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
      await adminDb.ref().update({
        [`matchState/active/${uid}`]: null,
        [`userActiveRoom/${uid}`]: null,
      });
      res.json({ status: 'ended', endReason: pointer.endReason ?? 'partner_left' });
      return;
    }

    if (active?.roomId) {
      const [roomStatusSnap, partnerActiveSnap] = await Promise.all([
        adminDb.ref(`chatRooms/${active.roomId}/status`).once('value'),
        adminDb.ref(`matchState/active/${active.partnerId}`).once('value'),
      ]);
      const roomStatus = roomStatusSnap.val() as string | null;
      const partnerActive = partnerActiveSnap.val() as ActiveEntry | null;

      if (roomStatus !== 'active') {
        const endReasonSnap = await adminDb.ref(`chatRooms/${active.roomId}/endReason`).once('value');
        await adminDb.ref().update({
          [`matchState/active/${uid}`]: null,
          [`userActiveRoom/${uid}`]: null,
        });
        res.json({
          status: 'ended',
          endReason: typeof endReasonSnap.val() === 'string' ? (endReasonSnap.val() as string) : 'partner_left',
        });
        return;
      }

      if (
        !partnerActive ||
        typeof partnerActive.lastHeartbeatAt !== 'number' ||
        now - partnerActive.lastHeartbeatAt > ACTIVE_STALE_MS
      ) {
        const lockToken = await acquireMatchLock();
        if (!lockToken) {
          throw new ChatQueueBusyError();
        }
        try {
          await closeActiveRoomForUser(uid, 'partner_disconnected');
        } finally {
          await releaseMatchLock(lockToken);
        }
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
    const queueSnap = await adminDb.ref('matchState/queue').once('value');
    const allQueue = (queueSnap.val() as Record<string, QueueEntry> | null) ?? {};
    const queueEntry = allQueue[uid];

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

    // Lock-free fast-path when no other live member is waiting in the queue
    const hasOtherLiveCandidate = Object.entries(allQueue).some(
      ([cid, entry]) =>
        cid !== uid &&
        entry &&
        typeof entry.lastHeartbeatAt === 'number' &&
        typeof entry.expiresAt === 'number' &&
        now - entry.lastHeartbeatAt <= QUEUE_STALE_MS &&
        now < entry.expiresAt
    );

    if (!hasOtherLiveCandidate) {
      const tx = await adminDb
        .ref(`matchState/queue/${uid}`)
        .transaction((current: QueueEntry | null) => {
          if (!current || typeof current.joinedAt !== 'number') return;
          return { ...current, lastHeartbeatAt: now };
        });

      if (tx.committed) {
        res.json({
          status: 'searching',
          joinedAt: queueEntry.joinedAt,
          expiresAt: queueEntry.expiresAt,
        });
        return;
      }

      const recheckPointerSnap = await adminDb.ref(`userActiveRoom/${uid}`).once('value');
      const recheckPointer = recheckPointerSnap.val() as {
        roomId?: string;
        status?: string;
        partner?: SanitizedPartner;
        startedAt?: number;
      } | null;
      if (recheckPointer?.status === 'active' && recheckPointer.roomId && recheckPointer.partner) {
        res.json({
          status: 'connected',
          roomId: recheckPointer.roomId,
          partner: recheckPointer.partner,
          startedAt: recheckPointer.startedAt ?? now,
        });
        return;
      }
      res.json({ status: 'idle' });
      return;
    }

    const pubSnap = await adminDb.ref(`publicProfiles/${uid}`).once('value');
    const profile = pubSnap.val() as StoredPublicProfile | null;
    if (!isEligibleProfile(profile)) {
      await adminDb.ref(`matchState/queue/${uid}`).set(null);
      res.status(403).json({ error: 'Account is not eligible for Random Chat.', code: 'NOT_ELIGIBLE' });
      return;
    }

    const result = await tryMatchUserWithQueue(uid, profile!, queueEntry.excludeId, false);
    res.json(result);
  } catch (err) {
    respondChatError(res, 'heartbeat', err, 'Unable to sync chat session.');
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
    const lockToken = await acquireMatchLock();
    if (!lockToken) {
      throw new ChatQueueBusyError('Unable to leave chat right now. Please try again.');
    }
    try {
      await adminDb.ref(`matchState/queue/${uid}`).set(null);
      await closeActiveRoomForUser(uid, endReason);
    } finally {
      await releaseMatchLock(lockToken);
    }
    res.json({ ok: true, status: 'idle' });
  } catch (err) {
    respondChatError(res, 'leave', err, 'Unable to leave chat session cleanly.');
  }
});

export default router;
