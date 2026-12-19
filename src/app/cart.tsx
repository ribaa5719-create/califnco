import type { DealerWholesalePrice, Product } from '@califnco/shared';
import { Image } from 'expo-image';
import { Redirect, router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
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
import { useCart } from '@/contexts/cart-context';
import { useTheme } from '@/hooks/use-theme';
import { getActiveProducts, getDealerWholesalePrices } from '@/services/firebase/products';
import {
  calculateCartSummary,
  validateMinimumOrderQuantities,
} from '@/utils/cart-calculations';
import { formatMoney } from '@/utils/format-money';

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unable to load your cart.';
}

export default function CartScreen() {
  const { isLoading: isAuthLoading, user } = useAuth();
  const { error: cartError, isLoading: isCartLoading, lines, removeItem, setItemQuantity } =
    useCart();
  const theme = useTheme();
  const [products, setProducts] = useState<Product[]>([]);
  const [wholesalePrices, setWholesalePrices] = useState<
    Record<string, DealerWholesalePrice>
  >({});
  const [isLoadingProducts, setIsLoadingProducts] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pricingError, setPricingError] = useState<string | null>(null);
  const [imageErrors, setImageErrors] = useState<Record<string, boolean>>({});

  const approvedDealer = user?.role === 'dealer' && user.dealerApproved;

  useEffect(() => {
    let active = true;
    async function load() {
      setIsLoadingProducts(true);
      setLoadError(null);
      setPricingError(null);
      try {
        const loadedProducts = await getActiveProducts();
        let prices: Record<string, DealerWholesalePrice> = {};
        if (approvedDealer && user) {
          try {
            prices = await getDealerWholesalePrices(user.uid);
          } catch {
            if (active) {
              setPricingError('Dealer prices could not be loaded. Checkout is unavailable.');
            }
          }
        }
        if (active) {
          setProducts(loadedProducts);
          setWholesalePrices(prices);
        }
      } catch (error) {
        if (active) {
          setLoadError(getErrorMessage(error));
        }
      } finally {
        if (active) {
          setIsLoadingProducts(false);
        }
      }
    }

    if (user) {
      void load();
    }
    return () => {
      active = false;
    };
  }, [approvedDealer, user]);

  const productsById = useMemo(
    () => new Map(products.map((product) => [product.id, product])),
    [products]
  );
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
  const invalidLineCount = lines.filter((line) => !productsById.has(line.productId)).length;
  const canCheckout =
    lines.length > 0 &&
    !isCartLoading &&
    !isLoadingProducts &&
    !loadError &&
    !pricingError &&
    Boolean(summary) &&
    minimumOrderMessages.length === 0;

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
            <Text style={styles.eyebrow}>CALIFNCO</Text>
            <Text style={[styles.title, { color: theme.text }]}>Your cart</Text>
          </View>
          <Pressable accessibilityRole="button" onPress={() => router.push('/catalog')}>
            <Text style={styles.continueText}>Shop</Text>
          </Pressable>
        </View>

        {cartError || loadError ? (
          <View style={styles.errorBanner}>
            <Text accessibilityRole="alert" style={styles.errorText}>
              {cartError ?? loadError}
            </Text>
          </View>
        ) : null}
        {pricingError ? (
          <View style={styles.warningBanner}>
            <Text style={styles.warningText}>{pricingError}</Text>
          </View>
        ) : null}

        {isCartLoading || isLoadingProducts ? (
          <View style={styles.loading}>
            <ActivityIndicator color="#127C8A" />
            <Text style={[styles.loadingText, { color: theme.textSecondary }]}>
              Loading your cart…
            </Text>
          </View>
        ) : lines.length === 0 ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyIcon}>□</Text>
            <Text style={[styles.emptyTitle, { color: theme.text }]}>Your cart is empty</Text>
            <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
              Browse the catalogue and add a water-care product to get started.
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/catalog')}
              style={styles.primaryButton}>
              <Text style={styles.primaryButtonText}>Explore products</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <View style={styles.itemsHeader}>
              <Text style={[styles.itemsTitle, { color: theme.text }]}>Items</Text>
              <Text style={[styles.itemCount, { color: theme.textSecondary }]}>
                {lines.reduce((count, line) => count + line.quantity, 0)} units
              </Text>
            </View>
            {lines.map((line) => {
              const product = productsById.get(line.productId);
              const price = approvedDealer
                ? wholesalePrices[line.productId]?.unitPrice
                : product?.retailPrice;
              return (
                <View
                  key={line.productId}
                  style={[styles.itemCard, { backgroundColor: theme.backgroundElement }]}>
                  <View style={styles.itemImage}>
                    {product?.images[0] && !imageErrors[line.productId] ? (
                      <Image
                        accessibilityLabel={product.images[0].altText}
                        contentFit="cover"
                        onError={() =>
                          setImageErrors((current) => ({ ...current, [line.productId]: true }))
                        }
                        source={{ uri: product.images[0].secureUrl }}
                        style={styles.image}
                      />
                    ) : (
                      <Text style={styles.imageFallback}>C</Text>
                    )}
                  </View>
                  <View style={styles.itemDetails}>
                    <Text style={styles.itemBrand}>{product?.brand ?? 'CALIFNCO'}</Text>
                    <Text numberOfLines={2} style={[styles.itemName, { color: theme.text }]}>
                      {product?.name ?? 'Product unavailable'}
                    </Text>
                    <Text style={[styles.unitPrice, { color: theme.textSecondary }]}>
                      {price ? `${formatMoney(price)} each` : 'Price unavailable'}
                    </Text>
                    {approvedDealer && wholesalePrices[line.productId] ? (
                      <Text style={styles.moqText}>
                        Dealer minimum: {wholesalePrices[line.productId].minimumOrderQuantity}
                      </Text>
                    ) : null}
                    <View style={styles.itemFooter}>
                      <View style={styles.quantityControl}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Decrease ${product?.name ?? 'item'} quantity`}
                          onPress={() =>
                            void setItemQuantity(line.productId, line.quantity - 1).catch(() => {})
                          }
                          style={styles.quantityButton}>
                          <Text style={styles.quantityButtonText}>−</Text>
                        </Pressable>
                        <Text style={[styles.quantity, { color: theme.text }]}>{line.quantity}</Text>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Increase ${product?.name ?? 'item'} quantity`}
                          disabled={!product || line.quantity >= product.stockQuantity}
                          onPress={() =>
                            void setItemQuantity(line.productId, line.quantity + 1).catch(() => {})
                          }
                          style={[
                            styles.quantityButton,
                            (!product || line.quantity >= product.stockQuantity) &&
                              styles.disabledButton,
                          ]}>
                          <Text style={styles.quantityButtonText}>+</Text>
                        </Pressable>
                      </View>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => void removeItem(line.productId).catch(() => {})}>
                        <Text style={styles.removeText}>Remove</Text>
                      </Pressable>
                    </View>
                  </View>
                </View>
              );
            })}

            {invalidLineCount > 0 ? (
              <View style={styles.warningBanner}>
                <Text style={styles.warningText}>
                  {invalidLineCount} unavailable item(s) must be removed before checkout.
                </Text>
              </View>
            ) : null}
            {minimumOrderMessages.map((message) => (
              <View key={message} style={styles.warningBanner}>
                <Text style={styles.warningText}>{message}</Text>
              </View>
            ))}

            <View style={[styles.summaryCard, { backgroundColor: theme.backgroundElement }]}>
              <Text style={[styles.summaryTitle, { color: theme.text }]}>Order summary</Text>
              <View style={styles.summaryRow}>
                <Text style={[styles.summaryLabel, { color: theme.textSecondary }]}>Subtotal</Text>
                <Text style={[styles.summaryValue, { color: theme.text }]}>
                  {summary ? formatMoney(summary.subtotal) : 'Review cart items'}
                </Text>
              </View>
              <Text style={[styles.summaryNote, { color: theme.textSecondary }]}>
                Delivery charges, if any, are confirmed by the service team. Prices are validated
                again securely before payment.
              </Text>
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: !canCheckout }}
              disabled={!canCheckout}
              onPress={() => router.push('/checkout')}
              style={[styles.primaryButton, !canCheckout && styles.disabledCheckout]}>
              <Text style={styles.primaryButtonText}>Continue to checkout</Text>
            </Pressable>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  content: { paddingHorizontal: 18, paddingBottom: 36 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 18,
  },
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
  title: { fontSize: 25, fontWeight: '800', marginTop: 3 },
  continueText: { color: '#127C8A', fontSize: 13, fontWeight: '700' },
  loading: { alignItems: 'center', paddingVertical: 60 },
  loadingText: { marginTop: 10, fontSize: 13 },
  errorBanner: { backgroundColor: '#FEECEB', padding: 12, borderRadius: 12, marginBottom: 10 },
  errorText: { color: '#B42318', fontSize: 13, lineHeight: 19 },
  warningBanner: { backgroundColor: '#FFF5D6', padding: 12, borderRadius: 12, marginBottom: 10 },
  warningText: { color: '#805B00', fontSize: 12, lineHeight: 18 },
  emptyState: { alignItems: 'center', paddingVertical: 65, paddingHorizontal: 18 },
  emptyIcon: { color: '#127C8A', fontSize: 46, fontWeight: '300' },
  emptyTitle: { fontSize: 20, fontWeight: '800', marginTop: 10 },
  emptyText: { fontSize: 13, lineHeight: 20, textAlign: 'center', marginTop: 7 },
  itemsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
    marginBottom: 12,
  },
  itemsTitle: { fontSize: 17, fontWeight: '800' },
  itemCount: { fontSize: 12 },
  itemCard: { flexDirection: 'row', borderRadius: 18, padding: 11, marginBottom: 11, gap: 12 },
  itemImage: {
    width: 92,
    height: 100,
    borderRadius: 13,
    overflow: 'hidden',
    backgroundColor: '#E8F1F4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  image: { width: '100%', height: '100%' },
  imageFallback: { color: '#127C8A', fontSize: 32, fontWeight: '800' },
  itemDetails: { flex: 1, minWidth: 0 },
  itemBrand: { color: '#127C8A', fontSize: 9, fontWeight: '800', letterSpacing: 0.8 },
  itemName: { fontSize: 14, fontWeight: '700', lineHeight: 19, marginTop: 3 },
  unitPrice: { fontSize: 11, marginTop: 5 },
  moqText: { color: '#805B00', fontSize: 10, marginTop: 2 },
  itemFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 9 },
  quantityControl: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#D9E3E7',
    overflow: 'hidden',
  },
  quantityButton: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center' },
  quantityButtonText: { color: '#127C8A', fontSize: 18, fontWeight: '700' },
  quantity: { minWidth: 25, textAlign: 'center', fontSize: 12, fontWeight: '700' },
  disabledButton: { opacity: 0.35 },
  removeText: { color: '#B42318', fontSize: 11, fontWeight: '700' },
  summaryCard: { borderRadius: 18, padding: 16, marginTop: 10 },
  summaryTitle: { fontSize: 16, fontWeight: '800', marginBottom: 13 },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between' },
  summaryLabel: { fontSize: 13 },
  summaryValue: { fontSize: 14, fontWeight: '800' },
  summaryNote: { fontSize: 11, lineHeight: 17, marginTop: 12 },
  primaryButton: {
    minHeight: 52,
    borderRadius: 14,
    backgroundColor: '#127C8A',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
    marginTop: 16,
  },
  primaryButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  disabledCheckout: { backgroundColor: '#98A2B3' },
});
