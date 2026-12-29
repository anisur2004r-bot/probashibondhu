import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { adminDb, isAdminConfigured } from './server/firebaseAdmin.ts';
import {
  requireAdmin,
  requireAuth,
  type AuthenticatedRequest,
} from './server/middleware/auth.ts';
import chatRoutes from './server/routes/chat.ts';
import guestChatRoutes from './server/routes/guestChat.ts';
import memberRoutes from './server/routes/members.ts';
import profileRoutes from './server/routes/profile.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();

  // Render Free & Cloud Run sit behind a reverse proxy; needed for accurate IP rate limiting
  app.set('trust proxy', 1);

  const getHeader = (
    headers: Record<string, string | string[] | undefined>,
    name: string
  ): string => {
    const raw = headers[name];
    if (Array.isArray(raw)) return (raw[0] ?? '').trim();
    return typeof raw === 'string' ? raw.trim() : '';
  };

  // Helper to normalize a URL or origin string into canonical scheme://host[:port]
  // Rejects wildcards ('*'), non-http(s) schemes, and malformed values.
  const normalizeOrigin = (value: string | undefined): string | null => {
    const trimmed = (value ?? '').trim();
    if (!trimmed || trimmed === '*') return null;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
      return parsed.origin.toLowerCase();
    } catch {
      return null;
    }
  };

  // Explicit CORS allowlist (never wildcard '*' on authenticated API routes)
  const allowedOrigins = new Set<string>(
    [...(process.env.CORS_ORIGIN ?? '').split(','), process.env.APP_URL ?? '']
      .map((entry) => normalizeOrigin(entry))
      .filter((entry): entry is string => Boolean(entry))
  );

  const isExactSameOrigin = (
    origin: string,
    headers: Record<string, string | string[] | undefined>
  ): boolean => {
    const normalizedOrigin = normalizeOrigin(origin);
    if (!normalizedOrigin) return false;
    const parsedOrigin = new URL(normalizedOrigin);

    const rawProto = getHeader(headers, 'x-forwarded-proto')
      .split(',')[0]
      .trim()
      .toLowerCase();
    const effectiveProto = rawProto === 'http' || rawProto === 'https' ? `${rawProto}:` : '';

    // Check against Host and reverse-proxy X-Forwarded-Host (Cloud Run / Render Free)
    const forwardedHost = getHeader(headers, 'x-forwarded-host')
      .split(',')[0]
      .trim()
      .toLowerCase();
    const directHost = getHeader(headers, 'host').toLowerCase();
    const candidateHosts = [forwardedHost, directHost].filter(Boolean);

    // Require exact host match; allow https origin if TLS terminated upstream by proxy
    const protocolMatches = effectiveProto
      ? parsedOrigin.protocol === effectiveProto ||
        (effectiveProto === 'http:' && parsedOrigin.protocol === 'https:' && Boolean(forwardedHost))
      : parsedOrigin.protocol === 'http:' || parsedOrigin.protocol === 'https:';

    return protocolMatches && candidateHosts.includes(parsedOrigin.host.toLowerCase());
  };

  const isAllowedOrigin = (
    origin: string,
    headers: Record<string, string | string[] | undefined>
  ): boolean => {
    const normalized = normalizeOrigin(origin);
    if (!normalized) return false;

    if (allowedOrigins.has(normalized)) return true;

    if (!isProduction) {
      const parsed = new URL(normalized);
      if (
        parsed.protocol === 'http:' &&
        (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
      ) {
        return true;
      }
    }

    return isExactSameOrigin(normalized, headers);
  };

  app.use(
    '/api',
    cors((req, callback) => {
      const origin = getHeader(req.headers, 'origin');
      // Allow same-origin GET / server-to-server requests with no Origin header
      if (!origin || isAllowedOrigin(origin, req.headers)) {
        callback(null, {
          origin: origin ? true : false,
          methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
          allowedHeaders: ['Content-Type', 'Authorization'],
          maxAge: 600,
        });
        return;
      }
      callback(new Error('Origin not allowed by CORS policy.'));
    })
  );

  // Safe security headers without blocking AI Studio iframe previews
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({ limit: '100kb' }));

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests. Please slow down and try again.' },
  });

  // Isolated anonymous Guest-to-Guest Random Chat routes (uses its own rate limiter)
  app.use('/api/guest-chat', guestChatRoutes);

  app.use('/api', apiLimiter);

  // Health & safe configuration check (never exposes credentials or project secrets)
  app.get('/api/health', (_req, res) => {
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
    res.json({
      status: 'ok',
      firebaseClientConfigured,
      firebaseAdminConfigured: isAdminConfigured,
      phase: 2,
    });
  });

  // Safe read-only Realtime Database connectivity check (returns booleans only, never data/secrets)
  app.get('/api/health/db', async (_req, res) => {
    if (!isAdminConfigured || !adminDb) {
      res.status(503).json({ connected: false, firebaseAdminConfigured: false });
      return;
    }
    try {
      await Promise.race([
        adminDb.ref('stats/global').once('value'),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 5000)),
      ]);
      res.json({ connected: true, firebaseAdminConfigured: true });
    } catch {
      res.status(503).json({ connected: false, firebaseAdminConfigured: true });
    }
  });

  // Phase 1 Auth verification endpoint: lets the frontend confirm token & custom claims server-side
  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const u = req.user!;
    res.json({
      uid: u.uid,
      email: u.email ?? null,
      emailVerified: Boolean(u.email_verified),
      isAdmin: u.admin === true,
    });
  });

  // Phase 1 Admin claim smoke-test endpoint (returns 403 for non-admins)
  app.get('/api/admin/check', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    res.json({
      ok: true,
      uid: req.user!.uid,
      role: 'admin',
    });
  });

  // Public sanitized member directory & avatar routes (active & email-verified only, zero private data)
  app.use('/api/members', memberRoutes);

  // Phase 2 Member Profile routes (Admin SDK verified writes)
  app.use('/api/profile', profileRoutes);

  // Real-time Random Chat server-authoritative matching & presence routes
  app.use('/api/chat', chatRoutes);

  // Explicit JSON 404 for unknown API paths
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Vite dev middleware vs. static production serving
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  // Safe error handler that hides internal stack traces from API callers
  app.use(
    (
      err: Error & { status?: number; type?: string },
      req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      if (req.path.startsWith('/api')) {
        if (err.message.includes('CORS')) {
          res.status(403).json({ error: 'Request origin denied.' });
          return;
        }
        if (err.type === 'entity.too.large' || err.status === 413) {
          res.status(413).json({ error: 'Request payload is too large.' });
          return;
        }
        if (err.type === 'entity.parse.failed' || err.status === 400) {
          res.status(400).json({ error: 'Invalid JSON request body.' });
          return;
        }
        res.status(500).json({ error: 'Internal server error.' });
        return;
      }
      res.status(500).send('Something went wrong.');
    }
  );

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `ProbashiBondhu server listening on http://localhost:${PORT} (Admin SDK: ${
        isAdminConfigured ? 'configured' : 'pending env vars'
      })`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
