import assert from 'node:assert/strict';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';

const projectId = 'demo-califnco-rules';
const authEmulatorHost = '127.0.0.1:9099';
const firestoreEmulatorHost = '127.0.0.1:8080';
const webhookSecret = 'local-test-webhook-secret-only';

for (const projectValue of [
  process.env.GCLOUD_PROJECT,
  process.env.FIREBASE_CONFIG
    ? JSON.parse(process.env.FIREBASE_CONFIG).projectId
    : undefined,
]) {
  if (projectValue && projectValue !== projectId) {
    throw new Error('Payment tests must use only demo-califnco-rules.');
  }
}

if (
  process.env.FIREBASE_AUTH_EMULATOR_HOST !== authEmulatorHost ||
  process.env.FIRESTORE_EMULATOR_HOST !== firestoreEmulatorHost
) {
  throw new Error('Payment tests require the local Auth and Firestore emulators.');
}

process.env.NODE_ENV = 'test';
process.env.FIREBASE_PROJECT_ID = projectId;
process.env.GCLOUD_PROJECT = projectId;
process.env.FIREBASE_AUTH_EMULATOR_HOST = authEmulatorHost;
process.env.FIRESTORE_EMULATOR_HOST = firestoreEmulatorHost;
process.env.RAZORPAY_KEY_ID = 'rzp_test_local_only';
process.env.RAZORPAY_KEY_SECRET = 'local-mock-secret-only';
process.env.RAZORPAY_WEBHOOK_SECRET = webhookSecret;
process.env.PAYMENTS_ALLOWED_ORIGINS =
  'http://localhost:8081,http://127.0.0.1:8081';
delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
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
] = await Promise.all([
  import('firebase-admin/app'),
  import('firebase-admin/auth'),
  import('firebase-admin/firestore'),
  import('firebase/app'),
  import('firebase/auth'),
]);

const adminApp = initializeAdminApp({ projectId }, `vercel-payments-test-${randomUUID()}`);
const adminAuth = getAdminAuth(adminApp);
const firestore = getAdminFirestore(adminApp);
const clientApp = initializeClientApp(
  {
    apiKey: 'emulator-only-api-key',
    authDomain: '127.0.0.1',
    projectId,
    appId: 'emulator-only-app',
  },
  `vercel-payments-client-${randomUUID()}`
);
const clientAuth = initializeAuth(clientApp, { persistence: inMemoryPersistence });
connectAuthEmulator(clientAuth, `http://${authEmulatorHost}`, { disableWarnings: true });

let server;
let apiServer;
let createLink;
let handleWebhook;
let authenticateRequest;
let createPaymentLinkForUser;
let requestPaymentLink;
let apiBaseUrl;
let nextProviderFailure = null;
const providerRequests = [];
const createdUserIds = [];
const createdRefs = new Set();

function track(ref) {
  createdRefs.add(ref);
  return ref;
}

