import type { Order } from '@califnco/shared';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { AuthLoadingScreen } from '@/components/auth/loading-screen';
import { useAuth } from '@/contexts/auth-context';
import { useTheme } from '@/hooks/use-theme';
import { getMyOrder, subscribeToMyOrder } from '@/services/firebase/orders';
import { getPaymentFlowStatus } from '@/services/payments/browser-flow';
import { clearCheckoutIntentForOrder } from '@/services/payments/api';
import { formatMoney } from '@/utils/format-money';

const statusSteps: Order['status'][] = [
  'pending',
  'confirmed',
  'processing',
  'shipped',
  'delivered',
];

const statusLabels: Record<Order['status'], string> = {
  pending: 'Pending',
  confirmed: 'Confirmed',
  processing: 'Processing',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

export default function OrderDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { isLoading: isAuthLoading, user } = useAuth();
  const theme = useTheme();
  const [order, setOrder] = useState<Order | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const userId = user?.uid;
  const orderId = order?.id;
  const orderStatus = order?.status;
  const paymentStatus = order?.payment.status;

  useEffect(() => {
    if (!userId) {
      return;
    }
    let active = true;
    const unsubscribe = subscribeToMyOrder(
      userId,
      id,
      (loadedOrder) => {
        if (!active) {
          return;
        }
        setOrder(loadedOrder);
        setError(null);
        setIsLoading(false);
      },
      (loadError) => {
        if (active) {
          setError(loadError.message);
          setIsLoading(false);
        }
      }
    );
    return () => {
      active = false;
      unsubscribe();
    };
  }, [id, userId]);

  useEffect(() => {
    if (
      !userId ||
      !orderId ||
      getPaymentFlowStatus({
        status: orderStatus ?? 'pending',
        payment: { status: paymentStatus ?? 'pending' },
      }) === 'pending'
    ) {
      return;
    }
    void clearCheckoutIntentForOrder(AsyncStorage, userId, orderId).catch((storageError) => {
      setError(
        storageError instanceof Error
          ? storageError.message
          : 'Unable to clear the completed checkout retry information.'
      );
    });
  }, [orderId, orderStatus, paymentStatus, userId]);

  async function refreshOrder() {
    if (!user) {
      return;
    }
    setError(null);
    try {
      const loadedOrder = await getMyOrder(user.uid, id);
      setOrder(loadedOrder);
    } catch (loadError) {
      setError(
        loadError instanceof Error ? loadError.message : 'Unable to refresh this order.'
      );
    }
  }

  if (isAuthLoading) {
    return <AuthLoadingScreen />;
  }
  if (!user) {
    return <Redirect href="/login" />;
  }

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: theme.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go back"
            onPress={() => router.back()}
            style={styles.backButton}>
            <Text style={styles.backButtonText}>‹</Text>
          </Pressable>
          <View style={styles.heading}>
            <Text style={styles.eyebrow}>ORDER TRACKING</Text>
            <Text style={[styles.title, { color: theme.text }]}>
              {order?.orderNumber ?? 'Order details'}
            </Text>
          </View>
        </View>

        {isLoading ? (
          <View style={styles.loading}>
            <ActivityIndicator color="#127C8A" />
          </View>
        ) : error || !order ? (
          <View style={styles.errorCard}>
            <Text style={styles.errorTitle}>{error ?? 'Order not found'}</Text>
            <Text style={styles.errorDescription}>
              This order may not exist or may belong to another account.
            </Text>
            <Pressable accessibilityRole="button" onPress={() => router.replace('/orders')}>
              <Text style={styles.link}>Back to orders</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <View style={[styles.statusCard, { backgroundColor: theme.backgroundElement }]}>
              <View style={styles.statusHeading}>
                <View>
                  <Text style={[styles.statusLabel, { color: theme.textSecondary }]}>
                    ORDER STATUS
                  </Text>
                  <Text style={[styles.statusValue, { color: theme.text }]}>
                    {statusLabels[order.status]}
                  </Text>
                </View>
                <Pressable accessibilityRole="button" onPress={() => void refreshOrder()}>
                  <Text style={styles.refreshLink}>Refresh</Text>
                </Pressable>
                <View
                  style={[
                    styles.paymentBadge,
                    order.payment.status === 'paid' ? styles.paidBadge : styles.unpaidBadge,
                  ]}>
                  <Text
                    style={[
                      styles.paymentBadgeText,
                      order.payment.status === 'paid' ? styles.paidText : styles.unpaidText,
                    ]}>
                    Payment {order.payment.status}
                  </Text>
                </View>
              </View>
              {order.status === 'cancelled' ? (
                <Text style={styles.cancelledNote}>
                  {getPaymentFlowStatus(order) === 'terminal-failure'
                    ? 'This payment link expired or was cancelled. Reserved stock has been restored.'
                    : 'This order was cancelled. Contact support if you need help with payment status.'}
                </Text>
              ) : order.payment.status === 'pending' ? (
                <Text style={styles.pendingNote}>
                  Payment is not yet verified. A failed payment attempt may be retried while the
                  link is active; closing the payment page does not cancel the order.
                </Text>
              ) : order.payment.status === 'paid' ? (
                <Text style={styles.paidNote}>
                  Payment was verified by the server. Order fulfillment status updates separately.
                </Text>
              ) : (
                <View style={styles.timeline}>
                  {statusSteps.map((status, index) => {
                    const currentIndex = statusSteps.indexOf(order.status);
                    const complete = order.status !== 'pending' && index <= currentIndex;
                    return (
                      <View key={status} style={styles.timelineStep}>
                        <View
                          style={[
                            styles.timelineDot,
                            complete && styles.timelineDotComplete,
                            order.status === status && styles.timelineDotCurrent,
                          ]}
                        />
                        <Text
                          style={[
                            styles.timelineText,
                            { color: complete || order.status === status ? '#127C8A' : '#98A2B3' },
                          ]}>
                          {statusLabels[status]}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              )}
            </View>
            {order.payment.status === 'pending' ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => router.replace('/checkout')}
                style={styles.retryButton}>
                <Text style={styles.retryButtonText}>Return to checkout</Text>
              </Pressable>
            ) : null}

            <Text style={[styles.sectionTitle, { color: theme.text }]}>Items</Text>
            <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
              {order.lines.map((line) => (
                <View key={line.productId} style={styles.lineRow}>
                  <View style={styles.lineCopy}>
                    <Text style={[styles.productName, { color: theme.text }]}>
                      {line.productName}
                    </Text>
                    <Text style={[styles.productMeta, { color: theme.textSecondary }]}>
                      SKU {line.sku} · Qty {line.quantity}
                    </Text>
                  </View>
                  <Text style={[styles.lineTotal, { color: theme.text }]}>
                    {formatMoney(line.lineTotal)}
                  </Text>
                </View>
              ))}
              <View style={styles.totalRow}>
                <Text style={[styles.totalLabel, { color: theme.textSecondary }]}>Total</Text>
                <Text style={[styles.totalValue, { color: theme.text }]}>
                  {formatMoney(order.total)}
                </Text>
              </View>
            </View>

            <Text style={[styles.sectionTitle, { color: theme.text }]}>Delivery address</Text>
            <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
              <Text style={[styles.productName, { color: theme.text }]}>
                {order.shippingAddress.recipientName}
              </Text>
              <Text style={[styles.addressText, { color: theme.textSecondary }]}>
                {[
                  order.shippingAddress.addressLine1,
                  order.shippingAddress.addressLine2,
                  order.shippingAddress.locality,
                  order.shippingAddress.city,
                  order.shippingAddress.state,
                  order.shippingAddress.postalCode,
                ]
                  .filter(Boolean)
                  .join(', ')}
              </Text>
              <Text style={[styles.addressText, { color: theme.textSecondary }]}>
                {order.shippingAddress.phoneNumber}
              </Text>
            </View>
          </>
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
  refreshLink: { color: '#127C8A', fontSize: 12, fontWeight: '800' },
  eyebrow: { color: '#127C8A', fontSize: 10, fontWeight: '800', letterSpacing: 1.4 },
  title: { fontSize: 22, fontWeight: '800', marginTop: 3 },
  loading: { paddingVertical: 60, alignItems: 'center' },
  errorCard: { backgroundColor: '#FEECEB', padding: 16, borderRadius: 15, marginTop: 18 },
  errorTitle: { color: '#B42318', fontSize: 16, fontWeight: '800' },
  errorDescription: { color: '#7A271A', fontSize: 12, lineHeight: 18, marginTop: 6 },
  link: { color: '#127C8A', fontSize: 12, fontWeight: '800', marginTop: 14 },
  statusCard: { borderRadius: 17, padding: 16, marginTop: 4, marginBottom: 22 },
  statusHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  statusLabel: { fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  statusValue: { fontSize: 21, fontWeight: '800', marginTop: 4 },
  paymentBadge: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 20 },
  paidBadge: { backgroundColor: '#E4F6EE' },
  unpaidBadge: { backgroundColor: '#FFF5D6' },
  paymentBadgeText: { fontSize: 10, fontWeight: '800', textTransform: 'capitalize' },
  paidText: { color: '#147A4A' },
  unpaidText: { color: '#805B00' },
  timeline: { marginTop: 20 },
  timelineStep: { flexDirection: 'row', alignItems: 'center', gap: 9, minHeight: 26 },
  timelineDot: { width: 10, height: 10, borderRadius: 5, borderColor: '#98A2B3', borderWidth: 1.5 },
  timelineDotComplete: { backgroundColor: '#127C8A', borderColor: '#127C8A' },
  timelineDotCurrent: { width: 13, height: 13, borderRadius: 7, borderWidth: 2 },
  timelineText: { fontSize: 11, fontWeight: '700' },
  cancelledNote: { color: '#B42318', fontSize: 12, lineHeight: 18, marginTop: 12 },
  pendingNote: { color: '#805B00', fontSize: 12, lineHeight: 18, marginTop: 12 },
  paidNote: { color: '#147A4A', fontSize: 12, lineHeight: 18, marginTop: 12 },
  retryButton: {
    minHeight: 46,
    borderRadius: 12,
    borderColor: '#127C8A',
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  retryButtonText: { color: '#127C8A', fontSize: 13, fontWeight: '800' },
  sectionTitle: { fontSize: 15, fontWeight: '800', marginBottom: 9 },
  card: { borderRadius: 16, padding: 15, marginBottom: 20 },
  lineRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 9 },
  lineCopy: { flex: 1 },
  productName: { fontSize: 13, fontWeight: '700' },
  productMeta: { fontSize: 10, marginTop: 4 },
  lineTotal: { fontSize: 12, fontWeight: '700' },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopColor: '#E6EAED',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 13,
    marginTop: 6,
  },
  totalLabel: { fontSize: 12 },
  totalValue: { fontSize: 15, fontWeight: '800' },
  addressText: { fontSize: 12, lineHeight: 18, marginTop: 6 },
});