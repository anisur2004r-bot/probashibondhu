import { randomUUID } from 'node:crypto';
import { cert, getApps, initializeApp, type ServiceAccount } from 'firebase-admin/app';
import { getAuth, type Auth, type DecodedIdToken } from 'firebase-admin/auth';
import { getDatabase, type Database } from 'firebase-admin/database';

const MAX_AVATAR_BYTES = 30 * 1024;
const CHAT_QUEUE_TIMEOUT_MS = 3 * 60 * 1000;
const CHAT_QUEUE_STALE_MS = 45 * 1000;
const CHAT_ACTIVE_STALE_MS = 55 * 1000;
const CHAT_LOCK_STALE_MS = 5 * 1000;
const GUEST_QUEUE_TIMEOUT_MS = 3 * 60 * 1000;
const GUEST_QUEUE_STALE_MS = 30 * 1000;
const GUEST_ACTIVE_STALE_MS = 35 * 1000;
const GUEST_LOCK_STALE_MS = 5 * 1000;
const GUEST_LOCK_MAX_ATTEMPTS = 8;
const CHAT_LOCK_MAX_ATTEMPTS = 8;
const GUEST_MSG_MAX_LEN = 1000;
const GUEST_MSG_MIN_GAP_MS = 300;
const GUEST_MSG_WINDOW_MS = 60 * 1000;
const GUEST_MSG_MAX_PER_WINDOW = 25;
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

const DEFAULT_AVATAR_TONE = 'from-[#0B2238] to-[#2F7D95]';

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

let cachedAuth: Auth | null = null;
let cachedDb: Database | null = null;

class QueueBusyError extends Error {
  readonly code = 'QUEUE_BUSY';
  constructor(message = 'Matching queue is briefly busy. Please try again in a moment.') {
    super(message);
    this.name = 'QueueBusyError';
  }
}

function classifyChatErrorResponse(
  scope: string,
  err: unknown,
  fallback: string,
  echo: string | null
): Response {
  if (err instanceof QueueBusyError) {
    console.warn(`[${scope}] QUEUE_BUSY`);
    return jsonRes(503, { error: err.message, code: 'QUEUE_BUSY', retryable: true }, echo);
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
    console.warn(`[${scope}] DB_BUSY: ${msg}`);
    return jsonRes(
      503,
      {
        error: 'Chat service is temporarily busy. Please try again in a moment.',
        code: 'DB_BUSY',
        retryable: true,
      },
      echo
    );
  }
  console.error(`[${scope}] CHAT_ERROR: ${msg}`);
  return jsonRes(500, { error: fallback, code: 'CHAT_ERROR', retryable: true }, echo);
}

function getAdmin(): { auth: Auth | null; db: Database | null; configured: boolean } {
  if (cachedAuth && cachedDb) {
    return { auth: cachedAuth, db: cachedDb, configured: true };
  }

  let serviceAccount: ServiceAccount | null = null;
  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson) as Record<string, string>;
      if (parsed.project_id && parsed.client_email && parsed.private_key) {
        serviceAccount = {
          projectId: parsed.project_id,
          clientEmail: parsed.client_email,
          privateKey: parsed.private_key.replace(/\\n/g, '\n'),
        };
      }
    } catch {
      console.error('Invalid FIREBASE_SERVICE_ACCOUNT_JSON format in Netlify environment.');
      return { auth: null, db: null, configured: false };
    }
  } else {
    const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
    const privateKey = process.env.FIREBASE_PRIVATE_KEY?.trim();
    if (projectId && clientEmail && privateKey) {
      serviceAccount = {
        projectId,
        clientEmail,
        privateKey: privateKey.replace(/\\n/g, '\n'),
      };
    }
  }

  const databaseURL =
    process.env.FIREBASE_DATABASE_URL?.trim() ||
    process.env.VITE_FIREBASE_DATABASE_URL?.trim() ||
    '';

  if (!serviceAccount || !databaseURL) {
    return { auth: null, db: null, configured: false };
  }

  const app =
    getApps().length > 0
      ? getApps()[0]
      : initializeApp({
          credential: cert(serviceAccount),
          databaseURL,
        });

  cachedAuth = getAuth(app);
  cachedDb = getDatabase(app);
  return { auth: cachedAuth, db: cachedDb, configured: true };
}

function normalizeOrigin(value: string | undefined): string | null {
  const trimmed = (value ?? '').trim();
  if (!trimmed || trimmed === '*') return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

function resolveAllowedOrigin(req: Request): { allowed: boolean; echo: string | null } {
  const origin = (req.headers.get('origin') ?? '').trim();
  if (!origin) return { allowed: true, echo: null };

  const normalized = normalizeOrigin(origin);
  if (!normalized) return { allowed: false, echo: null };

  const allowlist = new Set<string>(
    [
      ...(process.env.CORS_ORIGIN ?? '').split(','),
      process.env.APP_URL ?? '',
      process.env.URL ?? '',
      process.env.DEPLOY_PRIME_URL ?? '',
    ]
      .map((entry) => normalizeOrigin(entry))
      .filter((entry): entry is string => Boolean(entry))
  );

  if (allowlist.has(normalized)) return { allowed: true, echo: origin };

  const parsedOrigin = new URL(normalized);
  const forwardedHost = (req.headers.get('x-forwarded-host') ?? '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const hostHeader = (req.headers.get('host') ?? '').trim().toLowerCase();
  const reqHost = new URL(req.url).host.toLowerCase();
  const candidateHosts = [forwardedHost, hostHeader, reqHost].filter(Boolean);

  if (candidateHosts.includes(parsedOrigin.host.toLowerCase())) {
    return { allowed: true, echo: origin };
  }

  return { allowed: false, echo: null };
}

function corsHeaders(echoOrigin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  };
  if (echoOrigin) {
    headers['Access-Control-Allow-Origin'] = echoOrigin;
    headers['Access-Control-Allow-Methods'] = 'GET, POST, PUT, PATCH, DELETE, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization';
    headers['Access-Control-Max-Age'] = '600';
    headers['Vary'] = 'Origin';
  }
  return headers;
}

function jsonRes(
  status: number,
  body: unknown,
  echoOrigin: string | null,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders(echoOrigin),
      ...extraHeaders,
    },
  });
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

function sanitizePublicMember(uid: string, raw: Partial<PublicProfileRecord>) {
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
        : DEFAULT_AVATAR_TONE,
    hasAvatar: Boolean(raw.hasAvatar),
    joinedAt: typeof raw.joinedAt === 'number' ? raw.joinedAt : Date.now(),
    verificationStatus: raw.verificationStatus ?? 'pending',
    accountStatus: 'active' as const,
    emailVerified: true,
  };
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
  const padding = base64Payload.endsWith('==') ? 2 : base64Payload.endsWith('=') ? 1 : 0;
  const byteLength = Math.max(0, Math.floor((base64Payload.length * 3) / 4) - padding);
  if (byteLength === 0 || byteLength > MAX_AVATAR_BYTES) {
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

async function recomputeCountryAndGlobalStats(db: Database, countryCodes: string[]): Promise<void> {
  const uniqueCodes = Array.from(new Set(countryCodes.filter((c) => /^[A-Z]{2}$/.test(c))));
  for (const code of uniqueCodes) {
    const snap = await db.ref(`indexes/byCountry/${code}`).once('value');
    const val = snap.val() as Record<string, boolean> | null;
    const count = val ? Object.keys(val).length : 0;
    await db.ref(`stats/byCountry/${code}`).set(count > 0 ? count : null);
  }
  const allCountriesSnap = await db.ref('stats/byCountry').once('value');
  const allCountriesVal = (allCountriesSnap.val() as Record<string, number> | null) ?? {};
  let totalMembers = 0;
  let totalCountries = 0;
  for (const count of Object.values(allCountriesVal)) {
    if (typeof count === 'number' && count > 0) {
      totalMembers += count;
      totalCountries += 1;
    }
  }
  await db.ref('stats/global').set({ totalMembers, totalCountries, updatedAt: Date.now() });
}

async function readJsonBody(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const text = await req.text();
    if (!text) return {};
    if (text.length > 102400) return null;
    const parsed = JSON.parse(text);
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
  } catch {
    return null;
  }
}

async function verifyBearer(
  req: Request,
  adminAuth: Auth | null
): Promise<{ user: DecodedIdToken | null; status?: number; error?: string }> {
  if (!adminAuth) {
    return { user: null, status: 503, error: 'Firebase Admin SDK is not configured on Netlify yet.' };
  }
  const header = req.headers.get('authorization') ?? '';
  if (!header.startsWith('Bearer ')) {
    return { user: null, status: 401, error: 'Authentication required.' };
  }
  const token = header.slice('Bearer '.length).trim();
  if (!token) {
    return { user: null, status: 401, error: 'Authentication required.' };
  }
  try {
    const decoded = await adminAuth.verifyIdToken(token, true);
    if (decoded.firebase?.sign_in_provider === 'anonymous') {
      return {
        user: null,
        status: 403,
        error: 'Anonymous guest sessions cannot access member resources.',
      };
    }
    return { user: decoded };
  } catch {
    return { user: null, status: 401, error: 'Invalid or expired authentication token.' };
  }
}

