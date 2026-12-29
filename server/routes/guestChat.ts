import { randomUUID } from 'node:crypto';
import express, { type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { adminDb, isAdminConfigured } from '../firebaseAdmin.ts';
import {
  requireGuestAuth,
  type AuthenticatedRequest,
} from '../middleware/auth.ts';

const router = express.Router();

const GUEST_QUEUE_TIMEOUT_MS = 3 * 60 * 1000; // 3 minutes max search wait
const GUEST_QUEUE_STALE_MS = 30 * 1000; // Remove waiting guest if no heartbeat for 30s
const GUEST_ACTIVE_STALE_MS = 35 * 1000; // End room if stranger has no heartbeat for 35s
const GUEST_LOCK_STALE_MS = 5 * 1000; // Recover lock automatically if a worker crashes
const GUEST_MSG_MAX_LEN = 1000;
const GUEST_MSG_MIN_GAP_MS = 300;
const GUEST_MSG_WINDOW_MS = 60 * 1000;
const GUEST_MSG_MAX_PER_WINDOW = 25;

// Per-IP limiter for Express runtime; per-UID message rate limiting is DB-backed & atomic below
const guestChatLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 180,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many guest chat requests. Please wait a moment.' },
});

interface GuestLockRecord {
  token: string;
  acquiredAt: number;
}

interface GuestRateLimitRecord {
  windowStart: number;
  count: number;
  lastAt: number;
}

interface GuestQueueEntry {
  uid: string;
  joinedAt: number;
  lastHeartbeatAt: number;
  expiresAt: number;
  excludeId?: string;
}

interface GuestActiveEntry {
  roomId: string;
  partnerId: string;
  joinedAt: number;
  lastHeartbeatAt: number;
  lastMessageAt?: number;
}

interface GuestRoomPointer {
  roomId?: string;
  status?: 'active' | 'ended';
  endReason?: string;
  startedAt?: number;
  updatedAt?: number;
}

interface RawGuestMessage {
  senderId?: string;
  text?: string;
  createdAt?: number;
}

export interface SanitizedGuestMessage {
  id: string;
  isMe: boolean;
  text: string;
  createdAt: number;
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

async function consumeGuestMessageQuota(
  uid: string,
  now: number
): Promise<'ok' | 'gap' | 'window'> {
  if (!adminDb) return 'window';
  let rejection: 'gap' | 'window' | null = null;
  const res = await adminDb
    .ref(`guestMatchState/rateLimit/${uid}`)
    .transaction((current: GuestRateLimitRecord | null) => {
      rejection = null;
      const lastAt = typeof current?.lastAt === 'number' ? current.lastAt : 0;
      if (lastAt > 0 && now - lastAt < GUEST_MSG_MIN_GAP_MS) {
        rejection = 'gap';
        return; // abort
      }
      const windowStart = typeof current?.windowStart === 'number' ? current.windowStart : 0;
      const count = typeof current?.count === 'number' ? current.count : 0;
      if (now - windowStart >= GUEST_MSG_WINDOW_MS) {
        return { windowStart: now, count: 1, lastAt: now };
      }
      if (count >= GUEST_MSG_MAX_PER_WINDOW) {
        rejection = 'window';
        return; // abort
      }
      return { windowStart, count: count + 1, lastAt: now };
    });

  if (!res.committed) {
    return rejection ?? 'window';
  }
  return 'ok';
}

async function acquireGuestMatchLock(): Promise<string | null> {
  if (!adminDb) return null;
  const lockRef = adminDb.ref('guestMatchState/lock');
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const token = randomUUID();
    const res = await lockRef.transaction((current: GuestLockRecord | number | null) => {
      const attemptNow = Date.now();
      const lockedAt =
        typeof current === 'number'
          ? current
          : current && typeof current.acquiredAt === 'number'
            ? current.acquiredAt
            : 0;
      if (lockedAt > 0 && attemptNow - lockedAt < GUEST_LOCK_STALE_MS) {
        return; // abort
      }
      return { token, acquiredAt: attemptNow };
    });
    const val = res.snapshot.val() as GuestLockRecord | null;
    if (res.committed && val && val.token === token) {
      return token;
    }
    await new Promise((r) => setTimeout(r, 100 + attempt * 50));
  }
  return null;
}

