import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';

const projectId = 'demo-califnco-rules';
const authEmulatorHost = '127.0.0.1:9099';
const firestoreEmulatorHost = '127.0.0.1:8080';
const functionsEmulatorHost = '127.0.0.1';
const functionsEmulatorPort = 5001;
const mockUrl = new URL(process.env.RAZORPAY_MOCK_URL ?? '');

if (mockUrl.protocol !== 'http:' || mockUrl.hostname !== '127.0.0.1') {
  throw new Error('RAZORPAY_MOCK_URL must use HTTP on 127.0.0.1.');
}
if (mockUrl.pathname !== '/v1/payment_links') {
  throw new Error('RAZORPAY_MOCK_URL must use the /v1/payment_links path.');
}

for (const projectValue of [
  process.env.GCLOUD_PROJECT,
  process.env.FIREBASE_CONFIG ? JSON.parse(process.env.FIREBASE_CONFIG).projectId : undefined,
]) {
  if (projectValue && projectValue !== projectId) {
    throw new Error('The emulator test must use only demo-califnco-rules.');
  }
}

process.env.GCLOUD_PROJECT = projectId;
process.env.FIREBASE_CONFIG = JSON.stringify({ projectId });
process.env.FIREBASE_AUTH_EMULATOR_HOST = authEmulatorHost;
process.env.FIRESTORE_EMULATOR_HOST = firestoreEmulatorHost;
delete process.env.GOOGLE_APPLICATION_CREDENTIALS;

const [
  { initializeApp: initializeAdminApp, deleteApp: deleteAdminApp },
  { getAuth: getAdminAuth },
  { getFirestore: getAdminFirestore },
  { initializeApp: initializeClientApp, deleteApp: deleteClientApp },
  {
    connectAuthEmulator,
    initializeAuth,
    inMemoryPersistence,
    signInWithEmailAndPassword,
    signOut,
  },
  { connectFunctionsEmulator, getFunctions },
  { httpsCallable },
] = await Promise.all([
  import('firebase-admin/app'),
  import('firebase-admin/auth'),
  import('firebase-admin/firestore'),
  import('firebase/app'),
  import('firebase/auth'),
  import('firebase/functions'),
  import('firebase/functions'),
]);

const adminApp = initializeAdminApp({ projectId }, `functions-test-admin-${randomUUID()}`);
const adminAuth = getAdminAuth(adminApp);
const firestore = getAdminFirestore(adminApp);
const clientApp = initializeClientApp(
  {
    apiKey: 'emulator-only-api-key',
    authDomain: '127.0.0.1',
    projectId,
    appId: 'emulator-only-app',
  },
  `functions-test-client-${randomUUID()}`
);
const clientAuth = initializeAuth(clientApp, { persistence: inMemoryPersistence });
connectAuthEmulator(clientAuth, `http://${authEmulatorHost}`, { disableWarnings: true });
const functions = getFunctions(clientApp, 'us-central1');
connectFunctionsEmulator(functions, functionsEmulatorHost, functionsEmulatorPort);

let server;
let failNextPaymentRequest = false;
let paymentRequestCount = 0;
const createdUserIds = [];
const createdDocumentRefs = [];
const createdPaymentLinks = [];

function track(ref) {
  createdDocumentRefs.push(ref);
  return ref;
}

