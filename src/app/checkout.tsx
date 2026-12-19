import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Address, DealerWholesalePrice, Product } from '@califnco/shared';
import { collection, doc } from 'firebase/firestore';
import { Redirect, router, useFocusEffect } from 'expo-router';
import { openBrowserAsync } from 'expo-web-browser';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { useCart } from '@/contexts/cart-context';
import { useTheme } from '@/hooks/use-theme';
import { saveAddress, getSavedAddresses } from '@/services/firebase/addresses';
import { initializeFirebaseClient } from '@/services/firebase/client';
import { getActiveProducts, getDealerWholesalePrices } from '@/services/firebase/products';
import { getMyOrder } from '@/services/firebase/orders';
import {
  getPaymentFlowStatus,
  getPaymentFlowStatusAfterBrowserReturn,
} from '@/services/payments/browser-flow';
import {
  checkoutIntentFingerprint,
  clearCheckoutIntent,
  clearCheckoutIntentForOrder,
  createPaymentLinkForUser,
  getOrCreateCheckoutIdempotencyKey,
  isConclusivePaymentSetupRejection,
  saveCheckoutOrderId,
  type PaymentLinkSession,
} from '@/services/payments/api';
import {
  calculateCartSummary,
  validateMinimumOrderQuantities,
} from '@/utils/cart-calculations';
import { formatMoney } from '@/utils/format-money';

interface AddressDraft {
  recipientName: string;
  phoneNumber: string;
  addressLine1: string;
  addressLine2: string;
  locality: string;
  city: string;
  state: string;
  postalCode: string;
}

interface CheckoutPaymentSession extends PaymentLinkSession {
  fingerprint: string;
}

const emptyAddress: AddressDraft = {
  recipientName: '',
  phoneNumber: '',
  addressLine1: '',
  addressLine2: '',
  locality: '',
  city: '',
  state: '',
  postalCode: '',
};

function errorMessage(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = error.message;
    if (typeof message === 'string' && message.trim()) {
      return message;
    }
  }
  return 'Unable to continue checkout. Please try again.';
}

