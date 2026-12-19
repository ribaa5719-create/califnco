import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { logger } from 'firebase-functions';
import { onDocumentUpdated } from 'firebase-functions/v2/firestore';
import { HttpsError, onCall, onRequest } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import { setGlobalOptions } from 'firebase-functions/v2';

const app = getApps()[0] ?? initializeApp();
const db = getFirestore(app);
const auth = getAuth(app);
const messaging = getMessaging(app);

setGlobalOptions({ region: 'us-central1', maxInstances: 10 });

const razorpayKeyId = defineSecret('RAZORPAY_KEY_ID');
const razorpayKeySecret = defineSecret('RAZORPAY_KEY_SECRET');
const razorpayWebhookSecret = defineSecret('RAZORPAY_WEBHOOK_SECRET');
const cloudinaryCloudName = defineSecret('CLOUDINARY_CLOUD_NAME');
const cloudinaryApiKey = defineSecret('CLOUDINARY_API_KEY');
const cloudinaryApiSecret = defineSecret('CLOUDINARY_API_SECRET');
const razorpayPaymentLinksUrl = 'https://api.razorpay.com/v1/payment_links';

const categories = new Set([
  'ro-water-purifier',
  'uv-water-purifier',
  'uf-water-purifier',
  'ro-uv-water-purifier',
  'water-dispenser',
  'filters-accessories',
]);

type RecordValue = Record<string, unknown>;
type Role = 'customer' | 'dealer';
type Money = { amountInPaise: number; currency: 'INR' };
type CartLine = { productId: string; quantity: number };
type Address = {
  id: string;
  recipientName: string;
  phoneNumber: string;
  addressLine1: string;
  addressLine2?: string;
  locality: string;
  city: string;
  state: string;
  postalCode: string;
  coordinates?: { latitude: number; longitude: number };
  label?: string;
  isDefault?: boolean;
};

function isRecord(value: unknown): value is RecordValue {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireRecord(value: unknown, name: string): RecordValue {
  if (!isRecord(value)) {
    throw new HttpsError('invalid-argument', `${name} must be an object.`);
  }
  return value;
}

function requireString(
  value: unknown,
  name: string,
  options: { maxLength?: number; minLength?: number } = {}
): string {
  if (
    typeof value !== 'string' ||
    value.trim().length < (options.minLength ?? 1) ||
    value.length > (options.maxLength ?? 500)
  ) {
    throw new HttpsError('invalid-argument', `${name} is invalid.`);
  }
  return value.trim();
}

function requireDocumentId(value: unknown, name: string): string {
  const id = requireString(value, name, { maxLength: 128 });
  if (!/^[A-Za-z0-9_-]+$/.test(id)) {
    throw new HttpsError('invalid-argument', `${name} is invalid.`);
  }
  return id;
}

function requirePositiveInteger(value: unknown, name: string): number {
  if (!Number.isSafeInteger(value) || (value as number) < 1) {
    throw new HttpsError('invalid-argument', `${name} must be a positive whole number.`);
  }
  return value as number;
}

function requireMoney(value: unknown, name: string): Money {
  const money = requireRecord(value, name);
  if (
    !Number.isSafeInteger(money.amountInPaise) ||
    (money.amountInPaise as number) < 0 ||
    money.currency !== 'INR'
  ) {
    throw new HttpsError('failed-precondition', `${name} is not valid INR pricing.`);
  }
  return { amountInPaise: money.amountInPaise as number, currency: 'INR' };
}

function parseCartLines(value: unknown): CartLine[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 50) {
    throw new HttpsError('invalid-argument', 'Cart must contain between 1 and 50 items.');
  }

  const seen = new Set<string>();
  return value.map((item, index) => {
    const line = requireRecord(item, `Cart item ${index + 1}`);
    const productId = requireString(line.productId, 'Product ID', { maxLength: 128 });
    if (!/^[A-Za-z0-9_-]+$/.test(productId) || seen.has(productId)) {
      throw new HttpsError('invalid-argument', 'Cart product IDs must be unique and valid.');
    }
    seen.add(productId);
    return {
      productId,
      quantity: requirePositiveInteger(line.quantity, 'Quantity'),
    };
  });
}

function parseAddress(addressId: string, value: unknown): Address {
  const data = requireRecord(value, 'Saved address');
  const coordinates = data.coordinates;
  const address: Address = {
    id: addressId,
    recipientName: requireString(data.recipientName, 'Recipient name', { maxLength: 120 }),
    phoneNumber: requireString(data.phoneNumber, 'Phone number', { maxLength: 40 }),
    addressLine1: requireString(data.addressLine1, 'Address line', { maxLength: 250 }),
    locality: requireString(data.locality, 'Locality', { maxLength: 120 }),
    city: requireString(data.city, 'City', { maxLength: 120 }),
    state: requireString(data.state, 'State', { maxLength: 120 }),
    postalCode: requireString(data.postalCode, 'Postal code', { maxLength: 20 }),
  };

  for (const field of ['addressLine2', 'label'] as const) {
    if (typeof data[field] === 'string' && data[field].trim()) {
      address[field] = requireString(data[field], field, { maxLength: 250 });
    }
  }
  if (typeof data.isDefault === 'boolean') {
    address.isDefault = data.isDefault;
  }
  if (coordinates !== undefined) {
    const point = requireRecord(coordinates, 'Address coordinates');
    if (
      typeof point.latitude !== 'number' ||
      typeof point.longitude !== 'number' ||
      !Number.isFinite(point.latitude) ||
      !Number.isFinite(point.longitude) ||
      point.latitude < -90 ||
      point.latitude > 90 ||
      point.longitude < -180 ||
      point.longitude > 180
    ) {
      throw new HttpsError('invalid-argument', 'Address coordinates are invalid.');
    }
    address.coordinates = { latitude: point.latitude, longitude: point.longitude };
  }

  return address;
}

