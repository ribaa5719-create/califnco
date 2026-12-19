import type { Address, Money, Order, OrderLine } from '@califnco/shared';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  where,
  type DocumentData,
  type Unsubscribe,
} from 'firebase/firestore';

import { initializeFirebaseClient } from '@/services/firebase/client';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Order data is missing a valid ${label}.`);
  }
  return value;
}

function parseMoney(value: unknown): Money {
  if (
    !isRecord(value) ||
    !Number.isSafeInteger(value.amountInPaise) ||
    (value.amountInPaise as number) < 0 ||
    value.currency !== 'INR'
  ) {
    throw new Error('Order contains invalid pricing data.');
  }
  return { amountInPaise: value.amountInPaise as number, currency: 'INR' };
}

function parseAddress(value: unknown): Address {
  if (!isRecord(value)) {
    throw new Error('Order is missing its delivery address.');
  }
  return {
    id: readString(value.id, 'delivery address ID'),
    recipientName: readString(value.recipientName, 'recipient name'),
    phoneNumber: readString(value.phoneNumber, 'recipient phone number'),
    addressLine1: readString(value.addressLine1, 'address line'),
    locality: readString(value.locality, 'locality'),
    city: readString(value.city, 'city'),
    state: readString(value.state, 'state'),
    postalCode: readString(value.postalCode, 'postal code'),
    ...(typeof value.addressLine2 === 'string' ? { addressLine2: value.addressLine2 } : {}),
    ...(typeof value.label === 'string' ? { label: value.label } : {}),
    ...(typeof value.isDefault === 'boolean' ? { isDefault: value.isDefault } : {}),
  };
}

function parseOrder(id: string, value: DocumentData): Order {
  if (!Array.isArray(value.lines) || value.lines.length === 0) {
    throw new Error(`Order "${id}" has no valid line items.`);
  }
  const lines: OrderLine[] = value.lines.map((valueLine: unknown) => {
    if (!isRecord(valueLine) || !Number.isSafeInteger(valueLine.quantity) || (valueLine.quantity as number) < 1) {
      throw new Error(`Order "${id}" contains an invalid line item.`);
    }
    return {
      productId: readString(valueLine.productId, 'product ID'),
      sku: readString(valueLine.sku, 'product SKU'),
      productName: readString(valueLine.productName, 'product name'),
      quantity: valueLine.quantity as number,
      unitPrice: parseMoney(valueLine.unitPrice),
      lineTotal: parseMoney(valueLine.lineTotal),
    };
  });
  if (
    !['customer', 'dealer'].includes(String(value.buyerRole)) ||
    !['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled'].includes(
      String(value.status)
    ) ||
    !isRecord(value.payment) ||
    value.payment.provider !== 'razorpay' ||
    !['pending', 'authorized', 'paid', 'failed', 'refunded'].includes(
      String(value.payment.status)
    )
  ) {
    throw new Error(`Order "${id}" contains unsupported status data.`);
  }
  const payment = value.payment;
  return {
    id,
    orderNumber: readString(value.orderNumber, 'order number'),
    buyerId: readString(value.buyerId, 'buyer ID'),
    buyerRole: value.buyerRole as Order['buyerRole'],
    lines,
    subtotal: parseMoney(value.subtotal),
    total: parseMoney(value.total),
    status: value.status as Order['status'],
    payment: {
      provider: 'razorpay',
      status: payment.status as Order['payment']['status'],
      ...(typeof payment.razorpayPaymentId === 'string'
        ? { razorpayPaymentId: payment.razorpayPaymentId }
        : {}),
      ...(typeof payment.razorpayPaymentLinkId === 'string'
        ? { razorpayPaymentLinkId: payment.razorpayPaymentLinkId }
        : {}),
    },
    shippingAddress: parseAddress(value.shippingAddress),
    createdAt: readString(value.createdAt, 'creation time'),
    updatedAt: readString(value.updatedAt, 'last update time'),
  };
}

export async function getMyOrders(userId: string): Promise<Order[]> {
  const { firestore } = initializeFirebaseClient();
  const ordersQuery = query(
    collection(firestore, 'orders'),
    where('buyerId', '==', userId),
    limit(100)
  );
  const snapshot = await getDocs(ordersQuery);
  return snapshot.docs
    .map((order) => parseOrder(order.id, order.data()))
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
}

export async function getMyOrder(userId: string, orderId: string): Promise<Order | null> {
  const { firestore } = initializeFirebaseClient();
  const snapshot = await getDoc(doc(firestore, 'orders', orderId));
  if (!snapshot.exists()) {
    return null;
  }
  const order = parseOrder(snapshot.id, snapshot.data());
  return order.buyerId === userId ? order : null;
}

export function subscribeToMyOrder(
  userId: string,
  orderId: string,
  onOrder: (order: Order | null) => void,
  onError: (error: Error) => void
): Unsubscribe {
  const { firestore } = initializeFirebaseClient();
  return onSnapshot(
    doc(firestore, 'orders', orderId),
    (snapshot) => {
      try {
        if (!snapshot.exists()) {
          onOrder(null);
          return;
        }
        const order = parseOrder(snapshot.id, snapshot.data());
        onOrder(order.buyerId === userId ? order : null);
      } catch (error) {
        onError(error instanceof Error ? error : new Error('Unable to parse this order.'));
      }
    },
    onError
  );
}