async function createUser(label, { dealer = false } = {}) {
  const uid = `test-${label}-${randomUUID()}`;
  const email = `${uid}@example.test`;
  const user = await adminAuth.createUser({
    uid,
    email,
    password: 'Local-emulator-only-password-123!',
    displayName: `Emulator ${label}`,
  });
  createdUserIds.push(uid);
  if (dealer) {
    await adminAuth.setCustomUserClaims(uid, {
      role: 'dealer',
      dealerApproved: true,
    });
  }

  const profile = track(firestore.collection('users').doc(uid));
  await profile.set({
    uid,
    email,
    role: dealer ? 'dealer' : 'customer',
    requestedRole: dealer ? 'dealer' : 'customer',
    dealerStatus: dealer ? 'approved' : 'not-requested',
    displayName: `Emulator ${label}`,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  const addressId = `address-${randomUUID()}`;
  track(profile.collection('addresses').doc(addressId));
  await profile.collection('addresses').doc(addressId).set({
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

  await signOut(clientAuth);
  const credential = await signInWithEmailAndPassword(
    clientAuth,
    email,
    'Local-emulator-only-password-123!'
  );
  return {
    uid: user.uid,
    addressId,
    idToken: await credential.user.getIdToken(),
  };
}

async function createProduct(productId, stockQuantity, { active = true } = {}) {
  const ref = track(firestore.collection('products').doc(productId));
  await ref.set({
    id: productId,
    sku: `SKU-${productId}`,
    name: `Emulator Product ${productId}`,
    category: 'ro-water-purifier',
    isActive: active,
    stockQuantity,
    retailPrice: { amountInPaise: 125000, currency: 'INR' },
    updatedAt: new Date().toISOString(),
  });
  return ref;
}

function checkoutRequest(idToken, body) {
  return new Request('https://califnco.test/api/payments/create-link', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
}

async function createCheckout(customer, productId, quantity = 1, idempotencyKey = randomUUID()) {
  const response = await createLink(
    checkoutRequest(customer.idToken, {
      lines: [{ productId, quantity }],
      addressId: customer.addressId,
      idempotencyKey,
    })
  );
  const result = await response.json();
  assert.equal(response.status, 200, JSON.stringify(result));
  track(firestore.collection('orders').doc(result.orderId));
  track(firestore.collection('payments').doc(result.orderId));
  return result;
}

async function sendWebhook(event, eventId = randomUUID(), signatureBody) {
  const body = signatureBody ?? JSON.stringify(event);
  const signature = createHmac('sha256', webhookSecret).update(body).digest('hex');
  track(
    firestore.collection('webhookEvents').doc(createHash('sha256').update(eventId).digest('hex'))
  );
  return fetch(`${apiBaseUrl}/api/payments/webhook`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Razorpay-Signature': signature,
      'X-Razorpay-Event-Id': eventId,
    },
    body,
  });
}

function paymentLinkEvent(eventName, linkId, payment = undefined) {
  const linkEntity =
    eventName === 'payment_link.paid'
      ? {
          id: linkId,
          status: 'paid',
          amount: 250000,
          amount_paid: 250000,
          currency: 'INR',
        }
      : {
          id: linkId,
          status: eventName === 'payment_link.expired' ? 'expired' : 'cancelled',
          amount: 125000,
          amount_paid: 0,
          currency: 'INR',
        };
  return {
    event: eventName,
    payload: {
      payment_link: { entity: linkEntity },
      ...(payment ? { payment: { entity: payment } } : {}),
    },
  };
}

before(async () => {
  server = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString('utf8');

    if (request.method !== 'POST' || request.url !== '/v1/payment_links') {
      response.writeHead(404).end();
      return;
    }
    if (
      request.headers.authorization !==
      `Basic ${Buffer.from('rzp_test_local_only:local-mock-secret-only').toString('base64')}`
    ) {
      response.writeHead(401).end();
      return;
    }

    const body = JSON.parse(raw);
    providerRequests.push(body);
    if (nextProviderFailure !== null) {
      const status = nextProviderFailure;
      nextProviderFailure = null;
      response.writeHead(status, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ error: 'Local mock rejection.' }));
      return;
    }
    assert.equal(body.currency, 'INR');
    assert.equal(body.accept_partial, false);
    const id = `plink_emulator_${randomUUID()}`;
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ id, short_url: `https://rzp.io/i/${id}` }));
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  process.env.RAZORPAY_MOCK_URL =
    `http://127.0.0.1:${address.port}/v1/payment_links`;
  ({ default: createLink } = await import('../admin-web/api/payments/create-link.ts'));
  ({ default: handleWebhook } = await import('../admin-web/api/payments/webhook.ts'));
  ({ authenticateRequest } = await import('../admin-web/server/payment-auth.ts'));
  ({ createPaymentLinkForUser, requestPaymentLink } =
    await import('../src/services/payments/api.ts'));
  createLink = createLink.fetch;
  handleWebhook = handleWebhook.fetch;

  apiServer = createServer(async (incoming, outgoing) => {
    try {
      const chunks = [];
      for await (const chunk of incoming) chunks.push(chunk);
      const rawBody = Buffer.concat(chunks);
      const headers = new Headers();
      for (const [name, value] of Object.entries(incoming.headers)) {
        if (
          typeof value === 'string' &&
          !['connection', 'content-length', 'host', 'transfer-encoding'].includes(name)
        ) {
          headers.set(name, value);
        }
      }
      const method = incoming.method ?? 'GET';
      const request = new Request(`http://${incoming.headers.host}${incoming.url}`, {
        method,
        headers,
        ...(rawBody.length > 0 ? { body: rawBody } : {}),
      });
      const handler =
        incoming.url?.startsWith('/api/payments/create-link')
          ? createLink
          : incoming.url?.startsWith('/api/payments/webhook')
            ? handleWebhook
            : null;
      const result = handler
        ? await handler(request)
        : Response.json({ error: 'Not found.' }, { status: 404 });
      outgoing.statusCode = result.status;
      result.headers.forEach((value, name) => outgoing.setHeader(name, value));
      outgoing.end(Buffer.from(await result.arrayBuffer()));
    } catch (error) {
      outgoing.writeHead(500, { 'Content-Type': 'application/json' });
      outgoing.end(JSON.stringify({ error: error instanceof Error ? error.message : 'Unknown error.' }));
    }
  });
  await new Promise((resolve, reject) => {
    apiServer.once('error', reject);
    apiServer.listen(0, '127.0.0.1', resolve);
  });
  const apiAddress = apiServer.address();
  apiBaseUrl = `http://127.0.0.1:${apiAddress.port}`;
  process.env.EXPO_PUBLIC_PAYMENTS_API_BASE_URL = apiBaseUrl;
});