function requireUserId(uid: string | undefined): string {
  if (!uid) {
    throw new HttpsError('unauthenticated', 'Sign in to continue.');
  }
  return uid;
}

function requireAdmin(request: { auth?: { token: RecordValue } | null }): void {
  if (!request.auth || request.auth.token.role !== 'admin') {
    throw new HttpsError('permission-denied', 'Administrator access is required.');
  }
}

function orderIdForRequest(uid: string, requestId: string): string {
  return `ord_${createHash('sha256').update(`${uid}:${requestId}`).digest('hex').slice(0, 40)}`;
}

function getRazorpayPaymentLinksUrl(): string {
  if (process.env.FUNCTIONS_EMULATOR !== 'true') {
    return razorpayPaymentLinksUrl;
  }

  const mockUrl = process.env.RAZORPAY_MOCK_URL;
  if (!mockUrl) {
    throw new Error('RAZORPAY_MOCK_URL must be set when running the Functions emulator.');
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(mockUrl);
  } catch {
    throw new Error('RAZORPAY_MOCK_URL must be a valid loopback HTTP URL.');
  }
  if (
    parsedUrl.protocol !== 'http:' ||
    parsedUrl.hostname !== '127.0.0.1' ||
    parsedUrl.username ||
    parsedUrl.password
  ) {
    throw new Error('RAZORPAY_MOCK_URL must use HTTP on 127.0.0.1 without credentials.');
  }
  return parsedUrl.toString();
}

