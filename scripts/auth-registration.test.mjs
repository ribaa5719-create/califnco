import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { after, before, test } from 'node:test';
const require = createRequire(import.meta.url);
const { deleteApp, initializeApp } = require('firebase/app');
const {
  connectAuthEmulator,
  initializeAuth,
  inMemoryPersistence,
  signOut,
} = require('firebase/auth');
const {
  connectFirestoreEmulator,
  doc,
  getDoc,
  updateDoc,
  getFirestore,
} = require('firebase/firestore');
import {
  ensureUserProfile,
  registerWithEmailAndPassword,
} from '../src/services/firebase/registration.ts';

const projectId = 'demo-califnco-rules';
let app;
let auth;
let firestore;

function testEmail() {
  return `califnco-${randomUUID()}@example.test`;
}

async function register(requestedRole = 'customer') {
  return registerWithEmailAndPassword(auth, firestore, {
    fullName: 'Emulator User',
    email: testEmail(),
    password: 'Local-test-password-123!',
    requestedRole,
  });
}

before(() => {
  app = initializeApp(
    {
      apiKey: 'emulator-only-api-key',
      authDomain: 'localhost',
      projectId,
    },
    `auth-registration-${randomUUID()}`
  );
  auth = initializeAuth(app, { persistence: inMemoryPersistence });
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  firestore = getFirestore(app);
  connectFirestoreEmulator(firestore, '127.0.0.1', 8080);
});

after(async () => {
  if (app) {
    await deleteApp(app);
  }
});

test('registration creates customer and pending-dealer profiles with safe roles', async () => {
  const customer = await register();
  const customerProfile = await getDoc(doc(firestore, 'users', customer.uid));
  assert.equal(customerProfile.exists(), true);
  assert.equal(customerProfile.data().uid, customer.uid);
  assert.equal(customerProfile.data().role, 'customer');
  assert.equal(customerProfile.data().requestedRole, 'customer');
  assert.equal(customerProfile.data().dealerStatus, 'not-requested');

  const dealerApplicant = await register('dealer');
  const dealerProfile = await getDoc(doc(firestore, 'users', dealerApplicant.uid));
  assert.equal(dealerProfile.data().role, 'customer');
  assert.equal(dealerProfile.data().requestedRole, 'dealer');
  assert.equal(dealerProfile.data().dealerStatus, 'pending');

  await assert.rejects(
    registerWithEmailAndPassword(auth, firestore, {
      fullName: 'Invalid Role',
      email: testEmail(),
      password: 'Local-test-password-123!',
      requestedRole: 'admin',
    }),
    /Choose a valid account type/
  );
  await assert.rejects(
    updateDoc(doc(firestore, 'users', dealerApplicant.uid), {
      role: 'dealer',
      dealerStatus: 'approved',
    }),
    { code: 'permission-denied' }
  );
});

test('profile creation is idempotent and preserves existing profile data', async () => {
  const user = await register('dealer');
  const profileRef = doc(firestore, 'users', user.uid);
  await updateDoc(profileRef, {
    displayName: 'Preserved Name',
    phoneNumber: '5550100',
  });

  await ensureUserProfile(firestore, {
    uid: user.uid,
    email: 'replacement@example.test',
    displayName: 'Replacement Name',
    requestedRole: 'customer',
  });

  const profile = (await getDoc(profileRef)).data();
  assert.equal(profile.displayName, 'Preserved Name');
  assert.equal(profile.phoneNumber, '5550100');
  assert.equal(profile.email, user.email);
  assert.equal(profile.role, 'customer');
  assert.equal(profile.requestedRole, 'dealer');
  assert.equal(profile.dealerStatus, 'pending');
});

test('duplicate registration fails without overwriting the existing profile', async () => {
  const email = testEmail();
  const firstUser = await registerWithEmailAndPassword(auth, firestore, {
    fullName: 'First Registration',
    email,
    password: 'Local-test-password-123!',
    requestedRole: 'customer',
  });
  const profileRef = doc(firestore, 'users', firstUser.uid);
  const beforeDuplicate = (await getDoc(profileRef)).data();

  await assert.rejects(
    registerWithEmailAndPassword(auth, firestore, {
      fullName: 'Changed Name',
      email,
      password: 'Local-test-password-123!',
      requestedRole: 'dealer',
    }),
    { code: 'auth/email-already-in-use' }
  );

  const afterDuplicate = (await getDoc(profileRef)).data();
  assert.deepEqual(afterDuplicate, beforeDuplicate);
});

test('profile reads are limited to the authenticated owner', async () => {
  const owner = await register();
  const ownerProfileRef = doc(firestore, 'users', owner.uid);
  assert.equal((await getDoc(ownerProfileRef)).exists(), true);

  await register();
  await assert.rejects(getDoc(ownerProfileRef), { code: 'permission-denied' });
  await assert.rejects(
    getDoc(doc(firestore, 'users', `not-${owner.uid}`)),
    { code: 'permission-denied' }
  );

  await signOut(auth);
  await assert.rejects(getDoc(ownerProfileRef), { code: 'permission-denied' });
});
