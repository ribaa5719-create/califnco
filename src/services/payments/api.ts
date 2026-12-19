import type { User } from 'firebase/auth';

import { initializeFirebaseClient } from '../firebase/client';

export interface CheckoutLine {
  productId: string;
  quantity: number;
}

export interface CreatePaymentLinkRequest {
  lines: CheckoutLine[];
  addressId: string;
  idempotencyKey: string;
}

export interface PaymentLinkSession {
  orderId: string;
  paymentLinkId: string;
  paymentUrl: string;
}

export interface KeyValueStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

export class PaymentApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status?: number
  ) {
    super(message);
    this.name = 'PaymentApiError';
  }
}

type IdTokenUser = Pick<User, 'uid' | 'getIdToken'>;
type Fetcher = typeof fetch;

interface CheckoutIntent {
  idempotencyKey: string;
  orderId?: string;
}

const requestTimeoutMs = 20_000;
const trustedPaymentHosts = ['rzp.io'];
const trustedPaymentDomain = 'razorpay.com';
const intentStoragePrefix = 'califnco:checkout-intents:';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPrivateIpv4(hostname: string): boolean {
  const octets = hostname.split('.').map(Number);
  if (
    octets.length !== 4 ||
    octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)
  ) {
    return false;
  }
  return (
    octets[0] === 10 ||
    octets[0] === 127 ||
    (octets[0] === 192 && octets[1] === 168) ||
    (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31)
  );
}

function isLocalDevelopmentHost(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname === '::1' ||
    hostname === '[::1]' ||
    isPrivateIpv4(hostname)
  );
}

function validateApiBaseUrl(value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new PaymentApiError('invalid-api-url', 'The payment API URL is invalid.');
  }
  if (
    !['https:', 'http:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  ) {
    throw new PaymentApiError('invalid-api-url', 'The payment API URL is invalid.');
  }
  if (
    url.protocol !== 'https:' &&
    !(
      process.env.NODE_ENV !== 'production' &&
      url.protocol === 'http:' &&
      isLocalDevelopmentHost(url.hostname)
    )
  ) {
    throw new PaymentApiError('insecure-api-url', 'The payment API must use HTTPS.');
  }
  return url;
}

function configuredApiBaseUrl(): string {
  const value = process.env.EXPO_PUBLIC_PAYMENTS_API_BASE_URL?.trim();
  if (!value) {
    throw new PaymentApiError(
      'payment-api-not-configured',
      'Checkout is not configured for this app environment.'
    );
  }
  return validateApiBaseUrl(value).origin;
}

function parsePaymentLinkSession(value: unknown): PaymentLinkSession {
  if (
    !isRecord(value) ||
    typeof value.orderId !== 'string' ||
    !value.orderId.trim() ||
    typeof value.paymentLinkId !== 'string' ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(value.paymentLinkId) ||
    typeof value.paymentUrl !== 'string'
  ) {
    throw new PaymentApiError(
      'invalid-payment-session',
      'The payment service returned an invalid session.'
    );
  }

  let paymentUrl: URL;
  try {
    paymentUrl = new URL(value.paymentUrl);
  } catch {
    throw new PaymentApiError(
      'untrusted-payment-url',
      'The payment service returned an untrusted payment URL.'
    );
  }
  const trustedHost =
    trustedPaymentHosts.includes(paymentUrl.hostname) ||
    paymentUrl.hostname === trustedPaymentDomain ||
    paymentUrl.hostname.endsWith(`.${trustedPaymentDomain}`);
  if (
    paymentUrl.protocol !== 'https:' ||
    paymentUrl.username ||
    paymentUrl.password ||
    !trustedHost
  ) {
    throw new PaymentApiError(
      'untrusted-payment-url',
      'The payment service returned an untrusted payment URL.'
    );
  }

  return {
    orderId: value.orderId,
    paymentLinkId: value.paymentLinkId,
    paymentUrl: paymentUrl.toString(),
  };
}

export function checkoutIntentFingerprint(
  lines: CheckoutLine[],
  addressId: string
): string {
  const canonicalLines = [...lines].sort((left, right) =>
    left.productId.localeCompare(right.productId)
  );
  return JSON.stringify({ lines: canonicalLines, addressId });
}

function parseIntentMap(value: string | null): Record<string, CheckoutIntent> {
  if (value === null) {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new PaymentApiError(
      'checkout-intent-unreadable',
      'Saved checkout retry information could not be read. Do not start a new checkout.'
    );
  }
  if (!isRecord(parsed)) {
    throw new PaymentApiError(
      'checkout-intent-unreadable',
      'Saved checkout retry information is invalid. Do not start a new checkout.'
    );
  }
  for (const entry of Object.values(parsed)) {
    if (
      !isRecord(entry) ||
      typeof entry.idempotencyKey !== 'string' ||
      entry.idempotencyKey.length < 8 ||
      entry.idempotencyKey.length > 128 ||
      (entry.orderId !== undefined && typeof entry.orderId !== 'string')
    ) {
      throw new PaymentApiError(
        'checkout-intent-unreadable',
        'Saved checkout retry information is invalid. Do not start a new checkout.'
      );
    }
  }
  return parsed as Record<string, CheckoutIntent>;
}

