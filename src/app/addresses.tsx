import type { Address } from '@califnco/shared';
import * as Location from 'expo-location';
import { Redirect, router } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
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
import {
  getSavedAddresses,
  removeAddress,
  saveAddress,
} from '@/services/firebase/addresses';

type AddressDraft = Omit<Address, 'id'>;

const blankAddress: AddressDraft = {
  recipientName: '',
  phoneNumber: '',
  addressLine1: '',
  locality: '',
  city: '',
  state: '',
  postalCode: '',
};

const fields: { key: keyof AddressDraft; label: string }[] = [
  { key: 'recipientName', label: 'Full name' },
  { key: 'phoneNumber', label: 'Phone number' },
  { key: 'addressLine1', label: 'Address line 1' },
  { key: 'addressLine2', label: 'Address line 2 (optional)' },
  { key: 'locality', label: 'Locality' },
  { key: 'city', label: 'City' },
  { key: 'state', label: 'State' },
  { key: 'postalCode', label: 'Postal code' },
];

export default function AddressesScreen() {
  const { isLoading: isAuthLoading, user } = useAuth();
  const theme = useTheme();
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [draft, setDraft] = useState<AddressDraft>(blankAddress);
  const [isAdding, setIsAdding] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [coordinates, setCoordinates] = useState<Address['coordinates']>();
  const [locationNotice, setLocationNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const userId = user?.uid;
    if (!userId) {
      return;
    }
    let active = true;
    void getSavedAddresses(userId)
      .then((savedAddresses) => {
        if (active) {
          setAddresses(savedAddresses);
          setError(null);
        }
      })
      .catch((loadError: unknown) => {
        if (active) {
          setError(loadError instanceof Error ? loadError.message : 'Unable to load addresses.');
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

  async function handleSave() {
    if (!user) {
      return;
    }
    const required = fields
      .filter((field) => field.key !== 'addressLine2')
      .map((field) => field.key);
    if (required.some((key) => !String(draft[key] ?? '').trim())) {
      setError('Complete the required address fields.');
      return;
    }
    setIsSaving(true);
    setError(null);
    try {
      const address = await saveAddress(user.uid, {
        recipientName: draft.recipientName.trim(),
        phoneNumber: draft.phoneNumber.trim(),
        addressLine1: draft.addressLine1.trim(),
        ...(draft.addressLine2?.trim()
          ? { addressLine2: draft.addressLine2.trim() }
          : {}),
        locality: draft.locality.trim(),
        city: draft.city.trim(),
        state: draft.state.trim(),
        postalCode: draft.postalCode.trim(),
        ...(coordinates ? { coordinates } : {}),
      });
      setAddresses((current) => [address, ...current]);
      setDraft(blankAddress);
      setCoordinates(undefined);
      setLocationNotice(null);
      setIsAdding(false);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to save this address.');
    } finally {
      setIsSaving(false);
    }
  }

  async function handleUseCurrentLocation() {
    setError(null);
    setLocationNotice(null);
    setIsLocating(true);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') {
        setError('Location access was denied. You can still enter the address manually.');
        return;
      }
      const location = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      const point = {
        latitude: location.coords.latitude,
        longitude: location.coords.longitude,
      };
      setCoordinates(point);
      try {
        const [place] = await Location.reverseGeocodeAsync(point);
        if (place) {
          const street = [place.streetNumber, place.street].filter(Boolean).join(' ');
          setDraft((current) => ({
            ...current,
            addressLine1: current.addressLine1 || street || place.name || '',
            locality: current.locality || place.district || place.subregion || '',
            city: current.city || place.city || '',
            state: current.state || place.region || '',
            postalCode: current.postalCode || place.postalCode || '',
          }));
          setLocationNotice('Location added. Review the address details before saving.');
        } else {
          setLocationNotice('Location pin added. Complete the address details before saving.');
        }
      } catch {
        setLocationNotice(
          'Location pin added, but address lookup is unavailable. Complete the address manually.'
        );
      }
    } catch (locationError) {
      setError(
        locationError instanceof Error
          ? locationError.message
          : 'Unable to read your location. You can enter the address manually.'
      );
    } finally {
      setIsLocating(false);
    }
  }

  async function openOpenStreetMap(address: Address) {
    if (!address.coordinates) {
      return;
    }
    const { latitude, longitude } = address.coordinates;
    const url = `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=16/${latitude}/${longitude}`;
    try {
      await Linking.openURL(url);
    } catch (mapError) {
      setError(
        mapError instanceof Error ? mapError.message : 'Unable to open OpenStreetMap.'
      );
    }
  }

  function confirmRemove(address: Address) {
    Alert.alert('Remove address?', 'This address will no longer be available at checkout.', [
      { text: 'Keep address', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          if (!user) {
            return;
          }
          void removeAddress(user.uid, address.id)
            .then(() =>
              setAddresses((current) => current.filter((item) => item.id !== address.id))
            )
            .catch((removeError: unknown) =>
              setError(
                removeError instanceof Error
                  ? removeError.message
                  : 'Unable to remove this address.'
              )
            );
        },
      },
    ]);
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
            <Text style={styles.eyebrow}>YOUR ACCOUNT</Text>
            <Text style={[styles.title, { color: theme.text }]}>Saved addresses</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => setIsAdding((current) => !current)}>
            <Text style={styles.actionText}>{isAdding ? 'Cancel' : '+ Add'}</Text>
          </Pressable>
        </View>

        {error ? (
          <View style={styles.errorBanner}>
            <Text accessibilityRole="alert" style={styles.errorText}>{error}</Text>
          </View>
        ) : null}
        {isAdding ? (
          <View style={[styles.form, { backgroundColor: theme.backgroundElement }]}>
            <Pressable
              accessibilityRole="button"
              disabled={isLocating}
              onPress={() => void handleUseCurrentLocation()}
              style={[styles.locationButton, isLocating && styles.disabledButton]}>
              <Text style={styles.locationButtonText}>
                {isLocating ? 'Getting location…' : 'Use current location'}
              </Text>
            </Pressable>
            {coordinates ? (
              <Text style={styles.locationAttached}>OpenStreetMap pin attached</Text>
            ) : null}
            {locationNotice ? (
              <Text style={styles.locationNotice}>{locationNotice}</Text>
            ) : null}
            {fields.map((field) => (
              <View key={field.key} style={styles.field}>
                <Text style={[styles.label, { color: theme.textSecondary }]}>{field.label}</Text>
                <TextInput
                  accessibilityLabel={field.label}
                  autoCapitalize="words"
                  keyboardType={field.key === 'phoneNumber' || field.key === 'postalCode'
                    ? 'phone-pad'
                    : 'default'}
                  onChangeText={(value) =>
                    setDraft((current) => ({ ...current, [field.key]: value }))
                  }
                  placeholder={field.label}
                  placeholderTextColor={theme.textSecondary}
                  style={[styles.input, { backgroundColor: theme.background, color: theme.text }]}
                  value={String(draft[field.key] ?? '')}
                />
              </View>
            ))}
            <Pressable
              accessibilityRole="button"
              disabled={isSaving}
              onPress={() => void handleSave()}
              style={[styles.primaryButton, isSaving && styles.disabledButton]}>
              <Text style={styles.primaryButtonText}>
                {isSaving ? 'Saving…' : 'Save address'}
              </Text>
            </Pressable>
          </View>
        ) : null}
        {isLoading ? (
          <View style={styles.loading}>
            <ActivityIndicator color="#127C8A" />
          </View>
        ) : addresses.length === 0 ? (
          <View style={styles.emptyState}>
            <Text style={[styles.emptyTitle, { color: theme.text }]}>No saved addresses</Text>
            <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
              Add a delivery address to make checkout and service booking easier.
            </Text>
            {!isAdding ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => setIsAdding(true)}
                style={styles.primaryButton}>
                <Text style={styles.primaryButtonText}>Add your first address</Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          addresses.map((address) => (
            <View
              key={address.id}
              style={[styles.addressCard, { backgroundColor: theme.backgroundElement }]}>
              <View style={styles.addressHeading}>
                <Text style={[styles.addressName, { color: theme.text }]}>
                  {address.recipientName}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove address for ${address.recipientName}`}
                  onPress={() => confirmRemove(address)}>
                  <Text style={styles.removeText}>Remove</Text>
                </Pressable>
              </View>
              <Text style={[styles.addressText, { color: theme.textSecondary }]}>
                {[
                  address.addressLine1,
                  address.addressLine2,
                  address.locality,
                  address.city,
                  address.state,
                  address.postalCode,
                ]
                  .filter(Boolean)
                  .join(', ')}
              </Text>
              <Text style={[styles.addressText, { color: theme.textSecondary }]}>
                {address.phoneNumber}
              </Text>
              {address.coordinates ? (
                <Pressable
                  accessibilityRole="link"
                  onPress={() => void openOpenStreetMap(address)}
                  style={styles.mapLink}>
                  <Text style={styles.mapLinkText}>View location in OpenStreetMap</Text>
                </Pressable>
              ) : null}
            </View>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  content: { paddingHorizontal: 18, paddingBottom: 36 },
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
  actionText: { color: '#127C8A', fontSize: 12, fontWeight: '800' },
  loading: { alignItems: 'center', paddingVertical: 50 },
  errorBanner: { backgroundColor: '#FEECEB', padding: 12, borderRadius: 12, marginBottom: 12 },
  errorText: { color: '#B42318', fontSize: 12, lineHeight: 18 },
  form: { padding: 14, borderRadius: 16, marginBottom: 14 },
  field: { marginBottom: 10 },
  label: { fontSize: 10, fontWeight: '700', marginBottom: 5 },
  input: { minHeight: 44, borderRadius: 10, paddingHorizontal: 11, fontSize: 13 },
  primaryButton: {
    minHeight: 48,
    borderRadius: 13,
    backgroundColor: '#127C8A',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
    marginTop: 5,
  },
  primaryButtonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  disabledButton: { opacity: 0.6 },
  locationButton: {
    minHeight: 42,
    borderRadius: 11,
    backgroundColor: '#E8F4F4',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  locationButtonText: { color: '#127C8A', fontSize: 12, fontWeight: '800' },
  locationAttached: { color: '#147A4A', fontSize: 11, marginBottom: 4 },
  locationNotice: { color: '#475467', fontSize: 11, lineHeight: 16, marginBottom: 8 },
  emptyState: { alignItems: 'center', paddingVertical: 45, paddingHorizontal: 20 },
  emptyTitle: { fontSize: 18, fontWeight: '800' },
  emptyText: { fontSize: 13, lineHeight: 19, textAlign: 'center', marginTop: 8 },
  addressCard: { padding: 15, borderRadius: 15, marginBottom: 11 },
  addressHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  addressName: { fontSize: 13, fontWeight: '800' },
  removeText: { color: '#B42318', fontSize: 11, fontWeight: '700' },
  addressText: { fontSize: 11, lineHeight: 17, marginTop: 6 },
  mapLink: { marginTop: 9 },
  mapLinkText: { color: '#127C8A', fontSize: 11, fontWeight: '700' },
});
