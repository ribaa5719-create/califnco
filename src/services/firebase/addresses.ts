import type { Address } from '@califnco/shared';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  setDoc,
  type DocumentData,
} from 'firebase/firestore';

import { initializeFirebaseClient } from '@/services/firebase/client';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requiredString(data: DocumentData, field: string): string {
  const value = data[field];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Address is missing a valid "${field}" value.`);
  }
  return value.trim();
}

function parseAddress(id: string, data: DocumentData): Address {
  const address: Address = {
    id,
    recipientName: requiredString(data, 'recipientName'),
    phoneNumber: requiredString(data, 'phoneNumber'),
    addressLine1: requiredString(data, 'addressLine1'),
    locality: requiredString(data, 'locality'),
    city: requiredString(data, 'city'),
    state: requiredString(data, 'state'),
    postalCode: requiredString(data, 'postalCode'),
  };
  for (const field of ['addressLine2', 'label'] as const) {
    if (typeof data[field] === 'string') {
      address[field] = data[field].trim();
    }
  }
  if (typeof data.isDefault === 'boolean') {
    address.isDefault = data.isDefault;
  }
  if (data.coordinates !== undefined) {
    if (
      !isRecord(data.coordinates) ||
      typeof data.coordinates.latitude !== 'number' ||
      typeof data.coordinates.longitude !== 'number'
    ) {
      throw new Error('Address contains invalid map coordinates.');
    }
    address.coordinates = {
      latitude: data.coordinates.latitude,
      longitude: data.coordinates.longitude,
    };
  }
  return address;
}

function addressCollection(userId: string) {
  const { firestore } = initializeFirebaseClient();
  return collection(firestore, 'users', userId, 'addresses');
}

export async function getSavedAddresses(userId: string): Promise<Address[]> {
  const snapshot = await getDocs(addressCollection(userId));
  return snapshot.docs
    .map((address) => parseAddress(address.id, address.data()))
    .sort((left, right) => Number(right.isDefault) - Number(left.isDefault));
}

export async function saveAddress(
  userId: string,
  input: Omit<Address, 'id'>
): Promise<Address> {
  const ref = doc(addressCollection(userId));
  const now = new Date().toISOString();
  const address: Address = { ...input, id: ref.id };
  await setDoc(ref, {
    ...address,
    createdAt: now,
    updatedAt: now,
  });
  return address;
}

export async function removeAddress(userId: string, addressId: string): Promise<void> {
  const { firestore } = initializeFirebaseClient();
  await deleteDoc(doc(firestore, 'users', userId, 'addresses', addressId));
}
