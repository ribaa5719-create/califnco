import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  checkoutIntentFingerprint,
  clearCheckoutIntent,
  clearCheckoutIntentForOrder,
  createPaymentLinkForUser,
  getOrCreateCheckoutIdempotencyKey,
  isConclusivePaymentSetupRejection,
  PaymentApiError,
  requestPaymentLink,
  saveCheckoutOrderId,
} from './api';

function fakeStorage() {
  const values = new Map<string, string>();
  return {
    getItem: async (key: string) => values.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      values.set(key, value);
    },
  };
}

const checkoutRequest = {
  lines: [{ productId: 'product-a', quantity: 2 }],
  addressId: 'address-a',
  idempotencyKey: 'checkout-key-a',
};

test('checkout intent keys persist across retries and change with the checkout fingerprint', async () => {
  const storage = fakeStorage();
  let keyCount = 0;
  const createKey = () => `checkout-key-${++keyCount}`;
  const fingerprint = checkoutIntentFingerprint(checkoutRequest.lines, checkoutRequest.addressId);

  const first = await getOrCreateCheckoutIdempotencyKey(
    storage,
    'user-a',
    fingerprint,
    createKey
  );
  const retry = await getOrCreateCheckoutIdempotencyKey(
    storage,
    'user-a',
    fingerprint,
    createKey
  );
  const changedAddress = await getOrCreateCheckoutIdempotencyKey(
    storage,
    'user-a',
    checkoutIntentFingerprint(checkoutRequest.lines, 'address-b'),
    createKey
  );

  assert.equal(first, retry);
  assert.notEqual(first, changedAddress);
  assert.equal(keyCount, 2);
});

test('resolved checkout intents are cleared by fingerprint or order ID', async () => {
  const storage = fakeStorage();
  let keyCount = 0;
  const createKey = () => `checkout-key-${++keyCount}`;
  const fingerprint = checkoutIntentFingerprint(checkoutRequest.lines, checkoutRequest.addressId);

  const first = await getOrCreateCheckoutIdempotencyKey(
    storage,
    'user-a',
    fingerprint,
    createKey
  );
  await saveCheckoutOrderId(storage, 'user-a', fingerprint, first, 'order-a');
  await clearCheckoutIntentForOrder(storage, 'user-a', 'order-a');

  const second = await getOrCreateCheckoutIdempotencyKey(
    storage,
    'user-a',
    fingerprint,
    createKey
  );
  assert.notEqual(first, second);

  await clearCheckoutIntent(storage, 'user-a', fingerprint);
  assert.equal(await getOrCreateCheckoutIdempotencyKey(storage, 'user-a', fingerprint, createKey), 'checkout-key-3');
});

test('the mobile request sends only checkout identifiers and validates trusted URLs', async () => {
  let capturedUrl: URL | undefined;
  let capturedInit: RequestInit | undefined;
  const result = await requestPaymentLink(
    'http://127.0.0.1:3000',
    'firebase-id-token',
    checkoutRequest,
    async (url, init) => {
      capturedUrl = new URL(String(url));
      capturedInit = init;
      return Response.json({
        orderId: 'order-a',
        paymentLinkId: 'plink_local_a',
        paymentUrl: 'https://rzp.io/i/plink_local_a',
        razorpayKeyId: 'rzp_test_public_id',
      });
    }
  );
  const body = JSON.parse(String(capturedInit?.body));

  assert.equal(capturedUrl?.pathname, '/api/payments/create-link');
  assert.equal(capturedInit?.method, 'POST');
  assert.equal(new Headers(capturedInit?.headers).get('authorization'), 'Bearer firebase-id-token');
  assert.deepEqual(body, checkoutRequest);
  assert.equal('amount' in body, false);
  assert.equal(result.paymentUrl, 'https://rzp.io/i/plink_local_a');
});

test('untrusted payment URLs are rejected before use', async () => {
  for (const paymentUrl of [
    'http://rzp.io/pay',
    'https://evil.example/pay',
    'https://rzp.io.evil.example/pay',
    'https://user@rzp.io/pay',
  ]) {
    await assert.rejects(
      requestPaymentLink('http://127.0.0.1:3000', 'token', checkoutRequest, async () =>
        Response.json({
          orderId: 'order-a',
          paymentLinkId: 'plink_a',
          paymentUrl,
        })
      ),
      (error: unknown) =>
        error instanceof PaymentApiError && error.code === 'untrusted-payment-url'
    );
  }
});

test('missing or mismatched Firebase users do not make a payment request', async () => {
  const originalUrl = process.env.EXPO_PUBLIC_PAYMENTS_API_BASE_URL;
  delete process.env.EXPO_PUBLIC_PAYMENTS_API_BASE_URL;
  try {
    await assert.rejects(
      createPaymentLinkForUser('user-a', checkoutRequest, null),
      (error: unknown) => error instanceof PaymentApiError && error.code === 'unauthenticated'
    );
    await assert.rejects(
      createPaymentLinkForUser(
        'user-a',
        checkoutRequest,
        { uid: 'user-b', getIdToken: async () => 'token' }
      ),
      (error: unknown) => error instanceof PaymentApiError && error.code === 'auth-user-mismatch'
    );
  } finally {
    if (originalUrl === undefined) {
      delete process.env.EXPO_PUBLIC_PAYMENTS_API_BASE_URL;
    } else {
      process.env.EXPO_PUBLIC_PAYMENTS_API_BASE_URL = originalUrl;
    }
  }
});

test('network failures are marked uncertain and do not resolve the idempotency attempt', async () => {
  const storage = fakeStorage();
  const fingerprint = checkoutIntentFingerprint(checkoutRequest.lines, checkoutRequest.addressId);
  let keyCount = 0;
  const idempotencyKey = await getOrCreateCheckoutIdempotencyKey(
    storage,
    'user-a',
    fingerprint,
    () => `checkout-key-${++keyCount}`
  );
  const request = { ...checkoutRequest, idempotencyKey };

  await assert.rejects(
    requestPaymentLink('http://127.0.0.1:3000', 'token', request, async () => {
      throw new Error('simulated timeout');
    }),
    (error: unknown) =>
      error instanceof PaymentApiError && error.code === 'network-uncertain'
  );

  assert.equal(
    await getOrCreateCheckoutIdempotencyKey(storage, 'user-a', fingerprint, () => {
      keyCount += 1;
      return `checkout-key-${keyCount}`;
    }),
    idempotencyKey
  );
  assert.equal(isConclusivePaymentSetupRejection(new PaymentApiError('payment-link-rejected', 'rejected')), true);
  assert.equal(isConclusivePaymentSetupRejection(new PaymentApiError('network-uncertain', 'unknown')), false);
});
