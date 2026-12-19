import { createHash, randomBytes } from 'node:crypto';
import {
  FieldValue,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
} from 'firebase-admin/firestore';
import type { DecodedIdToken } from 'firebase-admin/auth';

import { getFirebaseAdmin } from './firebase-admin';
import {
  errorResponse,
  HttpError,
  isRecord,
  readJsonObject,
  requireDocumentId,
  requireString,
} from './http';
import { authenticateRequest } from './payment-auth';
import {
  createPaymentLink,
  getRazorpayCredentials,
  RazorpayRequestError,
} from './razorpay';
import { withPaymentCors } from './payment-cors';

type CartLine = { productId: string; quantity: number };
type Money = { amountInPaise: number; currency: 'INR' };
type Address = Record<string, unknown>;
type OrderLine = Record<string, unknown> & {
  productId: string;
  quantity: number;
};
type StoredOrder = Record<string, unknown> & {
  id: string;
  buyerId: string;
  lines: OrderLine[];
  total: Money;
  payment: Record<string, unknown>;
};

const paymentLinkExpirySeconds = 30 * 60;

function parseCartLines(value: unknown): CartLine[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 50) {
    throw new HttpError(400, 'invalid-cart', 'Cart must contain between 1 and 50 items.');
  }
  const seen = new Set<string>();
  return value.map((entry, index) => {
    if (!isRecord(entry)) {
      throw new HttpError(400, 'invalid-cart', `Cart item ${index + 1} is invalid.`);
    }
    const productId = requireDocumentId(entry.productId, 'Product ID');
    if (seen.has(productId)) {
      throw new HttpError(400, 'invalid-cart', 'Cart product IDs must be unique.');
    }
    seen.add(productId);
    if (
      typeof entry.quantity !== 'number' ||
      !Number.isSafeInteger(entry.quantity) ||
      entry.quantity < 1
    ) {
      throw new HttpError(400, 'invalid-cart', 'Quantity must be a positive whole number.');
    }
    return { productId, quantity: entry.quantity };
  });
}

function parseMoney(value: unknown, label: string): Money {
  if (
    !isRecord(value) ||
    typeof value.amountInPaise !== 'number' ||
    !Number.isSafeInteger(value.amountInPaise) ||
    value.amountInPaise < 0 ||
    value.currency !== 'INR'
  ) {
    throw new HttpError(409, 'invalid-pricing', `${label} is not valid INR pricing.`);
  }
  return { amountInPaise: value.amountInPaise, currency: 'INR' };
}

function parseAddress(addressId: string, value: unknown): Address {
  if (!isRecord(value)) {
    throw new HttpError(409, 'address-unavailable', 'Delivery address was not found.');
  }
  const address: Address = {
    id: addressId,
    recipientName: requireString(value.recipientName, 'Recipient name', { maxLength: 120 }),
    phoneNumber: requireString(value.phoneNumber, 'Phone number', { maxLength: 40 }),
    addressLine1: requireString(value.addressLine1, 'Address line', { maxLength: 250 }),
    locality: requireString(value.locality, 'Locality', { maxLength: 120 }),
    city: requireString(value.city, 'City', { maxLength: 120 }),
    state: requireString(value.state, 'State', { maxLength: 120 }),
    postalCode: requireString(value.postalCode, 'Postal code', { maxLength: 20 }),
  };
  for (const field of ['addressLine2', 'label'] as const) {
    if (typeof value[field] === 'string' && value[field].trim()) {
      address[field] = requireString(value[field], field, { maxLength: 250 });
    }
  }
  if (typeof value.isDefault === 'boolean') {
    address.isDefault = value.isDefault;
  }
  if (value.coordinates !== undefined) {
    if (!isRecord(value.coordinates)) {
      throw new HttpError(409, 'invalid-address', 'Address coordinates are invalid.');
    }
    const { latitude, longitude } = value.coordinates;
    if (
      typeof latitude !== 'number' ||
      typeof longitude !== 'number' ||
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    ) {
      throw new HttpError(409, 'invalid-address', 'Address coordinates are invalid.');
    }
    address.coordinates = { latitude, longitude };
  }
  return address;
}