async function releaseGuestMatchLock(token: string | null): Promise<void> {
  if (!adminDb || !token) return;
  try {
    await adminDb
      .ref('guestMatchState/lock')
      .transaction((current: GuestLockRecord | number | null) => {
        if (current && typeof current === 'object' && current.token === token) {
          return null;
        }
        return;
      });
  } catch {
    // Lock self-heals after GUEST_LOCK_STALE_MS
  }
}

async function closeActiveGuestRoom(
  uid: string,
  endReason: 'partner_left' | 'partner_disconnected' | 'skipped'
): Promise<string | null> {
  if (!adminDb) return null;
  const activeSnap = await adminDb.ref(`guestMatchState/active/${uid}`).once('value');
  const active = activeSnap.val() as GuestActiveEntry | null;
  if (!active?.roomId) {
    await adminDb.ref(`guestUserActiveRoom/${uid}`).set(null);
    return null;
  }

  const now = Date.now();
  const { roomId, partnerId } = active;
  const updates: Record<string, unknown> = {
    [`guestMatchState/active/${uid}`]: null,
    [`guestUserActiveRoom/${uid}`]: null,
    [`guestChatRooms/${roomId}/status`]: 'ended',
    [`guestChatRooms/${roomId}/endReason`]: endReason,
    [`guestChatRooms/${roomId}/endedAt`]: now,
    [`guestChatRooms/${roomId}/endedBy`]: uid,
    [`guestChatRooms/${roomId}/typing/${uid}`]: false,
  };

  if (partnerId) {
    updates[`guestMatchState/active/${partnerId}`] = null;
    updates[`guestUserActiveRoom/${partnerId}/status`] = 'ended';
    updates[`guestUserActiveRoom/${partnerId}/endReason`] = endReason;
    updates[`guestUserActiveRoom/${partnerId}/updatedAt`] = now;
  }

  await adminDb.ref().update(updates);
  return partnerId || null;
}

async function pruneStaleGuestState(now: number): Promise<Record<string, GuestQueueEntry>> {
  if (!adminDb) return {};
  const [queueSnap, activeSnap, rateSnap] = await Promise.all([
    adminDb.ref('guestMatchState/queue').once('value'),
    adminDb.ref('guestMatchState/active').once('value'),
    adminDb.ref('guestMatchState/rateLimit').once('value'),
  ]);

  const queue = (queueSnap.val() as Record<string, GuestQueueEntry> | null) ?? {};
  const active = (activeSnap.val() as Record<string, GuestActiveEntry> | null) ?? {};
  const rateLimits = (rateSnap.val() as Record<string, GuestRateLimitRecord> | null) ?? {};
  const updates: Record<string, unknown> = {};
  const liveQueue: Record<string, GuestQueueEntry> = {};

  for (const [entryUid, entry] of Object.entries(queue)) {
    if (
      !entry ||
      typeof entry.lastHeartbeatAt !== 'number' ||
      typeof entry.expiresAt !== 'number' ||
      now - entry.lastHeartbeatAt > GUEST_QUEUE_STALE_MS ||
      now >= entry.expiresAt
    ) {
      updates[`guestMatchState/queue/${entryUid}`] = null;
    } else {
      liveQueue[entryUid] = entry;
    }
  }

  for (const [activeUid, entry] of Object.entries(active)) {
    if (!entry || typeof entry.lastHeartbeatAt !== 'number') {
      updates[`guestMatchState/active/${activeUid}`] = null;
      continue;
    }
    if (now - entry.lastHeartbeatAt > GUEST_ACTIVE_STALE_MS) {
      updates[`guestMatchState/active/${activeUid}`] = null;
      updates[`guestUserActiveRoom/${activeUid}`] = null;
      if (entry.roomId) {
        updates[`guestChatRooms/${entry.roomId}/status`] = 'ended';
        updates[`guestChatRooms/${entry.roomId}/endReason`] = 'partner_disconnected';
        updates[`guestChatRooms/${entry.roomId}/endedAt`] = now;
      }
      if (entry.partnerId && active[entry.partnerId]) {
        updates[`guestMatchState/active/${entry.partnerId}`] = null;
        updates[`guestUserActiveRoom/${entry.partnerId}/status`] = 'ended';
        updates[`guestUserActiveRoom/${entry.partnerId}/endReason`] = 'partner_disconnected';
        updates[`guestUserActiveRoom/${entry.partnerId}/updatedAt`] = now;
      }
    }
  }

  for (const [rlUid, rl] of Object.entries(rateLimits)) {
    if (!rl || typeof rl.lastAt !== 'number' || now - rl.lastAt > GUEST_MSG_WINDOW_MS * 2) {
      updates[`guestMatchState/rateLimit/${rlUid}`] = null;
    }
  }

  if (Object.keys(updates).length > 0) {
    await adminDb.ref().update(updates);
  }

  return liveQueue;
}