async function createRazorpayPaymentLink(
  body: RecordValue
): Promise<{ id: string; short_url: string }> {
  const credentials = Buffer.from(
    `${razorpayKeyId.value()}:${razorpayKeySecret.value()}`
  ).toString('base64');
  const response = await fetch(getRazorpayPaymentLinksUrl(), {
    method: 'POST',
    headers: {
      Authorization: `Basic ${credentials}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`Razorpay returned HTTP ${response.status}.`);
  }
  const result = requireRecord(await response.json(), 'Razorpay response');
  return {
    id: requireString(result.id, 'Razorpay payment link ID'),
    short_url: requireString(result.short_url, 'Razorpay payment URL'),
  };
}

export const createRazorpayCheckout = onCall(
  { secrets: [razorpayKeyId, razorpayKeySecret] },
  async (request) => {
    const uid = requireUserId(request.auth?.uid);
    const publicKeyId = razorpayKeyId.value();
    if (!publicKeyId.startsWith('rzp_test_')) {
      throw new HttpsError(
        'failed-precondition',
        'Checkout is restricted to Razorpay Test Mode credentials.'
      );
    }
    const profile = await auth.getUser(uid);
    const data = requireRecord(request.data, 'Checkout request');
    const lines = parseCartLines(data.lines);
    const addressId = requireDocumentId(data.addressId, 'Address ID');
    const requestId = requireString(data.idempotencyKey, 'Idempotency key', {
      minLength: 8,
      maxLength: 128,
    });
    const orderId = orderIdForRequest(uid, requestId);
    const orderRef = db.collection('orders').doc(orderId);
    const paymentRef = db.collection('payments').doc(orderId);

    const reservation = await db.runTransaction(async (transaction) => {
      const existingOrder = await transaction.get(orderRef);
      if (existingOrder.exists) {
        return { kind: 'existing' as const, existing: existingOrder.data() as RecordValue };
      }

      const userRef = db.collection('users').doc(uid);
      const addressRef = userRef.collection('addresses').doc(addressId);
      const productRefs = lines.map((line) => db.collection('products').doc(line.productId));
      const dealerPriceRefs = lines.map((line) =>
        db.collection('dealerPrices').doc(uid).collection('products').doc(line.productId)
      );
      const [userSnapshot, addressSnapshot, ...pricingAndProducts] = await Promise.all([
        transaction.get(userRef),
        transaction.get(addressRef),
        ...productRefs.map((ref) => transaction.get(ref)),
        ...(request.auth?.token.role === 'dealer'
          ? dealerPriceRefs.map((ref) => transaction.get(ref))
          : []),
      ]);

      if (!userSnapshot.exists || !addressSnapshot.exists) {
        throw new HttpsError('failed-precondition', 'Profile or delivery address was not found.');
      }
      const user = userSnapshot.data() as RecordValue;
      const isDealer =
        user.role === 'dealer' &&
        user.dealerStatus === 'approved' &&
        request.auth?.token.role === 'dealer' &&
        request.auth.token.dealerApproved === true;
      if (user.role !== 'customer' && !isDealer) {
        throw new HttpsError('permission-denied', 'The account is not approved to place orders.');
      }

      const productSnapshots = pricingAndProducts.slice(0, lines.length);
      const dealerPriceSnapshots = isDealer
        ? pricingAndProducts.slice(lines.length)
        : [];
      const address = parseAddress(addressId, addressSnapshot.data());
      const now = new Date().toISOString();
      const orderLines: Array<RecordValue> = [];
      let totalInPaise = 0;

      for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index];
        const productSnapshot = productSnapshots[index];
        if (!productSnapshot.exists) {
          throw new HttpsError('not-found', `Product "${line.productId}" was not found.`);
        }
        const product = productSnapshot.data() as RecordValue;
        if (
          product.isActive !== true ||
          typeof product.stockQuantity !== 'number' ||
          !Number.isSafeInteger(product.stockQuantity) ||
          product.stockQuantity < 0
        ) {
          throw new HttpsError('failed-precondition', `${String(product.name)} is unavailable.`);
        }
        if (line.quantity > product.stockQuantity) {
          throw new HttpsError(
            'failed-precondition',
            `Only ${product.stockQuantity} units of ${String(product.name)} are in stock.`
          );
        }

        let unitPrice = requireMoney(product.retailPrice, 'Retail price');
        if (isDealer) {
          const dealerPriceSnapshot = dealerPriceSnapshots[index];
          if (!dealerPriceSnapshot?.exists) {
            throw new HttpsError(
              'failed-precondition',
              `Dealer pricing is unavailable for ${String(product.name)}.`
            );
          }
          const dealerPrice = dealerPriceSnapshot.data() as RecordValue;
          if (
            dealerPrice.productId !== line.productId ||
            requirePositiveInteger(dealerPrice.minimumOrderQuantity, 'Minimum order quantity') >
              line.quantity
          ) {
            throw new HttpsError(
              'failed-precondition',
              `The minimum order quantity for ${String(product.name)} is not met.`
            );
          }
          unitPrice = requireMoney(dealerPrice.unitPrice, 'Dealer price');
        }

        const lineTotal = unitPrice.amountInPaise * line.quantity;
        if (!Number.isSafeInteger(lineTotal)) {
          throw new HttpsError('invalid-argument', 'Order amount is too large.');
        }
        totalInPaise += lineTotal;
        if (!Number.isSafeInteger(totalInPaise)) {
          throw new HttpsError('invalid-argument', 'Order total is too large.');
        }
        orderLines.push({
          productId: line.productId,
          sku: requireString(product.sku, 'Product SKU', { maxLength: 120 }),
          productName: requireString(product.name, 'Product name', { maxLength: 200 }),
          quantity: line.quantity,
          unitPrice,
          lineTotal: { amountInPaise: lineTotal, currency: 'INR' },
        });
      }

      if (totalInPaise <= 0) {
        throw new HttpsError('failed-precondition', 'Order total must be greater than zero.');
      }
      const money = { amountInPaise: totalInPaise, currency: 'INR' };
      const orderNumber = `CF-${Date.now()}-${randomBytes(3).toString('hex').toUpperCase()}`;
      const order = {
        id: orderId,
        orderNumber,
        buyerId: uid,
        buyerRole: isDealer ? 'dealer' : 'customer',
        lines: orderLines,
        subtotal: money,
        total: money,
        status: 'pending',
        payment: { provider: 'razorpay', status: 'pending' },
        shippingAddress: address,
        createdAt: now,
        updatedAt: now,
      };

      for (let index = 0; index < lines.length; index += 1) {
        transaction.update(productRefs[index], {
          stockQuantity: (productSnapshots[index].data() as RecordValue).stockQuantity as number -
            lines[index].quantity,
          updatedAt: now,
        });
      }
      transaction.create(orderRef, order);
      transaction.create(paymentRef, {
        id: orderId,
        orderId,
        buyerId: uid,
        amount: money,
        provider: 'razorpay',
        status: 'pending',
        createdAt: now,
        updatedAt: now,
      });

      return { kind: 'created' as const, order };
    });

    if (reservation.kind === 'existing') {
      const existing = reservation.existing;
      if (
        existing.paymentLinkUrl &&
        existing.payment &&
        isRecord(existing.payment) &&
        typeof existing.payment.razorpayPaymentLinkId === 'string'
      ) {
        return {
          orderId,
          paymentLinkId: existing.payment.razorpayPaymentLinkId,
          paymentUrl: existing.paymentLinkUrl,
          razorpayKeyId: publicKeyId,
        };
      }
      throw new HttpsError(
        'failed-precondition',
        'This checkout request is already being processed. Start a new checkout if it does not complete.'
      );
    }

    const order = reservation.order;
    const total = order.total as Money;
    let paymentLink: { id: string; short_url: string };
    try {
      paymentLink = await createRazorpayPaymentLink({
        amount: total.amountInPaise,
        currency: total.currency,
        accept_partial: false,
        reference_id: orderId,
        description: `Califnco order ${String(order.orderNumber)}`,
        customer: {
          name: String((order.shippingAddress as RecordValue).recipientName),
          email: profile.email,
          contact: String((order.shippingAddress as RecordValue).phoneNumber),
        },
        notify: { sms: false, email: false },
        reminder_enable: false,
      });
    } catch (error) {
      logger.error('Unable to create the Razorpay payment link.', {
        orderId,
        error: error instanceof Error ? error.message : 'Unknown provider error',
      });
      await db.runTransaction(async (transaction) => {
        const currentOrder = await transaction.get(orderRef);
        if (!currentOrder.exists || currentOrder.data()?.status === 'cancelled') {
          return;
        }
        const productRefs = lines.map((line) => db.collection('products').doc(line.productId));
        const products = await Promise.all(productRefs.map((ref) => transaction.get(ref)));
        const now = new Date().toISOString();
        products.forEach((product, index) => {
          if (product.exists) {
            transaction.update(productRefs[index], {
              stockQuantity: FieldValue.increment(lines[index].quantity),
              updatedAt: now,
            });
          }
        });
        transaction.update(orderRef, {
          status: 'cancelled',
          'payment.status': 'failed',
          updatedAt: now,
        });
        transaction.update(paymentRef, { status: 'failed', updatedAt: now });
      });
      throw new HttpsError('unavailable', 'Payment could not be started. Please try again.');
    }
    const now = new Date().toISOString();
    await db.runTransaction(async (transaction) => {
      const [currentOrder, currentPayment] = await Promise.all([
        transaction.get(orderRef),
        transaction.get(paymentRef),
      ]);
      if (!currentOrder.exists || !currentPayment.exists) {
        throw new HttpsError('internal', 'Checkout records could not be finalized.');
      }
      if (
        currentOrder.data()?.status !== 'pending' ||
        currentPayment.data()?.status !== 'pending'
      ) {
        throw new HttpsError(
          'failed-precondition',
          'Checkout state changed before the payment link was saved.'
        );
      }
      transaction.update(orderRef, {
        paymentLinkUrl: paymentLink.short_url,
        'payment.razorpayPaymentLinkId': paymentLink.id,
        updatedAt: now,
      });
      transaction.update(paymentRef, {
        razorpayPaymentLinkId: paymentLink.id,
        updatedAt: now,
      });
    });
    return {
      orderId,
      paymentLinkId: paymentLink.id,
      paymentUrl: paymentLink.short_url,
      razorpayKeyId: publicKeyId,
    };
  }
);

export const razorpayWebhook = onRequest(
  { secrets: [razorpayWebhookSecret] },
  async (request, response) => {
    if (request.method !== 'POST') {
      response.status(405).send('Method not allowed.');
      return;
    }
    const signature = request.header('X-Razorpay-Signature');
    const eventId = request.header('X-Razorpay-Event-Id');
    if (!signature || !eventId || !request.rawBody) {
      response.status(400).send('Missing webhook verification headers or body.');
      return;
    }
    const expected = createHmac('sha256', razorpayWebhookSecret.value())
      .update(request.rawBody)
      .digest();
    let supplied: Buffer;
    try {
      supplied = Buffer.from(signature, 'hex');
    } catch {
      response.status(400).send('Invalid webhook signature.');
      return;
    }
    if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
      response.status(401).send('Invalid webhook signature.');
      return;
    }

    const event = request.body as RecordValue;
    const eventName = event.event;
    const payload = isRecord(event.payload) ? event.payload : {};
    const paymentLinkPayload = isRecord(payload.payment_link) ? payload.payment_link : {};
    const linkEntity = isRecord(paymentLinkPayload.entity) ? paymentLinkPayload.entity : {};
    const paymentPayload = isRecord(payload.payment) ? payload.payment : {};
    const paymentEntity = isRecord(paymentPayload.entity) ? paymentPayload.entity : {};
    const paymentLinkId = linkEntity.id;
    if (typeof paymentLinkId !== 'string') {
      response.status(202).send('No payment link associated with this event.');
      return;
    }

    const paymentQuery = await db
      .collection('payments')
      .where('razorpayPaymentLinkId', '==', paymentLinkId)
      .limit(1)
      .get();
    if (paymentQuery.empty) {
      response.status(202).send('Payment link is not associated with a Califnco order.');
      return;
    }
    const paymentRef = paymentQuery.docs[0].ref;
    const paymentData = paymentQuery.docs[0].data();
    const orderRef = db.collection('orders').doc(paymentData.orderId as string);
    const eventRef = db
      .collection('webhookEvents')
      .doc(createHash('sha256').update(eventId).digest('hex'));

    await db.runTransaction(async (transaction) => {
      const [eventSnapshot, paymentSnapshot, orderSnapshot] = await Promise.all([
        transaction.get(eventRef),
        transaction.get(paymentRef),
        transaction.get(orderRef),
      ]);
      if (eventSnapshot.exists) {
        return;
      }
      if (!paymentSnapshot.exists || !orderSnapshot.exists) {
        throw new Error('Webhook payment or order record is missing.');
      }
      const payment = paymentSnapshot.data() as RecordValue;
      const order = orderSnapshot.data() as RecordValue;
      const expectedAmount = requireMoney(payment.amount, 'Payment amount');
      const isPaid =
        eventName === 'payment_link.paid' &&
        linkEntity.status === 'paid' &&
        linkEntity.currency === expectedAmount.currency &&
        linkEntity.amount === expectedAmount.amountInPaise &&
        linkEntity.amount_paid === expectedAmount.amountInPaise &&
        typeof paymentEntity.id === 'string' &&
        paymentEntity.status === 'captured' &&
        paymentEntity.amount === expectedAmount.amountInPaise &&
        paymentEntity.currency === expectedAmount.currency;
      if (eventName === 'payment_link.paid' && !isPaid) {
        throw new Error('Razorpay payment event did not match the stored order amount.');
      }
      const isFailed =
        (eventName === 'payment_link.cancelled' && linkEntity.status === 'cancelled') ||
        (eventName === 'payment_link.expired' && linkEntity.status === 'expired');
      const orderPayment = requireRecord(order.payment, 'Order payment');
      if (
        payment.razorpayPaymentLinkId !== paymentLinkId ||
        orderPayment.razorpayPaymentLinkId !== paymentLinkId
      ) {
        throw new Error('Razorpay payment link does not match the order record.');
      }
      const orderLines =
        isFailed && Array.isArray(order.lines)
          ? order.lines.map((line) => requireRecord(line, 'Order line'))
          : [];
      const productRefs = orderLines.map((line) =>
        db.collection('products').doc(String(line.productId))
      );
      const products = await Promise.all(productRefs.map((ref) => transaction.get(ref)));
      transaction.create(eventRef, {
        eventId,
        eventName: String(eventName),
        receivedAt: new Date().toISOString(),
      });
      if (!isPaid && !isFailed) {
        return;
      }
      if (payment.status !== 'pending') {
        return;
      }

      const now = new Date().toISOString();
      const newStatus = isPaid ? 'paid' : 'failed';
      transaction.update(paymentRef, {
        status: newStatus,
        ...(typeof paymentEntity.id === 'string'
          ? { razorpayPaymentId: paymentEntity.id }
          : {}),
        updatedAt: now,
      });
      transaction.update(orderRef, {
        'payment.status': newStatus,
        ...(isFailed ? { status: 'cancelled' } : {}),
        updatedAt: now,
      });

      if (isFailed) {
        products.forEach((product, index) => {
          if (product.exists) {
            transaction.update(productRefs[index], {
              stockQuantity: FieldValue.increment(
                requirePositiveInteger(orderLines[index].quantity, 'Order quantity')
              ),
              updatedAt: now,
            });
          }
        });
      }
    });
    response.status(200).send('Webhook processed.');
  }
);

export const createServiceBooking = onCall(async (request) => {
  const uid = requireUserId(request.auth?.uid);
  const data = requireRecord(request.data, 'Service booking request');
  const serviceType = requireString(data.serviceType, 'Service type');
  if (!['installation', 'maintenance', 'repair'].includes(serviceType)) {
    throw new HttpsError('invalid-argument', 'Service type is not supported.');
  }
  const scheduledDate = requireString(data.scheduledDate, 'Requested service date', {
    maxLength: 10,
  });
  const parsedDate = new Date(`${scheduledDate}T00:00:00.000Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(scheduledDate) ||
    Number.isNaN(parsedDate.getTime()) ||
    parsedDate.toISOString().slice(0, 10) !== scheduledDate ||
    scheduledDate < new Date().toISOString().slice(0, 10)
  ) {
    throw new HttpsError(
      'invalid-argument',
      'Choose a valid service date that is today or later (YYYY-MM-DD).'
    );
  }
  const timeSlot = requireString(data.timeSlot, 'Requested time slot', { maxLength: 80 });
  const addressId = requireDocumentId(data.addressId, 'Address ID');
  const userRef = db.collection('users').doc(uid);
  const [userSnapshot, addressSnapshot] = await Promise.all([
    userRef.get(),
    userRef.collection('addresses').doc(addressId).get(),
  ]);
  if (!userSnapshot.exists || !addressSnapshot.exists) {
    throw new HttpsError('failed-precondition', 'Profile or service address was not found.');
  }
  const user = userSnapshot.data() as RecordValue;
  if (!['customer', 'dealer'].includes(String(user.role))) {
    throw new HttpsError('permission-denied', 'This account cannot request service.');
  }

  const bookingRef = db.collection('serviceBookings').doc();
  const now = new Date().toISOString();
  await bookingRef.create({
    id: bookingRef.id,
    customerId: uid,
    serviceType,
    address: parseAddress(addressId, addressSnapshot.data()),
    requestedAt: now,
    scheduledDate,
    timeSlot,
    status: 'requested',
    ...(typeof data.notes === 'string'
      ? { notes: requireString(data.notes, 'Service notes', { maxLength: 1000 }) }
      : {}),
    contactName: requireString(data.contactName, 'Contact name', { maxLength: 120 }),
    contactPhone: requireString(data.contactPhone, 'Contact phone', { maxLength: 40 }),
    createdAt: now,
    updatedAt: now,
  });
  return { bookingId: bookingRef.id, status: 'requested' };
});

export const updateServiceBookingStatus = onCall(async (request) => {
  requireAdmin(request);
  const data = requireRecord(request.data, 'Service booking status update');
  const bookingId = requireString(data.bookingId, 'Booking ID', { maxLength: 128 });
  const status = requireString(data.status, 'Booking status');
  const allowedStatuses = ['confirmed', 'in-progress', 'completed', 'cancelled'];
  if (!allowedStatuses.includes(status)) {
    throw new HttpsError('invalid-argument', 'Service booking status is not supported.');
  }
  const bookingRef = db.collection('serviceBookings').doc(bookingId);
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(bookingRef);
    if (!snapshot.exists) {
      throw new HttpsError('not-found', 'Service booking was not found.');
    }
    const currentStatus = snapshot.data()?.status;
    const validNextStatuses: Record<string, string[]> = {
      requested: ['confirmed', 'cancelled'],
      confirmed: ['in-progress', 'cancelled'],
      'in-progress': ['completed', 'cancelled'],
    };
    if (!validNextStatuses[String(currentStatus)]?.includes(status)) {
      throw new HttpsError(
        'failed-precondition',
        'This service booking status transition is not allowed.'
      );
    }
    transaction.update(bookingRef, {
      status,
      updatedAt: new Date().toISOString(),
    });
  });
  return { bookingId, status };
});

