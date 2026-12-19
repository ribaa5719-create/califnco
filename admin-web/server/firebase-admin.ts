import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

const appName = 'califnco-vercel-payments';

function isLoopbackHost(value: string | undefined): boolean {
  return Boolean(value && /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(value));
}

function getServiceAccount(projectId: string) {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is not configured.');
  }

  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON.');
  }
  if (
    typeof value !== 'object' ||
    value === null ||
    !('project_id' in value) ||
    !('client_email' in value) ||
    !('private_key' in value) ||
    value.project_id !== projectId ||
    typeof value.client_email !== 'string' ||
    typeof value.private_key !== 'string'
  ) {
    throw new Error('Firebase service-account configuration is invalid.');
  }

  return cert({
    projectId,
    clientEmail: value.client_email,
    privateKey: value.private_key.replace(/\\n/g, '\n'),
  });
}

function initializeFirebaseAdmin() {
  const projectId = process.env.FIREBASE_PROJECT_ID;
  if (!projectId) {
    throw new Error('FIREBASE_PROJECT_ID is not configured.');
  }
  const existing = getApps().find((app) => app.name === appName);
  if (existing) {
    return existing;
  }

  const authEmulator = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const firestoreEmulator = process.env.FIRESTORE_EMULATOR_HOST;
  if (authEmulator || firestoreEmulator) {
    if (
      !projectId.startsWith('demo-') ||
      !isLoopbackHost(authEmulator) ||
      !isLoopbackHost(firestoreEmulator)
    ) {
      throw new Error('Firebase emulators require a demo-* project and loopback hosts.');
    }
    return initializeApp({ projectId }, appName);
  }

  return initializeApp(
    { credential: getServiceAccount(projectId), projectId },
    appName
  );
}

export function getFirebaseAdmin() {
  const app = initializeFirebaseAdmin();
  return {
    auth: getAuth(app),
    firestore: getFirestore(app),
  }
}