export default function CheckoutScreen() {
  const { isLoading: isAuthLoading, user } = useAuth();
  const { isLoading: isCartLoading, lines } = useCart();
  const theme = useTheme();
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState('');
  const [draft, setDraft] = useState<AddressDraft>(emptyAddress);
  const [showAddressForm, setShowAddressForm] = useState(false);
  const [products, setProducts] = useState<Product[]>([]);
  const [wholesalePrices, setWholesalePrices] = useState<
    Record<string, DealerWholesalePrice>
  >({});
  const [isLoading, setIsLoading] = useState(true);
  const [isSavingAddress, setIsSavingAddress] = useState(false);
  const [isStartingPayment, setIsStartingPayment] = useState(false);
  const [isOpeningPayment, setIsOpeningPayment] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pricingError, setPricingError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isPaymentConfirmed, setIsPaymentConfirmed] = useState(false);
  const [paymentSession, setPaymentSession] = useState<CheckoutPaymentSession | null>(null);
  const isStartingPaymentRef = useRef(false);
  const approvedDealer = user?.role === 'dealer' && user.dealerApproved;

  useEffect(() => {
    const userId = user?.uid;
    if (!userId) {
      return;
    }
    let active = true;
    void Promise.all([getSavedAddresses(userId), getActiveProducts()])
      .then(async ([savedAddresses, activeProducts]) => {
        let prices: Record<string, DealerWholesalePrice> = {};
        let dealerError: string | null = null;
        if (approvedDealer) {
          try {
            prices = await getDealerWholesalePrices(userId);
          } catch {
            dealerError = 'Dealer prices could not be loaded. Checkout is unavailable.';
          }
        }
        if (!active) {
          return;
        }
        setAddresses(savedAddresses);
        setProducts(activeProducts);
        setWholesalePrices(prices);
        setPricingError(dealerError);
        setSelectedAddressId(
          (current) =>
            (savedAddresses.some((address) => address.id === current) ? current : '') ||
            savedAddresses.find((address) => address.isDefault)?.id ||
            savedAddresses[0]?.id ||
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
  }, [approvedDealer, user?.uid]);

  const summary = useMemo(() => {
    if (!user || lines.length === 0) {
      return null;
    }
    try {
      return calculateCartSummary(
        lines,
        products,
        wholesalePrices,
        approvedDealer ? 'dealer' : 'customer'
      );
    } catch {
      return null;
    }
  }, [approvedDealer, lines, products, user, wholesalePrices]);
  const minimumOrderMessages = useMemo(
    () => (approvedDealer ? validateMinimumOrderQuantities(lines, wholesalePrices) : []),
    [approvedDealer, lines, wholesalePrices]
  );
  const selectedAddress = addresses.find((address) => address.id === selectedAddressId);
  const checkoutFingerprint = useMemo(
    () =>
      selectedAddressId && lines.length > 0
        ? checkoutIntentFingerprint(
            lines.map(({ productId, quantity }) => ({ productId, quantity })),
            selectedAddressId
          )
        : null,
    [lines, selectedAddressId]
  );
  const activePaymentSession =
    paymentSession?.fingerprint === checkoutFingerprint ? paymentSession : null;

  useFocusEffect(
    useCallback(() => {
      if (!user || !paymentSession) {
        return undefined;
      }
      let active = true;
      void getMyOrder(user.uid, paymentSession.orderId)
        .then(async (order) => {
          if (!active || !order) {
            return;
          }
          const paymentStatus = getPaymentFlowStatus(order);
          if (paymentStatus === 'pending') {
            return;
          }
          await clearCheckoutIntentForOrder(AsyncStorage, user.uid, order.id);
          if (active) {
            setPaymentSession(null);
            setIsPaymentConfirmed(paymentStatus === 'paid');
            setNotice(
              paymentStatus === 'paid'
                ? `Payment for order ${order.orderNumber} is verified by the payment webhook.`
                : `The payment link for order ${order.orderNumber} expired or was cancelled. Reserved stock was restored.`
            );
          }
        })
        .catch((statusError: unknown) => {
          if (active) {
            setError(errorMessage(statusError));
          }
        });
      return () => {
        active = false;
      };
    }, [paymentSession, user])
  );

  if (isAuthLoading) {
    return <AuthLoadingScreen />;
  }
  if (!user) {
    return <Redirect href="/login" />;
  }
  if (!isCartLoading && lines.length === 0) {
    return <Redirect href="/cart" />;
  }

  function updateDraft(field: keyof AddressDraft, value: string) {
    setDraft((current) => ({ ...current, [field]: value }));
  }

  async function handleSaveAddress() {
    if (!user) {
      return;
    }
    const requiredFields: (keyof AddressDraft)[] = [
      'recipientName',
      'phoneNumber',
      'addressLine1',
      'locality',
      'city',
      'state',
      'postalCode',
    ];
    if (requiredFields.some((field) => !draft[field].trim())) {
      setError('Complete the required delivery address fields.');
      return;
    }
    setError(null);
    setIsSavingAddress(true);
    try {
      const address = await saveAddress(user.uid, {
        recipientName: draft.recipientName.trim(),
        phoneNumber: draft.phoneNumber.trim(),
        addressLine1: draft.addressLine1.trim(),
        ...(draft.addressLine2.trim()
          ? { addressLine2: draft.addressLine2.trim() }
          : {}),
        locality: draft.locality.trim(),
        city: draft.city.trim(),
        state: draft.state.trim(),
        postalCode: draft.postalCode.trim(),
      });
      setAddresses((current) => [address, ...current]);
      setSelectedAddressId(address.id);
      setDraft(emptyAddress);
      setShowAddressForm(false);
    } catch (saveError) {
      setError(errorMessage(saveError));
    } finally {
      setIsSavingAddress(false);
    }
  }

  async function handleStartPayment() {
    if (isStartingPaymentRef.current) {
      return;
    }
    if (!user || !selectedAddress || !summary) {
      setError('Select a delivery address and check your cart before continuing.');
      return;
    }
    if (minimumOrderMessages.length > 0) {
      setError('Meet the minimum order quantity for each dealer-priced item.');
      return;
    }
    if (!checkoutFingerprint) {
      setError('Select a delivery address and check your cart before continuing.');
      return;
    }
    isStartingPaymentRef.current = true;
    setError(null);
    setNotice(null);
    setIsPaymentConfirmed(false);
    setIsStartingPayment(true);
    try {
      const { auth, firestore } = initializeFirebaseClient();
      const idempotencyKey = await getOrCreateCheckoutIdempotencyKey(
        AsyncStorage,
        user.uid,
        checkoutFingerprint,
        () => doc(collection(firestore, 'orders')).id
      );
      const result = await createPaymentLinkForUser(
        user.uid,
        {
          lines: lines.map((line) => ({
            productId: line.productId,
            quantity: line.quantity,
          })),
          addressId: selectedAddress.id,
          idempotencyKey,
        },
        auth.currentUser
      );
      await saveCheckoutOrderId(
        AsyncStorage,
        user.uid,
        checkoutFingerprint,
        idempotencyKey,
        result.orderId
      );
      setPaymentSession({ ...result, fingerprint: checkoutFingerprint });
      setNotice(
        `Payment link ready for order ${result.orderId}. Payment remains pending until the server verifies the Razorpay webhook.`
      );
    } catch (paymentError) {
      if (isConclusivePaymentSetupRejection(paymentError) && checkoutFingerprint) {
        try {
          await clearCheckoutIntent(AsyncStorage, user.uid, checkoutFingerprint);
        } catch (storageError) {
          setError(errorMessage(storageError));
          return;
        }
      }
      setError(errorMessage(paymentError));
    } finally {
      isStartingPaymentRef.current = false;
      setIsStartingPayment(false);
    }
  }

  async function handleContinuePayment() {
    if (!user) {
      setError('Sign in again before continuing checkout.');
      return;
    }
    if (!activePaymentSession) {
      setError('Create or resume the payment link before continuing.');
      return;
    }
    setError(null);
    setIsOpeningPayment(true);
    let paymentPageWasOpened = false;
    try {
      const browserResult = await openBrowserAsync(activePaymentSession.paymentUrl);
      paymentPageWasOpened = true;
      const order = await getMyOrder(user.uid, activePaymentSession.orderId);
      const paymentStatus = getPaymentFlowStatusAfterBrowserReturn(browserResult, order);
      if (paymentStatus !== 'pending' && order) {
        await clearCheckoutIntentForOrder(AsyncStorage, order.buyerId, order.id);
        setPaymentSession(null);
        setIsPaymentConfirmed(paymentStatus === 'paid');
        setNotice(
          paymentStatus === 'paid'
            ? `Payment for order ${order.orderNumber} is verified by the payment webhook.`
            : `The payment link for order ${order.orderNumber} expired or was cancelled. Reserved stock was restored.`
        );
      } else {
        setIsPaymentConfirmed(false);
        setNotice(
          `Payment for order ${activePaymentSession.orderId} is pending server verification. Closing the payment page does not cancel the order.`
        );
      }
    } catch (openError) {
      setError(
        `Unable to refresh or open payment status. The order remains saved; check it again before retrying. ${errorMessage(openError)}`
      );
    } finally {
      setIsOpeningPayment(false);
      if (paymentPageWasOpened) {
        router.push({
          pathname: '/orders/[id]',
          params: { id: activePaymentSession.orderId },
        });
      }
    }
  }

  const checkoutBlocked =
    isLoading ||
    isCartLoading ||
    isStartingPayment ||
    !selectedAddress ||
    !summary ||
    Boolean(pricingError) ||
    minimumOrderMessages.length > 0;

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
            <Text style={styles.eyebrow}>SECURE CHECKOUT</Text>
            <Text style={[styles.title, { color: theme.text }]}>Delivery details</Text>
          </View>
        </View>

        <View style={styles.testModeBanner}>
          <Text style={styles.testModeTitle}>Razorpay Test Mode</Text>
          <Text style={styles.testModeText}>
            No live payment is accepted. Payment is confirmed only after the signed server webhook.
          </Text>
        </View>
        {error ? (
          <View style={styles.errorBanner}>
            <Text accessibilityRole="alert" style={styles.errorText}>{error}</Text>
          </View>
        ) : null}
        {pricingError ? (
          <View style={styles.warningBanner}>
            <Text style={styles.warningText}>{pricingError}</Text>
          </View>
        ) : null}
        {notice ? (
          <View style={isPaymentConfirmed ? styles.successBanner : styles.infoBanner}>
            <Text style={isPaymentConfirmed ? styles.successText : styles.infoText}>{notice}</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                paymentSession
                  ? router.push({
                      pathname: '/orders/[id]',
                      params: { id: paymentSession.orderId },
                    })
                  : router.replace('/orders')
              }>
              <Text style={styles.orderHistoryLink}>View order history</Text>
            </Pressable>
          </View>
        ) : null}

        {isLoading ? (
          <View style={styles.loading}>
            <ActivityIndicator color="#127C8A" />
            <Text style={[styles.loadingText, { color: theme.textSecondary }]}>
              Loading delivery details…
            </Text>
          </View>
        ) : (
          <>
            <View style={styles.sectionHeading}>
              <Text style={[styles.sectionTitle, { color: theme.text }]}>Delivery address</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => setShowAddressForm((visible) => !visible)}>
                <Text style={styles.addAddressText}>
                  {showAddressForm ? 'Cancel' : '+ Add address'}
                </Text>
              </Pressable>
            </View>

            {addresses.map((address) => (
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
                <View style={styles.radioOuter}>
                  {selectedAddressId === address.id ? <View style={styles.radioInner} /> : null}
                </View>
                <View style={styles.addressDetails}>
                  <Text style={[styles.addressName, { color: theme.text }]}>
                    {address.recipientName}
                    {address.isDefault ? ' · Default' : ''}
                  </Text>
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
                </View>
              </Pressable>
            ))}

            {addresses.length === 0 && !showAddressForm ? (
              <Text style={[styles.emptyAddresses, { color: theme.textSecondary }]}>
                Add a saved address to continue.
              </Text>
            ) : null}

            {showAddressForm ? (
              <View style={[styles.formCard, { backgroundColor: theme.backgroundElement }]}>
                <AddressField
                  label="Full name"
                  onChangeText={(value) => updateDraft('recipientName', value)}
                  value={draft.recipientName}
                />
                <AddressField
                  keyboardType="phone-pad"
                  label="Phone number"
                  onChangeText={(value) => updateDraft('phoneNumber', value)}
                  value={draft.phoneNumber}
                />
                <AddressField
                  label="Address line 1"
                  onChangeText={(value) => updateDraft('addressLine1', value)}
                  value={draft.addressLine1}
                />
                <AddressField
                  label="Address line 2 (optional)"
                  onChangeText={(value) => updateDraft('addressLine2', value)}
                  value={draft.addressLine2}
                />
                <AddressField
                  label="Locality"
                  onChangeText={(value) => updateDraft('locality', value)}
                  value={draft.locality}
                />
                <View style={styles.formRow}>
                  <AddressField
                    label="City"
                    onChangeText={(value) => updateDraft('city', value)}
                    value={draft.city}
                  />
                  <AddressField
                    label="State"
                    onChangeText={(value) => updateDraft('state', value)}
                    value={draft.state}
                  />
                </View>
                <AddressField
                  keyboardType="number-pad"
                  label="Postal code"
                  onChangeText={(value) => updateDraft('postalCode', value)}
                  value={draft.postalCode}
                />
                <Pressable
                  accessibilityRole="button"
                  disabled={isSavingAddress}
                  onPress={() => void handleSaveAddress()}
                  style={[styles.secondaryButton, isSavingAddress && styles.disabledButton]}>
                  <Text style={styles.secondaryButtonText}>
                    {isSavingAddress ? 'Saving address…' : 'Save address'}
                  </Text>
                </Pressable>
              </View>
            ) : null}

            <View style={styles.sectionHeading}>
              <Text style={[styles.sectionTitle, { color: theme.text }]}>Order summary</Text>
              <Text style={[styles.itemCount, { color: theme.textSecondary }]}>
                {lines.reduce((count, line) => count + line.quantity, 0)} units
              </Text>
            </View>
            <View style={[styles.summaryCard, { backgroundColor: theme.backgroundElement }]}>
              {lines.map((line) => {
                const product = products.find((item) => item.id === line.productId);
                const price = approvedDealer
                  ? wholesalePrices[line.productId]?.unitPrice
                  : product?.retailPrice;
                return (
                  <View key={line.productId} style={styles.summaryRow}>
                    <Text numberOfLines={2} style={[styles.summaryName, { color: theme.text }]}>
                      {product?.name ?? 'Unavailable product'} × {line.quantity}
                    </Text>
                    <Text style={[styles.summaryPrice, { color: theme.text }]}>
                      {product && price
                        ? formatMoney({
                            amountInPaise: price.amountInPaise * line.quantity,
                            currency: price.currency,
                          })
                        : 'Unavailable'}
                    </Text>
                  </View>
                );
              })}
              {minimumOrderMessages.map((message) => (
                <Text key={message} style={styles.warningText}>{message}</Text>
              ))}
              <View style={styles.totalRow}>
                <Text style={[styles.totalLabel, { color: theme.text }]}>Total</Text>
                <Text style={[styles.totalValue, { color: theme.text }]}>
                  {summary ? formatMoney(summary.subtotal) : 'Review cart items'}
                </Text>
              </View>
              <Text style={[styles.summaryNote, { color: theme.textSecondary }]}>
                This total is revalidated against live stock and approved dealer pricing on the
                server. Additional delivery fees are not added here.
              </Text>
            </View>

            {activePaymentSession ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ disabled: isOpeningPayment, busy: isOpeningPayment }}
                  disabled={isOpeningPayment}
                  onPress={() => void handleContinuePayment()}
                  style={[styles.primaryButton, isOpeningPayment && styles.disabledButton]}>
                  {isOpeningPayment ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={styles.primaryButtonText}>Continue to Payment</Text>
                  )}
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() =>
                    router.push({
                      pathname: '/orders/[id]',
                      params: { id: activePaymentSession.orderId },
                    })
                  }
                  style={styles.statusButton}>
                  <Text style={styles.secondaryButtonText}>Check payment status</Text>
                </Pressable>
              </>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: checkoutBlocked, busy: isStartingPayment }}
                disabled={checkoutBlocked}
                onPress={() => void handleStartPayment()}
                style={[styles.primaryButton, checkoutBlocked && styles.disabledButton]}>
                {isStartingPayment ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.primaryButtonText}>Create Test Mode payment link</Text>
                )}
              </Pressable>
            )}
            <Text style={[styles.footerNote, { color: theme.textSecondary }]}>
              Orders remain pending until the server verifies payment. Failed attempts can be
              retried while the link is active; closing the browser does not cancel the order.
            </Text>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

