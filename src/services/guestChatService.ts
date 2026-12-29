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

function mapGuestAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code: unknown }).code)
      : '';

  if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
    return 'Anonymous Guest Chat is not enabled yet. Please enable Anonymous sign-in in Firebase Console (Authentication → Sign-in method).';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error while starting Guest Chat. Please check your connection.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many guest session attempts. Please wait a moment and try again.';
  }
  return 'Unable to start an anonymous guest session right now. Please try again.';
}

async function ensureAnonymousGuestToken(): Promise<string> {
  if (!isFirebaseConfigured || !auth) {
    throw new Error('Firebase is not configured.');
  }

  let current = auth.currentUser;
  if (current && !current.isAnonymous) {
    throw new Error('Please use Member Chat while signed in.');
  }

  if (!current) {
    try {
      const cred = await signInAnonymously(auth);
      current = cred.user;
    } catch (err) {
      throw new Error(mapGuestAuthError(err));
    }
  }

  return getIdToken(current);
}

async function guestApiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const token = await ensureAnonymousGuestToken();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(`${API_BASE_URL}${path}`, { ...init, headers });
}

async function readGuestJson<T>(res: Response, fallbackError: string): Promise<T> {
  let body: Record<string, unknown> = {};
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    // Non-JSON response
  }
  if (!res.ok) {
    throw new Error(typeof body.error === 'string' ? body.error : fallbackError);
  }
  return body as T;
}

export const guestChatService = {
  async getLiveStatus(): Promise<GuestChatStatusResponse | null> {
    if (!isFirebaseConfigured) return null;
    try {
      const res = await fetch(`${API_BASE_URL}/api/guest-chat/status`, {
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
    return readGuestJson<GuestChatMatchResponse>(res, 'Unable to start Guest Chat right now.');
  },

  async heartbeat(): Promise<GuestChatMatchResponse> {
    const res = await guestApiFetch('/api/guest-chat/heartbeat', {
      method: 'POST',
      body: JSON.stringify({}),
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
