import { getIdToken, signInAnonymously } from 'firebase/auth';
import { API_BASE_URL, auth, isFirebaseConfigured } from '../lib/firebase';

export interface GuestChatMessage {
  id: string;
  isMe: boolean;
  text: string;
  createdAt: number;
}

export interface GuestChatStatusResponse {
  onlineCount: number;
  searchingCount: number;
}

export type GuestChatMatchResponse =
  | {
      status: 'connected';
      roomId: string;
      partnerLabel: 'Stranger';
      startedAt: number;
      messages: GuestChatMessage[];
      partnerTyping: boolean;
    }
  | { status: 'searching'; joinedAt: number; expiresAt: number }
  | { status: 'timeout'; message: string }
  | { status: 'ended'; endReason: string }
  | { status: 'idle' };

export type GuestChatErrorKind =
  | 'network'
  | 'timeout'
  | 'auth'
  | 'forbidden'
  | 'rate_limit'
  | 'server_busy'
  | 'server';

export class GuestChatApiError extends Error {
  readonly kind: GuestChatErrorKind;
  readonly status?: number;
  readonly code?: string;
  readonly retryable: boolean;

  constructor(
    message: string,
    kind: GuestChatErrorKind,
    options?: { status?: number; code?: string; retryable?: boolean }
  ) {
    super(message);
    this.name = 'GuestChatApiError';
    this.kind = kind;
    this.status = options?.status;
    this.code = options?.code;
    this.retryable =
      options?.retryable ??
      (kind === 'network' || kind === 'timeout' || kind === 'server_busy' || kind === 'server');
  }
}

const REQUEST_TIMEOUT_MS = 12000;

function mapGuestAuthError(err: unknown): GuestChatApiError {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code: unknown }).code)
      : '';

  if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
    return new GuestChatApiError(
      'Anonymous Guest Chat is not enabled yet. Please enable Anonymous sign-in in Firebase Console (Authentication → Sign-in method).',
      'forbidden',
      { code, retryable: false }
    );
  }
  if (code === 'auth/network-request-failed') {
    return new GuestChatApiError(
      'Network error while starting Guest Chat. Please check your connection.',
      'network',
      { code, retryable: true }
    );
  }
  if (code === 'auth/too-many-requests') {
    return new GuestChatApiError(
      'Too many guest session attempts. Please wait a moment and try again.',
      'rate_limit',
      { code, retryable: true }
    );
  }
  return new GuestChatApiError(
    'Unable to start an anonymous guest session right now. Please try again.',
    'auth',
    { code, retryable: false }
  );
}

async function ensureAnonymousGuestToken(forceRefresh = false): Promise<string> {
  if (!isFirebaseConfigured || !auth) {
    throw new GuestChatApiError('Firebase is not configured.', 'server', { retryable: false });
  }

  let current = auth.currentUser;
  if (current && !current.isAnonymous) {
    throw new GuestChatApiError('Please use Member Chat while signed in.', 'forbidden', {
      retryable: false,
    });
  }

  if (!current) {
    try {
      const cred = await signInAnonymously(auth);
      current = cred.user;
    } catch (err) {
      throw mapGuestAuthError(err);
    }
  }

  try {
    return await getIdToken(current, forceRefresh);
  } catch (err) {
    throw mapGuestAuthError(err);
  }
}

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new GuestChatApiError(
        'The server took too long to respond. Please try again.',
        'timeout',
        { retryable: true }
      );
    }
    throw new GuestChatApiError(
      'Connection interrupted. Please check your internet connection.',
      'network',
      { retryable: true }
    );
  } finally {
    window.clearTimeout(timer);
  }
}

async function guestApiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const token = await ensureAnonymousGuestToken(false);
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetchWithTimeout(`${API_BASE_URL}${path}`, { ...init, headers });
  if (res.status === 401 && auth?.currentUser?.isAnonymous) {
    // Retry once with a force-refreshed anonymous ID token
    const freshToken = await ensureAnonymousGuestToken(true);
    const retryHeaders = new Headers(init.headers);
    retryHeaders.set('Authorization', `Bearer ${freshToken}`);
    if (init.body && !retryHeaders.has('Content-Type')) {
      retryHeaders.set('Content-Type', 'application/json');
    }
    return fetchWithTimeout(`${API_BASE_URL}${path}`, { ...init, headers: retryHeaders });
  }
  return res;
}

