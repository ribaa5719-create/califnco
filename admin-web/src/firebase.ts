import { initializeApp } from 'firebase/app';
import { browserLocalPersistence, getAuth, setPersistence } from 'firebase/auth';

function requiredEnvironmentValue(value: string | undefined, key: string): string {
  if (!value) {
    throw new Error(
      `Missing ${key}. Add all VITE_FIREBASE_* values in the Vercel project settings.`
    );
  }
  return value;
}

export const app = initializeApp({
  apiKey: requiredEnvironmentValue(import.meta.env.VITE_FIREBASE_API_KEY, 'VITE_FIREBASE_API_KEY'),
  authDomain: requiredEnvironmentValue(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN, 'VITE_FIREBASE_AUTH_DOMAIN'),
  projectId: requiredEnvironmentValue(import.meta.env.VITE_FIREBASE_PROJECT_ID, 'VITE_FIREBASE_PROJECT_ID'),
  messagingSenderId: requiredEnvironmentValue(
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    'VITE_FIREBASE_MESSAGING_SENDER_ID'
  ),
  appId: requiredEnvironmentValue(import.meta.env.VITE_FIREBASE_APP_ID, 'VITE_FIREBASE_APP_ID'),
});

export const auth = getAuth(app);
export const authPersistence = setPersistence(auth, browserLocalPersistence);