async function verifyGuestBearer(
  req: Request,
  adminAuth: Auth | null
): Promise<{ user: DecodedIdToken | null; status?: number; error?: string }> {
  if (!adminAuth) {
    return { user: null, status: 503, error: 'Firebase Admin SDK is not configured on Netlify yet.' };
  }
  const header = req.headers.get('authorization') ?? '';
  if (!header.startsWith('Bearer ')) {
    return { user: null, status: 401, error: 'Guest session token required.' };
  }
  const token = header.slice('Bearer '.length).trim();
  if (!token) {
    return { user: null, status: 401, error: 'Guest session token required.' };
  }
  try {
    const decoded = await adminAuth.verifyIdToken(token, true);
    if (decoded.firebase?.sign_in_provider !== 'anonymous') {
      return {
        user: null,
        status: 403,
        error: 'Guest Chat is reserved for anonymous visitors. Signed-in members should use Member Chat.',
      };
    }
    return { user: decoded };
  } catch {
    return { user: null, status: 401, error: 'Invalid or expired guest session token.' };
  }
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

interface SanitizedGuestMessage {
  id: string;
  isMe: boolean;
  text: string;
  createdAt: number;
}

interface GuestLockRecord {
  token: string;
  acquiredAt: number;
}

interface GuestRateLimitRecord {
  windowStart: number;
  count: number;
  lastAt: number;
}

function mapGuestMessages(
  raw: Record<string, { senderId?: string; text?: string; createdAt?: number }> | null,
  uid: string,
  sinceTs?: number
): SanitizedGuestMessage[] {
  if (!raw) return [];
  const all = Object.entries(raw)
    .filter(([, m]) => m && typeof m.text === 'string' && typeof m.senderId === 'string')
    .map(([id, m]) => ({
      id,
      isMe: m.senderId === uid,
      text: m.text!,
      createdAt: typeof m.createdAt === 'number' ? m.createdAt : Date.now(),
    }))
    .sort((a, b) => a.createdAt - b.createdAt);

  if (typeof sinceTs === 'number' && Number.isFinite(sinceTs) && sinceTs > 0) {
    return all.filter((m) => m.createdAt >= sinceTs);
  }
  return all;
}

async function consumeGuestMessageQuota(
  db: Database,
  uid: string,
  now: number
): Promise<'ok' | 'gap' | 'window'> {
  let rejection: 'gap' | 'window' | null = null;
  const res = await db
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

async function acquireGuestLock(db: Database): Promise<string | null> {
  const lockRef = db.ref('guestMatchState/lock');
  for (let attempt = 0; attempt < GUEST_LOCK_MAX_ATTEMPTS; attempt += 1) {
    const token = randomUUID();
    const res = await lockRef.transaction((current: GuestLockRecord | number | null) => {
      const attemptNow = Date.now();
      const lockedAt =
        typeof current === 'number'
          ? current
          : current && typeof current.acquiredAt === 'number'
            ? current.acquiredAt
            : 0;
      if (lockedAt > 0 && attemptNow - lockedAt < GUEST_LOCK_STALE_MS) return;
      return { token, acquiredAt: attemptNow };
    });
    const val = res.snapshot.val() as GuestLockRecord | null;
    if (res.committed && val && val.token === token) return token;
    const jitter = Math.floor(Math.random() * 40);
    await new Promise((r) => setTimeout(r, 60 + attempt * 45 + jitter));
  }
  return null;
}

async function releaseGuestLock(db: Database, token: string | null): Promise<void> {
  if (!token) return;
  try {
    await db
      .ref('guestMatchState/lock')
      .transaction((current: GuestLockRecord | number | null) => {
        if (current && typeof current === 'object' && current.token === token) return null;
        return;
      });
  } catch {
    // Self-heals after GUEST_LOCK_STALE_MS
  }
}

async function closeActiveGuestRoom(
  db: Database,
  uid: string,
  endReason: 'partner_left' | 'partner_disconnected' | 'skipped',
  knownActive?: GuestActiveEntry | null
): Promise<string | null> {
  const active =
    knownActive !== undefined
      ? knownActive
      : ((await db.ref(`guestMatchState/active/${uid}`).once('value')).val() as GuestActiveEntry | null);
  if (!active?.roomId) {
    return null;
  }
  const now = Date.now();
  const updates: Record<string, unknown> = {
    [`guestMatchState/active/${uid}`]: null,
    [`guestUserActiveRoom/${uid}`]: null,
    [`guestChatRooms/${active.roomId}/status`]: 'ended',
    [`guestChatRooms/${active.roomId}/endReason`]: endReason,
    [`guestChatRooms/${active.roomId}/endedAt`]: now,
    [`guestChatRooms/${active.roomId}/endedBy`]: uid,
    [`guestChatRooms/${active.roomId}/typing/${uid}`]: false,
  };
  if (active.partnerId) {
    updates[`guestMatchState/active/${active.partnerId}`] = null;
    updates[`guestUserActiveRoom/${active.partnerId}/status`] = 'ended';
    updates[`guestUserActiveRoom/${active.partnerId}/endReason`] = endReason;
    updates[`guestUserActiveRoom/${active.partnerId}/updatedAt`] = now;
  }
  await db.ref().update(updates);
  return active.partnerId || null;
}

async function pruneGuestState(
  db: Database,
  now: number,
  pruneRateLimits: boolean
): Promise<{ liveQueue: Record<string, GuestQueueEntry>; liveActive: Record<string, GuestActiveEntry> }> {
  const [queueSnap, activeSnap, rateSnap] = await Promise.all([
    db.ref('guestMatchState/queue').once('value'),
    db.ref('guestMatchState/active').once('value'),
    pruneRateLimits ? db.ref('guestMatchState/rateLimit').once('value') : Promise.resolve(null),
  ]);
  const queue = (queueSnap.val() as Record<string, GuestQueueEntry> | null) ?? {};
  const active = (activeSnap.val() as Record<string, GuestActiveEntry> | null) ?? {};
  const updates: Record<string, unknown> = {};
  const liveQueue: Record<string, GuestQueueEntry> = {};
  const liveActive: Record<string, GuestActiveEntry> = {};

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
    } else {
      liveActive[activeUid] = entry;
    }
  }
  if (rateSnap) {
    const rateLimits = (rateSnap.val() as Record<string, GuestRateLimitRecord> | null) ?? {};
    for (const [rlUid, rl] of Object.entries(rateLimits)) {
      if (!rl || typeof rl.lastAt !== 'number' || now - rl.lastAt > GUEST_MSG_WINDOW_MS * 2) {
        updates[`guestMatchState/rateLimit/${rlUid}`] = null;
      }
    }
  }
  if (Object.keys(updates).length > 0) await db.ref().update(updates);
  return { liveQueue, liveActive };
}

async function readGuestRoomSnapshot(
  db: Database,
  roomId: string,
  uid: string,
  partnerId: string,
  sinceTs?: number
): Promise<{ messages: SanitizedGuestMessage[]; partnerTyping: boolean }> {
  const [messagesSnap, typingSnap] = await Promise.all([
    db.ref(`guestChatRooms/${roomId}/messages`).limitToLast(100).once('value'),
    partnerId
      ? db.ref(`guestChatRooms/${roomId}/typing/${partnerId}`).once('value')
      : Promise.resolve(null),
  ]);
  return {
    messages: mapGuestMessages(
      messagesSnap.val() as Record<string, { senderId?: string; text?: string; createdAt?: number }> | null,
      uid,
      sinceTs
    ),
    partnerTyping: typingSnap ? typingSnap.val() === true : false,
  };
}