async function readGuestRoomSnapshot(
  roomId: string,
  uid: string,
  partnerId: string
): Promise<{ messages: SanitizedGuestMessage[]; partnerTyping: boolean }> {
  if (!adminDb) return { messages: [], partnerTyping: false };
  const [messagesSnap, typingSnap] = await Promise.all([
    adminDb.ref(`guestChatRooms/${roomId}/messages`).limitToLast(100).once('value'),
    partnerId
      ? adminDb.ref(`guestChatRooms/${roomId}/typing/${partnerId}`).once('value')
      : Promise.resolve(null),
  ]);

  const raw = (messagesSnap.val() as Record<string, RawGuestMessage> | null) ?? {};
  const messages: SanitizedGuestMessage[] = Object.entries(raw)
    .filter(([, m]) => m && typeof m.text === 'string' && typeof m.senderId === 'string')
    .map(([id, m]) => ({
      id,
      isMe: m.senderId === uid,
      text: m.text!,
      createdAt: typeof m.createdAt === 'number' ? m.createdAt : Date.now(),
    }))
    .sort((a, b) => a.createdAt - b.createdAt);

  return {
    messages,
    partnerTyping: typingSnap ? typingSnap.val() === true : false,
  };
}

async function tryMatchGuest(
  uid: string,
  excludeId?: string,
  forceJoinQueue = true,
  closeExistingReason?: 'partner_left' | 'skipped'
): Promise<
  | {
      status: 'connected';
      roomId: string;
      partnerLabel: 'Stranger';
      startedAt: number;
      messages: SanitizedGuestMessage[];
      partnerTyping: boolean;
    }
  | { status: 'searching'; joinedAt: number; expiresAt: number }
  | { status: 'timeout'; message: string }