after(async () => {
  await signOut(clientAuth).catch(() => undefined);
  await Promise.all([...createdRefs].map((ref) => ref.delete().catch(() => undefined)));
  await Promise.all(createdUserIds.map((uid) => adminAuth.deleteUser(uid).catch(() => undefined)));
  await deleteClientApp(clientApp);
  await deleteAdminApp(adminApp);
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (apiServer) {
    await new Promise((resolve) => apiServer.close(resolve));
  }
});

test('creates a link using server price and reserves stock; retries are idempotent', async () => {
  const customer = await createUser('create');
  const productId = `product-${randomUUID()}`;
  const productRef = await createProduct(productId, 5);
  const idempotencyKey = `checkout-${randomUUID()}`;
  const beforeCount = providerRequests.length;
  const request = {
    lines: [{ productId, quantity: 2 }],
    addressId: customer.addressId,
    idempotencyKey,
    amount: 1,
  };

  const firstResponse = await createLink(checkoutRequest(customer.idToken, request));
  const first = await firstResponse.json();
  assert.equal(firstResponse.status, 200);
  track(firestore.collection('orders').doc(first.orderId));
  track(firestore.collection('payments').doc(first.orderId));

  const retryResponse = await createLink(checkoutRequest(customer.idToken, request));
  const retry = await retryResponse.json();
  const conflictResponse = await createLink(
    checkoutRequest(customer.idToken, {
      ...request,
      lines: [{ productId, quantity: 1 }],
    })
  );
  const [order, payment, product] = await Promise.all([
    firestore.collection('orders').doc(first.orderId).get(),
    firestore.collection('payments').doc(first.orderId).get(),
    productRef.get(),
  ]);
  assert.equal(retryResponse.status, 200);
  assert.equal(conflictResponse.status, 409);
  assert.equal(retry.paymentLinkId, first.paymentLinkId);
  assert.equal(order.data().total.amountInPaise, 250000);
  assert.equal(order.data().payment.status, 'pending');
  assert.equal(payment.data().amount.amountInPaise, 250000);
  assert.equal(product.data().stockQuantity, 3);
  assert.equal(providerRequests.length, beforeCount + 1);
  assert.equal(providerRequests.at(-1).amount, 250000);
  const nowSeconds = Math.floor(Date.now() / 1000);
  assert.ok(providerRequests.at(-1).expire_by >= nowSeconds + 1790);
  assert.ok(providerRequests.at(-1).expire_by <= nowSeconds + 1810);
  assert.equal(first.razorpayKeyId, 'rzp_test_local_only');
  assert.equal(JSON.stringify(first).includes('local-mock-secret-only'), false);
});