export const setDealerApproval = onCall(async (request) => {
  requireAdmin(request);
  const data = requireRecord(request.data, 'Dealer review');
  const uid = requireDocumentId(data.userId, 'User ID');
  const approved = data.approved;
  if (typeof approved !== 'boolean') {
    throw new HttpsError('invalid-argument', 'Approval status must be true or false.');
  }
  const userRef = db.collection('users').doc(uid);
  const userSnapshot = await userRef.get();
  if (!userSnapshot.exists) {
    throw new HttpsError('not-found', 'Dealer account was not found.');
  }
  const profile = userSnapshot.data() as RecordValue;
  const canRetry =
    (approved && profile.dealerStatus === 'approved') ||
    (!approved && profile.dealerStatus === 'rejected');
  if (
    profile.requestedRole !== 'dealer' ||
    (profile.dealerStatus !== 'pending' && !canRetry)
  ) {
    throw new HttpsError('failed-precondition', 'This account has no pending dealer request.');
  }

  const targetUser = await auth.getUser(uid);
  const claims = { ...(targetUser.customClaims ?? {}) };
  if (approved) {
    claims.role = 'dealer';
    claims.dealerApproved = true;
  } else {
    claims.role = 'customer';
    delete claims.dealerApproved;
  }
  if (approved) {
    const activeProducts = await db
      .collection('products')
      .where('isActive', '==', true)
      .limit(500)
      .get();
    const productIds = activeProducts.docs.map((product) => product.id);
    const templateRefs = productIds.map((productId) =>
      db.collection('dealerPriceCatalog').doc(productId)
    );
    const dealerPriceRefs = productIds.map((productId) =>
      db.collection('dealerPrices').doc(uid).collection('products').doc(productId)
    );
    await db.runTransaction(async (transaction) => {
      const currentUser = await transaction.get(userRef);
      if (!currentUser.exists || currentUser.data()?.requestedRole !== 'dealer') {
        throw new HttpsError('failed-precondition', 'Dealer request changed during approval.');
      }
      const [templates, existingPrices] = await Promise.all([
        Promise.all(templateRefs.map((ref) => transaction.get(ref))),
        Promise.all(dealerPriceRefs.map((ref) => transaction.get(ref))),
      ]);
      const currentStatus = currentUser.data()?.dealerStatus;
      if (currentStatus !== 'pending' && currentStatus !== 'approved') {
        throw new HttpsError('failed-precondition', 'Dealer request is no longer approvable.');
      }
      const now = new Date().toISOString();
      templates.forEach((template, index) => {
        if (!template.exists || existingPrices[index].exists) {
          return;
        }
        const priceTemplate = template.data() as RecordValue;
        if (priceTemplate.productId !== productIds[index]) {
          throw new HttpsError('failed-precondition', 'Dealer price template data is invalid.');
        }
        transaction.create(dealerPriceRefs[index], {
          dealerId: uid,
          productId: productIds[index],
          unitPrice: requireMoney(priceTemplate.unitPrice, 'Dealer price template'),
          minimumOrderQuantity: requirePositiveInteger(
            priceTemplate.minimumOrderQuantity,
            'Dealer template minimum order quantity'
          ),
          updatedAt: now,
        });
      });
      transaction.update(userRef, {
        role: 'dealer',
        dealerStatus: 'approved',
        updatedAt: now,
      });
    });
  } else {
    await userRef.update({
      role: 'customer',
      dealerStatus: 'rejected',
      updatedAt: new Date().toISOString(),
    });
  }

  try {
    await auth.setCustomUserClaims(uid, claims);
  } catch (error) {
    logger.error('Dealer review was saved but the authentication claims update failed.', {
      userId: uid,
      approved,
      error: error instanceof Error ? error.message : 'Unknown authentication error',
    });
    throw new HttpsError(
      'internal',
      'Dealer review was saved but access claims could not be updated. Retry the same review.'
    );
  }
  return { userId: uid, dealerStatus: approved ? 'approved' : 'rejected' };
});