async function createUser(label, customClaims = {}) {
  const uid = `test-${label}-${randomUUID()}`;
  const email = `${uid}@example.test`;
  const user = await adminAuth.createUser({
    uid,
    email,
    password: 'Local-emulator-only-password-123!',
    displayName: `Emulator ${label}`,
  });
  createdUserIds.push(uid);
  await adminAuth.setCustomUserClaims(uid, customClaims);

  await signOut(clientAuth);
  const authUser = await signInWithEmailAndPassword(clientAuth, email, 'Local-emulator-only-password-123!');
  const role = customClaims.role === 'admin' ? 'admin' : 'customer';
  const profile = track(firestore.collection('users').doc(uid));
  await profile.set({
    uid,
    email,
    role,
    requestedRole: 'customer',
    dealerStatus: 'not-requested',
    displayName: `Emulator ${label}`,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  return { uid: user.uid, email, authUser };
}

async function createAddress(uid) {
  const addressId = `address-${randomUUID()}`;
  const addressRef = track(firestore.collection('users').doc(uid).collection('addresses').doc(addressId));
  await addressRef.set({
    id: addressId,
    recipientName: 'Emulator Customer',
    phoneNumber: '0000000000',
    addressLine1: '1 Emulator Lane',
    locality: 'Test Locality',
    city: 'Test City',
    state: 'Test State',
    postalCode: '000000',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  return addressId;
}

async function createProduct(productId, stockQuantity) {
  const ref = track(firestore.collection('products').doc(productId));
  await ref.set({
    id: productId,
    sku: `SKU-${productId}`,
    name: `Emulator Product ${productId}`,
    category: 'ro-water-purifier',
    isActive: true,
    stockQuantity,
    retailPrice: { amountInPaise: 125000, currency: 'INR' },
    updatedAt: new Date().toISOString(),
  });
  return ref;
}

function callable(name) {
  return httpsCallable(functions, name);
}

before(async () => {
  server = createServer(async (request, response) => {
    paymentRequestCount += 1;
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));

    if (request.method !== 'POST' || request.url !== mockUrl.pathname) {
      response.writeHead(404).end();
      return;
    }
    if (!request.headers.authorization?.startsWith('Basic ')) {
      response.writeHead(401).end(JSON.stringify({ error: 'Authorization header missing.' }));
      return;
    }

    if (failNextPaymentRequest) {
      failNextPaymentRequest = false;
      response.writeHead(502, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ error: 'Local mock payment-link failure.' }));
      return;
    }

    assert.equal(body.currency, 'INR');
    assert.equal(body.accept_partial, false);
    const id = `plink_emulator_${randomUUID()}`;
    createdPaymentLinks.push(id);
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({
      id,
      short_url: `https://checkout.razorpay.test/${id}`,
    }));
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(Number(mockUrl.port || 80), '127.0.0.1', resolve);
  });
});