> {
  if (!adminDb) throw new Error('Admin DB unavailable');
  const lockToken = await acquireGuestMatchLock();
  if (!lockToken) {
    throw new Error('Matching queue is busy. Please try again.');
  }
  try {
    // Capture timestamp strictly AFTER acquiring DB lock
    const now = Date.now();
    let effectiveExcludeId = excludeId;

    if (closeExistingReason) {
      const prevPartnerId = await closeActiveGuestRoom(uid, closeExistingReason);
      if (closeExistingReason === 'skipped' && prevPartnerId) {
        effectiveExcludeId = prevPartnerId;
      }
    }

    // Prevent duplicate simultaneous matches if another request paired us while waiting for lock
    const [myActiveEntrySnap, myPointerSnap] = await Promise.all([
      adminDb.ref(`guestMatchState/active/${uid}`).once('value'),
      adminDb.ref(`guestUserActiveRoom/${uid}`).once('value'),
    ]);
    const myActiveEntry = myActiveEntrySnap.val() as GuestActiveEntry | null;
    const myPointer = myPointerSnap.val() as GuestRoomPointer | null;

    if (myActiveEntry?.roomId && myPointer?.status === 'active') {
      const roomStatusSnap = await adminDb
        .ref(`guestChatRooms/${myActiveEntry.roomId}/status`)
        .once('value');
      if (roomStatusSnap.val() === 'active') {
        await adminDb.ref(`guestMatchState/active/${uid}/lastHeartbeatAt`).set(now);
        const { messages, partnerTyping } = await readGuestRoomSnapshot(
          myActiveEntry.roomId,
          uid,
          myActiveEntry.partnerId
        );
        return {
          status: 'connected',
          roomId: myActiveEntry.roomId,
          partnerLabel: 'Stranger',
          startedAt: myPointer.startedAt ?? myActiveEntry.joinedAt ?? now,
          messages,
          partnerTyping,
        };
      }
      await adminDb.ref().update({
        [`guestMatchState/active/${uid}`]: null,
        [`guestUserActiveRoom/${uid}`]: null,
      });
    }

    const liveQueue = await pruneStaleGuestState(now);
    const existingMyEntry = liveQueue[uid];
    const matchExclude = effectiveExcludeId;

    const candidateIds = Object.keys(liveQueue)
      .filter((cid) => cid !== uid)
      .sort((a, b) => (liveQueue[a]?.joinedAt ?? 0) - (liveQueue[b]?.joinedAt ?? 0));

    const orderedCandidates = matchExclude
      ? [
          ...candidateIds.filter((cid) => cid !== matchExclude),
          ...candidateIds.filter((cid) => cid === matchExclude),
        ]
      : candidateIds;

    let matchedUid: string | null = null;
    for (const candidateUid of orderedCandidates) {
      const candEntry = liveQueue[candidateUid];
      if (!candEntry) continue;
      // On immediate Skip/Next, briefly avoid re-pairing with the same stranger when alone
      if (matchExclude && candidateUid === matchExclude && orderedCandidates.length === 1) {
        if (now - candEntry.joinedAt < 6000) continue;
      }
      const candActiveSnap = await adminDb.ref(`guestMatchState/active/${candidateUid}`).once('value');
      if (candActiveSnap.exists()) {
        await adminDb.ref(`guestMatchState/queue/${candidateUid}`).set(null);
        continue;
      }
      matchedUid = candidateUid;
      break;
    }

    if (matchedUid) {
      const roomId = adminDb.ref('guestChatRooms').push().key!;
      await adminDb.ref().update({
        [`guestMatchState/queue/${uid}`]: null,
        [`guestMatchState/queue/${matchedUid}`]: null,
        [`guestMatchState/active/${uid}`]: {
          roomId,
          partnerId: matchedUid,
          joinedAt: now,
          lastHeartbeatAt: now,
        },
        [`guestMatchState/active/${matchedUid}`]: {
          roomId,
          partnerId: uid,
          joinedAt: now,
          lastHeartbeatAt: now,
        },
        [`guestChatRooms/${roomId}`]: {
          roomId,
          participants: {
            [uid]: true,
            [matchedUid]: true,
          },
          status: 'active',
          createdAt: now,
        },
        [`guestUserActiveRoom/${uid}`]: {
          roomId,
          status: 'active',
          startedAt: now,
          updatedAt: now,
        },
        [`guestUserActiveRoom/${matchedUid}`]: {
          roomId,
          status: 'active',
          startedAt: now,
          updatedAt: now,
        },
      });
      return {
        status: 'connected',
        roomId,
        partnerLabel: 'Stranger',
        startedAt: now,
        messages: [],
        partnerTyping: false,
      };
    }

    if (!forceJoinQueue) {
      if (!existingMyEntry) {
        return {
          status: 'timeout',
          message: 'No strangers are available right now. Please try again later.',
        };
      }
      await adminDb.ref(`guestMatchState/queue/${uid}/lastHeartbeatAt`).set(now);
      return {
        status: 'searching',
        joinedAt: existingMyEntry.joinedAt,
        expiresAt: existingMyEntry.expiresAt,
      };
    }

    const joinedAt = now;
    const expiresAt = now + GUEST_QUEUE_TIMEOUT_MS;
    await adminDb.ref().update({
      [`guestMatchState/queue/${uid}`]: {
        uid,
        joinedAt,
        lastHeartbeatAt: now,
        expiresAt,
        ...(matchExclude ? { excludeId: matchExclude } : {}),
      },
      [`guestUserActiveRoom/${uid}`]: null,
    });

    return { status: 'searching', joinedAt, expiresAt };
  } finally {
    await releaseGuestMatchLock(lockToken);
  }
}

// GET /api/guest-chat/status — Public live count of guests online/searching (strictly separate from members)
router.get('/status', async (_req, res: Response) => {
  if (!ensureAdminDb(res) || !adminDb) return;
  try {
    const now = Date.now();
    const [queueSnap, activeSnap] = await Promise.all([
      adminDb.ref('guestMatchState/queue').once('value'),
      adminDb.ref('guestMatchState/active').once('value'),
    ]);
    const queue = (queueSnap.val() as Record<string, GuestQueueEntry> | null) ?? {};
    const active = (activeSnap.val() as Record<string, GuestActiveEntry> | null) ?? {};

    const uniqueOnline = new Set<string>();
    let searchingCount = 0;

    for (const [uid, entry] of Object.entries(queue)) {
      if (
        entry &&
        typeof entry.lastHeartbeatAt === 'number' &&
        typeof entry.expiresAt === 'number' &&
        now - entry.lastHeartbeatAt <= GUEST_QUEUE_STALE_MS &&
        now < entry.expiresAt
      ) {
        uniqueOnline.add(uid);
        searchingCount += 1;
      }
    }
    for (const [uid, entry] of Object.entries(active)) {
      if (
        entry &&
        typeof entry.lastHeartbeatAt === 'number' &&
        now - entry.lastHeartbeatAt <= GUEST_ACTIVE_STALE_MS
      ) {
        uniqueOnline.add(uid);
      }
    }

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      onlineCount: uniqueOnline.size,
      searchingCount,
    });
  } catch (err) {
    console.error('Error reading guest chat status:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'Unable to read guest chat status.' });
  }
});