export const updateOrderStatus = onCall(async (request) => {
  requireAdmin(request);
  const data = requireRecord(request.data, 'Order status update');
  const orderId = requireDocumentId(data.orderId, 'Order ID');
  const status = requireString(data.status, 'Order status');
  const allowedStatuses = ['confirmed', 'processing', 'shipped', 'delivered'];
  if (!allowedStatuses.includes(status)) {
    throw new HttpsError('invalid-argument', 'Order status is not supported.');
  }
  const orderRef = db.collection('orders').doc(orderId);
  await db.runTransaction(async (transaction) => {
    const orderSnapshot = await transaction.get(orderRef);
    if (!orderSnapshot.exists) {
      throw new HttpsError('not-found', 'Order was not found.');
    }
    const order = orderSnapshot.data() as RecordValue;
    const currentStatus = order.status;
    const validNextStatuses: Record<string, string[]> = {
      pending: ['confirmed'],
      confirmed: ['processing'],
      processing: ['shipped'],
      shipped: ['delivered'],
    };
    if (!validNextStatuses[String(currentStatus)]?.includes(status)) {
      throw new HttpsError('failed-precondition', 'This order status transition is not allowed.');
    }
    const payment = requireRecord(order.payment, 'Order payment');
    if (payment.status !== 'paid') {
      throw new HttpsError(
        'failed-precondition',
        'An order can only be fulfilled after its payment is verified.'
      );
    }
    const now = new Date().toISOString();
    transaction.update(orderRef, { status, updatedAt: now });
  });
  return { orderId, status };
});