after(async () => {
  await signOut(clientAuth).catch(() => undefined);
  await Promise.all(createdDocumentRefs.map((ref) => ref.delete().catch(() => undefined)));
  await Promise.all(createdUserIds.map((uid) => adminAuth.deleteUser(uid).catch(() => undefined)));
  await deleteClientApp(clientApp);
  await deleteAdminApp(adminApp);
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('customer checkout creates order and payment while reserving stock', async () => {
  const customer = await createUser('order-customer');
  const addressId = await createAddress(customer.uid);
  const productId = `product-${randomUUID()}`;
  const productRef = await createProduct(productId, 5);
  const beforeCount = paymentRequestCount;

  const result = await callable('createRazorpayCheckout')({
    lines: [{ productId, quantity: 2 }],
    addressId,
    idempotencyKey: `checkout-${randomUUID()}`,
  });
  const { orderId, paymentLinkId, paymentUrl } = result.data;
  const [order, payment, product] = await Promise.all([
    firestore.collection('orders').doc(orderId).get(),
    firestore.collection('payments').doc(orderId).get(),
    productRef.get(),
  ]);
  createdDocumentRefs.push(order.ref, payment.ref);

  assert.equal(order.exists, true);
  assert.equal(order.data().buyerId, customer.uid);
  assert.equal(order.data().status, 'pending');
  assert.equal(order.data().payment.status, 'pending');
  assert.equal(order.data().payment.razorpayPaymentLinkId, paymentLinkId);
  assert.equal(payment.exists, true);
  assert.equal(payment.data().status, 'pending');
  assert.equal(product.data().stockQuantity, 3);
  assert.equal(paymentRequestCount, beforeCount + 1);
  assert.equal(createdPaymentLinks.includes(paymentLinkId), true);
  assert.match(paymentUrl, /^https:\/\/checkout\.razorpay\.test\//);
});

test('failed local payment-link creation restores stock and marks order/payment failed', async () => {
  const customer = await createUser('rollback-customer');
  const addressId = await createAddress(customer.uid);
  const productId = `product-${randomUUID()}`;
  const productRef = await createProduct(productId, 4);
  const beforeCount = paymentRequestCount;
  failNextPaymentRequest = true;

  await assert.rejects(
    callable('createRazorpayCheckout')({
      lines: [{ productId, quantity: 3 }],
      addressId,
      idempotencyKey: `rollback-${randomUUID()}`,
    }),
    (error) => error.code === 'functions/unavailable'
  );
  const [product, orders, payments] = await Promise.all([
    productRef.get(),
    firestore.collection('orders').where('buyerId', '==', customer.uid).get(),
    firestore.collection('payments').where('buyerId', '==', customer.uid).get(),
  ]);

  assert.equal(product.data().stockQuantity, 4);
  assert.equal(orders.size, 1);
  assert.equal(orders.docs[0].data().status, 'cancelled');
  assert.equal(orders.docs[0].data().payment.status, 'failed');
  assert.equal(payments.size, 1);
  assert.equal(payments.docs[0].data().status, 'failed');
  createdDocumentRefs.push(orders.docs[0].ref, payments.docs[0].ref);
  assert.equal(paymentRequestCount, beforeCount + 1);
});

test('customer can create a service booking through the callable', async () => {
  const customer = await createUser('service-customer');
  const addressId = await createAddress(customer.uid);
  const scheduledDate = new Date(Date.now() + 86400000).toISOString().slice(0, 10);

  const result = await callable('createServiceBooking')({
    serviceType: 'installation',
    scheduledDate,
    timeSlot: '10:00-12:00',
    addressId,
    contactName: 'Emulator Customer',
    contactPhone: '0000000000',
  });
  const bookingRef = track(firestore.collection('serviceBookings').doc(result.data.bookingId));
  const booking = await bookingRef.get();

  assert.equal(result.data.status, 'requested');
  assert.equal(booking.exists, true);
  assert.equal(booking.data().customerId, customer.uid);
  assert.equal(booking.data().serviceType, 'installation');
  assert.equal(booking.data().status, 'requested');
  assert.equal(booking.data().address.id, addressId);
});

test('admin can advance a paid order and cannot advance an unpaid order', async () => {
  const admin = await createUser('admin', { role: 'admin' });
  const paidOrderId = `order-paid-${randomUUID()}`;
  const unpaidOrderId = `order-unpaid-${randomUUID()}`;
  const paidOrder = track(firestore.collection('orders').doc(paidOrderId));
  const unpaidOrder = track(firestore.collection('orders').doc(unpaidOrderId));
  await Promise.all([
    paidOrder.set({ status: 'pending', payment: { status: 'paid' } }),
    unpaidOrder.set({ status: 'pending', payment: { status: 'pending' } }),
  ]);

  await callable('updateOrderStatus')({ orderId: paidOrderId, status: 'confirmed' });
  await assert.rejects(
    callable('updateOrderStatus')({ orderId: unpaidOrderId, status: 'confirmed' }),
    (error) => error.code === 'functions/failed-precondition'
  );

  assert.equal((await paidOrder.get()).data().status, 'confirmed');
  assert.equal((await unpaidOrder.get()).data().status, 'pending');
  await signOut(clientAuth);
});

test('admin can approve a dealer and set a dealer-specific wholesale price', async () => {
  const admin = await createUser('dealer-admin', { role: 'admin' });
  const dealerId = `test-dealer-${randomUUID()}`;
  const dealerEmail = `${dealerId}@example.test`;
  await adminAuth.createUser({
    uid: dealerId,
    email: dealerEmail,
    password: 'Local-emulator-only-password-123!',
    displayName: 'Emulator Dealer',
  });
  createdUserIds.push(dealerId);
  const dealerProfile = track(firestore.collection('users').doc(dealerId));
  await dealerProfile.set({
    uid: dealerId,
    email: dealerEmail,
    role: 'customer',
    requestedRole: 'dealer',
    dealerStatus: 'pending',
    displayName: 'Emulator Dealer',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  const productId = `dealer-product-${randomUUID()}`;
  await createProduct(productId, 10);
  const catalogPrice = track(firestore.collection('dealerPriceCatalog').doc(productId));
  await catalogPrice.set({
    productId,
    unitPrice: { amountInPaise: 100000, currency: 'INR' },
    minimumOrderQuantity: 2,
  });

  await callable('setDealerApproval')({ userId: dealerId, approved: true });
  await callable('setDealerPrice')({
    dealerId,
    productId,
    unitPrice: { amountInPaise: 95000, currency: 'INR' },
    minimumOrderQuantity: 3,
  });

  const [approvedProfile, dealer, price] = await Promise.all([
    dealerProfile.get(),
    adminAuth.getUser(dealerId),
    firestore.collection('dealerPrices').doc(dealerId).collection('products').doc(productId).get(),
  ]);
  assert.equal(approvedProfile.data().role, 'dealer');
  assert.equal(approvedProfile.data().dealerStatus, 'approved');
  assert.equal(dealer.customClaims.role, 'dealer');
  assert.equal(dealer.customClaims.dealerApproved, true);
  assert.equal(price.exists, true);
  assert.equal(price.data().unitPrice.amountInPaise, 95000);
  assert.equal(price.data().minimumOrderQuantity, 3);
});