// POST /api/guest-chat/start — Enter Guest-only queue and auto-match with another Guest
router.post('/start', guestChatLimiter, requireGuestAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!ensureAdminDb(res) || !adminDb) return;
  const uid = req.user!.uid;
  const body = (req.body ?? {}) as { reason?: unknown };
  const isNext = body.reason === 'next';

  try {
    const result = await tryMatchGuest(uid, undefined, true, isNext ? 'skipped' : 'partner_left');
    res.json(result);
  } catch (err) {
    console.error('Error starting guest chat:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'Unable to start Guest Chat right now.' });
  }
});

// POST /api/guest-chat/heartbeat — Sync queue/match state, messages, typing, timeout & disconnects
router.post('/heartbeat', guestChatLimiter, requireGuestAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!ensureAdminDb(res) || !adminDb) return;
  const uid = req.user!.uid;
  const now = Date.now();

  try {
    const [activeSnap, pointerSnap] = await Promise.all([
      adminDb.ref(`guestMatchState/active/${uid}`).once('value'),
      adminDb.ref(`guestUserActiveRoom/${uid}`).once('value'),
    ]);

    const active = activeSnap.val() as GuestActiveEntry | null;
    const pointer = pointerSnap.val() as GuestRoomPointer | null;

    if (pointer?.status === 'ended') {
      await adminDb.ref().update({
        [`guestMatchState/active/${uid}`]: null,
        [`guestUserActiveRoom/${uid}`]: null,
      });
      res.json({ status: 'ended', endReason: pointer.endReason ?? 'partner_left' });
      return;
    }

    if (active?.roomId) {
      const [roomSnap, partnerActiveSnap] = await Promise.all([
        adminDb.ref(`guestChatRooms/${active.roomId}/status`).once('value'),
        adminDb.ref(`guestMatchState/active/${active.partnerId}`).once('value'),
      ]);
      const roomStatus = roomSnap.val() as string | null;
      const partnerActive = partnerActiveSnap.val() as GuestActiveEntry | null;

      if (roomStatus !== 'active') {
        const endReasonSnap = await adminDb.ref(`guestChatRooms/${active.roomId}/endReason`).once('value');
        await adminDb.ref(`guestMatchState/active/${uid}`).set(null);
        res.json({
          status: 'ended',
          endReason: typeof endReasonSnap.val() === 'string' ? (endReasonSnap.val() as string) : 'partner_left',
        });
        return;
      }

      if (
        !partnerActive ||
        typeof partnerActive.lastHeartbeatAt !== 'number' ||
        now - partnerActive.lastHeartbeatAt > GUEST_ACTIVE_STALE_MS
      ) {
        const lockToken = await acquireGuestMatchLock();
        try {
          await closeActiveGuestRoom(uid, 'partner_disconnected');
        } finally {
          await releaseGuestMatchLock(lockToken);
        }
        res.json({ status: 'ended', endReason: 'partner_disconnected' });
        return;
      }

      await adminDb.ref(`guestMatchState/active/${uid}/lastHeartbeatAt`).set(now);
      const { messages, partnerTyping } = await readGuestRoomSnapshot(
        active.roomId,
        uid,
        active.partnerId
      );

      res.json({
        status: 'connected',
        roomId: active.roomId,
        partnerLabel: 'Stranger',
        startedAt: pointer?.startedAt ?? active.joinedAt,
        messages,
        partnerTyping,
      });
      return;
    }

    const queueSnap = await adminDb.ref(`guestMatchState/queue/${uid}`).once('value');
    const queueEntry = queueSnap.val() as GuestQueueEntry | null;

    if (!queueEntry) {
      res.json({ status: 'idle' });
      return;
    }

    if (now >= queueEntry.expiresAt) {
      await adminDb.ref(`guestMatchState/queue/${uid}`).set(null);
      res.json({
        status: 'timeout',
        message: 'No strangers are available right now. Please try again later.',
      });
      return;
    }

    const result = await tryMatchGuest(uid, queueEntry.excludeId, false);
    res.json(result);
  } catch (err) {
    console.error('Error syncing guest chat heartbeat:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'Unable to sync guest chat session.' });
  }
});

