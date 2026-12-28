import type { NextFunction, Request, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth, isAdminConfigured } from '../firebaseAdmin.ts';

export interface AuthenticatedRequest extends Request {
  user?: DecodedIdToken;
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  if (!isAdminConfigured || !adminAuth) {
    res.status(503).json({
      error: 'Firebase Admin SDK is not configured on this server yet.',
    });
    return;
  }

  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  try {
    // checkRevoked=true rejects revoked tokens immediately (e.g., suspended accounts)
    const decoded = await adminAuth.verifyIdToken(token, true);
    req.user = decoded;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired authentication token.' });
  }
}

export function requireVerifiedEmail(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (!req.user.email_verified) {
    res.status(403).json({ error: 'Please verify your email address first.' });
    return;
  }
  next();
}

export function requireAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (req.user.admin !== true) {
    res.status(403).json({ error: 'Administrator privileges required.' });
    return;
  }
  next();
}
