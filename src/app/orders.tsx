import type { Order } from '@califnco/shared';
import { Redirect, router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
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
import { getMyOrders } from '@/services/firebase/orders';
import { formatMoney } from '@/utils/format-money';

const orderStatusLabels: Record<Order['status'], string> = {
  pending: 'Pending',
  confirmed: 'Confirmed',
  processing: 'Processing',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

function formattedDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Date unavailable'
    : date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function OrdersScreen() {
  const { isLoading: isAuthLoading, user } = useAuth();
  const theme = useTheme();
  const [orders, setOrders] = useState<Order[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    if (!user) {
      return;
    }
    try {
      const loadedOrders = await getMyOrders(user.uid);
      setOrders(loadedOrders);
      setError(null);
    } catch (loadError) {
      setError(
        loadError instanceof Error ? loadError.message : 'Unable to load your order history.'
      );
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
    void getMyOrders(userId)
      .then((loadedOrders) => {
        if (active) {
          setOrders(loadedOrders);
          setError(null);
        }
      })
      .catch((loadError: unknown) => {
        if (active) {
          setError(
            loadError instanceof Error ? loadError.message : 'Unable to load your order history.'
          );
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
            <Text style={styles.eyebrow}>YOUR ACCOUNT</Text>
            <Text style={[styles.title, { color: theme.text }]}>Order history</Text>
          </View>
          <Pressable accessibilityRole="button" onPress={() => void loadOrders()}>
            <Text style={styles.refreshText}>Refresh</Text>
          </Pressable>
        </View>

        {error ? (
          <View style={styles.errorBanner}>
            <Text accessibilityRole="alert" style={styles.errorText}>{error}</Text>
            <Pressable accessibilityRole="button" onPress={() => void loadOrders()}>
              <Text style={styles.refreshText}>Try again</Text>
            </Pressable>
          </View>
        ) : null}
        {isLoading ? (
          <View style={styles.loading}>
            <ActivityIndicator color="#127C8A" />
            <Text style={[styles.loadingText, { color: theme.textSecondary }]}>
              Loading orders…
            </Text>
          </View>
        ) : orders.length === 0 && !error ? (
          <View style={styles.emptyState}>
            <Text style={[styles.emptyTitle, { color: theme.text }]}>No orders yet</Text>
            <Text style={[styles.emptyDescription, { color: theme.textSecondary }]}>
              Your confirmed orders will appear here after you checkout.
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/catalog')}
              style={styles.primaryButton}>
              <Text style={styles.primaryButtonText}>Browse products</Text>
            </Pressable>
          </View>
        ) : (
          orders.map((order) => (
            <Pressable
              accessibilityRole="button"
              key={order.id}
              onPress={() => router.push({ pathname: '/orders/[id]', params: { id: order.id } })}
              style={({ pressed }) => [
                styles.orderCard,
                { backgroundColor: theme.backgroundElement },
                pressed && styles.pressed,
              ]}>
              <View style={styles.orderTopRow}>
                <View>
                  <Text style={styles.orderNumber}>{order.orderNumber}</Text>
                  <Text style={[styles.orderDate, { color: theme.textSecondary }]}>
                    {formattedDate(order.createdAt)}
                  </Text>
                </View>
                <View
                  style={[
                    styles.statusBadge,
                    order.status === 'cancelled'
                      ? styles.cancelledBadge
                      : order.status === 'delivered'
                        ? styles.deliveredBadge
                        : styles.pendingBadge,
                  ]}>
                  <Text
                    style={[
                      styles.statusText,
                      order.status === 'cancelled'
                        ? styles.cancelledText
                        : order.status === 'delivered'
                          ? styles.deliveredText
                          : styles.pendingText,
                    ]}>
                    {orderStatusLabels[order.status]}
                  </Text>
                </View>
              </View>
              <Text style={[styles.orderItems, { color: theme.textSecondary }]} numberOfLines={2}>
                {order.lines.map((line) => `${line.productName} × ${line.quantity}`).join(' · ')}
              </Text>
              <View style={styles.orderBottomRow}>
                <Text style={[styles.paymentStatus, { color: theme.textSecondary }]}>
                  Payment: {order.payment.status}
                </Text>
                <Text style={[styles.orderTotal, { color: theme.text }]}>
                  {formatMoney(order.total)}
                </Text>
              </View>
              <Text style={styles.detailsLink}>View order details →</Text>
            </Pressable>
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
  title: { fontSize: 24, fontWeight: '800', marginTop: 3 },
  refreshText: { color: '#127C8A', fontSize: 12, fontWeight: '800' },
  loading: { alignItems: 'center', paddingVertical: 55 },
  loadingText: { fontSize: 13, marginTop: 10 },
  errorBanner: { backgroundColor: '#FEECEB', padding: 13, borderRadius: 13, marginBottom: 13 },
  errorText: { color: '#B42318', fontSize: 13, lineHeight: 19, marginBottom: 8 },
  emptyState: { alignItems: 'center', paddingVertical: 55, paddingHorizontal: 20 },
  emptyTitle: { fontSize: 19, fontWeight: '800' },
  emptyDescription: { fontSize: 13, lineHeight: 20, textAlign: 'center', marginTop: 7 },
  primaryButton: {
    minHeight: 48,
    borderRadius: 13,
    backgroundColor: '#127C8A',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    marginTop: 20,
  },
  primaryButtonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  orderCard: { borderRadius: 17, padding: 15, marginBottom: 12 },
  pressed: { opacity: 0.8 },
  orderTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  orderNumber: { color: '#127C8A', fontSize: 13, fontWeight: '800' },
  orderDate: { fontSize: 11, marginTop: 4 },
  statusBadge: { borderRadius: 30, paddingHorizontal: 10, paddingVertical: 6 },
  pendingBadge: { backgroundColor: '#FFF5D6' },
  deliveredBadge: { backgroundColor: '#E4F6EE' },
  cancelledBadge: { backgroundColor: '#FDE9E7' },
  statusText: { fontSize: 10, fontWeight: '800' },
  pendingText: { color: '#805B00' },
  deliveredText: { color: '#147A4A' },
  cancelledText: { color: '#B42318' },
  orderItems: { fontSize: 12, lineHeight: 18, marginTop: 14 },
  orderBottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 15,
    paddingTop: 12,
    borderTopColor: '#E6EAED',
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  paymentStatus: { fontSize: 11, textTransform: 'capitalize' },
  orderTotal: { fontSize: 15, fontWeight: '800' },
  detailsLink: { color: '#127C8A', fontSize: 11, fontWeight: '700', marginTop: 12 },
});
