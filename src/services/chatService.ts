import { getIdToken } from 'firebase/auth';
import {
  limitToLast,
  onDisconnect,
  onValue,
  push,
  query,
  ref,
  serverTimestamp,
  set,
  type Unsubscribe,
} from 'firebase/database';
import { API_BASE_URL, auth, isFirebaseConfigured, rtdb } from '../lib/firebase';
import { authenticatedApiFetch } from './authService';

export interface ChatPartner {
  id: string;
  fullName: string;
  country: string;
  countryCode: string;
  city: string;
  homeDistrict?: string;
  avatarTone: string;
  hasAvatar?: boolean;
  verificationStatus: 'verified' | 'pending' | 'unverified';
}

export interface LiveChatMessage {
  id: string;
  senderId: string;
  text: string;
  createdAt: number;
}

export interface ChatStatusResponse {
  onlineCount: number;
  searchingCount: number;
}

export type ChatMatchResponse =
  | { status: 'connected'; roomId: string; partner: ChatPartner; startedAt: number }
  | { status: 'searching'; joinedAt: number; expiresAt: number }
  | { status: 'timeout'; message: string }
  | { status: 'ended'; endReason: string }
  | { status: 'idle' };

export interface UserActiveRoomRecord {
  roomId?: string;
  partnerId?: string;
  status?: 'active' | 'ended';
  endReason?: string;
  partner?: ChatPartner;
  startedAt?: number;
  updatedAt?: number;
}

export type ChatErrorKind =
  | 'network'
  | 'timeout'
  | 'auth'
  | 'forbidden'
  | 'rate_limit'
  | 'server_busy'
  | 'server';

export class ChatApiError extends Error {
  readonly kind: ChatErrorKind;
  readonly status?: number;
  readonly code?: string;
  readonly retryable: boolean;

  constructor(
    message: string,
    kind: ChatErrorKind,
    options?: { status?: number; code?: string; retryable?: boolean }
  ) {
    super(message);
    this.name = 'ChatApiError';
    this.kind = kind;
    this.status = options?.status;
    this.code = options?.code;
    this.retryable =
      options?.retryable ??
      (kind === 'network' || kind === 'timeout' || kind === 'server_busy' || kind === 'server');
  }
}

const CHAT_REQUEST_TIMEOUT_MS = 12000;

async function memberChatFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const run = async (forceRefresh: boolean): Promise<Response> => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), CHAT_REQUEST_TIMEOUT_MS);
    try {
      if (forceRefresh && isFirebaseConfigured && auth?.currentUser && !auth.currentUser.isAnonymous) {
        const freshToken = await getIdToken(auth.currentUser, true);
        const headers = new Headers(init.headers);
        headers.set('Authorization', `Bearer ${freshToken}`);
        if (init.body && !headers.has('Content-Type')) {
          headers.set('Content-Type', 'application/json');
        }
        return await fetch(`${API_BASE_URL}${path}`, { ...init, headers, signal: controller.signal });
      }
      return await authenticatedApiFetch(path, { ...init, signal: controller.signal });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new ChatApiError(
          'The server took too long to respond. Please try again.',
          'timeout',
          { retryable: true }
        );
      }
      throw new ChatApiError(
        'Connection interrupted. Please check your internet connection.',
        'network',
        { retryable: true }
      );
    } finally {
      window.clearTimeout(timer);
    }
  };

  const res = await run(false);
  if (res.status === 401 && isFirebaseConfigured && auth?.currentUser && !auth.currentUser.isAnonymous) {
    return run(true);
  }
  return res;
}

async function readJson<T>(res: Response, fallbackError: string): Promise<T> {
  let body: Record<string, unknown> = {};
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    // Non-JSON error response
  }
  if (!res.ok) {
    const rawMsg = typeof body.error === 'string' && body.error.trim() ? body.error.trim() : '';
    const code = typeof body.code === 'string' ? body.code : undefined;
    const isGenericInternal = rawMsg.toLowerCase() === 'internal server error.';

    if (res.status === 401) {
      throw new ChatApiError(
        'Your session expired. Please sign in again to continue.',
        'auth',
        { status: res.status, code, retryable: false }
      );
    }
    if (res.status === 403) {
      throw new ChatApiError(rawMsg || fallbackError, 'forbidden', {
        status: res.status,
        code,
        retryable: false,
      });
    }
    if (res.status === 429) {
      throw new ChatApiError(
        rawMsg || 'Too many requests. Please wait a moment and try again.',
        'rate_limit',
        { status: res.status, code, retryable: true }
      );
    }
    if (res.status === 502 || res.status === 503 || res.status === 504) {
      throw new ChatApiError(
        !isGenericInternal && rawMsg
          ? rawMsg
          : 'Random Chat is briefly busy. Please try again in a moment.',
        'server_busy',
        { status: res.status, code, retryable: true }
      );
    }
    throw new ChatApiError(
      !isGenericInternal && rawMsg ? rawMsg : fallbackError,
      'server',
      { status: res.status, code, retryable: true }
    );
  }
  return body as T;
}