test('mobile payment client completes checkout through the local HTTP API and emulator', async () => {
  const customer = await createUser('mobile-http');
  const productId = `product-${randomUUID()}`;
  const productRef = await createProduct(productId, 3);
  const idempotencyKey = `mobile-${randomUUID()}`;
  const response = await createPaymentLinkForUser(
    customer.uid,
    {
      lines: [{ productId, quantity: 2 }],
      addressId: customer.addressId,
      idempotencyKey,
    },
    { uid: customer.uid, getIdToken: async () => customer.idToken }
  );
  track(firestore.collection('orders').doc(response.orderId));
  track(firestore.collection('payments').doc(response.orderId));
  const [order, product] = await Promise.all([
    firestore.collection('orders').doc(response.orderId).get(),
    productRef.get(),
  ]);

  assert.equal(order.data().buyerId, customer.uid);
  assert.equal(order.data().payment.status, 'pending');
  assert.equal(product.data().stockQuantity, 1);
  assert.equal(providerRequests.at(-1).amount, 250000);
  assert.equal(response.paymentUrl.startsWith('https://rzp.io/'), true);
});

test('a lost HTTP response can be retried with the same key without a second order', async () => {
  const customer = await createUser('http-timeout');
  const productId = `product-${randomUUID()}`;
  const productRef = await createProduct(productId, 4);
  const idempotencyKey = `timeout-${randomUUID()}`;
  const request = {
    lines: [{ productId, quantity: 2 }],
    addressId: customer.addressId,
    idempotencyKey,
  };
  let loseFirstResponse = true;
  const beforeCount = providerRequests.length;
  const lostResponseFetcher = async (url, init) => {
    const response = await fetch(url, init);
    if (loseFirstResponse) {
      loseFirstResponse = false;
      throw new Error('Simulated client-side response timeout.');
    }
    return response;
  };

  await assert.rejects(
    requestPaymentLink(apiBaseUrl, customer.idToken, request, lostResponseFetcher),
    (error) => error.code === 'network-uncertain'
  );
  const retry = await requestPaymentLink(apiBaseUrl, customer.idToken, request);
  track(firestore.collection('orders').doc(retry.orderId));
  track(firestore.collection('payments').doc(retry.orderId));
  const [orders, product] = await Promise.all([
    firestore.collection('orders').where('buyerId', '==', customer.uid).get(),
    productRef.get(),
  ]);

  assert.equal(orders.size, 1);
  assert.equal(product.data().stockQuantity, 2);
  assert.equal(providerRequests.length, beforeCount + 1);
});

test('rejects invalid Firebase tokens and does not create an order', async () => {
  const customer = await createUser('bad-token');
  const productId = `product-${randomUUID()}`;
  await createProduct(productId, 2);
  const beforeCount = providerRequests.length;
  const response = await createLink(
    checkoutRequest('not-a-firebase-token', {
      lines: [{ productId, quantity: 1 }],
      addressId: customer.addressId,
      idempotencyKey: `invalid-${randomUUID()}`,
    })
  );
  assert.equal(response.status, 401);
  assert.equal(providerRequests.length, beforeCount);
});

