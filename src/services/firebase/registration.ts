import type { AppRole } from '@califnco/shared';
import {
  createUserWithEmailAndPassword,
  updateProfile,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  doc,
  runTransaction,
  serverTimestamp,
  type Firestore,
} from 'firebase/firestore';

type RequestedRole = Exclude<AppRole, 'admin'>;

interface UserProfileInput {
  uid: string;
  email: string | null;
  displayName: string;
  requestedRole: RequestedRole;
}

function validateRegistration(displayName: string, requestedRole: RequestedRole): void {
  if (!displayName.trim()) {
    throw new Error('Enter your full name before creating an account.');
  }
  if (requestedRole !== 'customer' && requestedRole !== 'dealer') {
    throw new Error('Choose a valid account type.');
  }
}

export async function ensureUserProfile(
  firestore: Firestore,
  profile: UserProfileInput
): Promise<void> {
  validateRegistration(profile.displayName, profile.requestedRole);
  const profileRef = doc(firestore, 'users', profile.uid);

  await runTransaction(firestore, async (transaction) => {
    const snapshot = await transaction.get(profileRef);
    if (snapshot.exists()) {
      return;
    }

    const now = serverTimestamp();
    transaction.set(profileRef, {
      uid: profile.uid,
      role: 'customer',
      requestedRole: profile.requestedRole,
      dealerStatus: profile.requestedRole === 'dealer' ? 'pending' : 'not-requested',
      displayName: profile.displayName.trim(),
      email: profile.email,
      createdAt: now,
      updatedAt: now,
    });
  });
}

export async function registerWithEmailAndPassword(
  auth: Auth,
  firestore: Firestore,
  input: {
    fullName: string;
    email: string;
    password: string;
    requestedRole: RequestedRole;
  }
): Promise<User> {
  validateRegistration(input.fullName, input.requestedRole);

  const credential = await createUserWithEmailAndPassword(
    auth,
    input.email.trim(),
    input.password
  );
  const displayName = input.fullName.trim();

  try {
    await ensureUserProfile(firestore, {
      uid: credential.user.uid,
      email: credential.user.email,
      displayName,
      requestedRole: input.requestedRole,
    });
    await updateProfile(credential.user, { displayName });
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Unknown profile setup error.';
    throw new Error(`Your Firebase account was created, but registration did not finish: ${reason}`);
  }

  return credential.user;
}