function orderIdForRequest(uid: string, requestId: string): string {
  return `ord_${createHash('sha256').update(`${uid}:${requestId}`).digest('hex').slice(0, 40)}`;
}

function checkoutFingerprint(lines: CartLine[], addressId: string): string {
  const canonicalLines = [...lines].sort((left, right) =>
    left.productId.localeCompare(right.productId)
  );
  return createHash('sha256')
    .update(JSON.stringify({ lines: canonicalLines, addressId }))
    .digest('hex');
}

function orderFromSnapshot(snapshot: DocumentSnapshot): StoredOrder {
  const value = snapshot.data();
  if (
    !snapshot.exists ||
    !value ||
    !isRecord(value.payment) ||
    !Array.isArray(value.lines) ||
    !isRecord(value.total)
  ) {
    throw new HttpError(409, 'invalid-checkout-state', 'Existing checkout data is invalid.');
  }
  return value as StoredOrder;
}

function getExistingLink(
  order: StoredOrder,
  paymentDocument: Record<string, unknown> | undefined,
  keyId: string
): Record<string, string> | null {
  const payment = order.payment;
  if (
    order.status === 'pending' &&
    payment.status === 'pending' &&
    payment.paymentLinkCreationState === 'created' &&
    typeof payment.razorpayPaymentLinkId === 'string' &&
    typeof order.paymentLinkUrl === 'string' &&
    paymentDocument?.status === 'pending' &&
    paymentDocument.paymentLinkCreationState === 'created' &&
    paymentDocument.razorpayPaymentLinkId === payment.razorpayPaymentLinkId
  ) {
    return {
      orderId: order.id,
      paymentLinkId: payment.razorpayPaymentLinkId,
      paymentUrl: order.paymentLinkUrl,
      razorpayKeyId: keyId,
    };
  }
  return null;
}

function requireProfileRole(
  profile: Record<string, unknown>,
  token: DecodedIdToken
): 'customer' | 'dealer' {
  if (
    profile.role === 'customer' &&
    (token.role === undefined || token.role === 'customer')
  ) {
    return 'customer';
  }
  if (
    profile.role === 'dealer' &&
    profile.dealerStatus === 'approved' &&
    token.role === 'dealer' &&
    token.dealerApproved === true
  ) {
    return 'dealer';
  }
  throw new HttpError(403, 'not-authorized-to-order', 'This account cannot place orders.');
}

async function rollbackReservation(
  firestore: Firestore,
  orderRef: DocumentReference,
  paymentRef: DocumentReference
): Promise<void> {
  await firestore.runTransaction(async (transaction) => {
    const [orderSnapshot, paymentSnapshot] = await Promise.all([
      transaction.get(orderRef),
      transaction.get(paymentRef),
    ]);
    if (!orderSnapshot.exists || !paymentSnapshot.exists) {
      throw new Error('Checkout records are missing during stock rollback.');
    }
    const order = orderFromSnapshot(orderSnapshot);
    const payment = order.payment;
    const paymentDocument = paymentSnapshot.data();
    if (
      order.status !== 'pending' ||
      payment.status !== 'pending' ||
      payment.paymentLinkCreationState !== 'creating' ||
      typeof payment.razorpayPaymentLinkId === 'string' ||
      paymentDocument?.status !== 'pending' ||
      paymentDocument.paymentLinkCreationState !== 'creating'
    ) {
      return;
    }

    const productRefs = order.lines.map((line) =>
      firestore.collection('products').doc(line.productId)
    );
    const products = await Promise.all(productRefs.map((ref) => transaction.get(ref)));
    if (products.some((product) => !product.exists)) {
      throw new Error('A product is missing during stock rollback.');
    }

    const now = new Date().toISOString();
    order.lines.forEach((line, index) => {
      transaction.update(productRefs[index], {
        stockQuantity: FieldValue.increment(line.quantity),
        updatedAt: now,
      });
    });
    transaction.update(orderRef, {
      status: 'cancelled',
      'payment.status': 'failed',
      'payment.paymentLinkCreationState': 'failed',
      updatedAt: now,
    });
    transaction.update(paymentRef, {
      status: 'failed',
      paymentLinkCreationState: 'failed',
      updatedAt: now,
    });
  });
}