interface AddressFieldProps {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  keyboardType?: 'default' | 'phone-pad' | 'number-pad';
}

function AddressField({ label, value, onChangeText, keyboardType = 'default' }: AddressFieldProps) {
  const theme = useTheme();
  return (
    <View style={styles.field}>
      <Text style={[styles.fieldLabel, { color: theme.textSecondary }]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        autoCapitalize="words"
        keyboardType={keyboardType}
        onChangeText={onChangeText}
        placeholder={label}
        placeholderTextColor={theme.textSecondary}
        style={[styles.input, { backgroundColor: theme.background, color: theme.text }]}
        value={value}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  content: { paddingHorizontal: 18, paddingBottom: 40 },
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
  title: { fontSize: 24, fontWeight: '800', marginTop: 3 },
  testModeBanner: { backgroundColor: '#EAF4FF', borderRadius: 14, padding: 14, marginBottom: 14 },
  testModeTitle: { color: '#285B88', fontSize: 13, fontWeight: '800' },
  testModeText: { color: '#285B88', fontSize: 12, lineHeight: 18, marginTop: 4 },
  errorBanner: { backgroundColor: '#FEECEB', padding: 12, borderRadius: 12, marginBottom: 12 },
  errorText: { color: '#B42318', fontSize: 13, lineHeight: 19 },
  warningBanner: { backgroundColor: '#FFF5D6', padding: 12, borderRadius: 12, marginBottom: 12 },
  warningText: { color: '#805B00', fontSize: 12, lineHeight: 18, marginTop: 5 },
  successBanner: { backgroundColor: '#E4F6EE', padding: 13, borderRadius: 12, marginBottom: 12 },
  successText: { color: '#147A4A', fontSize: 12, lineHeight: 18 },
  infoBanner: { backgroundColor: '#EAF4FF', padding: 13, borderRadius: 12, marginBottom: 12 },
  infoText: { color: '#285B88', fontSize: 12, lineHeight: 18 },
  orderHistoryLink: { color: '#127C8A', fontWeight: '800', fontSize: 12, marginTop: 8 },
  loading: { alignItems: 'center', paddingVertical: 40 },
  loadingText: { fontSize: 13, marginTop: 10 },
  sectionHeading: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 20,
    marginBottom: 10,
  },
  sectionTitle: { fontSize: 16, fontWeight: '800' },
  itemCount: { fontSize: 11 },
  addAddressText: { color: '#127C8A', fontSize: 12, fontWeight: '800' },
  addressCard: { flexDirection: 'row', gap: 11, borderWidth: 1, borderRadius: 15, padding: 13, marginBottom: 9 },
  radioOuter: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderColor: '#127C8A',
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  radioInner: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#127C8A' },
  addressDetails: { flex: 1 },
  addressName: { fontSize: 13, fontWeight: '800' },
  addressText: { fontSize: 11, lineHeight: 17, marginTop: 4 },
  emptyAddresses: { fontSize: 13, marginBottom: 8 },
  formCard: { padding: 14, borderRadius: 16 },
  formRow: { flexDirection: 'row', gap: 10 },
  field: { flex: 1, marginBottom: 10 },
  fieldLabel: { fontSize: 10, fontWeight: '700', marginBottom: 5 },
  input: { minHeight: 44, borderRadius: 10, paddingHorizontal: 11, fontSize: 13 },
  secondaryButton: {
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    borderColor: '#127C8A',
    borderWidth: 1,
    marginTop: 4,
  },
  secondaryButtonText: { color: '#127C8A', fontSize: 13, fontWeight: '800' },
  summaryCard: { padding: 15, borderRadius: 16 },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 8 },
  summaryName: { flex: 1, fontSize: 12, lineHeight: 17 },
  summaryPrice: { fontSize: 12, fontWeight: '700' },
  totalRow: {
    borderTopColor: '#D9E3E7',
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 13,
    marginTop: 4,
  },
  totalLabel: { fontSize: 14, fontWeight: '800' },
  totalValue: { fontSize: 17, fontWeight: '800' },
  summaryNote: { fontSize: 10, lineHeight: 16, marginTop: 10 },
  primaryButton: {
    minHeight: 52,
    borderRadius: 14,
    backgroundColor: '#127C8A',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
    marginTop: 17,
  },
  primaryButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700', textAlign: 'center' },
  statusButton: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  disabledButton: { backgroundColor: '#98A2B3' },
  footerNote: { textAlign: 'center', fontSize: 10, lineHeight: 16, marginTop: 12 },
});
