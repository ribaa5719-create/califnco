import type { CartLine } from '@califnco/shared';
import { doc, getDoc, setDoc } from 'firebase/firestore';

import { initializeFirebaseClient } from '@/services/firebase/client';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseCartLines(value: unknown): CartLine[] {
  if (!Array.isArray(value) || value.length > 50) {
    throw new Error('Saved cart data is invalid.');
  }

  const seen = new Set<string>();
  return value.map((item) => {
    if (
      !isRecord(item) ||
      typeof item.productId !== 'string' ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(item.productId) ||
      !Number.isSafeInteger(item.quantity) ||
      (item.quantity as number) < 1 ||
      seen.has(item.productId)
    ) {
      throw new Error('Saved cart data contains an invalid item.');
    }
    seen.add(item.productId);
    return { productId: item.productId, quantity: item.quantity as number };
  });
}

export async function getCartLines(userId: string): Promise<CartLine[]> {
  const { firestore } = initializeFirebaseClient();
  const cartSnapshot = await getDoc(doc(firestore, 'carts', userId));
  if (!cartSnapshot.exists()) {
    return [];
  }

  const data = cartSnapshot.data();
  if (data.userId !== userId) {
    throw new Error('Saved cart belongs to a different account.');
  }
  return parseCartLines(data.lines);
}

export async function saveCartLines(userId: string, lines: readonly CartLine[]): Promise<void> {
  if (!userId) {
    throw new Error('Sign in before saving a cart.');
  }
  const safeLines = parseCartLines(lines);
  const { firestore } = initializeFirebaseClient();
  await setDoc(doc(firestore, 'carts', userId), {
    userId,
    lines: safeLines,
    updatedAt: new Date().toISOString(),
  });
}
