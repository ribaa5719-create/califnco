import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

function readOption(name: string): string {
  const index = process.argv.indexOf(name);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  if (!value || value.startsWith('--')) {
    throw new Error(`Provide ${name} explicitly.`);
  }
  return value;
}

async function grantAdminClaim(): Promise<void> {
  const projectId = readOption('--project');
  const userId = readOption('--uid');
  const configuredProjectId = process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID;
  if (!configuredProjectId || projectId !== configuredProjectId) {
    throw new Error(
      'The requested Firebase project must exactly match EXPO_PUBLIC_FIREBASE_PROJECT_ID from the root .env file.'
    );
  }
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(userId)) {
    throw new Error('The Firebase Auth UID is invalid.');
  }

  const app = initializeApp({
    credential: applicationDefault(),
    projectId,
  });
  const auth = getAuth(app);
  const firestore = getFirestore(app);
  const [user, profileSnapshot] = await Promise.all([
    auth.getUser(userId),
    firestore.collection('users').doc(userId).get(),
  ]);
  if (!profileSnapshot.exists) {
    throw new Error('The target account must have an existing users/{uid} profile.');
  }
  const profile = profileSnapshot.data();
  if (profile?.role !== 'customer' && profile?.role !== 'admin') {
    throw new Error('Only a customer profile or existing admin profile can be promoted.');
  }

  await firestore.collection('users').doc(userId).update({
    role: 'admin',
    updatedAt: new Date().toISOString(),
  });
  const claims: Record<string, unknown> = { ...(user.customClaims ?? {}), role: 'admin' };
  delete claims.dealerApproved;
  await auth.setCustomUserClaims(userId, claims);
  console.info(`Admin role granted to Firebase Auth UID ${userId} in project ${projectId}.`);
}

void grantAdminClaim().catch((error: unknown) => {
  console.error('Could not grant the admin role.', error);
  process.exitCode = 1;
});