test('rejects missing and malformed Authorization headers', async () => {
  const customer = await createUser('missing-token');
  const productId = `product-${randomUUID()}`;
  await createProduct(productId, 2);
  const body = JSON.stringify({
    lines: [{ productId, quantity: 1 }],
    addressId: customer.addressId,
    idempotencyKey: `missing-${randomUUID()}`,
  });
  const missing = await createLink(
    new Request('https://califnco.test/api/payments/create-link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    })
  );
  const malformed = await createLink(
    new Request('https://califnco.test/api/payments/create-link', {
      method: 'POST',
      headers: { Authorization: 'Bearer token extra', 'Content-Type': 'application/json' },
      body,
    })
  );
  assert.equal(missing.status, 401);
  assert.equal(malformed.status, 401);
});

test('maps an expired Firebase ID-token verifier error to an unauthorized response', async () => {
  const request = new Request('https://califnco.test/api/payments/create-link', {
    method: 'POST',
    headers: { Authorization: 'Bearer expired.token.value' },
  });
  await assert.rejects(
    authenticateRequest(request, async () => {
      throw Object.assign(new Error('Expired ID token.'), { code: 'auth/id-token-expired' });
    }),
    (error) => error.status === 401 && error.code === 'unauthenticated'
  );
});

test('allows configured Web preflight and rejects an unconfigured origin', async () => {
  const beforeCount = providerRequests.length;
  const allowedPreflight = await fetch(`${apiBaseUrl}/api/payments/create-link`, {
    method: 'OPTIONS',
    headers: {
      Origin: 'http://localhost:8081',
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'authorization,content-type',
    },
  });
  const allowedRequest = await fetch(`${apiBaseUrl}/api/payments/create-link`, {
    method: 'POST',
    headers: {
      Origin: 'http://localhost:8081',
      Authorization: 'Bearer invalid-local-token',
      'Content-Type': 'application/json',
    },
    body: '{}',
  });
  const blockedOrigin = await fetch(`${apiBaseUrl}/api/payments/create-link`, {
    method: 'POST',
    headers: { Origin: 'https://not-allowed.example', 'Content-Type': 'application/json' },
    body: '{}',
  });

  assert.equal(allowedPreflight.status, 204);
  assert.equal(
    allowedPreflight.headers.get('access-control-allow-origin'),
    'http://localhost:8081'
  );
  assert.equal(allowedPreflight.headers.get('access-control-allow-methods'), 'POST, OPTIONS');
  assert.equal(allowedRequest.status, 401);
  assert.equal(
    allowedRequest.headers.get('access-control-allow-origin'),
    'http://localhost:8081'
  );
  assert.equal(blockedOrigin.status, 403);
  assert.equal(providerRequests.length, beforeCount);
});

test('rejects inactive and insufficient-stock products before contacting Razorpay', async () => {
  const customer = await createUser('catalog-validation');
  const inactiveId = `product-${randomUUID()}`;
  const insufficientId = `product-${randomUUID()}`;
  await createProduct(inactiveId, 10, { active: false });
  await createProduct(insufficientId, 1);
  const beforeCount = providerRequests.length;

  for (const [productId, quantity] of [
    [inactiveId, 1],
    [insufficientId, 2],
  ]) {
    const response = await createLink(
      checkoutRequest(customer.idToken, {
        lines: [{ productId, quantity }],
        addressId: customer.addressId,
        idempotencyKey: `invalid-stock-${randomUUID()}`,
      })
    );
    assert.equal(response.status, 409);
  }
  assert.equal(providerRequests.length, beforeCount);
});

test('uses approved dealer price and rejects dealer orders below the minimum quantity', async () => {
  const dealer = await createUser('dealer', { dealer: true });
  const productId = `product-${randomUUID()}`;
  await createProduct(productId, 10);
  const priceRef = track(
    firestore.collection('dealerPrices').doc(dealer.uid).collection('products').doc(productId)
  );
  await priceRef.set({
    productId,
    unitPrice: { amountInPaise: 90000, currency: 'INR' },
    minimumOrderQuantity: 2,
  });
  const beforeCount = providerRequests.length;

  const invalidResponse = await createLink(
    checkoutRequest(dealer.idToken, {
      lines: [{ productId, quantity: 1 }],
      addressId: dealer.addressId,
      idempotencyKey: `dealer-small-${randomUUID()}`,
    })
  );
  assert.equal(invalidResponse.status, 409);
  assert.equal(providerRequests.length, beforeCount);

  const result = await createCheckout(dealer, productId, 2);
  assert.equal(providerRequests.at(-1).amount, 180000);
  assert.equal(result.paymentUrl.startsWith('https://rzp.io/'), true);
});

test('restores stock and fails order/payment after a definitive provider rejection', async () => {
  const customer = await createUser('provider-reject');
  const productId = `product-${randomUUID()}`;
  const productRef = await createProduct(productId, 4);
  nextProviderFailure = 422;
  const response = await createLink(
    checkoutRequest(customer.idToken, {
      lines: [{ productId, quantity: 3 }],
      addressId: customer.addressId,
      idempotencyKey: `reject-${randomUUID()}`,
    })
  );
  const result = await response.json();
  assert.equal(response.status, 503);
  assert.equal(result.error.code, 'payment-link-rejected');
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
  track(orders.docs[0].ref);
  track(payments.docs[0].ref);
});

test('keeps reserved stock when Razorpay creation outcome is ambiguous', async () => {
  const customer = await createUser('provider-ambiguous');
  const productId = `product-${randomUUID()}`;
  const productRef = await createProduct(productId, 3);
  const idempotencyKey = `ambiguous-${randomUUID()}`;
  nextProviderFailure = 503;
  const beforeCount = providerRequests.length;
  const request = {
    lines: [{ productId, quantity: 2 }],
    addressId: customer.addressId,
    idempotencyKey,
  };

  const response = await createLink(checkoutRequest(customer.idToken, request));
  const result = await response.json();
  const orders = await firestore.collection('orders').where('buyerId', '==', customer.uid).get();
  assert.equal(response.status, 503);
  assert.equal(result.error.code, 'payment-link-reconciliation-required');
  assert.equal(orders.size, 1);
  assert.equal(orders.docs[0].data().payment.paymentLinkCreationState, 'unknown');
  track(orders.docs[0].ref);
  track(firestore.collection('payments').doc(orders.docs[0].id));

  const retryResponse = await createLink(checkoutRequest(customer.idToken, request));
  const product = await productRef.get();
  assert.equal(retryResponse.status, 409);
  assert.equal(product.data().stockQuantity, 1);
  assert.equal(providerRequests.length, beforeCount + 1);
});

test('rejects an invalid webhook signature without changing payment state', async () => {
  const customer = await createUser('bad-webhook');
  const productId = `product-${randomUUID()}`;
  await createProduct(productId, 3);
  const checkout = await createCheckout(customer, productId, 2);
  const event = paymentLinkEvent('payment_link.paid', checkout.paymentLinkId, {
    id: `pay_${randomUUID().replace(/-/g, '')}`,
    status: 'captured',
    amount: 250000,
    currency: 'INR',
  });
  const invalid = await handleWebhook(
    new Request('https://califnco.test/api/payments/webhook', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Razorpay-Signature': '0'.repeat(64),
        'X-Razorpay-Event-Id': randomUUID(),
      },
      body: JSON.stringify(event),
    })
  );
  assert.equal(invalid.status, 401);
  const order = await firestore.collection('orders').doc(checkout.orderId).get();
  assert.equal(order.data().payment.status, 'pending');
});

