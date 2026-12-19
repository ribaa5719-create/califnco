import { getApps, initializeApp, type FirebaseOptions } from 'firebase/app';
import { connectAuthEmulator } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions } from 'firebase/functions';
import { getFirebaseAuth } from './auth';

let emulatorsConnected = false;

function requiredConfig(name: string, value: string | undefined): string {
  if (!value) {
    throw new Error(
      `Missing ${name}. Copy .env.example to .env and set the Firebase project configuration.`
    );
  }

  return value;
}

function getFirebaseOptions(): FirebaseOptions {
  return {
    apiKey: requiredConfig('EXPO_PUBLIC_FIREBASE_API_KEY', process.env.EXPO_PUBLIC_FIREBASE_API_KEY),
    authDomain: requiredConfig(
      'EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN',
      process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN
    ),
    projectId: requiredConfig(
      'EXPO_PUBLIC_FIREBASE_PROJECT_ID',
      process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID
    ),
    storageBucket: requiredConfig(
      'EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET',
      process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET
    ),
    messagingSenderId: requiredConfig(
      'EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID',
      process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID
    ),
    appId: requiredConfig('EXPO_PUBLIC_FIREBASE_APP_ID', process.env.EXPO_PUBLIC_FIREBASE_APP_ID),
  };
}

function getFirebaseApp() {
  const existingApp = getApps().find((app) => app.name === '[DEFAULT]');
  return existingApp ?? initializeApp(getFirebaseOptions());
}

export function initializeFirebaseClient() {
  const app = getFirebaseApp();
  const auth = getFirebaseAuth(app);
  const firestore = getFirestore(app);
  const functions = getFunctions(app);
  const emulatorHost = process.env.EXPO_PUBLIC_FIREBASE_EMULATOR_HOST;

  if (emulatorHost && !emulatorsConnected) {
    const projectId = process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID;
    if (!projectId?.startsWith('demo-')) {
      throw new Error(
        'Firebase emulators require EXPO_PUBLIC_FIREBASE_PROJECT_ID to use a demo-* project ID.'
      );
    }

    connectAuthEmulator(auth, `http://${emulatorHost}:9099`, { disableWarnings: true });
    connectFirestoreEmulator(firestore, emulatorHost, 8080);
    connectFunctionsEmulator(functions, emulatorHost, 5001);
    emulatorsConnected = true;
  }

  return {
    app,
    auth,
    firestore,
    functions,
  };
}