export const cancelUnpaidOrder = onCall(
  { secrets: [razorpayKeyId, razorpayKeySecret] },
  async (request) => {
    requireAdmin(request);
    if (!razorpayKeyId.value().startsWith('rzp_test_')) {
      throw new HttpsError(
        'failed-precondition',
        'Order cancellation is restricted to Razorpay Test Mode credentials.'
      );
    }
    const data = requireRecord(request.data, 'Order cancellation');
    const orderId = requireDocumentId(data.orderId, 'Order ID');
    const orderRef = db.collection('orders').doc(orderId);
    const paymentRef = db.collection('payments').doc(orderId);
    const initialSnapshot = await orderRef.get();
    if (!initialSnapshot.exists) {
      throw new HttpsError('not-found', 'Order was not found.');
    }
    const initialOrder = initialSnapshot.data() as RecordValue;
    const initialPayment = requireRecord(initialOrder.payment, 'Order payment');
    if (initialOrder.status === 'cancelled') {
      return { orderId, status: 'cancelled' };
    }
    if (
      !['pending', 'confirmed'].includes(String(initialOrder.status)) ||
      initialPayment.status !== 'pending' ||
      typeof initialPayment.razorpayPaymentLinkId !== 'string'
    ) {
      throw new HttpsError(
        'failed-precondition',
        'Only unpaid orders with an active payment link can be cancelled.'
      );
    }

    const credentials = Buffer.from(
      `${razorpayKeyId.value()}:${razorpayKeySecret.value()}`
    ).toString('base64');
    const cancelResponse = await fetch(
      `https://api.razorpay.com/v1/payment_links/${encodeURIComponent(
        initialPayment.razorpayPaymentLinkId
      )}/cancel`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${credentials}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      }
    );
    if (!cancelResponse.ok) {
      throw new HttpsError(
        'failed-precondition',
        'Razorpay could not cancel the payment link. The order and stock were not changed.'
      );
    }
    const cancelledLink = requireRecord(await cancelResponse.json(), 'Razorpay cancellation');
    if (cancelledLink.status !== 'cancelled') {
      throw new HttpsError(
        'failed-precondition',
        'Razorpay did not confirm cancellation. The order and stock were not changed.'
      );
    }

    await db.runTransaction(async (transaction) => {
      const orderSnapshot = await transaction.get(orderRef);
      const paymentSnapshot = await transaction.get(paymentRef);
      if (!orderSnapshot.exists) {
        throw new HttpsError('not-found', 'Order was not found.');
      }
      const order = orderSnapshot.data() as RecordValue;
      const payment = requireRecord(order.payment, 'Order payment');
      if (order.status === 'cancelled') {
        return;
      }
      if (
        !paymentSnapshot.exists ||
        !['pending', 'confirmed'].includes(String(order.status)) ||
        payment.status !== 'pending' ||
        payment.razorpayPaymentLinkId !== initialPayment.razorpayPaymentLinkId ||
        paymentSnapshot.data()?.status !== 'pending' ||
        paymentSnapshot.data()?.razorpayPaymentLinkId !== initialPayment.razorpayPaymentLinkId
      ) {
        throw new HttpsError(
          'failed-precondition',
          'Order state changed during cancellation. Review the current payment status.'
        );
      }
      const orderLines = Array.isArray(order.lines)
        ? order.lines.map((line) => requireRecord(line, 'Order line'))
        : [];
      if (orderLines.length === 0) {
        throw new HttpsError('failed-precondition', 'Order has no inventory lines to restore.');
      }
      const productRefs = orderLines.map((line) =>
        db.collection('products').doc(String(line.productId))
      );
      const products = await Promise.all(productRefs.map((ref) => transaction.get(ref)));
      if (products.some((product) => !product.exists)) {
        throw new HttpsError(
          'failed-precondition',
          'A product record is missing; inventory could not be restored.'
        );
      }
      const now = new Date().toISOString();
      products.forEach((product, index) => {
        transaction.update(productRefs[index], {
          stockQuantity: FieldValue.increment(
            requirePositiveInteger(orderLines[index].quantity, 'Order quantity')
          ),
          updatedAt: now,
        });
      });
      transaction.update(orderRef, {
        status: 'cancelled',
        'payment.status': 'failed',
        updatedAt: now,
      });
      transaction.update(paymentRef, { status: 'failed', updatedAt: now });
    });
    return { orderId, status: 'cancelled' };
  }
);