test('a failed payment attempt stays retryable until a terminal link event', async () => {
  const customer = await createUser('retryable-failure');
  const productId = `product-${randomUUID()}`;
  const productRef = await createProduct(productId, 4);
  const checkout = await createCheckout(customer, productId, 1);
  const failedAttempt = {
    event: 'payment.failed',
    payload: {
      payment: {
        entity: {
          id: `pay_${randomUUID().replace(/-/g, '')}`,
          status: 'failed',
          amount: 125000,
          currency: 'INR',
        },
      },
    },
  };
  const attemptResponse = await sendWebhook(failedAttempt);
  const [pendingOrder, reservedProduct] = await Promise.all([
    firestore.collection('orders').doc(checkout.orderId).get(),
    productRef.get(),
  ]);
  assert.equal(attemptResponse.status, 200);
  assert.equal(pendingOrder.data().payment.status, 'pending');
  assert.equal(reservedProduct.data().stockQuantity, 3);

  const terminalResponse = await sendWebhook(
    paymentLinkEvent('payment_link.expired', checkout.paymentLinkId)
  );
  const [terminalOrder, restoredProduct] = await Promise.all([
    firestore.collection('orders').doc(checkout.orderId).get(),
    productRef.get(),
  ]);
  assert.equal(terminalResponse.status, 200);
  assert.equal(terminalOrder.data().payment.status, 'failed');
  assert.equal(terminalOrder.data().status, 'cancelled');
  assert.equal(restoredProduct.data().stockQuantity, 4);
});

