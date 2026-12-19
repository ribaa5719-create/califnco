import type { Address, ServiceBooking, ServiceType } from '@califnco/shared';
import { httpsCallable } from 'firebase/functions';
import { Redirect, router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { AuthLoadingScreen } from '@/components/auth/loading-screen';
import { useAuth } from '@/contexts/auth-context';
import { useTheme } from '@/hooks/use-theme';
import { getSavedAddresses } from '@/services/firebase/addresses';
import { initializeFirebaseClient } from '@/services/firebase/client';
import { getMyServiceBookings } from '@/services/firebase/service-bookings';

interface BookingRequest {
  serviceType: ServiceType;
  scheduledDate: string;
  timeSlot: string;
  addressId: string;
  contactName: string;
  contactPhone: string;
  notes?: string;
}

interface BookingResponse {
  bookingId: string;
  status: 'requested';
}

const serviceOptions: { value: ServiceType; label: string }[] = [
  { value: 'installation', label: 'Installation' },
  { value: 'maintenance', label: 'Maintenance' },
  { value: 'repair', label: 'Repair' },
];

const statusLabels: Record<ServiceBooking['status'], string> = {
  requested: 'Requested',
  confirmed: 'Confirmed',
  'in-progress': 'In progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

function errorMessage(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = error.message;
    if (typeof message === 'string' && message.trim()) {
      return message;
    }
  }
  return 'Unable to complete this service request.';
}

export default function ServiceBookingScreen() {
  const { isLoading: isAuthLoading, user } = useAuth();
  const theme = useTheme();
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState('');
  const [bookings, setBookings] = useState<ServiceBooking[]>([]);
  const [serviceType, setServiceType] = useState<ServiceType>('installation');
  const [scheduledDate, setScheduledDate] = useState('');
  const [timeSlot, setTimeSlot] = useState('');
  const [notes, setNotes] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!user) {
      return;
    }
    try {
      const [savedAddresses, serviceHistory] = await Promise.all([
        getSavedAddresses(user.uid),
        getMyServiceBookings(user.uid),
      ]);
      setAddresses(savedAddresses);
      setBookings(serviceHistory);
      setError(null);
      setSelectedAddressId((current) =>
        savedAddresses.some((address) => address.id === current)
          ? current
          : savedAddresses.find((address) => address.isDefault)?.id ??
            savedAddresses[0]?.id ??
            ''
      );
    } catch (loadError) {
      setError(errorMessage(loadError));
    } finally {
      setIsLoading(false);
    }
  }, [user]);

  useEffect(() => {
    const userId = user?.uid;
    if (!userId) {
      return;
    }
    let active = true;
    void Promise.all([getSavedAddresses(userId), getMyServiceBookings(userId)])
      .then(([savedAddresses, serviceHistory]) => {
        if (!active) {
          return;
        }
        setAddresses(savedAddresses);
        setBookings(serviceHistory);
        setSelectedAddressId(
          (current) =>
            savedAddresses.some((address) => address.id === current)
              ? current
              : savedAddresses.find((address) => address.isDefault)?.id ??
                savedAddresses[0]?.id ??
                ''
        );
        setError(null);
      })
      .catch((loadError: unknown) => {
        if (active) {
          setError(errorMessage(loadError));
        }
      })
      .finally(() => {
        if (active) {
          setIsLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [user?.uid]);

  if (isAuthLoading) {
    return <AuthLoadingScreen />;
  }
  if (!user) {
    return <Redirect href="/login" />;
  }

  async function handleSubmit() {
    if (!user) {
      return;
    }
    const address = addresses.find((item) => item.id === selectedAddressId);
    if (!address) {
      setError('Add and select a saved address before booking service.');
      return;
    }
    if (!scheduledDate.trim() || !timeSlot.trim()) {
      setError('Choose a requested date and preferred time window.');
      return;
    }
    setError(null);
    setNotice(null);
    setIsSubmitting(true);
    try {
      const { functions } = initializeFirebaseClient();
      const createBooking = httpsCallable<BookingRequest, BookingResponse>(
        functions,
        'createServiceBooking'
      );
      const result = await createBooking({
        serviceType,
        scheduledDate: scheduledDate.trim(),
        timeSlot: timeSlot.trim(),
        addressId: address.id,
        contactName: address.recipientName,
        contactPhone: address.phoneNumber,
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      });
      setNotice(`Request ${result.data.bookingId} has been submitted for confirmation.`);
      setScheduledDate('');
      setTimeSlot('');
      setNotes('');
      await loadData();
    } catch (submitError) {
      setError(errorMessage(submitError));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: theme.background }]}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go back"
            onPress={() => router.back()}
            style={styles.backButton}>
            <Text style={styles.backButtonText}>‹</Text>
          </Pressable>
          <View style={styles.heading}>
            <Text style={styles.eyebrow}>CALIFNCO CARE</Text>
            <Text style={[styles.title, { color: theme.text }]}>Book a service</Text>
          </View>
          <Pressable accessibilityRole="button" onPress={() => void loadData()}>
            <Text style={styles.refreshText}>Refresh</Text>
          </Pressable>
        </View>

        <View style={styles.noticeCard}>
          <Text style={styles.noticeTitle}>Requested appointment</Text>
          <Text style={styles.noticeText}>
            Date and time are preferences, not live availability. A service team member must
            confirm the appointment.
          </Text>
        </View>
        {error ? (
          <View style={styles.errorBanner}>
            <Text accessibilityRole="alert" style={styles.errorText}>{error}</Text>
          </View>
        ) : null}
        {notice ? (
          <View style={styles.successBanner}>
            <Text style={styles.successText}>{notice}</Text>
          </View>
        ) : null}

        <Text style={[styles.sectionTitle, { color: theme.text }]}>Service type</Text>
        <View style={styles.serviceTypes}>
          {serviceOptions.map((option) => (
            <Pressable
              accessibilityRole="radio"
              accessibilityState={{ checked: serviceType === option.value }}
              key={option.value}
              onPress={() => setServiceType(option.value)}
              style={[
                styles.serviceChip,
                serviceType === option.value && styles.serviceChipActive,
              ]}>
              <Text
                style={[
                  styles.serviceChipText,
                  serviceType === option.value && styles.serviceChipTextActive,
                ]}>
                {option.label}
              </Text>
            </Pressable>
          ))}
        </View>

        <View style={styles.field}>
          <Text style={[styles.fieldLabel, { color: theme.textSecondary }]}>
            Requested date (YYYY-MM-DD)
          </Text>
          <TextInput
            accessibilityLabel="Requested service date"
            keyboardType="numbers-and-punctuation"
            onChangeText={setScheduledDate}
            placeholder="2026-12-31"
            placeholderTextColor={theme.textSecondary}
            style={[styles.input, { backgroundColor: theme.backgroundElement, color: theme.text }]}
            value={scheduledDate}
          />
        </View>
        <View style={styles.field}>
          <Text style={[styles.fieldLabel, { color: theme.textSecondary }]}>
            Preferred time window
          </Text>
          <TextInput
            accessibilityLabel="Preferred service time window"
            onChangeText={setTimeSlot}
            placeholder="e.g. Morning"
            placeholderTextColor={theme.textSecondary}
            style={[styles.input, { backgroundColor: theme.backgroundElement, color: theme.text }]}
            value={timeSlot}
          />
        </View>
        <View style={styles.field}>
          <Text style={[styles.fieldLabel, { color: theme.textSecondary }]}>
            Notes (optional)
          </Text>
          <TextInput
            accessibilityLabel="Service notes"
            multiline
            onChangeText={setNotes}
            placeholder="Describe the issue or installation requirements"
            placeholderTextColor={theme.textSecondary}
            style={[
              styles.input,
              styles.notesInput,
              { backgroundColor: theme.backgroundElement, color: theme.text },
            ]}
            value={notes}
          />
        </View>

        <View style={styles.sectionHeading}>
          <Text style={[styles.sectionTitle, { color: theme.text }]}>Service address</Text>
          <Pressable accessibilityRole="button" onPress={() => router.push('/addresses')}>
            <Text style={styles.refreshText}>Manage addresses</Text>
          </Pressable>
        </View>
        {isLoading ? (
          <View style={styles.loading}>
            <ActivityIndicator color="#127C8A" />
          </View>
        ) : addresses.length === 0 ? (
          <View style={styles.emptyAddress}>
            <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
              Save an address before requesting a service visit.
            </Text>
            <Pressable accessibilityRole="button" onPress={() => router.push('/addresses')}>
              <Text style={styles.refreshText}>Add an address</Text>
            </Pressable>
          </View>
        ) : (
          addresses.map((address) => (
            <Pressable
              accessibilityRole="radio"
              accessibilityState={{ checked: selectedAddressId === address.id }}
              key={address.id}
              onPress={() => setSelectedAddressId(address.id)}
              style={[
                styles.addressCard,
                {
                  backgroundColor: theme.backgroundElement,
                  borderColor: selectedAddressId === address.id ? '#127C8A' : '#E2E8EC',
                },
              ]}>
              <View style={styles.addressRadio}>
                {selectedAddressId === address.id ? <View style={styles.addressRadioSelected} /> : null}
              </View>
              <View style={styles.addressCopy}>
                <Text style={[styles.addressName, { color: theme.text }]}>
                  {address.recipientName} · {address.phoneNumber}
                </Text>
                <Text style={[styles.addressText, { color: theme.textSecondary }]}>
                  {[address.addressLine1, address.locality, address.city, address.state, address.postalCode]
                    .filter(Boolean)
                    .join(', ')}
                </Text>
              </View>
            </Pressable>
          ))
        )}

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: isSubmitting || isLoading || addresses.length === 0 }}
          disabled={isSubmitting || isLoading || addresses.length === 0}
          onPress={() => void handleSubmit()}
          style={[
            styles.primaryButton,
            (isSubmitting || isLoading || addresses.length === 0) && styles.disabledButton,
          ]}>
          {isSubmitting ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.primaryButtonText}>Submit service request</Text>
          )}
        </Pressable>

        <Text style={[styles.sectionTitle, styles.historyHeading, { color: theme.text }]}>
          Booking history
        </Text>
        {isLoading ? (
          <View style={styles.loading}>
            <ActivityIndicator color="#127C8A" />
          </View>
        ) : bookings.length === 0 ? (
          <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
            No service requests yet.
          </Text>
        ) : (
          bookings.map((booking) => (
            <View
              key={booking.id}
              style={[styles.bookingCard, { backgroundColor: theme.backgroundElement }]}>
              <View style={styles.bookingHeader}>
                <Text style={[styles.bookingType, { color: theme.text }]}>
                  {booking.serviceType[0].toUpperCase() + booking.serviceType.slice(1)}
                </Text>
                <Text style={styles.bookingStatus}>{statusLabels[booking.status]}</Text>
              </View>
              <Text style={[styles.bookingMeta, { color: theme.textSecondary }]}>
                Requested: {booking.scheduledDate ?? 'Date not set'} ·{' '}
                {booking.timeSlot ?? 'Time not set'}
              </Text>
              <Text style={[styles.bookingMeta, { color: theme.textSecondary }]}>
                {booking.address.city}, {booking.address.state}
              </Text>
            </View>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  content: { paddingHorizontal: 18, paddingBottom: 38 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 18 },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#E8F4F4',
  },
  backButtonText: { color: '#127C8A', fontSize: 30, lineHeight: 32, marginTop: -4 },
  heading: { flex: 1 },
  eyebrow: { color: '#127C8A', fontSize: 10, fontWeight: '800', letterSpacing: 1.4 },
  title: { fontSize: 22, fontWeight: '800', marginTop: 3 },
  refreshText: { color: '#127C8A', fontSize: 11, fontWeight: '800' },
  noticeCard: { backgroundColor: '#EAF4FF', padding: 13, borderRadius: 13, marginBottom: 16 },
  noticeTitle: { color: '#285B88', fontSize: 12, fontWeight: '800' },
  noticeText: { color: '#285B88', fontSize: 11, lineHeight: 17, marginTop: 4 },
  errorBanner: { backgroundColor: '#FEECEB', padding: 12, borderRadius: 12, marginBottom: 12 },
  errorText: { color: '#B42318', fontSize: 12, lineHeight: 18 },
  successBanner: { backgroundColor: '#E4F6EE', padding: 12, borderRadius: 12, marginBottom: 12 },
  successText: { color: '#147A4A', fontSize: 12, lineHeight: 18 },
  sectionHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sectionTitle: { fontSize: 15, fontWeight: '800', marginTop: 18, marginBottom: 10 },
  serviceTypes: { flexDirection: 'row', gap: 7, flexWrap: 'wrap', marginBottom: 17 },
  serviceChip: { borderWidth: 1, borderColor: '#D9E3E7', paddingHorizontal: 13, paddingVertical: 9, borderRadius: 22 },
  serviceChipActive: { backgroundColor: '#127C8A', borderColor: '#127C8A' },
  serviceChipText: { color: '#475467', fontSize: 11, fontWeight: '700' },
  serviceChipTextActive: { color: '#FFFFFF' },
  field: { marginBottom: 12 },
  fieldLabel: { fontSize: 10, fontWeight: '700', marginBottom: 5 },
  input: { minHeight: 45, borderRadius: 11, paddingHorizontal: 12, fontSize: 13 },
  notesInput: { minHeight: 82, textAlignVertical: 'top', paddingTop: 11 },
  loading: { alignItems: 'center', paddingVertical: 22 },
  emptyAddress: { padding: 14, borderRadius: 13, backgroundColor: '#F2F4F7' },
  emptyText: { fontSize: 12, lineHeight: 18 },
  addressCard: { flexDirection: 'row', gap: 10, borderWidth: 1, borderRadius: 13, padding: 12, marginBottom: 8 },
  addressRadio: { width: 17, height: 17, borderRadius: 9, borderColor: '#127C8A', borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  addressRadioSelected: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#127C8A' },
  addressCopy: { flex: 1 },
  addressName: { fontSize: 12, fontWeight: '800' },
  addressText: { fontSize: 10, lineHeight: 16, marginTop: 4 },
  primaryButton: { minHeight: 50, borderRadius: 14, backgroundColor: '#127C8A', alignItems: 'center', justifyContent: 'center', marginTop: 15 },
  primaryButtonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  disabledButton: { backgroundColor: '#98A2B3' },
  historyHeading: { marginTop: 28 },
  bookingCard: { padding: 14, borderRadius: 14, marginBottom: 10 },
  bookingHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  bookingType: { fontSize: 13, fontWeight: '800' },
  bookingStatus: { color: '#805B00', backgroundColor: '#FFF5D6', overflow: 'hidden', borderRadius: 20, paddingHorizontal: 9, paddingVertical: 5, fontSize: 10, fontWeight: '700' },
  bookingMeta: { fontSize: 11, marginTop: 7 },
});
