import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';

import type {
  Order,
  PaymentRecord,
  Product,
  ServiceBooking,
  UserProfile,
} from '@califnco/shared';

import { firestore, functions } from './firebase-services';

async function loadCollection<T>(name: string, orderField = 'createdAt'): Promise<T[]> {
  const result = await getDocs(
    query(collection(firestore, name), orderBy(orderField, 'desc'), limit(300))
  );
  return result.docs.map((snapshot) => snapshot.data() as T);
}

export function loadProducts(): Promise<Product[]> {
  return loadCollection<Product>('products', 'updatedAt');
}

export function loadUsers(): Promise<UserProfile[]> {
  return loadCollection<UserProfile>('users');
}

export function loadOrders(): Promise<Order[]> {
  return loadCollection<Order>('orders');
}

export function loadPayments(): Promise<PaymentRecord[]> {
  return loadCollection<PaymentRecord>('payments');
}

export function loadServiceBookings(): Promise<ServiceBooking[]> {
  return loadCollection<ServiceBooking>('serviceBookings');
}

export async function callAdminFunction<TInput, TOutput>(
  name: string,
  input: TInput
): Promise<TOutput> {
  const callable = httpsCallable<TInput, TOutput>(functions, name);
  const result = await callable(input);
  return result.data;
}

export async function uploadProductImage(file: File): Promise<{
  secureUrl: string;
  publicId: string;
}> {
  const signature = await callAdminFunction<
    Record<string, never>,
    {
      cloudName: string;
      apiKey: string;
      timestamp: number;
      folder: string;
      signature: string;
    }
  >('createCloudinaryUploadSignature', {});
  const formData = new FormData();
  formData.append('file', file);
  formData.append('api_key', signature.apiKey);
  formData.append('timestamp', String(signature.timestamp));
  formData.append('folder', signature.folder);
  formData.append('signature', signature.signature);

  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${encodeURIComponent(signature.cloudName)}/image/upload`,
    { method: 'POST', body: formData }
  );
  const result: unknown = await response.json();
  if (
    !response.ok ||
    typeof result !== 'object' ||
    result === null ||
    !('secure_url' in result) ||
    typeof result.secure_url !== 'string' ||
    !('public_id' in result) ||
    typeof result.public_id !== 'string'
  ) {
    const message =
      typeof result === 'object' && result !== null && 'error' in result
        ? String((result.error as { message?: unknown }).message ?? 'Cloudinary upload failed.')
        : 'Cloudinary upload failed.';
    throw new Error(message);
  }
  return { secureUrl: result.secure_url, publicId: result.public_id };
}