async function tryMatchGuest(
  db: Database,
  uid: string,
  excludeId?: string,
  forceJoinQueue = true,
  closeExistingReason?: 'partner_left' | 'skipped'
) {
  const lockToken = await acquireGuestLock(db);
  if (!lockToken) {
    throw new QueueBusyError();
  }
  try {
    const now = Date.now();
    let effectiveExcludeId = excludeId;

    const [myActiveSnap, myPointerSnap] = await Promise.all([
      db.ref(`guestMatchState/active/${uid}`).once('value'),
      db.ref(`guestUserActiveRoom/${uid}`).once('value'),
    ]);
    const myActive = myActiveSnap.val() as GuestActiveEntry | null;
    const myPointer = myPointerSnap.val() as GuestRoomPointer | null;

    if (closeExistingReason) {
      if (myActive?.roomId) {
        const prevPartnerId = await closeActiveGuestRoom(db, uid, closeExistingReason, myActive);
        if (closeExistingReason === 'skipped' && prevPartnerId) {
          effectiveExcludeId = prevPartnerId;
        }
      }
    } else if (myActive?.roomId && myPointer?.status === 'active') {
      const roomStatusSnap = await db.ref(`guestChatRooms/${myActive.roomId}/status`).once('value');
      if (roomStatusSnap.val() === 'active') {
        const [, snapshot] = await Promise.all([
          db.ref(`guestMatchState/active/${uid}/lastHeartbeatAt`).set(now),
          readGuestRoomSnapshot(db, myActive.roomId, uid, myActive.partnerId),
        ]);
        return {
          status: 'connected' as const,
          roomId: myActive.roomId,
          partnerLabel: 'Stranger' as const,
          startedAt: myPointer.startedAt ?? myActive.joinedAt ?? now,
          messages: snapshot.messages,
          partnerTyping: snapshot.partnerTyping,
        };
      }
      await db.ref().update({
        [`guestMatchState/active/${uid}`]: null,
        [`guestUserActiveRoom/${uid}`]: null,
      });
    }

    const { liveQueue, liveActive } = await pruneGuestState(
      db,
      now,
      forceJoinQueue && Math.random() < 0.1
    );
    const existingMyEntry = liveQueue[uid];
    const matchExclude = effectiveExcludeId;
    const candidateIds = Object.keys(liveQueue)
      .filter((cid) => cid !== uid)
      .sort((a, b) => (liveQueue[a]?.joinedAt ?? 0) - (liveQueue[b]?.joinedAt ?? 0));
    const ordered = matchExclude
      ? [
          ...candidateIds.filter((cid) => cid !== matchExclude),
          ...candidateIds.filter((cid) => cid === matchExclude),
        ]
      : candidateIds;

    let matchedUid: string | null = null;
    const staleQueuedIds: Record<string, null> = {};
    for (const candidateUid of ordered) {
      const candEntry = liveQueue[candidateUid];
      if (!candEntry) continue;
      if (matchExclude && candidateUid === matchExclude && ordered.length === 1 && now - candEntry.joinedAt < 6000) {
        continue;
      }
      if (liveActive[candidateUid]) {
        staleQueuedIds[`guestMatchState/queue/${candidateUid}`] = null;
        continue;
      }
      matchedUid = candidateUid;
      break;
    }

    if (matchedUid) {
      const roomId = db.ref('guestChatRooms').push().key!;
      await db.ref().update({
        ...staleQueuedIds,
        [`guestMatchState/queue/${uid}`]: null,
        [`guestMatchState/queue/${matchedUid}`]: null,
        [`guestMatchState/active/${uid}`]: { roomId, partnerId: matchedUid, joinedAt: now, lastHeartbeatAt: now },
        [`guestMatchState/active/${matchedUid}`]: { roomId, partnerId: uid, joinedAt: now, lastHeartbeatAt: now },
        [`guestChatRooms/${roomId}`]: {
          roomId,
          participants: { [uid]: true, [matchedUid]: true },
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
        status: 'connected' as const,
        roomId,
        partnerLabel: 'Stranger' as const,
        startedAt: now,
        messages: [] as SanitizedGuestMessage[],
        partnerTyping: false,
      };
    }

    if (!forceJoinQueue) {
      if (!existingMyEntry) {
        if (Object.keys(staleQueuedIds).length > 0) {
          await db.ref().update(staleQueuedIds);
        }
        return {
          status: 'timeout' as const,
          message: 'No strangers are available right now. Please try again later.',
        };
      }
      await db.ref().update({
        ...staleQueuedIds,
        [`guestMatchState/queue/${uid}/lastHeartbeatAt`]: now,
      });
      return {
        status: 'searching' as const,
        joinedAt: existingMyEntry.joinedAt,
        expiresAt: existingMyEntry.expiresAt,
      };
    }

    const joinedAt = now;
    const expiresAt = now + GUEST_QUEUE_TIMEOUT_MS;
    const updates: Record<string, unknown> = {
      ...staleQueuedIds,
      [`guestMatchState/queue/${uid}`]: {
        uid,
        joinedAt,
        lastHeartbeatAt: now,
        expiresAt,
        ...(matchExclude ? { excludeId: matchExclude } : {}),
      },
    };
    if (myPointer) {
      updates[`guestUserActiveRoom/${uid}`] = null;
    }
    await db.ref().update(updates);
    return { status: 'searching' as const, joinedAt, expiresAt };
  } finally {
    await releaseGuestLock(db, lockToken);
  }
}

interface ChatQueueEntry {
  uid: string;
  joinedAt: number;
  lastHeartbeatAt: number;
  expiresAt: number;
  excludeId?: string;
}

interface ChatActiveEntry {
  roomId: string;
  partnerId: string;
  joinedAt: number;
  lastHeartbeatAt: number;
}

interface SanitizedChatPartner {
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

function sanitizeChatPartner(uid: string, raw: Partial<PublicProfileRecord>): SanitizedChatPartner {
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
        : DEFAULT_AVATAR_TONE,
    hasAvatar: Boolean(raw.hasAvatar),
    verificationStatus: raw.verificationStatus ?? 'pending',
  };
}

function isEligibleChatProfile(profile: Partial<PublicProfileRecord> | null | undefined): boolean {
  return Boolean(profile && profile.accountStatus === 'active' && profile.emailVerified === true);
}

interface ChatLockRecord {
  token: string;
  acquiredAt: number;
}

async function acquireChatLock(db: Database): Promise<string | null> {
  const lockRef = db.ref('matchState/lock');
  for (let attempt = 0; attempt < CHAT_LOCK_MAX_ATTEMPTS; attempt += 1) {
    const token = randomUUID();
    const res = await lockRef.transaction((current: ChatLockRecord | number | null) => {
      const attemptNow = Date.now();
      const lockedAt =
        typeof current === 'number'
          ? current
          : current && typeof current.acquiredAt === 'number'
            ? current.acquiredAt
            : 0;
      if (lockedAt > 0 && attemptNow - lockedAt < CHAT_LOCK_STALE_MS) return;
      return { token, acquiredAt: attemptNow };
    });
    const val = res.snapshot.val() as ChatLockRecord | null;
    if (res.committed && val && val.token === token) return token;
    const jitter = Math.floor(Math.random() * 40);
    await new Promise((r) => setTimeout(r, 60 + attempt * 45 + jitter));
  }
  return null;
}

async function releaseChatLock(db: Database, token: string | null): Promise<void> {
  if (!token) return;
  try {
    await db.ref('matchState/lock').transaction((current: ChatLockRecord | number | null) => {
      if (current && typeof current === 'object' && current.token === token) return null;
      return;
    });
  } catch {
    // Self-heals after CHAT_LOCK_STALE_MS
  }
}

async function closeActiveChatRoom(
  db: Database,
  uid: string,
  endReason: 'partner_left' | 'partner_disconnected' | 'skipped',
  knownActive?: ChatActiveEntry | null
): Promise<string | null> {
  const active =
    knownActive !== undefined
      ? knownActive
      : ((await db.ref(`matchState/active/${uid}`).once('value')).val() as ChatActiveEntry | null);
  if (!active?.roomId) {
    return null;
  }
  const now = Date.now();
  const updates: Record<string, unknown> = {
    [`matchState/active/${uid}`]: null,
    [`userActiveRoom/${uid}`]: null,
    [`chatRooms/${active.roomId}/status`]: 'ended',
    [`chatRooms/${active.roomId}/endReason`]: endReason,
    [`chatRooms/${active.roomId}/endedAt`]: now,
    [`chatRooms/${active.roomId}/endedBy`]: uid,
    [`chatRooms/${active.roomId}/typing/${uid}`]: false,
  };
  if (active.partnerId) {
    updates[`matchState/active/${active.partnerId}`] = null;
    updates[`userActiveRoom/${active.partnerId}/status`] = 'ended';
    updates[`userActiveRoom/${active.partnerId}/endReason`] = endReason;
    updates[`userActiveRoom/${active.partnerId}/updatedAt`] = now;
  }
  await db.ref().update(updates);
  return active.partnerId || null;
}

async function pruneChatState(
  db: Database,
  now: number
): Promise<{ liveQueue: Record<string, ChatQueueEntry>; liveActive: Record<string, ChatActiveEntry> }> {
  const [queueSnap, activeSnap] = await Promise.all([
    db.ref('matchState/queue').once('value'),
    db.ref('matchState/active').once('value'),
  ]);
  const queue = (queueSnap.val() as Record<string, ChatQueueEntry> | null) ?? {};
  const active = (activeSnap.val() as Record<string, ChatActiveEntry> | null) ?? {};
  const updates: Record<string, unknown> = {};
  const liveQueue: Record<string, ChatQueueEntry> = {};
  const liveActive: Record<string, ChatActiveEntry> = {};

  for (const [entryUid, entry] of Object.entries(queue)) {
    if (
      !entry ||
      typeof entry.lastHeartbeatAt !== 'number' ||
      typeof entry.expiresAt !== 'number' ||
      now - entry.lastHeartbeatAt > CHAT_QUEUE_STALE_MS ||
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
    if (now - entry.lastHeartbeatAt > CHAT_ACTIVE_STALE_MS) {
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
  if (Object.keys(updates).length > 0) await db.ref().update(updates);
  return { liveQueue, liveActive };
}

async function tryMatchChatUser(
  db: Database,
  uid: string,
  myProfile: Partial<PublicProfileRecord>,
  excludeId?: string,
  forceJoinQueue = true,
  closeExistingReason?: 'partner_left' | 'skipped'
) {
  const lockToken = await acquireChatLock(db);
  if (!lockToken) {
    throw new QueueBusyError();
  }
  try {
    const now = Date.now();
    let effectiveExcludeId = excludeId;

    const [myActiveEntrySnap, myPointerSnap] = await Promise.all([
      db.ref(`matchState/active/${uid}`).once('value'),
      db.ref(`userActiveRoom/${uid}`).once('value'),
    ]);
    const myActiveEntry = myActiveEntrySnap.val() as ChatActiveEntry | null;
    const myPointer = myPointerSnap.val() as {
      roomId?: string;
      status?: string;
      partner?: SanitizedChatPartner;
      startedAt?: number;
    } | null;

    if (closeExistingReason) {
      if (myActiveEntry?.roomId) {
        const prevPartnerId = await closeActiveChatRoom(db, uid, closeExistingReason, myActiveEntry);
        if (closeExistingReason === 'skipped' && prevPartnerId && !effectiveExcludeId) {
          effectiveExcludeId = prevPartnerId;
        }
      }
    } else if (myActiveEntry?.roomId && myPointer?.status === 'active' && myPointer.partner) {
      const roomStatusSnap = await db.ref(`chatRooms/${myActiveEntry.roomId}/status`).once('value');
      if (roomStatusSnap.val() === 'active') {
        await db.ref(`matchState/active/${uid}/lastHeartbeatAt`).set(now);
        return {
          status: 'connected' as const,
          roomId: myActiveEntry.roomId,
          partner: myPointer.partner,
          startedAt: myPointer.startedAt ?? myActiveEntry.joinedAt ?? now,
        };
      }
      await db.ref().update({
        [`matchState/active/${uid}`]: null,
        [`userActiveRoom/${uid}`]: null,
      });
    }

    const { liveQueue, liveActive } = await pruneChatState(db, now);
    const existingMyEntry = liveQueue[uid];
    const candidateIds = Object.keys(liveQueue)
      .filter((cid) => cid !== uid)
      .sort((a, b) => (liveQueue[a]?.joinedAt ?? 0) - (liveQueue[b]?.joinedAt ?? 0));
    const ordered = effectiveExcludeId
      ? [
          ...candidateIds.filter((cid) => cid !== effectiveExcludeId),
          ...candidateIds.filter((cid) => cid === effectiveExcludeId),
        ]
      : candidateIds;

    const staleQueuedIds: Record<string, null> = {};
    const eligibleToFetch: string[] = [];

    for (const candidateUid of ordered) {
      const candEntry = liveQueue[candidateUid];
      if (!candEntry) continue;
      if (effectiveExcludeId && candidateUid === effectiveExcludeId && ordered.length === 1 && now - candEntry.joinedAt < 6000) {
        continue;
      }
      if (liveActive[candidateUid]) {
        staleQueuedIds[`matchState/queue/${candidateUid}`] = null;
        continue;
      }
      eligibleToFetch.push(candidateUid);
    }

    let matchedUid: string | null = null;
    let matchedProfile: Partial<PublicProfileRecord> | null = null;
    for (let i = 0; i < eligibleToFetch.length && !matchedUid; i += 5) {
      const batch = eligibleToFetch.slice(i, i + 5);
      const snaps = await Promise.all(
        batch.map((cid) => db.ref(`publicProfiles/${cid}`).once('value'))
      );
      for (let j = 0; j < batch.length; j += 1) {
        const candidateUid = batch[j];
        const candProfile = snaps[j].val() as Partial<PublicProfileRecord> | null;
        if (!isEligibleChatProfile(candProfile)) {
          staleQueuedIds[`matchState/queue/${candidateUid}`] = null;
          continue;
        }
        matchedUid = candidateUid;
        matchedProfile = candProfile;
        break;
      }
    }

    if (matchedUid && matchedProfile) {
      const roomId = db.ref('chatRooms').push().key!;
      const partnerForMe = sanitizeChatPartner(matchedUid, matchedProfile);
      const partnerForThem = sanitizeChatPartner(uid, myProfile);
      await db.ref().update({
        ...staleQueuedIds,
        [`matchState/queue/${uid}`]: null,
        [`matchState/queue/${matchedUid}`]: null,
        [`matchState/active/${uid}`]: { roomId, partnerId: matchedUid, joinedAt: now, lastHeartbeatAt: now },
        [`matchState/active/${matchedUid}`]: { roomId, partnerId: uid, joinedAt: now, lastHeartbeatAt: now },
        [`chatRooms/${roomId}`]: {
          roomId,
          participants: { [uid]: true, [matchedUid]: true },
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
      });
      return { status: 'connected' as const, roomId, partner: partnerForMe, startedAt: now };
    }

    if (!forceJoinQueue) {
      if (!existingMyEntry) {
        if (Object.keys(staleQueuedIds).length > 0) {
          await db.ref().update(staleQueuedIds);
        }
        return {
          status: 'timeout' as const,
          message: 'No members are available right now. Please try again later.',
        };
      }
      await db.ref().update({
        ...staleQueuedIds,
        [`matchState/queue/${uid}/lastHeartbeatAt`]: now,
      });
      return {
        status: 'searching' as const,
        joinedAt: existingMyEntry.joinedAt,
        expiresAt: existingMyEntry.expiresAt,
      };
    }

    const joinedAt = now;
    const expiresAt = now + CHAT_QUEUE_TIMEOUT_MS;
    const updates: Record<string, unknown> = {
      ...staleQueuedIds,
      [`matchState/queue/${uid}`]: {
        uid,
        joinedAt,
        lastHeartbeatAt: now,
        expiresAt,
        ...(effectiveExcludeId ? { excludeId: effectiveExcludeId } : {}),
      },
    };
    if (myPointer) {
      updates[`userActiveRoom/${uid}`] = null;
    }
    await db.ref().update(updates);
    return { status: 'searching' as const, joinedAt, expiresAt };
  } finally {
    await releaseChatLock(db, lockToken);
  }
}

export default async (req: Request): Promise<Response> => {
  const originCheck = resolveAllowedOrigin(req);
  if (!originCheck.allowed) {
    return jsonRes(403, { error: 'Request origin denied.' }, null);
  }
  const echo = originCheck.echo;

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(echo) });
  }

  const url = new URL(req.url);
  const routePath =
    url.pathname
      .replace(/^\/\.netlify\/functions\/api(?=\/|$)/, '')
      .replace(/^\/api(?=\/|$)/, '')
      .replace(/\/+$/, '') || '/';
  const method = req.method.toUpperCase();

  try {
    const { auth: adminAuth, db: adminDb, configured } = getAdmin();
    // Health endpoints
    if (method === 'GET' && routePath === '/health') {
      const clientKeys = [
        'VITE_FIREBASE_API_KEY',
        'VITE_FIREBASE_AUTH_DOMAIN',
        'VITE_FIREBASE_DATABASE_URL',
        'VITE_FIREBASE_PROJECT_ID',
        'VITE_FIREBASE_MESSAGING_SENDER_ID',
        'VITE_FIREBASE_APP_ID',
      ];
      const firebaseClientConfigured = clientKeys.every((key) =>
        Boolean(process.env[key]?.trim())
      );
      return jsonRes(200, {
        status: 'ok',
        firebaseClientConfigured,
        firebaseAdminConfigured: configured,
        runtime: 'netlify-functions',
        phase: 2,
      }, echo);
    }

    if (method === 'GET' && routePath === '/health/db') {
      if (!configured || !adminDb) {
        return jsonRes(503, { connected: false, firebaseAdminConfigured: false }, echo);
      }
      try {
        await Promise.race([
          adminDb.ref('stats/global').once('value'),
          new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 5000)),
        ]);
        return jsonRes(200, { connected: true, firebaseAdminConfigured: true }, echo);
      } catch {
        return jsonRes(503, { connected: false, firebaseAdminConfigured: true }, echo);
      }
    }

    // Public sanitized member directory
    if (method === 'GET' && routePath === '/members') {
      if (!configured || !adminDb) {
        return jsonRes(503, { error: 'Firebase Admin SDK is not configured on Netlify yet.' }, echo);
      }
      const snap = await adminDb.ref('publicProfiles').once('value');
      if (!snap.exists()) {
        return jsonRes(200, { members: [] }, echo, { 'Cache-Control': 'public, max-age=15' });
      }
      const records = snap.val() as Record<string, Partial<PublicProfileRecord>>;
      const members = Object.entries(records)
        .filter(([, p]) => p && p.accountStatus === 'active' && p.emailVerified === true)
        .map(([uid, p]) => sanitizePublicMember(uid, p))
        .sort((a, b) => b.joinedAt - a.joinedAt);

      return jsonRes(200, { members }, echo, { 'Cache-Control': 'public, max-age=15' });
    }

    const avatarMatch = /^\/members\/([^/]+)\/avatar$/.exec(routePath);
    if (method === 'GET' && avatarMatch) {
      if (!configured || !adminDb) {
        return jsonRes(503, { error: 'Firebase Admin SDK is not configured on Netlify yet.' }, echo);
      }
      const uid = decodeURIComponent(avatarMatch[1]).trim();
      if (!uid || /[.#$[\]/]/.test(uid)) {
        return jsonRes(400, { error: 'Invalid member ID.' }, echo);
      }
      const pubSnap = await adminDb.ref(`publicProfiles/${uid}`).once('value');
      if (!pubSnap.exists()) {
        return jsonRes(404, { error: 'Avatar not found.' }, echo);
      }
      const profile = pubSnap.val() as Partial<PublicProfileRecord>;
      if (profile.accountStatus !== 'active' || profile.emailVerified !== true || !profile.hasAvatar) {
        return jsonRes(200, { dataUrl: null }, echo, { 'Cache-Control': 'public, max-age=60' });
      }
      const avatarSnap = await adminDb.ref(`avatars/${uid}/dataUrl`).once('value');
      const dataUrl = typeof avatarSnap.val() === 'string' ? (avatarSnap.val() as string) : null;
      return jsonRes(200, { dataUrl }, echo, { 'Cache-Control': 'public, max-age=300' });
    }

    const memberMatch = /^\/members\/([^/]+)$/.exec(routePath);
    if (method === 'GET' && memberMatch) {
      if (!configured || !adminDb) {
        return jsonRes(503, { error: 'Firebase Admin SDK is not configured on Netlify yet.' }, echo);
      }
      const uid = decodeURIComponent(memberMatch[1]).trim();
      if (!uid || /[.#$[\]/]/.test(uid)) {
        return jsonRes(400, { error: 'Invalid member ID.' }, echo);
      }
      const snap = await adminDb.ref(`publicProfiles/${uid}`).once('value');
      if (!snap.exists()) {
        return jsonRes(404, { error: 'Member not found.' }, echo);
      }
      const profile = snap.val() as Partial<PublicProfileRecord>;
      if (profile.accountStatus !== 'active' || profile.emailVerified !== true) {
        return jsonRes(404, { error: 'Member not found.' }, echo);
      }
      return jsonRes(200, { member: sanitizePublicMember(uid, profile) }, echo, {
        'Cache-Control': 'public, max-age=30',
      });
    }

    // Public real-time chat online status
    if (method === 'GET' && routePath === '/chat/status') {
      if (!configured || !adminDb) {
        return jsonRes(503, { error: 'Firebase Admin SDK is not configured on Netlify yet.' }, echo);
      }
      const now = Date.now();
      const [queueSnap, activeSnap] = await Promise.all([
        adminDb.ref('matchState/queue').once('value'),
        adminDb.ref('matchState/active').once('value'),
      ]);
      const queue = (queueSnap.val() as Record<string, ChatQueueEntry> | null) ?? {};
      const active = (activeSnap.val() as Record<string, ChatActiveEntry> | null) ?? {};
      const uniqueOnline = new Set<string>();
      let searchingCount = 0;
      for (const [entryUid, entry] of Object.entries(queue)) {
        if (
          entry &&
          typeof entry.lastHeartbeatAt === 'number' &&
          typeof entry.expiresAt === 'number' &&
          now - entry.lastHeartbeatAt <= CHAT_QUEUE_STALE_MS &&
          now < entry.expiresAt
        ) {
          uniqueOnline.add(entryUid);
          searchingCount += 1;
        }
      }
      for (const [entryUid, entry] of Object.entries(active)) {
        if (entry && typeof entry.lastHeartbeatAt === 'number' && now - entry.lastHeartbeatAt <= CHAT_ACTIVE_STALE_MS) {
          uniqueOnline.add(entryUid);
        }
      }
      return jsonRes(200, { onlineCount: uniqueOnline.size, searchingCount }, echo, {
        'Cache-Control': 'no-store',
      });
    }

    // Public real-time Guest Chat online status (isolated from Member Chat)
    if (method === 'GET' && routePath === '/guest-chat/status') {
      if (!configured || !adminDb) {
        return jsonRes(503, { error: 'Firebase Admin SDK is not configured on Netlify yet.' }, echo);
      }
      const now = Date.now();
      const [queueSnap, activeSnap] = await Promise.all([
        adminDb.ref('guestMatchState/queue').once('value'),
        adminDb.ref('guestMatchState/active').once('value'),
      ]);
      const queue = (queueSnap.val() as Record<string, GuestQueueEntry> | null) ?? {};
      const active = (activeSnap.val() as Record<string, GuestActiveEntry> | null) ?? {};
      const uniqueOnline = new Set<string>();
      let searchingCount = 0;
      for (const [entryUid, entry] of Object.entries(queue)) {
        if (
          entry &&
          typeof entry.lastHeartbeatAt === 'number' &&
          typeof entry.expiresAt === 'number' &&
          now - entry.lastHeartbeatAt <= GUEST_QUEUE_STALE_MS &&
          now < entry.expiresAt
        ) {
          uniqueOnline.add(entryUid);
          searchingCount += 1;
        }
      }
      for (const [entryUid, entry] of Object.entries(active)) {
        if (entry && typeof entry.lastHeartbeatAt === 'number' && now - entry.lastHeartbeatAt <= GUEST_ACTIVE_STALE_MS) {
          uniqueOnline.add(entryUid);
        }
      }
      return jsonRes(200, { onlineCount: uniqueOnline.size, searchingCount }, echo, {
        'Cache-Control': 'no-store',
      });
    }

    // Isolated Anonymous Guest-to-Guest Chat endpoints
    if (routePath.startsWith('/guest-chat/')) {
      const guestAuth = await verifyGuestBearer(req, adminAuth);
      if (!guestAuth.user) {
        return jsonRes(guestAuth.status ?? 401, { error: guestAuth.error ?? 'Guest session token required.', code: 'AUTH_REQUIRED' }, echo);
      }
      if (!configured || !adminDb) {
        return jsonRes(503, { error: 'Firebase Admin SDK is not configured on Netlify yet.', code: 'ADMIN_NOT_CONFIGURED' }, echo);
      }
      const guestUid = guestAuth.user.uid;

      try {
        if (method === 'POST' && routePath === '/guest-chat/start') {
          const body = (await readJsonBody(req)) ?? {};
          const isNext = body.reason === 'next';
          const result = await tryMatchGuest(adminDb, guestUid, undefined, true, isNext ? 'skipped' : 'partner_left');
          return jsonRes(200, result, echo);
        }

        if (method === 'POST' && routePath === '/guest-chat/heartbeat') {
          const now = Date.now();
          const body = (await readJsonBody(req)) ?? {};
          const sinceTs = typeof body.since === 'number' && Number.isFinite(body.since) ? body.since : undefined;

          const [activeSnap, pointerSnap] = await Promise.all([
            adminDb.ref(`guestMatchState/active/${guestUid}`).once('value'),
            adminDb.ref(`guestUserActiveRoom/${guestUid}`).once('value'),
          ]);
          const active = activeSnap.val() as GuestActiveEntry | null;
          const pointer = pointerSnap.val() as GuestRoomPointer | null;

          if (pointer?.status === 'ended') {
            await adminDb.ref().update({
              [`guestMatchState/active/${guestUid}`]: null,
              [`guestUserActiveRoom/${guestUid}`]: null,
            });
            return jsonRes(200, { status: 'ended', endReason: pointer.endReason ?? 'partner_left' }, echo);
          }

          if (active?.roomId) {
            const [roomStatusSnap, partnerActiveSnap, messagesSnap, typingSnap] = await Promise.all([
              adminDb.ref(`guestChatRooms/${active.roomId}/status`).once('value'),
              adminDb.ref(`guestMatchState/active/${active.partnerId}`).once('value'),
              adminDb.ref(`guestChatRooms/${active.roomId}/messages`).limitToLast(100).once('value'),
              active.partnerId
                ? adminDb.ref(`guestChatRooms/${active.roomId}/typing/${active.partnerId}`).once('value')
                : Promise.resolve(null),
            ]);
            const roomStatus = roomStatusSnap.val() as string | null;
            const partnerActive = partnerActiveSnap.val() as GuestActiveEntry | null;
            if (roomStatus !== 'active') {
              const endReasonSnap = await adminDb.ref(`guestChatRooms/${active.roomId}/endReason`).once('value');
              await adminDb.ref().update({
                [`guestMatchState/active/${guestUid}`]: null,
                [`guestUserActiveRoom/${guestUid}`]: null,
              });
              return jsonRes(200, {
                status: 'ended',
                endReason: typeof endReasonSnap.val() === 'string' ? (endReasonSnap.val() as string) : 'partner_left',
              }, echo);
            }
            if (
              !partnerActive ||
              typeof partnerActive.lastHeartbeatAt !== 'number' ||
              now - partnerActive.lastHeartbeatAt > GUEST_ACTIVE_STALE_MS
            ) {
              const lockToken = await acquireGuestLock(adminDb);
              if (!lockToken) {
                throw new QueueBusyError();
              }
              try {
                await closeActiveGuestRoom(adminDb, guestUid, 'partner_disconnected');
              } finally {
                await releaseGuestLock(adminDb, lockToken);
              }
              return jsonRes(200, { status: 'ended', endReason: 'partner_disconnected' }, echo);
            }
            await adminDb.ref(`guestMatchState/active/${guestUid}/lastHeartbeatAt`).set(now);
            return jsonRes(200, {
              status: 'connected',
              roomId: active.roomId,
              partnerLabel: 'Stranger',
              startedAt: pointer?.startedAt ?? active.joinedAt,
              messages: mapGuestMessages(
                messagesSnap.val() as Record<string, { senderId?: string; text?: string; createdAt?: number }> | null,
                guestUid,
                sinceTs
              ),
              partnerTyping: typingSnap ? typingSnap.val() === true : false,
            }, echo);
          }

          const queueSnap = await adminDb.ref('guestMatchState/queue').once('value');
          const allQueue = (queueSnap.val() as Record<string, GuestQueueEntry> | null) ?? {};
          const queueEntry = allQueue[guestUid];
          if (!queueEntry) {
            return jsonRes(200, { status: 'idle' }, echo);
          }
          if (now >= queueEntry.expiresAt) {
            await adminDb.ref(`guestMatchState/queue/${guestUid}`).set(null);
            return jsonRes(200, {
              status: 'timeout',
              message: 'No strangers are available right now. Please try again later.',
            }, echo);
          }

          const hasOtherLiveCandidate = Object.entries(allQueue).some(
            ([cid, entry]) =>
              cid !== guestUid &&
              entry &&
              typeof entry.lastHeartbeatAt === 'number' &&
              typeof entry.expiresAt === 'number' &&
              now - entry.lastHeartbeatAt <= GUEST_QUEUE_STALE_MS &&
              now < entry.expiresAt
          );

          if (!hasOtherLiveCandidate) {
            const tx = await adminDb
              .ref(`guestMatchState/queue/${guestUid}`)
              .transaction((current: GuestQueueEntry | null) => {
                if (!current || typeof current.joinedAt !== 'number') return;
                return { ...current, lastHeartbeatAt: now };
              });
            if (tx.committed) {
              return jsonRes(200, {
                status: 'searching',
                joinedAt: queueEntry.joinedAt,
                expiresAt: queueEntry.expiresAt,
              }, echo);
            }
            const [recheckActiveSnap, recheckPointerSnap] = await Promise.all([
              adminDb.ref(`guestMatchState/active/${guestUid}`).once('value'),
              adminDb.ref(`guestUserActiveRoom/${guestUid}`).once('value'),
            ]);
            const recheckActive = recheckActiveSnap.val() as GuestActiveEntry | null;
            const recheckPointer = recheckPointerSnap.val() as GuestRoomPointer | null;
            if (recheckActive?.roomId && recheckPointer?.status === 'active') {
              const snapshot = await readGuestRoomSnapshot(
                adminDb,
                recheckActive.roomId,
                guestUid,
                recheckActive.partnerId
              );
              return jsonRes(200, {
                status: 'connected',
                roomId: recheckActive.roomId,
                partnerLabel: 'Stranger',
                startedAt: recheckPointer.startedAt ?? recheckActive.joinedAt ?? now,
                messages: snapshot.messages,
                partnerTyping: snapshot.partnerTyping,
              }, echo);
            }
            return jsonRes(200, { status: 'idle' }, echo);
          }

          const result = await tryMatchGuest(adminDb, guestUid, queueEntry.excludeId, false);
          return jsonRes(200, result, echo);
        }

        if (method === 'POST' && routePath === '/guest-chat/message') {
          const now = Date.now();
          const body = (await readJsonBody(req)) ?? {};
          if (typeof body.text !== 'string') {
            return jsonRes(400, { error: 'Message text is required.', code: 'BAD_REQUEST' }, echo);
          }
          const text = body.text.trim();
          if (!text || text.length > GUEST_MSG_MAX_LEN) {
            return jsonRes(400, { error: 'Message must be between 1 and 1000 characters.', code: 'BAD_REQUEST' }, echo);
          }
          const activeSnap = await adminDb.ref(`guestMatchState/active/${guestUid}`).once('value');
          const active = activeSnap.val() as GuestActiveEntry | null;
          if (!active?.roomId) {
            return jsonRes(409, { error: 'You are not in an active guest chat session.', code: 'NOT_IN_ROOM' }, echo);
          }
          const [statusSnap, participantSnap] = await Promise.all([
            adminDb.ref(`guestChatRooms/${active.roomId}/status`).once('value'),
            adminDb.ref(`guestChatRooms/${active.roomId}/participants/${guestUid}`).once('value'),
          ]);
          if (statusSnap.val() !== 'active' || participantSnap.val() !== true) {
            return jsonRes(403, { error: 'This guest chat session has ended.', code: 'ROOM_ENDED' }, echo);
          }
          const quota = await consumeGuestMessageQuota(adminDb, guestUid, now);
          if (quota === 'gap') {
            return jsonRes(429, { error: 'Please slow down slightly between messages.', code: 'RATE_LIMIT' }, echo);
          }
          if (quota === 'window') {
            return jsonRes(429, { error: 'Sending messages too quickly. Please wait a moment.', code: 'RATE_LIMIT' }, echo);
          }
          const msgId = adminDb.ref(`guestChatRooms/${active.roomId}/messages`).push().key!;
          await adminDb.ref().update({
            [`guestChatRooms/${active.roomId}/messages/${msgId}`]: {
              senderId: guestUid,
              text,
              createdAt: now,
            },
            [`guestChatRooms/${active.roomId}/typing/${guestUid}`]: false,
            [`guestMatchState/active/${guestUid}/lastHeartbeatAt`]: now,
            [`guestMatchState/active/${guestUid}/lastMessageAt`]: now,
          });
          return jsonRes(201, {
            message: { id: msgId, isMe: true, text, createdAt: now },
          }, echo);
        }

        if (method === 'POST' && routePath === '/guest-chat/typing') {
          const body = (await readJsonBody(req)) ?? {};
          const typing = Boolean(body.typing);
          const activeSnap = await adminDb.ref(`guestMatchState/active/${guestUid}`).once('value');
          const active = activeSnap.val() as GuestActiveEntry | null;
          if (active?.roomId) {
            const statusSnap = await adminDb.ref(`guestChatRooms/${active.roomId}/status`).once('value');
            if (statusSnap.val() === 'active') {
              await adminDb.ref(`guestChatRooms/${active.roomId}/typing/${guestUid}`).set(typing);
            }
          }
          return jsonRes(200, { ok: true }, echo);
        }

        if (method === 'POST' && routePath === '/guest-chat/leave') {
          const body = (await readJsonBody(req)) ?? {};
          const endReason =
            body.reason === 'disconnect'
              ? 'partner_disconnected'
              : body.reason === 'next'
                ? 'skipped'
                : 'partner_left';
          const lockToken = await acquireGuestLock(adminDb);
          if (!lockToken) {
            throw new QueueBusyError('Unable to leave guest chat right now. Please try again.');
          }
          try {
            await adminDb.ref(`guestMatchState/queue/${guestUid}`).set(null);
            await closeActiveGuestRoom(adminDb, guestUid, endReason);
          } finally {
            await releaseGuestLock(adminDb, lockToken);
          }
          return jsonRes(200, { ok: true, status: 'idle' }, echo);
        }

        return jsonRes(404, { error: 'Guest chat endpoint not found.', code: 'NOT_FOUND' }, echo);
      } catch (err) {
        return classifyChatErrorResponse(
          `guest-chat ${method} ${routePath}`,
          err,
          'Unable to complete that guest chat request right now.',
          echo
        );
      }
    }

    // Authenticated member endpoints (anonymous guest tokens are rejected inside verifyBearer)
    const authRes = await verifyBearer(req, adminAuth);
    if (!authRes.user) {
      return jsonRes(authRes.status ?? 401, { error: authRes.error ?? 'Authentication required.' }, echo);
    }
    const user = authRes.user;
    const uid = user.uid;

    if (method === 'GET' && routePath === '/auth/me') {
      return jsonRes(200, {
        uid,
        email: user.email ?? null,
        emailVerified: Boolean(user.email_verified),
        isAdmin: user.admin === true,
      }, echo);
    }

    if (method === 'GET' && routePath === '/admin/check') {
      if (user.admin !== true) {
        return jsonRes(403, { error: 'Administrator privileges required.' }, echo);
      }
      return jsonRes(200, { ok: true, uid, role: 'admin' }, echo);
    }

    if (!configured || !adminDb) {
      return jsonRes(503, { error: 'Firebase Admin SDK is not configured on Netlify yet.' }, echo);
    }

    // GET /api/profile/me
    if (method === 'GET' && routePath === '/profile/me') {
      const tokenEmailVerified = Boolean(user.email_verified);
      const tokenEmail = user.email ?? '';
      const [pubSnap, privSnap, avatarSnap] = await Promise.all([
        adminDb.ref(`publicProfiles/${uid}`).once('value'),
        adminDb.ref(`privateProfiles/${uid}`).once('value'),
        adminDb.ref(`avatars/${uid}/dataUrl`).once('value'),
      ]);

      if (!pubSnap.exists()) {
        if (tokenEmailVerified) {
          const rawDisplay =
            typeof user.name === 'string' && user.name.trim()
              ? user.name.trim()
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
          return jsonRes(200, {
            exists: true,
            uid,
            email: tokenEmail,
            emailVerified: true,
            publicProfile: autoPublic,
            privateProfile: autoPrivate,
            avatarDataUrl: null,
          }, echo);
        }

        return jsonRes(200, { exists: false, email: tokenEmail, emailVerified: tokenEmailVerified }, echo);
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

      if (publicProfile.emailVerified !== tokenEmailVerified) {
        publicProfile.emailVerified = tokenEmailVerified;
        await adminDb.ref(`publicProfiles/${uid}/emailVerified`).set(tokenEmailVerified);
      }
      if (tokenEmail && privateProfile.email !== tokenEmail) {
        privateProfile.email = tokenEmail;
        await adminDb.ref(`privateProfiles/${uid}/email`).set(tokenEmail);
      }

      return jsonRes(200, {
        exists: true,
        uid,
        email: tokenEmail,
        emailVerified: tokenEmailVerified,
        publicProfile,
        privateProfile: {
          ...privateProfile,
          settings: normalizeSettings(privateProfile.settings, DEFAULT_SETTINGS),
        },
        avatarDataUrl: typeof avatarSnap.val() === 'string' ? (avatarSnap.val() as string) : null,
      }, echo);
    }

    // POST /api/profile/init
    if (method === 'POST' && routePath === '/profile/init') {
      const body = await readJsonBody(req);
      if (!body) return jsonRes(413, { error: 'Invalid or oversized request payload.' }, echo);

      const existingSnap = await adminDb.ref(`publicProfiles/${uid}`).once('value');
      if (existingSnap.exists()) {
        const existingPub = existingSnap.val() as PublicProfileRecord;
        const [existingPrivSnap, avatarSnap] = await Promise.all([
          adminDb.ref(`privateProfiles/${uid}`).once('value'),
          adminDb.ref(`avatars/${uid}/dataUrl`).once('value'),
        ]);
        return jsonRes(200, {
          created: false,
          uid,
          publicProfile: existingPub,
          privateProfile: existingPrivSnap.val() ?? null,
          avatarDataUrl: typeof avatarSnap.val() === 'string' ? (avatarSnap.val() as string) : null,
        }, echo);
      }

      const fullName = sanitizeText(body.fullName, 80);
      const country = sanitizeText(body.country, 60);
      const countryCode = sanitizeCountryCode(body.countryCode);
      const city = sanitizeText(body.city, 60);
      const homeDistrict = sanitizeText(body.homeDistrict, 60);
      const aboutMe = sanitizeText(body.aboutMe, 280);

      if (fullName.length < 2) {
        return jsonRes(400, { error: 'Full name must be at least 2 characters.' }, echo);
      }
      if (!country || !countryCode) {
        return jsonRes(400, { error: 'Please select a valid current country.' }, echo);
      }
      if (!city) {
        return jsonRes(400, { error: 'Please select a valid current city.' }, echo);
      }
      if (!homeDistrict) {
        return jsonRes(400, { error: 'Please select your home district in Bangladesh.' }, echo);
      }

      let validAvatarDataUrl: string | null = null;
      if (body.avatarDataUrl !== undefined && body.avatarDataUrl !== null && body.avatarDataUrl !== '') {
        const check = validateAvatarDataUrl(body.avatarDataUrl);
        if (!check.ok) return jsonRes(400, { error: check.error }, echo);
        validAvatarDataUrl = check.dataUrl;
      }

      const now = Date.now();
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
        emailVerified: Boolean(user.email_verified),
      };
      const privateProfile: PrivateProfileRecord = {
        email: user.email ?? '',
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
        updates[`avatars/${uid}`] = { dataUrl: validAvatarDataUrl, updatedAt: now };
      }

      await adminDb.ref().update(updates);
      await recomputeCountryAndGlobalStats(adminDb, [countryCode]);

      return jsonRes(201, {
        created: true,
        uid,
        publicProfile,
        privateProfile,
        avatarDataUrl: validAvatarDataUrl,
      }, echo);
    }

    // PUT /api/profile/me
    if (method === 'PUT' && routePath === '/profile/me') {
      const body = await readJsonBody(req);
      if (!body) return jsonRes(413, { error: 'Invalid or oversized request payload.' }, echo);

      const [pubSnap, privSnap] = await Promise.all([
        adminDb.ref(`publicProfiles/${uid}`).once('value'),
        adminDb.ref(`privateProfiles/${uid}`).once('value'),
      ]);

      if (!pubSnap.exists()) {
        return jsonRes(404, { error: 'Profile not found. Please initialize your profile first.' }, echo);
      }
      const existingPub = pubSnap.val() as PublicProfileRecord;
      if (existingPub.accountStatus === 'suspended') {
        return jsonRes(403, { error: 'Suspended accounts cannot modify profile details.' }, echo);
      }

      const existingPriv = (privSnap.val() as PrivateProfileRecord | null) ?? {
        email: user.email ?? '',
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
        return jsonRes(400, { error: 'Full name must be at least 2 characters.' }, echo);
      }
      if (!country || !countryCode || !city || !homeDistrict) {
        return jsonRes(400, { error: 'Country, city, and home district are required.' }, echo);
      }

      const now = Date.now();
      const oldCountryCode = existingPub.countryCode;
      const oldPublicDistrict = existingPub.homeDistrict;
      const emailVerified = Boolean(user.email_verified);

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
        [`privateProfiles/${uid}/email`]: user.email ?? existingPriv.email,
      };

      if (oldCountryCode && oldCountryCode !== countryCode) {
        updates[`indexes/byCountry/${oldCountryCode}/${uid}`] = null;
      }
      updates[`indexes/byCountry/${countryCode}/${uid}`] = true;

      if (oldPublicDistrict && oldPublicDistrict !== homeDistrict) {
        updates[`indexes/byDistrict/${sanitizeKey(oldPublicDistrict)}/${uid}`] = null;
      }
      updates[`indexes/byDistrict/${sanitizeKey(homeDistrict)}/${uid}`] = true;

      await adminDb.ref().update(updates);
      if (oldCountryCode !== countryCode) {
        await recomputeCountryAndGlobalStats(adminDb, [oldCountryCode, countryCode]);
      }

      return jsonRes(200, {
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
          email: user.email ?? existingPriv.email,
          updatedAt: now,
          settings,
        },
      }, echo);
    }

    // PUT /api/profile/settings
    if (method === 'PUT' && routePath === '/profile/settings') {
      const body = await readJsonBody(req);
      if (!body) return jsonRes(413, { error: 'Invalid or oversized request payload.' }, echo);

      const [pubSnap, privSnap] = await Promise.all([
        adminDb.ref(`publicProfiles/${uid}`).once('value'),
        adminDb.ref(`privateProfiles/${uid}`).once('value'),
      ]);

      if (!pubSnap.exists()) return jsonRes(404, { error: 'Profile not found.' }, echo);
      const existingPub = pubSnap.val() as PublicProfileRecord;
      if (existingPub.accountStatus === 'suspended') {
        return jsonRes(403, { error: 'Suspended accounts cannot modify settings.' }, echo);
      }

      const existingPriv = (privSnap.val() as PrivateProfileRecord | null) ?? {
        email: user.email ?? '',
        homeDistrict: existingPub.homeDistrict ?? '',
        locationCheckStatus: 'pending' as const,
        createdAt: existingPub.joinedAt,
        updatedAt: Date.now(),
        settings: DEFAULT_SETTINGS,
      };

      const nextSettings = normalizeSettings(
        body,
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
      return jsonRes(200, {
        settings: nextSettings,
        homeDistrictVisible: nextSettings.showHomeDistrict,
      }, echo);
    }

    // PUT /api/profile/avatar
    if (method === 'PUT' && routePath === '/profile/avatar') {
      const body = await readJsonBody(req);
      if (!body) return jsonRes(413, { error: 'Invalid or oversized request payload.' }, echo);

      const pubSnap = await adminDb.ref(`publicProfiles/${uid}`).once('value');
      if (!pubSnap.exists()) {
        return jsonRes(404, { error: 'Profile not found. Save your profile first.' }, echo);
      }
      const existingPub = pubSnap.val() as PublicProfileRecord;
      if (existingPub.accountStatus === 'suspended') {
        return jsonRes(403, { error: 'Suspended accounts cannot change profile pictures.' }, echo);
      }

      const check = validateAvatarDataUrl(body.dataUrl);
      if (!check.ok) return jsonRes(400, { error: check.error }, echo);

      const now = Date.now();
      await adminDb.ref().update({
        [`avatars/${uid}`]: { dataUrl: check.dataUrl, updatedAt: now },
        [`publicProfiles/${uid}/hasAvatar`]: true,
      });

      return jsonRes(200, { ok: true, hasAvatar: true, updatedAt: now }, echo);
    }

    // DELETE /api/profile/avatar
    if (method === 'DELETE' && routePath === '/profile/avatar') {
      const pubSnap = await adminDb.ref(`publicProfiles/${uid}`).once('value');
      if (!pubSnap.exists()) return jsonRes(404, { error: 'Profile not found.' }, echo);
      const existingPub = pubSnap.val() as PublicProfileRecord;
      if (existingPub.accountStatus === 'suspended') {
        return jsonRes(403, { error: 'Suspended accounts cannot modify profile pictures.' }, echo);
      }

      await adminDb.ref().update({
        [`avatars/${uid}`]: null,
        [`publicProfiles/${uid}/hasAvatar`]: false,
      });

      return jsonRes(200, { ok: true, hasAvatar: false }, echo);
    }

    // POST /api/profile/sync-email-verified
    if (method === 'POST' && routePath === '/profile/sync-email-verified') {
      if (!user.email_verified) {
        return jsonRes(403, { error: 'Please verify your email address first.' }, echo);
      }
      const pubSnap = await adminDb.ref(`publicProfiles/${uid}`).once('value');
      if (pubSnap.exists()) {
        await adminDb.ref().update({
          [`publicProfiles/${uid}/emailVerified`]: true,
          [`privateProfiles/${uid}/email`]: user.email ?? '',
          [`privateProfiles/${uid}/updatedAt`]: Date.now(),
        });
      }
      return jsonRes(200, { ok: true, emailVerified: true }, echo);
    }

    // Member Random Chat endpoints (strictly separated from Guest Chat)
    if (routePath.startsWith('/chat/')) {
      try {
        // POST /api/chat/start
        if (method === 'POST' && routePath === '/chat/start') {
          if (!user.email_verified) {
            return jsonRes(403, { error: 'Please verify your email address to use Random Chat.', code: 'EMAIL_UNVERIFIED' }, echo);
          }
          const pubSnap = await adminDb.ref(`publicProfiles/${uid}`).once('value');
          const profile = pubSnap.val() as Partial<PublicProfileRecord> | null;
          if (!profile) {
            return jsonRes(403, { error: 'Please complete your profile before starting Random Chat.', code: 'PROFILE_INCOMPLETE' }, echo);
          }
          if (profile.accountStatus !== 'active') {
            return jsonRes(403, { error: 'Suspended accounts cannot use Random Chat.', code: 'ACCOUNT_SUSPENDED' }, echo);
          }
          if (profile.emailVerified !== true) {
            await adminDb.ref(`publicProfiles/${uid}/emailVerified`).set(true);
            profile.emailVerified = true;
          }
          const body = (await readJsonBody(req)) ?? {};
          const excludeId =
            typeof body.excludeId === 'string' && body.excludeId.trim() ? body.excludeId.trim() : undefined;
          const result = await tryMatchChatUser(
            adminDb,
            uid,
            profile,
            excludeId,
            true,
            body.reason === 'next' ? 'skipped' : 'partner_left'
          );
          return jsonRes(200, result, echo);
        }

        // POST /api/chat/heartbeat
        if (method === 'POST' && routePath === '/chat/heartbeat') {
          const now = Date.now();
          const [activeSnap, pointerSnap] = await Promise.all([
            adminDb.ref(`matchState/active/${uid}`).once('value'),
            adminDb.ref(`userActiveRoom/${uid}`).once('value'),
          ]);
          const active = activeSnap.val() as ChatActiveEntry | null;
          const pointer = pointerSnap.val() as {
            roomId?: string;
            status?: string;
            endReason?: string;
            partner?: SanitizedChatPartner;
            startedAt?: number;
          } | null;

          if (pointer?.status === 'ended') {
            await adminDb.ref().update({
              [`matchState/active/${uid}`]: null,
              [`userActiveRoom/${uid}`]: null,
            });
            return jsonRes(200, { status: 'ended', endReason: pointer.endReason ?? 'partner_left' }, echo);
          }

          if (active?.roomId) {
            const [roomStatusSnap, partnerActiveSnap] = await Promise.all([
              adminDb.ref(`chatRooms/${active.roomId}/status`).once('value'),
              adminDb.ref(`matchState/active/${active.partnerId}`).once('value'),
            ]);
            const roomStatus = roomStatusSnap.val() as string | null;
            const partnerActive = partnerActiveSnap.val() as ChatActiveEntry | null;
            if (roomStatus !== 'active') {
              const endReasonSnap = await adminDb.ref(`chatRooms/${active.roomId}/endReason`).once('value');
              await adminDb.ref().update({
                [`matchState/active/${uid}`]: null,
                [`userActiveRoom/${uid}`]: null,
              });
              return jsonRes(200, {
                status: 'ended',
                endReason: typeof endReasonSnap.val() === 'string' ? (endReasonSnap.val() as string) : 'partner_left',
              }, echo);
            }
            if (
              !partnerActive ||
              typeof partnerActive.lastHeartbeatAt !== 'number' ||
              now - partnerActive.lastHeartbeatAt > CHAT_ACTIVE_STALE_MS
            ) {
              const lockToken = await acquireChatLock(adminDb);
              if (!lockToken) {
                throw new QueueBusyError();
              }
              try {
                await closeActiveChatRoom(adminDb, uid, 'partner_disconnected');
              } finally {
                await releaseChatLock(adminDb, lockToken);
              }
              return jsonRes(200, { status: 'ended', endReason: 'partner_disconnected' }, echo);
            }
            await adminDb.ref(`matchState/active/${uid}/lastHeartbeatAt`).set(now);
            return jsonRes(200, {
              status: 'connected',
              roomId: active.roomId,
              partner: pointer?.partner ?? null,
              startedAt: pointer?.startedAt ?? active.joinedAt,
            }, echo);
          }

          const queueSnap = await adminDb.ref('matchState/queue').once('value');
          const allQueue = (queueSnap.val() as Record<string, ChatQueueEntry> | null) ?? {};
          const queueEntry = allQueue[uid];
          if (!queueEntry) {
            if (pointer?.status === 'active' && pointer.roomId && pointer.partner) {
              return jsonRes(200, {
                status: 'connected',
                roomId: pointer.roomId,
                partner: pointer.partner,
                startedAt: pointer.startedAt ?? now,
              }, echo);
            }
            return jsonRes(200, { status: 'idle' }, echo);
          }
          if (now >= queueEntry.expiresAt) {
            await adminDb.ref(`matchState/queue/${uid}`).set(null);
            return jsonRes(200, {
              status: 'timeout',
              message: 'No members are available right now. Please try again later.',
            }, echo);
          }

          const hasOtherLiveCandidate = Object.entries(allQueue).some(
            ([cid, entry]) =>
              cid !== uid &&
              entry &&
              typeof entry.lastHeartbeatAt === 'number' &&
              typeof entry.expiresAt === 'number' &&
              now - entry.lastHeartbeatAt <= CHAT_QUEUE_STALE_MS &&
              now < entry.expiresAt
          );

          if (!hasOtherLiveCandidate) {
            const tx = await adminDb
              .ref(`matchState/queue/${uid}`)
              .transaction((current: ChatQueueEntry | null) => {
                if (!current || typeof current.joinedAt !== 'number') return;
                return { ...current, lastHeartbeatAt: now };
              });
            if (tx.committed) {
              return jsonRes(200, {
                status: 'searching',
                joinedAt: queueEntry.joinedAt,
                expiresAt: queueEntry.expiresAt,
              }, echo);
            }
            const recheckPointerSnap = await adminDb.ref(`userActiveRoom/${uid}`).once('value');
            const recheckPointer = recheckPointerSnap.val() as {
              roomId?: string;
              status?: string;
              partner?: SanitizedChatPartner;
              startedAt?: number;
            } | null;
            if (recheckPointer?.status === 'active' && recheckPointer.roomId && recheckPointer.partner) {
              return jsonRes(200, {
                status: 'connected',
                roomId: recheckPointer.roomId,
                partner: recheckPointer.partner,
                startedAt: recheckPointer.startedAt ?? now,
              }, echo);
            }
            return jsonRes(200, { status: 'idle' }, echo);
          }

          const pubSnap = await adminDb.ref(`publicProfiles/${uid}`).once('value');
          const profile = pubSnap.val() as Partial<PublicProfileRecord> | null;
          if (!isEligibleChatProfile(profile)) {
            await adminDb.ref(`matchState/queue/${uid}`).set(null);
            return jsonRes(403, { error: 'Account is not eligible for Random Chat.', code: 'NOT_ELIGIBLE' }, echo);
          }
          const result = await tryMatchChatUser(adminDb, uid, profile!, queueEntry.excludeId, false);
          return jsonRes(200, result, echo);
        }

        // POST /api/chat/leave
        if (method === 'POST' && routePath === '/chat/leave') {
          const body = (await readJsonBody(req)) ?? {};
          const endReason =
            body.reason === 'disconnect'
              ? 'partner_disconnected'
              : body.reason === 'next'
                ? 'skipped'
                : 'partner_left';
          const lockToken = await acquireChatLock(adminDb);
          if (!lockToken) {
            throw new QueueBusyError('Unable to leave chat right now. Please try again.');
          }
          try {
            await adminDb.ref(`matchState/queue/${uid}`).set(null);
            await closeActiveChatRoom(adminDb, uid, endReason);
          } finally {
            await releaseChatLock(adminDb, lockToken);
          }
          return jsonRes(200, { ok: true, status: 'idle' }, echo);
        }
      } catch (err) {
        return classifyChatErrorResponse(
          `chat ${method} ${routePath}`,
          err,
          'Unable to complete that chat request right now.',
          echo
        );
      }
    }

    return jsonRes(404, { error: 'API endpoint not found.' }, echo);
  } catch (err) {
    console.error(`[api ${method} ${routePath}]`, err instanceof Error ? err.message : 'unknown');
    return jsonRes(500, { error: 'Unable to complete the request right now.', code: 'SERVER_ERROR' }, echo);
  }
};

export const config = {
  path: '/api/*',
};
