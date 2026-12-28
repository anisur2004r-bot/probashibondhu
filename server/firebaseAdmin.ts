import { cert, getApps, initializeApp, type ServiceAccount } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getDatabase, type Database } from 'firebase-admin/database';

let adminAuth: Auth | null = null;
let adminDb: Database | null = null;
let isAdminConfigured = false;

function loadServiceAccount(): ServiceAccount | null {
  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson) as Record<string, string>;
      if (parsed.project_id && parsed.client_email && parsed.private_key) {
        return {
          projectId: parsed.project_id,
          clientEmail: parsed.client_email,
          privateKey: parsed.private_key.replace(/\\n/g, '\n'),
        };
      }
    } catch {
      console.error('Invalid FIREBASE_SERVICE_ACCOUNT_JSON format in server environment.');
      return null;
    }
  }

  const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.trim();

  if (projectId && clientEmail && privateKey) {
    return {
      projectId,
      clientEmail,
      privateKey: privateKey.replace(/\\n/g, '\n'),
    };
  }

  return null;
}

const serviceAccount = loadServiceAccount();
const databaseURL =
  process.env.FIREBASE_DATABASE_URL?.trim() ||
  process.env.VITE_FIREBASE_DATABASE_URL?.trim() ||
  '';

if (serviceAccount && databaseURL) {
  const app =
    getApps().length > 0
      ? getApps()[0]
      : initializeApp({
          credential: cert(serviceAccount),
          databaseURL,
        });

  adminAuth = getAuth(app);
  adminDb = getDatabase(app);
  isAdminConfigured = true;
}

export { adminAuth, adminDb, isAdminConfigured };