// POST /api/guest-chat/message — Validate room membership, message length, and rate limit
router.post('/message', guestChatLimiter, requireGuestAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!ensureAdminDb(res) || !adminDb) return;
  const uid = req.user!.uid;
  const now = Date.now();
  const body = (req.body ?? {}) as { text?: unknown };

  if (typeof body.text !== 'string') {
    res.status(400).json({ error: 'Message text is required.' });
    return;
  }
  const text = body.text.trim();
  if (!text || text.length > GUEST_MSG_MAX_LEN) {
    res.status(400).json({ error: 'Message must be between 1 and 1000 characters.' });
    return;
  }

  try {
    const activeSnap = await adminDb.ref(`guestMatchState/active/${uid}`).once('value');
    const active = activeSnap.val() as GuestActiveEntry | null;
    if (!active?.roomId) {
      res.status(409).json({ error: 'You are not in an active guest chat session.' });
      return;
    }

    const roomSnap = await adminDb.ref(`guestChatRooms/${active.roomId}`).once('value');
    const room = roomSnap.val() as {
      status?: string;
      participants?: Record<string, boolean>;
    } | null;

    if (!room || room.status !== 'active' || room.participants?.[uid] !== true) {
      res.status(403).json({ error: 'This guest chat session has ended.' });
      return;
    }

    const quota = await consumeGuestMessageQuota(uid, now);
    if (quota === 'gap') {
      res.status(429).json({ error: 'Please slow down slightly between messages.' });
      return;
    }
    if (quota === 'window') {
      res.status(429).json({ error: 'Sending messages too quickly. Please wait a moment.' });
      return;
    }

    const msgRef = adminDb.ref(`guestChatRooms/${active.roomId}/messages`).push();
    const msgId = msgRef.key!;
    await adminDb.ref().update({
      [`guestChatRooms/${active.roomId}/messages/${msgId}`]: {
        senderId: uid,
        text,
        createdAt: now,
      },
      [`guestChatRooms/${active.roomId}/typing/${uid}`]: false,
      [`guestMatchState/active/${uid}/lastHeartbeatAt`]: now,
      [`guestMatchState/active/${uid}/lastMessageAt`]: now,
    });

    res.status(201).json({
      message: {
        id: msgId,
        isMe: true,
        text,
        createdAt: now,
      } satisfies SanitizedGuestMessage,
    });
  } catch (err) {
    console.error('Error sending guest chat message:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'Unable to send your message right now.' });
  }
});

// POST /api/guest-chat/typing — Update typing status strictly for caller's active guest room
router.post('/typing', guestChatLimiter, requireGuestAuth, async (req: AuthenticatedRequest, res: Response) => {
  if (!ensureAdminDb(res) || !adminDb) return;
  const uid = req.user!.uid;
  const typing = Boolean((req.body as { typing?: unknown } | undefined)?.typing);

  try {
    const activeSnap = await adminDb.ref(`guestMatchState/active/${uid}`).once('value');
    const active = activeSnap.val() as GuestActiveEntry | null;
    if (!active?.roomId) {
      res.json({ ok: true });
      return;
    }
    const statusSnap = await adminDb.ref(`guestChatRooms/${active.roomId}/status`).once('value');
    if (statusSnap.val() === 'active') {
      await adminDb.ref(`guestChatRooms/${active.roomId}/typing/${uid}`).set(typing);
    }
    res.json({ ok: true });
  } catch {
    res.json({ ok: true });
  }
});

// POST /api/guest-chat/leave — Remove guest from queue and close active guest room cleanly
router.post('/leave', guestChatLimiter, requireGuestAuth, async (req: AuthenticatedRequest, res: Response) => {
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
    const lockToken = await acquireGuestMatchLock();
    if (!lockToken) {
      res.status(503).json({ error: 'Unable to leave guest chat right now. Please try again.' });
      return;
    }
    try {
      await adminDb.ref(`guestMatchState/queue/${uid}`).set(null);
      await closeActiveGuestRoom(uid, endReason);
    } finally {
      await releaseGuestMatchLock(lockToken);
    }
    res.json({ ok: true, status: 'idle' });
  } catch (err) {
    console.error('Error leaving guest chat:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({ error: 'Unable to leave guest chat cleanly.' });
  }
});

export default router;
