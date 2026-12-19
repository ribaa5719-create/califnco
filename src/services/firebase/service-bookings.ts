import type { ServiceBooking, ServiceType } from '@califnco/shared';
import {
  collection,
  getDocs,
  limit,
  query,
  where,
  type DocumentData,
} from 'firebase/firestore';

import { initializeFirebaseClient } from '@/services/firebase/client';

const serviceTypes = new Set<ServiceType>(['installation', 'maintenance', 'repair']);
const bookingStatuses = new Set<ServiceBooking['status']>([
  'requested',
  'confirmed',
  'in-progress',
  'completed',
  'cancelled',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Service booking data is missing a valid ${label}.`);
  }
  return value;
}

function parseBooking(id: string, data: DocumentData): ServiceBooking {
  if (
    !serviceTypes.has(data.serviceType as ServiceType) ||
    !bookingStatuses.has(data.status as ServiceBooking['status']) ||
    !isRecord(data.address)
  ) {
    throw new Error(`Service booking "${id}" contains unsupported data.`);
  }
  const address = data.address;
  const requiredAddressFields = [
    'recipientName',
    'phoneNumber',
    'addressLine1',
    'locality',
    'city',
    'state',
    'postalCode',
  ] as const;
  for (const field of requiredAddressFields) {
    readString(address[field], `address ${field}`);
  }

  return {
    id,
    customerId: readString(data.customerId, 'customer ID'),
    serviceType: data.serviceType as ServiceType,
    address: {
      id: readString(address.id, 'address ID'),
      recipientName: address.recipientName as string,
      phoneNumber: address.phoneNumber as string,
      addressLine1: address.addressLine1 as string,
      locality: address.locality as string,
      city: address.city as string,
      state: address.state as string,
      postalCode: address.postalCode as string,
      ...(typeof address.addressLine2 === 'string'
        ? { addressLine2: address.addressLine2 }
        : {}),
    },
    requestedAt: readString(data.requestedAt, 'request time'),
    status: data.status as ServiceBooking['status'],
    ...(typeof data.notes === 'string' ? { notes: data.notes } : {}),
    ...(typeof data.contactName === 'string' ? { contactName: data.contactName } : {}),
    ...(typeof data.contactPhone === 'string' ? { contactPhone: data.contactPhone } : {}),
    ...(typeof data.scheduledDate === 'string'
      ? { scheduledDate: data.scheduledDate }
      : {}),
    ...(typeof data.timeSlot === 'string' ? { timeSlot: data.timeSlot } : {}),
    createdAt: readString(data.createdAt, 'creation time'),
    updatedAt: readString(data.updatedAt, 'last update time'),
  };
}

export async function getMyServiceBookings(userId: string): Promise<ServiceBooking[]> {
  const { firestore } = initializeFirebaseClient();
  const bookingsQuery = query(
    collection(firestore, 'serviceBookings'),
    where('customerId', '==', userId),
    limit(100)
  );
  const snapshot = await getDocs(bookingsQuery);
  return snapshot.docs
    .map((booking) => parseBooking(booking.id, booking.data()))
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
}