export const upsertProduct = onCall(async (request) => {
  requireAdmin(request);
  const data = requireRecord(request.data, 'Product update');
  const id = requireDocumentId(data.id, 'Product ID');
  const product = requireRecord(data.product, 'Product');
  const name = requireString(product.name, 'Product name', { maxLength: 200 });
  const category = requireString(product.category, 'Product category');
  if (!categories.has(category)) {
    throw new HttpsError('invalid-argument', 'Product category is not supported.');
  }
  const images = product.images;
  if (!Array.isArray(images) || images.length === 0 || images.length > 10) {
    throw new HttpsError('invalid-argument', 'A product must have between 1 and 10 images.');
  }
  const safeImages = images.map((image, index) => {
    const item = requireRecord(image, `Product image ${index + 1}`);
    const secureUrl = requireString(item.secureUrl, 'Image URL', { maxLength: 2048 });
    if (!secureUrl.startsWith('https://')) {
      throw new HttpsError('invalid-argument', 'Product images must use HTTPS.');
    }
    return {
      secureUrl,
      altText: requireString(item.altText, 'Image description', { maxLength: 250 }),
      ...(typeof item.cloudinaryPublicId === 'string'
        ? { cloudinaryPublicId: requireString(item.cloudinaryPublicId, 'Cloudinary image ID') }
        : {}),
    };
  });
  const specifications = requireRecord(product.specifications, 'Product specifications');
  const safeSpecifications: Record<string, string> = {};
  for (const [key, value] of Object.entries(specifications)) {
    safeSpecifications[requireString(key, 'Specification name', { maxLength: 120 })] =
      requireString(value, `Specification "${key}"`, { maxLength: 500 });
  }
  if (
    typeof product.rating !== 'number' ||
    product.rating < 0 ||
    product.rating > 5 ||
    !Number.isInteger(product.reviewCount) ||
    (product.reviewCount as number) < 0 ||
    !Number.isSafeInteger(product.stockQuantity) ||
    (product.stockQuantity as number) < 0 ||
    typeof product.isActive !== 'boolean'
  ) {
    throw new HttpsError('invalid-argument', 'Product inventory or rating data is invalid.');
  }
  const productRef = db.collection('products').doc(id);
  const existing = await productRef.get();
  const now = new Date().toISOString();
  await productRef.set(
    {
      id,
      sku: requireString(product.sku, 'SKU', { maxLength: 120 }),
      slug: requireString(product.slug, 'Slug', { maxLength: 200 }),
      brand: requireString(product.brand, 'Brand', { maxLength: 120 }),
      name,
      description: requireString(product.description, 'Description', { maxLength: 5000 }),
      category,
      images: safeImages,
      retailPrice: requireMoney(product.retailPrice, 'Retail price'),
      rating: product.rating,
      reviewCount: product.reviewCount,
      stockQuantity: product.stockQuantity,
      specifications: safeSpecifications,
      isActive: product.isActive,
      createdAt: existing.data()?.createdAt ?? now,
      updatedAt: now,
    },
    { merge: false }
  );
  return { productId: id, name };
});

export const setProductActive = onCall(async (request) => {
  requireAdmin(request);
  const data = requireRecord(request.data, 'Product availability update');
  const productId = requireDocumentId(data.productId, 'Product ID');
  if (typeof data.isActive !== 'boolean') {
    throw new HttpsError('invalid-argument', 'Product availability must be true or false.');
  }
  const productRef = db.collection('products').doc(productId);
  const snapshot = await productRef.get();
  if (!snapshot.exists) {
    throw new HttpsError('not-found', 'Product was not found.');
  }
  await productRef.update({
    isActive: data.isActive,
    updatedAt: new Date().toISOString(),
  });
  return { productId, isActive: data.isActive };
});