export const chatService = {
  async getLiveStatus(): Promise<ChatStatusResponse | null> {
    if (!isFirebaseConfigured) return null;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), CHAT_REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(`${API_BASE_URL}/api/chat/status`, {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const data = (await res.json()) as Partial<ChatStatusResponse>;
      return {
        onlineCount: typeof data.onlineCount === 'number' ? data.onlineCount : 0,
        searchingCount: typeof data.searchingCount === 'number' ? data.searchingCount : 0,
      };
    } catch {
      return null;
    } finally {
      window.clearTimeout(timer);
    }
  },

  async startMatch(excludeId?: string, reason?: 'start' | 'next'): Promise<ChatMatchResponse> {
    const res = await memberChatFetch('/api/chat/start', {
      method: 'POST',
      body: JSON.stringify({
        ...(excludeId ? { excludeId } : {}),
        ...(reason ? { reason } : {}),
      }),
    });
    return readJson<ChatMatchResponse>(
      res,
      'Random Chat is temporarily busy. Please try again in a moment.'
    );
  },

  async heartbeat(): Promise<ChatMatchResponse> {
    const res = await memberChatFetch('/api/chat/heartbeat', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    return readJson<ChatMatchResponse>(res, 'Unable to sync chat session.');
  },

  async leave(reason: 'leave' | 'disconnect' | 'next' = 'leave'): Promise<void> {
    try {
      await memberChatFetch('/api/chat/leave', {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
    } catch {
      // Best-effort cleanup; server stale-heartbeat pruner covers network drops
    }
  },

  // Fire-and-forget keepalive leave used on pagehide / tab close
  sendLeaveKeepalive(reason: 'disconnect' | 'leave' = 'disconnect'): void {
    if (!isFirebaseConfigured || !auth?.currentUser) return;
    getIdToken(auth.currentUser)
      .then((token) => {
        fetch(`${API_BASE_URL}/api/chat/leave`, {
          method: 'POST',
          keepalive: true,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ reason }),
        }).catch(() => {
          // Ignore network drop during unload
        });
      })
      .catch(() => {
        // Ignore token errors during unload
      });
  },

  subscribeUserActiveRoom(
    uid: string,
    callback: (record: UserActiveRoomRecord | null) => void
  ): Unsubscribe {
    if (!isFirebaseConfigured || !rtdb || !uid) return () => {};
    const roomRef = ref(rtdb, `userActiveRoom/${uid}`);
    return onValue(roomRef, (snap) => {
      callback(snap.exists() ? (snap.val() as UserActiveRoomRecord) : null);
    });
  },

  subscribeRoomStatus(
    roomId: string,
    callback: (status: { status: 'active' | 'ended'; endReason?: string } | null) => void
  ): Unsubscribe {
    if (!isFirebaseConfigured || !rtdb || !roomId) return () => {};
    const roomRef = ref(rtdb, `chatRooms/${roomId}/status`);
    const reasonRef = ref(rtdb, `chatRooms/${roomId}/endReason`);
    let latestStatus: 'active' | 'ended' = 'active';
    let latestReason: string | undefined;

    const unsubStatus = onValue(roomRef, (snap) => {
      if (!snap.exists()) {
        callback(null);
        return;
      }
      latestStatus = snap.val() === 'ended' ? 'ended' : 'active';
      callback({ status: latestStatus, endReason: latestReason });
    });
    const unsubReason = onValue(reasonRef, (snap) => {
      latestReason = typeof snap.val() === 'string' ? (snap.val() as string) : undefined;
      if (latestStatus === 'ended') {
        callback({ status: latestStatus, endReason: latestReason });
      }
    });

    return () => {
      unsubStatus();
      unsubReason();
    };
  },

  subscribeMessages(
    roomId: string,
    callback: (messages: LiveChatMessage[]) => void
  ): Unsubscribe {
    if (!isFirebaseConfigured || !rtdb || !roomId) return () => {};
    const messagesQuery = query(ref(rtdb, `chatRooms/${roomId}/messages`), limitToLast(100));
    return onValue(messagesQuery, (snap) => {
      if (!snap.exists()) {
        callback([]);
        return;
      }
      const raw = snap.val() as Record<string, { senderId?: string; text?: string; createdAt?: number }>;
      const list = Object.entries(raw)
        .filter(([, m]) => m && typeof m.text === 'string' && typeof m.senderId === 'string')
        .map(([id, m]) => ({
          id,
          senderId: m.senderId!,
          text: m.text!,
          createdAt: typeof m.createdAt === 'number' ? m.createdAt : Date.now(),
        }))
        .sort((a, b) => a.createdAt - b.createdAt);
      callback(list);
    });
  },

  async sendMessage(roomId: string, senderId: string, text: string): Promise<void> {
    if (!isFirebaseConfigured || !rtdb) {
      throw new Error('Firebase Realtime Database is not configured.');
    }
    const trimmed = text.trim();
    if (!trimmed || trimmed.length > 1000) return;
    const msgRef = push(ref(rtdb, `chatRooms/${roomId}/messages`));
    await set(msgRef, {
      senderId,
      text: trimmed,
      createdAt: serverTimestamp(),
    });
  },

  subscribePartnerTyping(
    roomId: string,
    partnerId: string,
    callback: (typing: boolean) => void
  ): Unsubscribe {
    if (!isFirebaseConfigured || !rtdb || !roomId || !partnerId) return () => {};
    const typingRef = ref(rtdb, `chatRooms/${roomId}/typing/${partnerId}`);
    return onValue(typingRef, (snap) => {
      callback(snap.val() === true);
    });
  },

  setTyping(roomId: string, uid: string, typing: boolean): void {
    if (!isFirebaseConfigured || !rtdb || !roomId || !uid) return;
    const typingRef = ref(rtdb, `chatRooms/${roomId}/typing/${uid}`);
    set(typingRef, typing).catch(() => {});
  },

  registerTypingOnDisconnect(roomId: string, uid: string): void {
    if (!isFirebaseConfigured || !rtdb || !roomId || !uid) return;
    const typingRef = ref(rtdb, `chatRooms/${roomId}/typing/${uid}`);
    onDisconnect(typingRef).set(false).catch(() => {});
  },
};
