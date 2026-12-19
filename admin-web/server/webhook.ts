import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import {
  FieldValue,
  type DocumentReference,
  type DocumentSnapshot,
} from 'firebase-admin/firestore';

import { getFirebaseAdmin } from './firebase-admin';
import {
  errorResponse,
  HttpError,
  isRecord,
  jsonResponse,
  readRawBody,
} from './http';

const maxWebhookBytes = 256 * 1024;
const terminalEvents = new Set(['payment_link.cancelled', 'payment_link.expired']);

function verifySignature(rawBody: Buffer, signature: string): boolean {
  if (!/^[a-fA-F0-9]{64}$/.test(signature)) {
    return false;
  }
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) {
    throw new Error('RAZORPAY_WEBHOOK_SECRET is not configured.');
  }
  const expected = createHmac('sha256', secret).update(rawBody).digest();
  const supplied = Buffer.from(signature, 'hex');
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

function getEntity(
  payload: Record<string, unknown>,
  key: string
): Record<string, unknown> {
  const wrapper = payload[key];
  if (!isRecord(wrapper) || !isRecord(wrapper.entity)) {
    return {};
  }
  return wrapper.entity;
}

export async function handleRazorpayWebhook(request: Request): Promise<Response> {
  if (request.method !== 'POST') {
    return jsonResponse(
      405,
      { error: { code: 'method-not-allowed', message: 'Method not allowed.' } },
      { Allow: 'POST' }
    );
  }

  try {
    const rawBody = await readRawBody(request, maxWebhookBytes);
    if (rawBody.length === 0 || rawBody.length > maxWebhookBytes) {
      throw new HttpError(400, 'invalid-webhook-body', 'Webhook body is missing or too large.');
    }

    const signature = request.headers.get('x-razorpay-signature');
    const eventId = request.headers.get('x-razorpay-event-id');
    if (!signature || !eventId || eventId.length > 256) {
      throw new HttpError(400, 'invalid-webhook-headers', 'Webhook verification headers are missing.');
    }
    if (!verifySignature(rawBody, signature)) {
      throw new HttpError(401, 'invalid-webhook-signature', 'Webhook signature is invalid.');
    }

    let event: unknown;
    try {
      event = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(rawBody));
    } catch {
      throw new HttpError(400, 'invalid-webhook-body', 'Webhook body is not valid JSON.');
    }
    if (!isRecord(event) || typeof event.event !== 'string' || !isRecord(event.payload)) {
      throw new HttpError(400, 'invalid-webhook-event', 'Webhook event is invalid.');
    }

    const eventName = event.event;
    const payload = event.payload;
    const linkEntity = getEntity(payload, 'payment_link');
    const paymentEntity = getEntity(payload, 'payment');
    const paymentLinkId = linkEntity.id;
    if (typeof paymentLinkId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(paymentLinkId)) {
      return jsonResponse(200, { received: true, ignored: true });
    }

    const { firestore } = getFirebaseAdmin();
    const matchingPayments = await firestore
      .collection('payments')
      .where('razorpayPaymentLinkId', '==', paymentLinkId)
      .limit(1)
      .get();
    if (matchingPayments.empty) {
      if (eventName === 'payment_link.paid' || terminalEvents.has(eventName)) {
        return jsonResponse(503, {
          error: {
            code: 'payment-link-not-ready',
            message: 'Payment Link is not yet associated with an order.',
          },
        });
      }
      return jsonResponse(200, { received: true, ignored: true });
    }

    const paymentRef = matchingPayments.docs[0].ref;
    const initialPayment = matchingPayments.docs[0].data();
    const orderId = initialPayment.orderId;
    if (typeof orderId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(orderId)) {
      throw new HttpError(409, 'invalid-payment-record', 'Payment record is invalid.');
    }
    const orderRef = firestore.collection('orders').doc(orderId);
    const eventRef = firestore
      .collection('webhookEvents')
      .doc(createHash('sha256').update(eventId).digest('hex'));
    const now = new Date().toISOString();

    await firestore.runTransaction(async (transaction) => {
      const [eventSnapshot, paymentSnapshot, orderSnapshot] = await Promise.all([
        transaction.get(eventRef),
        transaction.get(paymentRef),
        transaction.get(orderRef),
      ]);
      if (eventSnapshot.exists) {
        return;
      }
      if (!paymentSnapshot.exists || !orderSnapshot.exists) {
        throw new HttpError(409, 'payment-record-missing', 'Payment or order record is missing.');
      }

      const payment = paymentSnapshot.data();
      const order = orderSnapshot.data();
      if (
        !payment ||
        !order ||
        !isRecord(order.payment) ||
        payment.razorpayPaymentLinkId !== paymentLinkId ||
        order.payment.razorpayPaymentLinkId !== paymentLinkId
      ) {
        throw new HttpError(409, 'payment-link-mismatch', 'Payment Link does not match the order.');
      }
      const amount = payment.amount;
      if (
        !isRecord(amount) ||
        typeof amount.amountInPaise !== 'number' ||
        !Number.isSafeInteger(amount.amountInPaise) ||
        amount.amountInPaise <= 0 ||
        amount.currency !== 'INR'
      ) {
        throw new HttpError(409, 'invalid-payment-amount', 'Stored payment amount is invalid.');
      }

      const isPaid =
        eventName === 'payment_link.paid' &&
        linkEntity.status === 'paid' &&
        linkEntity.amount === amount.amountInPaise &&
        linkEntity.amount_paid === amount.amountInPaise &&
        linkEntity.currency === amount.currency &&
        typeof paymentEntity.id === 'string' &&
        /^[A-Za-z0-9_-]{1,128}$/.test(paymentEntity.id) &&
        paymentEntity.status === 'captured' &&
        paymentEntity.amount === amount.amountInPaise &&
        paymentEntity.currency === amount.currency;
      if (eventName === 'payment_link.paid' && !isPaid) {
        throw new HttpError(400, 'payment-details-mismatch', 'Paid event does not match the stored order.');
      }

      const isTerminalFailure =
        terminalEvents.has(eventName) &&
        linkEntity.status === (eventName === 'payment_link.cancelled' ? 'cancelled' : 'expired') &&
        linkEntity.amount === amount.amountInPaise &&
        linkEntity.amount_paid === 0 &&
        linkEntity.currency === amount.currency;
      const isPending = payment.status === 'pending' && order.payment.status === 'pending';
      const shouldProcess = (isPaid || isTerminalFailure) && isPending;
      let paymentId: string | null = null;
      let claimRef: DocumentReference | null = null;
      let terminalLines: Array<{ productId: string; quantity: number }> = [];
      let terminalProductRefs: DocumentReference[] = [];
      let terminalProducts: DocumentSnapshot[] = [];

      if (shouldProcess && isPaid) {
        if (typeof paymentEntity.id !== 'string') {
          throw new HttpError(400, 'invalid-payment-id', 'Captured payment ID is invalid.');
        }
        paymentId = paymentEntity.id;
        claimRef = firestore.collection('razorpayPaymentClaims').doc(paymentId);
        const claimSnapshot = await transaction.get(claimRef);
        if (claimSnapshot.exists) {
          const claim = claimSnapshot.data();
          if (claim?.orderId !== orderId || claim?.paymentLinkId !== paymentLinkId) {
            throw new HttpError(409, 'payment-already-claimed', 'Payment is already associated with another order.');
          }
          transaction.create(eventRef, { eventId, eventName, receivedAt: now });
          return;
        }
      } else if (shouldProcess && isTerminalFailure) {
        if (!Array.isArray(order.lines) || order.lines.length === 0) {
          throw new HttpError(409, 'invalid-order-lines', 'Order lines are unavailable for payment processing.');
        }
        terminalLines = order.lines.map((line: unknown) => {
          if (
            !isRecord(line) ||
            typeof line.productId !== 'string' ||
            !/^[A-Za-z0-9_-]{1,128}$/.test(line.productId) ||
            typeof line.quantity !== 'number' ||
            !Number.isSafeInteger(line.quantity) ||
            line.quantity < 1
          ) {
            throw new HttpError(409, 'invalid-order-lines', 'Order contains invalid inventory lines.');
          }
          return { productId: line.productId, quantity: line.quantity };
        });
        terminalProductRefs = terminalLines.map((line) =>
          firestore.collection('products').doc(line.productId)
        );
        terminalProducts = await Promise.all(
          terminalProductRefs.map((ref) => transaction.get(ref))
        );
        if (terminalProducts.some((product) => !product.exists)) {
          throw new HttpError(409, 'product-missing', 'A product is missing; inventory was not restored.');
        }
      }

      transaction.create(eventRef, {
        eventId,
        eventName,
        receivedAt: now,
      });
      if (!shouldProcess) {
        return;
      }
      if (isPaid && paymentId && claimRef) {
        transaction.create(claimRef, {
          orderId,
          paymentLinkId,
          claimedAt: now,
        });
        transaction.update(paymentRef, {
          status: 'paid',
          razorpayPaymentId: paymentId,
          updatedAt: now,
        });
        transaction.update(orderRef, {
          'payment.status': 'paid',
          'payment.razorpayPaymentId': paymentId,
          updatedAt: now,
        });
        return;
      }
      terminalLines.forEach((line, index) => {
        transaction.update(terminalProductRefs[index], {
          stockQuantity: FieldValue.increment(line.quantity),
          updatedAt: now,
        });
      });
      transaction.update(paymentRef, { status: 'failed', updatedAt: now });
      transaction.update(orderRef, {
        status: 'cancelled',
        'payment.status': 'failed',
        updatedAt: now,
      });
    });

    return jsonResponse(200, { received: true });
  } catch (error) {
    return errorResponse(error, 'razorpay-webhook');
  }
}