async function markCreationUnknown(
  firestore: Firestore,
  orderRef: DocumentReference,
  paymentRef: DocumentReference
): Promise<void> {
  const now = new Date().toISOString();
  await firestore.runTransaction(async (transaction) => {
    const [orderSnapshot, paymentSnapshot] = await Promise.all([
      transaction.get(orderRef),
      transaction.get(paymentRef),
    ]);
    if (!orderSnapshot.exists || !paymentSnapshot.exists) {
      throw new Error('Checkout records are missing after an ambiguous Razorpay response.');
    }
    const order = orderFromSnapshot(orderSnapshot);
    const paymentDocument = paymentSnapshot.data();
    if (
      order.payment.status !== 'pending' ||
      typeof order.payment.razorpayPaymentLinkId === 'string' ||
      paymentDocument?.status !== 'pending' ||
      paymentDocument.paymentLinkCreationState !== 'creating'
    ) {
      return;
    }
    transaction.update(orderRef, {
      'payment.paymentLinkCreationState': 'unknown',
      updatedAt: now,
    });
    transaction.update(paymentRef, {
      paymentLinkCreationState: 'unknown',
      updatedAt: now,
    });
  });
}

async function handleCreatePaymentLinkRequest(request: Request): Promise<Response> {
  if (request.method !== 'POST') {
    return Response.json(
      { error: { code: 'method-not-allowed', message: 'Method not allowed.' } },
      { status: 405, headers: { Allow: 'POST', 'Cache-Control': 'no-store' } }
    );
  }

  try {
    const token = await authenticateRequest(request);
    const data = await readJsonObject(request);
    const lines = parseCartLines(data.lines);
    const addressId = requireDocumentId(data.addressId, 'Address ID');
    const requestId = requireString(data.idempotencyKey, 'Idempotency key', {
      minLength: 8,
      maxLength: 128,
    });
    const credentials = getRazorpayCredentials();
    const { firestore } = getFirebaseAdmin();
    const orderId = orderIdForRequest(token.uid, requestId);
    const requestFingerprint = checkoutFingerprint(lines, addressId);
    const orderRef = firestore.collection('orders').doc(orderId);
    const paymentRef = firestore.collection('payments').doc(orderId);

    const reservation = await firestore.runTransaction(async (transaction) => {
      const existingSnapshot = await transaction.get(orderRef);
      if (existingSnapshot.exists) {
        const existingPayment = await transaction.get(paymentRef);
        return {
          kind: 'existing' as const,
          order: orderFromSnapshot(existingSnapshot),
          payment: existingPayment.data(),
        };
      }

      const userRef = firestore.collection('users').doc(token.uid);
      const addressRef = userRef.collection('addresses').doc(addressId);
      const productRefs = lines.map((line) =>
        firestore.collection('products').doc(line.productId)
      );
      const dealerPriceRefs = lines.map((line) =>
        firestore.collection('dealerPrices').doc(token.uid).collection('products').doc(line.productId)
      );
      const [userSnapshot, addressSnapshot, ...pricingAndProducts] = await Promise.all([
        transaction.get(userRef),
        transaction.get(addressRef),
        ...productRefs.map((ref) => transaction.get(ref)),
        ...(token.role === 'dealer'
          ? dealerPriceRefs.map((ref) => transaction.get(ref))
          : []),
      ]);
      if (!userSnapshot.exists || !addressSnapshot.exists) {
        throw new HttpError(409, 'checkout-prerequisite-missing', 'Profile or address was not found.');
      }
      const profile = userSnapshot.data();
      if (!profile) {
        throw new HttpError(409, 'profile-missing', 'Customer profile was not found.');
      }
      const buyerRole = requireProfileRole(profile, token);
      const productSnapshots = pricingAndProducts.slice(0, lines.length);
      const dealerPriceSnapshots =
        buyerRole === 'dealer' ? pricingAndProducts.slice(lines.length) : [];
      const shippingAddress = parseAddress(addressId, addressSnapshot.data());
      const orderLines: OrderLine[] = [];
      let totalInPaise = 0;

      for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index];
        const productSnapshot = productSnapshots[index];
        if (!productSnapshot?.exists) {
          throw new HttpError(404, 'product-not-found', 'A requested product was not found.');
        }
        const product = productSnapshot.data();
        if (
          !product ||
          product.isActive !== true ||
          typeof product.stockQuantity !== 'number' ||
          !Number.isSafeInteger(product.stockQuantity) ||
          product.stockQuantity < 0
        ) {
          throw new HttpError(409, 'product-unavailable', 'A requested product is unavailable.');
        }
        if (line.quantity > product.stockQuantity) {
          throw new HttpError(409, 'insufficient-stock', `Only ${product.stockQuantity} units are in stock.`);
        }

        let unitPrice = parseMoney(product.retailPrice, 'Retail price');
        if (buyerRole === 'dealer') {
          const dealerSnapshot = dealerPriceSnapshots[index];
          const dealerPrice = dealerSnapshot?.data();
          if (!dealerSnapshot?.exists || !dealerPrice) {
            throw new HttpError(409, 'dealer-price-missing', 'Dealer pricing is unavailable.');
          }
          if (
            dealerPrice.productId !== line.productId ||
            !Number.isSafeInteger(dealerPrice.minimumOrderQuantity) ||
            (dealerPrice.minimumOrderQuantity as number) < 1 ||
            (dealerPrice.minimumOrderQuantity as number) > line.quantity
          ) {
            throw new HttpError(409, 'dealer-minimum-not-met', 'A dealer minimum order quantity is not met.');
          }
          unitPrice = parseMoney(dealerPrice.unitPrice, 'Dealer price');
        }

        const lineTotal = unitPrice.amountInPaise * line.quantity;
        if (!Number.isSafeInteger(lineTotal)) {
          throw new HttpError(400, 'amount-too-large', 'Order amount is too large.');
        }
        totalInPaise += lineTotal;
        if (!Number.isSafeInteger(totalInPaise)) {
          throw new HttpError(400, 'amount-too-large', 'Order total is too large.');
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
        throw new HttpError(409, 'zero-total', 'Order total must be greater than zero.');
      }

      const now = new Date().toISOString();
      const money = { amountInPaise: totalInPaise, currency: 'INR' as const };
      const order = {
        id: orderId,
        orderNumber: `CF-${Date.now()}-${randomBytes(3).toString('hex').toUpperCase()}`,
        buyerId: token.uid,
        buyerRole,
        lines: orderLines,
        subtotal: money,
        total: money,
        status: 'pending',
        payment: {
          provider: 'razorpay',
          status: 'pending',
          paymentLinkCreationState: 'creating',
        },
        checkoutFingerprint: requestFingerprint,
        shippingAddress,
        createdAt: now,
        updatedAt: now,
      };

      lines.forEach((line, index) => {
        const product = productSnapshots[index]?.data();
        if (!product || typeof product.stockQuantity !== 'number') {
          throw new HttpError(409, 'product-unavailable', 'A requested product is unavailable.');
        }
        transaction.update(productRefs[index], {
          stockQuantity: product.stockQuantity - line.quantity,
          updatedAt: now,
        });
      });
      transaction.create(orderRef, order);
      transaction.create(paymentRef, {
        id: orderId,
        orderId,
        buyerId: token.uid,
        amount: money,
        provider: 'razorpay',
        status: 'pending',
        paymentLinkCreationState: 'creating',
        createdAt: now,
        updatedAt: now,
      });
      return { kind: 'created' as const, order };
    });

    if (reservation.kind === 'existing') {
      if (reservation.order.checkoutFingerprint !== requestFingerprint) {
        throw new HttpError(
          409,
          'idempotency-conflict',
          'This idempotency key was already used for a different checkout.'
        );
      }
      const existingLink = getExistingLink(
        reservation.order,
        reservation.payment,
        credentials.keyId
      );
      if (existingLink) {
        return Response.json(existingLink, { headers: { 'Cache-Control': 'no-store' } });
      }
      throw new HttpError(
        409,
        'checkout-in-progress',
        'This checkout is already being processed or needs reconciliation.'
      );
    }

    const order = reservation.order;
    let paymentLink;
    try {
      paymentLink = await createPaymentLink(credentials, {
        amount: order.total.amountInPaise,
        currency: order.total.currency,
        accept_partial: false,
        expire_by: Math.floor(Date.now() / 1000) + paymentLinkExpirySeconds,
        reference_id: orderId,
        description: `Califnco order ${order.orderNumber}`,
        customer: {
          name: order.shippingAddress.recipientName,
          ...(typeof token.email === 'string' ? { email: token.email } : {}),
          contact: order.shippingAddress.phoneNumber,
        },
        notify: { sms: false, email: false },
        reminder_enable: false,
      });
    } catch (error) {
      if (error instanceof RazorpayRequestError && error.definitiveFailure) {
        await rollbackReservation(firestore, orderRef, paymentRef);
        throw new HttpError(503, 'payment-link-rejected', 'Razorpay rejected the payment request.');
      }
      await markCreationUnknown(firestore, orderRef, paymentRef);
      console.error(`[payment-link:${orderId}]`, 'Razorpay link creation outcome is ambiguous.');
      throw new HttpError(
        503,
        'payment-link-reconciliation-required',
        'Payment setup needs reconciliation. Do not start another checkout.'
      );
    }

    const now = new Date().toISOString();
    try {
      await firestore.runTransaction(async (transaction) => {
        const [currentOrder, currentPayment] = await Promise.all([
          transaction.get(orderRef),
          transaction.get(paymentRef),
        ]);
        if (!currentOrder.exists || !currentPayment.exists) {
          throw new Error('Checkout records could not be finalized.');
        }
        const current = orderFromSnapshot(currentOrder);
        if (
          current.status !== 'pending' ||
          current.payment.status !== 'pending' ||
          current.payment.paymentLinkCreationState !== 'creating'
        ) {
          throw new HttpError(
            409,
            'checkout-state-changed',
            'Checkout state changed before the link was saved.'
          );
        }
        transaction.update(orderRef, {
          paymentLinkUrl: paymentLink.shortUrl,
          'payment.razorpayPaymentLinkId': paymentLink.id,
          'payment.paymentLinkCreationState': 'created',
          updatedAt: now,
        });
        transaction.update(paymentRef, {
          razorpayPaymentLinkId: paymentLink.id,
          paymentLinkCreationState: 'created',
          updatedAt: now,
        });
      });
    } catch (error) {
      await markCreationUnknown(firestore, orderRef, paymentRef);
      console.error(`[payment-link:${orderId}]`, 'Razorpay link was created but could not be saved.');
      if (error instanceof HttpError) {
        throw error;
      }
      throw new HttpError(
        503,
        'payment-link-reconciliation-required',
        'Payment setup needs reconciliation. Do not start another checkout.'
      );
    }

    return Response.json(
      {
        orderId,
        paymentLinkId: paymentLink.id,
        paymentUrl: paymentLink.shortUrl,
        razorpayKeyId: credentials.keyId,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    return errorResponse(error, 'payment-link');
  }
}

export async function handleCreatePaymentLink(request: Request): Promise<Response> {
  try {
    return await withPaymentCors(request, () => handleCreatePaymentLinkRequest(request));
  } catch (error) {
    return errorResponse(error, 'payment-link-cors');
  }
}