export const setDealerPrice = onCall(async (request) => {
  requireAdmin(request);
  const data = requireRecord(request.data, 'Dealer price update');
  const dealerId = requireDocumentId(data.dealerId, 'Dealer ID');
  const productId = requireDocumentId(data.productId, 'Product ID');
  const price = requireMoney(data.unitPrice, 'Dealer price');
  const minimumOrderQuantity = requirePositiveInteger(
    data.minimumOrderQuantity,
    'Minimum order quantity'
  );
  const [dealerSnapshot, productSnapshot] = await Promise.all([
    db.collection('users').doc(dealerId).get(),
    db.collection('products').doc(productId).get(),
  ]);
  if (
    !dealerSnapshot.exists ||
    dealerSnapshot.data()?.role !== 'dealer' ||
    dealerSnapshot.data()?.dealerStatus !== 'approved'
  ) {
    throw new HttpsError('failed-precondition', 'Dealer is not approved.');
  }
  if (!productSnapshot.exists) {
    throw new HttpsError('not-found', 'Product was not found.');
  }
  const priceRef = db.collection('dealerPrices').doc(dealerId).collection('products').doc(productId);
  await priceRef.set({
    dealerId,
    productId,
    unitPrice: price,
    minimumOrderQuantity,
    updatedAt: new Date().toISOString(),
  });
  return { dealerId, productId };
});

export const createCloudinaryUploadSignature = onCall(
  { secrets: [cloudinaryCloudName, cloudinaryApiKey, cloudinaryApiSecret] },
  async (request) => {
    requireAdmin(request);
    const timestamp = Math.floor(Date.now() / 1000);
    const params = `folder=products&timestamp=${timestamp}`;
    const signature = createHash('sha1')
      .update(`${params}${cloudinaryApiSecret.value()}`)
      .digest('hex');
    return {
      cloudName: cloudinaryCloudName.value(),
      apiKey: cloudinaryApiKey.value(),
      timestamp,
      folder: 'products',
      signature,
    };
  }
);

async function writeUserNotification(
  userId: string,
  notificationId: string,
  notification: {
    title: string;
    body: string;
    type: 'order' | 'payment' | 'service';
    referenceId: string;
  }
): Promise<void> {
  const ref = db.collection('notifications').doc(notificationId);
  const created = await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (snapshot.exists) {
      return snapshot.data()?.deliveryStatus !== 'sent' &&
        snapshot.data()?.deliveryStatus !== 'skipped';
    }
    transaction.create(ref, {
      ...notification,
      id: notificationId,
      userId,
      createdAt: new Date().toISOString(),
      deliveryStatus: 'pending',
    });
    return true;
  });
  if (!created) {
    return;
  }
  const devices = await db
    .collection('users')
    .doc(userId)
    .collection('devices')
    .limit(500)
    .get();
  const tokenDevices = devices.docs.flatMap((device) => {
    const token = device.data().token;
    return typeof token === 'string' && token.length > 0 ? [{ device, token }] : [];
  });
  const tokens = tokenDevices.map((item) => item.token);
  if (tokens.length === 0) {
    await ref.update({ deliveryStatus: 'skipped' });
    return;
  }
  const result = await messaging.sendEachForMulticast({
    tokens,
    notification: { title: notification.title, body: notification.body },
    data: {
      type: notification.type,
      referenceId: notification.referenceId,
    },
  });
  const invalidTokenCodes = new Set([
    'messaging/invalid-registration-token',
    'messaging/registration-token-not-registered',
  ]);
  const invalidTokenUpdates = result.responses.flatMap((item, index) =>
    !item.success && item.error && invalidTokenCodes.has(item.error.code)
      ? [tokenDevices[index].device.ref.delete()]
      : []
  );
  await Promise.all(invalidTokenUpdates);
  if (result.failureCount > 0) {
    logger.warn('Some push notifications could not be delivered.', {
      userId,
      failureCount: result.failureCount,
    });
    throw new Error('Push notification delivery failed for one or more devices.');
  }
  await ref.update({ deliveryStatus: 'sent' });
}

export const notifyOrderChanges = onDocumentUpdated('orders/{orderId}', async (event) => {
  const before = event.data?.before.data();
  const after = event.data?.after.data();
  if (!before || !after) {
    return;
  }
  const previousPayment = isRecord(before.payment) ? before.payment.status : undefined;
  const currentPayment = isRecord(after.payment) ? after.payment.status : undefined;
  if (before.status === after.status && previousPayment === currentPayment) {
    return;
  }
  const userId = typeof after.buyerId === 'string' ? after.buyerId : '';
  if (!userId) {
    return;
  }
  const state = currentPayment !== previousPayment
    ? `Payment ${String(currentPayment)}`
    : `Order ${String(after.status)}`;
  const referenceId = String(after.id ?? event.params.orderId);
  const notificationId = `ord_${createHash('sha256')
    .update(`${referenceId}:${state}:${String(after.updatedAt)}`)
    .digest('hex')
    .slice(0, 32)}`;
  await writeUserNotification(userId, notificationId, {
    title: 'Califnco order update',
    body: `${state} for order ${String(after.orderNumber ?? referenceId)}.`,
    type: currentPayment !== previousPayment ? 'payment' : 'order',
    referenceId,
  });
});

export const notifyServiceChanges = onDocumentUpdated(
  'serviceBookings/{bookingId}',
  async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!before || !after || before.status === after.status) {
      return;
    }
    const userId = typeof after.customerId === 'string' ? after.customerId : '';
    if (!userId) {
      return;
    }
    const referenceId = String(after.id ?? event.params.bookingId);
    const notificationId = `svc_${createHash('sha256')
      .update(`${referenceId}:${String(after.status)}:${String(after.updatedAt)}`)
      .digest('hex')
      .slice(0, 32)}`;
    await writeUserNotification(userId, notificationId, {
      title: 'Califnco service update',
      body: `Your service request is ${String(after.status)}.`,
      type: 'service',
      referenceId,
    });
  }
);