function intentStorageKey(userId: string): string {
  return `${intentStoragePrefix}${userId}`;
}

async function loadIntents(
  storage: KeyValueStorage,
  userId: string
): Promise<Record<string, CheckoutIntent>> {
  return parseIntentMap(await storage.getItem(intentStorageKey(userId)));
}

async function saveIntents(
  storage: KeyValueStorage,
  userId: string,
  intents: Record<string, CheckoutIntent>
): Promise<void> {
  await storage.setItem(intentStorageKey(userId), JSON.stringify(intents));
}

export async function getOrCreateCheckoutIdempotencyKey(
  storage: KeyValueStorage,
  userId: string,
  fingerprint: string,
  createKey: () => string
): Promise<string> {
  const intents = await loadIntents(storage, userId);
  const existing = intents[fingerprint];
  if (existing) {
    return existing.idempotencyKey;
  }
  const idempotencyKey = createKey();
  if (idempotencyKey.length < 8 || idempotencyKey.length > 128) {
    throw new Error('Generated checkout idempotency key is invalid.');
  }
  intents[fingerprint] = { idempotencyKey };
  await saveIntents(storage, userId, intents);
  return idempotencyKey;
}

export async function saveCheckoutOrderId(
  storage: KeyValueStorage,
  userId: string,
  fingerprint: string,
  idempotencyKey: string,
  orderId: string
): Promise<void> {
  const intents = await loadIntents(storage, userId);
  const intent = intents[fingerprint];
  if (!intent || intent.idempotencyKey !== idempotencyKey) {
    throw new Error('Checkout retry information changed before the order was saved.');
  }
  intents[fingerprint] = { ...intent, orderId };
  await saveIntents(storage, userId, intents);
}

export async function clearCheckoutIntent(
  storage: KeyValueStorage,
  userId: string,
  fingerprint: string
): Promise<void> {
  const intents = await loadIntents(storage, userId);
  if (!(fingerprint in intents)) {
    return;
  }
  delete intents[fingerprint];
  await saveIntents(storage, userId, intents);
}

export async function clearCheckoutIntentForOrder(
  storage: KeyValueStorage,
  userId: string,
  orderId: string
): Promise<void> {
  const intents = await loadIntents(storage, userId);
  let changed = false;
  for (const [fingerprint, intent] of Object.entries(intents)) {
    if (intent.orderId === orderId) {
      delete intents[fingerprint];
      changed = true;
    }
  }
  if (changed) {
    await saveIntents(storage, userId, intents);
  }
}

export async function requestPaymentLink(
  apiBaseUrl: string,
  idToken: string,
  request: CreatePaymentLinkRequest,
  fetcher: Fetcher = fetch
): Promise<PaymentLinkSession> {
  if (!idToken.trim()) {
    throw new PaymentApiError('unauthenticated', 'Sign in again to continue checkout.', 401);
  }
  const endpoint = new URL('/api/payments/create-link', validateApiBaseUrl(apiBaseUrl));
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), requestTimeoutMs);
  let response: Response;
  try {
    response = await fetcher(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        lines: request.lines.map(({ productId, quantity }) => ({ productId, quantity })),
        addressId: request.addressId,
        idempotencyKey: request.idempotencyKey,
      }),
      signal: controller.signal,
    });
  } catch {
    throw new PaymentApiError(
      'network-uncertain',
      'Checkout could not confirm the server response. Retry this same checkout; do not start a new order.'
    );
  } finally {
    clearTimeout(timeout);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new PaymentApiError(
      'invalid-payment-response',
      'The payment service returned an unreadable response.',
      response.status
    );
  }

  if (!response.ok) {
    const error = isRecord(payload) && isRecord(payload.error) ? payload.error : {};
    const code = typeof error.code === 'string' ? error.code : 'payment-request-failed';
    const message =
      typeof error.message === 'string'
        ? error.message
        : 'The payment service could not create a payment link.';
    throw new PaymentApiError(code, message, response.status);
  }
  return parsePaymentLinkSession(payload);
}

export async function createPaymentLinkForUser(
  expectedUserId: string,
  request: CreatePaymentLinkRequest,
  currentUser: IdTokenUser | null = initializeFirebaseClient().auth.currentUser
): Promise<PaymentLinkSession> {
  if (!currentUser) {
    throw new PaymentApiError('unauthenticated', 'Sign in again to continue checkout.', 401);
  }
  if (currentUser.uid !== expectedUserId) {
    throw new PaymentApiError(
      'auth-user-mismatch',
      'Your sign-in changed. Sign in again before continuing checkout.',
      401
    );
  }
  const idToken = await currentUser.getIdToken();
  if (!idToken) {
    throw new PaymentApiError('unauthenticated', 'Sign in again to continue checkout.', 401);
  }
  return requestPaymentLink(configuredApiBaseUrl(), idToken, request);
}

export function isConclusivePaymentSetupRejection(error: unknown): boolean {
  return error instanceof PaymentApiError && error.code === 'payment-link-rejected';
}