async function readGuestJson<T>(res: Response, fallbackError: string): Promise<T> {
  let body: Record<string, unknown> = {};
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    // Non-JSON response (e.g. proxy 502/504 HTML page)
  }
  if (!res.ok) {
    const rawMsg = typeof body.error === 'string' && body.error.trim() ? body.error.trim() : '';
    const code = typeof body.code === 'string' ? body.code : undefined;
    const isGenericInternal = rawMsg.toLowerCase() === 'internal server error.';

    if (res.status === 401) {
      throw new GuestChatApiError(
        'Your guest session expired. Please click Start Chat to reconnect.',
        'auth',
        { status: res.status, code, retryable: false }
      );
    }
    if (res.status === 403) {
      throw new GuestChatApiError(rawMsg || fallbackError, 'forbidden', {
        status: res.status,
        code,
        retryable: false,
      });
    }
    if (res.status === 429) {
      throw new GuestChatApiError(
        rawMsg || 'Too many requests. Please wait a moment and try again.',
        'rate_limit',
        { status: res.status, code, retryable: true }
      );
    }
    if (res.status === 502 || res.status === 503 || res.status === 504) {
      throw new GuestChatApiError(
        !isGenericInternal && rawMsg
          ? rawMsg
          : 'Guest Chat is briefly busy. Please try again in a moment.',
        'server_busy',
        { status: res.status, code, retryable: true }
      );
    }
    throw new GuestChatApiError(
      !isGenericInternal && rawMsg ? rawMsg : fallbackError,
      'server',
      { status: res.status, code, retryable: true }
    );
  }
  return body as T;
}

export const guestChatService = {
  async getLiveStatus(): Promise<GuestChatStatusResponse | null> {
    if (!isFirebaseConfigured) return null;
    try {
      const res = await fetchWithTimeout(`${API_BASE_URL}/api/guest-chat/status`, {
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return null;
      const data = (await res.json()) as Partial<GuestChatStatusResponse>;
      return {
        onlineCount: typeof data.onlineCount === 'number' ? data.onlineCount : 0,
        searchingCount: typeof data.searchingCount === 'number' ? data.searchingCount : 0,
      };
    } catch {
      return null;
    }
  },

  async startMatch(reason: 'start' | 'next' = 'start'): Promise<GuestChatMatchResponse> {
    const res = await guestApiFetch('/api/guest-chat/start', {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
    return readGuestJson<GuestChatMatchResponse>(
      res,
      'Guest Chat is temporarily busy. Please try again in a moment.'
    );
  },

  async heartbeat(since?: number): Promise<GuestChatMatchResponse> {
    const payload = typeof since === 'number' && Number.isFinite(since) ? { since } : {};
    const res = await guestApiFetch('/api/guest-chat/heartbeat', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return readGuestJson<GuestChatMatchResponse>(res, 'Unable to sync guest chat session.');
  },

  async sendMessage(text: string): Promise<GuestChatMessage> {
    const res = await guestApiFetch('/api/guest-chat/message', {
      method: 'POST',
      body: JSON.stringify({ text }),
    });
    const data = await readGuestJson<{ message: GuestChatMessage }>(
      res,
      'Unable to send your message right now.'
    );
    return data.message;
  },

  async setTyping(typing: boolean): Promise<void> {
    if (!isFirebaseConfigured || !auth?.currentUser?.isAnonymous) return;
    try {
      await guestApiFetch('/api/guest-chat/typing', {
        method: 'POST',
        body: JSON.stringify({ typing }),
      });
    } catch {
      // Non-critical indicator
    }
  },

  async leave(reason: 'leave' | 'disconnect' | 'next' = 'leave'): Promise<void> {
    if (!isFirebaseConfigured || !auth?.currentUser?.isAnonymous) return;
    try {
      await guestApiFetch('/api/guest-chat/leave', {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
    } catch {
      // Best-effort cleanup; server stale-heartbeat pruner covers disconnects
    }
  },

  sendLeaveKeepalive(reason: 'disconnect' | 'leave' = 'disconnect'): void {
    if (!isFirebaseConfigured || !auth?.currentUser?.isAnonymous) return;
    getIdToken(auth.currentUser)
      .then((token) => {
        fetch(`${API_BASE_URL}/api/guest-chat/leave`, {
          method: 'POST',
          keepalive: true,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ reason }),
        }).catch(() => {
          // Ignore unload drop
        });
      })
      .catch(() => {
        // Ignore token error during unload
      });
  },
};