test('verifies raw webhook signatures and processes paid events idempotently', async () => {
  const customer = await createUser('paid-webhook');
  const productId = `product-${randomUUID()}`;
  const productRef = await createProduct(productId, 5);
  const checkout = await createCheckout(customer, productId, 2);
  const paymentId = `pay_${randomUUID().replace(/-/g, '')}`;
  const event = paymentLinkEvent('payment_link.paid', checkout.paymentLinkId, {
    id: paymentId,
    status: 'captured',
    amount: 250000,
    currency: 'INR',
  });
  const rawBody = ` ${JSON.stringify(event)} `;
  const eventId = `evt_${randomUUID().replace(/-/g, '')}`;
  const secondEventId = `evt_${randomUUID().replace(/-/g, '')}`;
  const first = await sendWebhook(event, eventId, rawBody);
  const duplicate = await sendWebhook(event, eventId, rawBody);
  const duplicatePayment = await sendWebhook(event, secondEventId, rawBody);
  const [order, payment, product, claim] = await Promise.all([
    firestore.collection('orders').doc(checkout.orderId).get(),
    firestore.collection('payments').doc(checkout.orderId).get(),
    productRef.get(),
    firestore.collection('razorpayPaymentClaims').doc(paymentId).get(),
  ]);
  track(firestore.collection('razorpayPaymentClaims').doc(paymentId));
  track(
    firestore.collection('webhookEvents').doc(createHash('sha256').update(eventId).digest('hex'))
  );
  track(
    firestore.collection('webhookEvents').doc(createHash('sha256').update(secondEventId).digest('hex'))
  );

  assert.equal(first.status, 200);
  assert.equal(duplicate.status, 200);
  assert.equal(duplicatePayment.status, 200);
  assert.equal(order.data().payment.status, 'paid');
  assert.equal(order.data().payment.razorpayPaymentId, paymentId);
  assert.equal(payment.data().status, 'paid');
  assert.equal(product.data().stockQuantity, 3);
  assert.equal(claim.exists, true);
});

test('prevents one captured Razorpay payment ID from being claimed by another order', async () => {
  const firstCustomer = await createUser('payment-claim-first');
  const secondCustomer = await createUser('payment-claim-second');
  const firstProductId = `product-${randomUUID()}`;
  const secondProductId = `product-${randomUUID()}`;
  await createProduct(firstProductId, 4);
  await createProduct(secondProductId, 4);
  const firstCheckout = await createCheckout(firstCustomer, firstProductId, 2);
  const secondCheckout = await createCheckout(secondCustomer, secondProductId, 2);
  const paymentId = `pay_${randomUUID().replace(/-/g, '')}`;
  const firstEvent = paymentLinkEvent('payment_link.paid', firstCheckout.paymentLinkId, {
    id: paymentId,
    status: 'captured',
    amount: 250000,
    currency: 'INR',
  });
  const secondEvent = paymentLinkEvent('payment_link.paid', secondCheckout.paymentLinkId, {
    id: paymentId,
    status: 'captured',
    amount: 250000,
    currency: 'INR',
  });
  const firstResponse = await sendWebhook(firstEvent);
  const secondResponse = await sendWebhook(secondEvent);
  const [firstOrder, secondOrder] = await Promise.all([
    firestore.collection('orders').doc(firstCheckout.orderId).get(),
    firestore.collection('orders').doc(secondCheckout.orderId).get(),
  ]);
  track(firestore.collection('razorpayPaymentClaims').doc(paymentId));

  assert.equal(firstResponse.status, 200);
  assert.equal(secondResponse.status, 409);
  assert.equal(firstOrder.data().payment.status, 'paid');
  assert.equal(secondOrder.data().payment.status, 'pending');
});

test('restores stock once for a confirmed terminal payment-link failure', async () => {
  const customer = await createUser('expired-webhook');
  const productId = `product-${randomUUID()}`;
  const productRef = await createProduct(productId, 4);
  const checkout = await createCheckout(customer, productId, 1);
  const event = paymentLinkEvent('payment_link.expired', checkout.paymentLinkId);
  const firstEventId = `evt_${randomUUID().replace(/-/g, '')}`;
  const secondEventId = `evt_${randomUUID().replace(/-/g, '')}`;
  const first = await sendWebhook(event, firstEventId);
  const second = await sendWebhook(event, secondEventId);
  const [order, payment, product] = await Promise.all([
    firestore.collection('orders').doc(checkout.orderId).get(),
    firestore.collection('payments').doc(checkout.orderId).get(),
    productRef.get(),
  ]);
  for (const eventId of [firstEventId, secondEventId]) {
    track(
      firestore.collection('webhookEvents').doc(createHash('sha256').update(eventId).digest('hex'))
    );
  }

  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(order.data().status, 'cancelled');
  assert.equal(order.data().payment.status, 'failed');
  assert.equal(payment.data().status, 'failed');
  assert.equal(product.data().stockQuantity, 4);
});
