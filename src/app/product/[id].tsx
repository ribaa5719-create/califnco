import type { DealerWholesalePrice, Product } from '@califnco/shared';
import { Image } from 'expo-image';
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
import { useCart } from '@/contexts/cart-context';
import { useTheme } from '@/hooks/use-theme';
import {
  getActiveProductById,
  getDealerWholesalePrice,
  getRelatedProducts,
} from '@/services/firebase/products';
import { formatMoney } from '@/utils/format-money';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unable to load this product. Try again.';
}

export default function ProductDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { isLoading: isAuthLoading, user } = useAuth();
  const { addItem, isLoading: isCartLoading } = useCart();
  const theme = useTheme();
  const [product, setProduct] = useState<Product | null>(null);
  const [relatedProducts, setRelatedProducts] = useState<Product[]>([]);
  const [wholesalePrice, setWholesalePrice] = useState<DealerWholesalePrice | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [productError, setProductError] = useState<string | null>(null);
  const [pricingError, setPricingError] = useState<string | null>(null);
  const [relatedError, setRelatedError] = useState<string | null>(null);
  const [imageFailed, setImageFailed] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const [isAddingToCart, setIsAddingToCart] = useState(false);
  const [cartMessage, setCartMessage] = useState<string | null>(null);
  const [cartError, setCartError] = useState<string | null>(null);

  const approvedDealer = user?.role === 'dealer' && user.dealerApproved === true;

  useEffect(() => {
    let active = true;

    async function loadProduct() {
      setIsLoading(true);
      setProductError(null);
      setPricingError(null);
      setRelatedError(null);
      setRelatedProducts([]);
      setWholesalePrice(null);
      setImageFailed(false);
      setCartMessage(null);
      setCartError(null);

      try {
        const loadedProduct = await getActiveProductById(id);
        if (!active) {
          return;
        }
        if (!loadedProduct) {
          setProduct(null);
          setProductError('This product is unavailable or has been removed from the catalogue.');
          return;
        }

        setProduct(loadedProduct);
        setQuantity(1);
        try {
          const related = await getRelatedProducts(loadedProduct.category, loadedProduct.id);
          if (active) {
            setRelatedProducts(related);
          }
        } catch (relatedLoadError) {
          if (active) {
            setRelatedProducts([]);
            setRelatedError(errorMessage(relatedLoadError));
          }
        }
        if (approvedDealer) {
          try {
            const price = await getDealerWholesalePrice(user.uid, loadedProduct.id);
            if (active) {
              setWholesalePrice(price);
            }
          } catch {
            if (active) {
              setWholesalePrice(null);
              setPricingError('Dealer pricing could not be loaded. Wholesale price is unavailable.');
            }
          }
        } else {
          setWholesalePrice(null);
        }
      } catch (error) {
        if (active) {
          setProductError(errorMessage(error));
        }
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    }

    if (user) {
      void loadProduct();
    }

    return () => {
      active = false;
    };
  }, [approvedDealer, id, retryCount, user]);

  if (isAuthLoading) {
    return <AuthLoadingScreen />;
  }

  if (!user) {
    return <Redirect href="/login" />;
  }

  if (isLoading && !productError) {
    return <AuthLoadingScreen />;
  }

  if (!product || productError) {
    return (
      <SafeAreaView style={[styles.safeArea, { backgroundColor: theme.background }]}>
        <View style={styles.errorPage}>
          <Pressable onPress={() => router.back()} style={styles.backButton}>
            <Text style={styles.backButtonText}>‹</Text>
          </Pressable>
          <Text style={[styles.errorTitle, { color: theme.text }]}>Product unavailable</Text>
          <Text style={[styles.errorBody, { color: theme.textSecondary }]}>
            {productError ?? 'This product could not be found.'}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => setRetryCount((count) => count + 1)}
            style={styles.catalogButton}>
            <Text style={styles.catalogButtonText}>Retry</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.replace('/catalog')}
            style={styles.backToCatalogButton}>
            <Text style={styles.backToCatalogText}>Back to catalogue</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const productImage = product.images[0];
  const visiblePrice = approvedDealer ? wholesalePrice?.unitPrice : product.retailPrice;
  const minimumOrderQuantity = approvedDealer
    ? wholesalePrice?.minimumOrderQuantity ?? 1
    : 1;
  const canAddToCart =
    product.stockQuantity > 0 &&
    !isCartLoading &&
    !isAddingToCart &&
    (!approvedDealer || Boolean(wholesalePrice)) &&
    quantity >= minimumOrderQuantity &&
    quantity <= product.stockQuantity;

  async function handleAddToCart(currentProduct: Product) {
    setCartError(null);
    setCartMessage(null);
    if (!canAddToCart) {
      setCartError(
        approvedDealer && !wholesalePrice
          ? 'Wholesale pricing is unavailable. Try again later.'
          : `Choose a quantity between ${minimumOrderQuantity} and ${currentProduct.stockQuantity}.`
      );
      return;
    }
    setIsAddingToCart(true);
    try {
      await addItem(currentProduct.id, quantity);
      setCartMessage(`${quantity} item(s) added to your cart.`);
    } catch (error) {
      setCartError(error instanceof Error ? error.message : 'Unable to add this product.');
    } finally {
      setIsAddingToCart(false);
    }
  }

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: theme.background }]}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.topBar}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go back"
            onPress={() => router.back()}
            style={styles.backButton}>
            <Text style={styles.backButtonText}>‹</Text>
          </Pressable>
          <Text style={styles.topBarLabel}>PRODUCT DETAILS</Text>
          <View style={styles.topBarSpacer} />
        </View>

        <View style={styles.heroImage}>
          {productImage && !imageFailed ? (
            <Image
              accessibilityLabel={productImage.altText}
              contentFit="cover"
              onError={() => setImageFailed(true)}
              source={{ uri: productImage.secureUrl }}
              style={styles.image}
              transition={180}
            />
          ) : (
            <View style={styles.imageFallback}>
              <Text style={styles.fallbackMark}>C</Text>
              <Text style={styles.fallbackText}>CALIFNCO WATER CARE</Text>
            </View>
          )}
          <View
            style={[
              styles.stockBadge,
              product.stockQuantity > 0 ? styles.inStockBadge : styles.outOfStockBadge,
            ]}>
            <Text
              style={[
                styles.stockText,
                product.stockQuantity > 0 ? styles.inStockText : styles.outOfStockText,
              ]}>
              {product.stockQuantity > 0
                ? `${product.stockQuantity} available`
                : 'Currently out of stock'}
            </Text>
          </View>
        </View>

        <View style={styles.productHeading}>
          <Text style={styles.brand}>{product.brand.toUpperCase()}</Text>
          <Text style={[styles.name, { color: theme.text }]}>{product.name}</Text>
          <Text style={styles.rating}>
            <Text style={styles.star}>★</Text> {product.rating.toFixed(1)}{' '}
            <Text style={[styles.reviewCount, { color: theme.textSecondary }]}>
              ({product.reviewCount} reviews)
            </Text>
          </Text>
        </View>

        <View style={[styles.priceCard, { backgroundColor: theme.backgroundElement }]}>
          <View style={styles.priceCopy}>
            <Text style={[styles.priceLabel, { color: theme.textSecondary }]}>
              {approvedDealer ? 'APPROVED DEALER PRICE' : 'PRICE'}
            </Text>
            <Text style={[styles.price, { color: theme.text }]}>
              {visiblePrice ? formatMoney(visiblePrice) : 'Price unavailable'}
            </Text>
            <Text style={[styles.taxNote, { color: theme.textSecondary }]}>
              {approvedDealer
                ? wholesalePrice
                  ? `Minimum order: ${wholesalePrice.minimumOrderQuantity} units`
                  : 'Contact support for dealer pricing'
                : 'Retail price · Inclusive of applicable taxes'}
            </Text>
          </View>
          {isLoading ? <ActivityIndicator color="#127C8A" /> : null}
        </View>

        {user.requestedRole === 'dealer' && !user.dealerApproved ? (
          <View style={styles.infoBanner}>
            <Text style={styles.infoText}>
              {user.dealerStatus === 'approved'
                ? 'Your dealer account is approved. Sign out and back in to refresh dealer pricing.'
                : user.dealerStatus === 'rejected'
                  ? 'Your dealer request was not approved. This retail price is shown.'
                  : 'Dealer approval is pending. This retail price is shown until your account is approved.'}
            </Text>
          </View>
        ) : null}
        {pricingError ? (
          <View style={styles.warningBanner}>
            <Text style={styles.warningText}>{pricingError}</Text>
          </View>
        ) : null}

        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: theme.text }]}>About this product</Text>
          <Text style={[styles.description, { color: theme.textSecondary }]}>
            {product.description}
          </Text>
        </View>

        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: theme.text }]}>Specifications</Text>
          <View style={[styles.specificationCard, { backgroundColor: theme.backgroundElement }]}>
            {Object.entries(product.specifications).map(([label, value], index) => (
              <View
                key={label}
                style={[
                  styles.specificationRow,
                  index !== 0 && styles.specificationDivider,
                ]}>
                <Text style={[styles.specificationLabel, { color: theme.textSecondary }]}>
                  {label}
                </Text>
                <Text style={[styles.specificationValue, { color: theme.text }]}>{value}</Text>
              </View>
            ))}
          </View>
        </View>

        {relatedError ? (
          <View style={styles.warningBanner}>
            <Text style={styles.warningText}>
              Related products could not be loaded: {relatedError}
            </Text>
          </View>
        ) : null}
        {relatedProducts.length > 0 ? (
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: theme.text }]}>Related products</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={styles.relatedRow}>
                {relatedProducts.map((related) => (
                  <Pressable
                    accessibilityRole="button"
                    key={related.id}
                    onPress={() =>
                      router.push({ pathname: '/product/[id]', params: { id: related.id } })
                    }
                    style={[styles.relatedCard, { backgroundColor: theme.backgroundElement }]}>
                    <Text style={styles.relatedBrand}>{related.brand}</Text>
                    <Text numberOfLines={2} style={[styles.relatedName, { color: theme.text }]}>
                      {related.name}
                    </Text>
                    <Text style={[styles.relatedMeta, { color: theme.textSecondary }]}>
                      {related.stockQuantity > 0 ? 'In stock' : 'Out of stock'}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </ScrollView>
          </View>
        ) : null}

        <View style={styles.productMeta}>
          <Text style={[styles.metaText, { color: theme.textSecondary }]}>
            SKU: {product.sku}
          </Text>
          <Text style={[styles.metaText, { color: theme.textSecondary }]}>
            Stock: {product.stockQuantity > 0 ? 'Available' : 'Out of stock'}
          </Text>
        </View>

        <View style={[styles.quantityCard, { backgroundColor: theme.backgroundElement }]}>
          <View style={styles.quantityCopy}>
            <Text style={[styles.quantityTitle, { color: theme.text }]}>Quantity</Text>
            <Text style={[styles.quantityHint, { color: theme.textSecondary }]}>
              {approvedDealer
                ? wholesalePrice
                  ? `Dealer minimum ${minimumOrderQuantity} · ${product.stockQuantity} in stock`
                  : 'Dealer pricing is unavailable'
                : `${product.stockQuantity} in stock`}
            </Text>
          </View>
          <View style={styles.quantityControl}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Decrease quantity"
              disabled={quantity <= 1}
              onPress={() => setQuantity((current) => Math.max(1, current - 1))}
              style={[styles.quantityButton, quantity <= 1 && styles.disabledButton]}>
              <Text style={styles.quantityButtonText}>−</Text>
            </Pressable>
            <Text style={[styles.quantityValue, { color: theme.text }]}>{quantity}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Increase quantity"
              disabled={quantity >= product.stockQuantity}
              onPress={() =>
                setQuantity((current) => Math.min(product.stockQuantity, current + 1))
              }
              style={[
                styles.quantityButton,
                quantity >= product.stockQuantity && styles.disabledButton,
              ]}>
              <Text style={styles.quantityButtonText}>+</Text>
            </Pressable>
          </View>
        </View>
        {cartError ? (
          <Text accessibilityRole="alert" style={styles.cartError}>{cartError}</Text>
        ) : null}
        {cartMessage ? (
          <View style={styles.cartNotice}>
            <Text style={styles.cartNoticeText}>{cartMessage}</Text>
            <Pressable accessibilityRole="button" onPress={() => router.push('/cart')}>
              <Text style={styles.viewCartLink}>View cart</Text>
            </Pressable>
          </View>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: !canAddToCart, busy: isAddingToCart }}
          disabled={!canAddToCart}
          onPress={() => void handleAddToCart(product)}
          style={[styles.addToCartButton, !canAddToCart && styles.disabledAddButton]}>
          <Text style={styles.addToCartText}>
            {isAddingToCart
              ? 'Adding to cart…'
              : product.stockQuantity === 0
                ? 'Out of stock'
                : approvedDealer && !wholesalePrice
                  ? 'Dealer price unavailable'
                  : 'Add to cart'}
          </Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 18,
    paddingBottom: 36,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#E8F4F4',
  },
  backButtonText: {
    color: '#127C8A',
    fontSize: 30,
    lineHeight: 32,
    marginTop: -4,
  },
  topBarLabel: {
    color: '#667085',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.4,
  },
  topBarSpacer: {
    width: 40,
  },
  heroImage: {
    width: '100%',
    aspectRatio: 1.08,
    borderRadius: 22,
    overflow: 'hidden',
    position: 'relative',
    backgroundColor: '#E8F1F4',
    marginTop: 6,
  },
  image: {
    width: '100%',
    height: '100%',
  },
  imageFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#E6F3F4',
  },
  fallbackMark: {
    color: '#127C8A',
    fontSize: 58,
    fontWeight: '800',
  },
  fallbackText: {
    color: '#3E747A',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.5,
    marginTop: 5,
  },
  stockBadge: {
    position: 'absolute',
    left: 12,
    bottom: 12,
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  inStockBadge: {
    backgroundColor: '#E4F6EE',
  },
  outOfStockBadge: {
    backgroundColor: '#FDE9E7',
  },
  stockText: {
    fontSize: 12,
    fontWeight: '700',
  },
  inStockText: {
    color: '#147A4A',
  },
  outOfStockText: {
    color: '#B42318',
  },
  productHeading: {
    paddingTop: 20,
  },
  brand: {
    color: '#127C8A',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.4,
  },
  name: {
    fontSize: 27,
    fontWeight: '800',
    letterSpacing: -0.5,
    lineHeight: 34,
    marginTop: 6,
  },
  rating: {
    color: '#344054',
    fontSize: 13,
    fontWeight: '700',
    marginTop: 8,
  },
  star: {
    color: '#E4A11B',
  },
  reviewCount: {
    fontWeight: '400',
  },
  priceCard: {
    borderRadius: 18,
    padding: 17,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 20,
  },
  priceCopy: {
    flex: 1,
  },
  priceLabel: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
  },
  price: {
    fontSize: 25,
    fontWeight: '800',
    marginTop: 5,
  },
  taxNote: {
    fontSize: 11,
    marginTop: 4,
  },
  infoBanner: {
    padding: 13,
    borderRadius: 13,
    backgroundColor: '#EAF4FF',
    marginTop: 12,
  },
  infoText: {
    color: '#285B88',
    fontSize: 12,
    lineHeight: 18,
  },
  warningBanner: {
    padding: 13,
    borderRadius: 13,
    backgroundColor: '#FFF5D6',
    marginTop: 12,
  },
  warningText: {
    color: '#805B00',
    fontSize: 12,
    lineHeight: 18,
  },
  section: {
    marginTop: 25,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '800',
    marginBottom: 10,
  },
  description: {
    fontSize: 14,
    lineHeight: 22,
  },
  specificationCard: {
    borderRadius: 16,
    paddingHorizontal: 15,
  },
  specificationRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 16,
    paddingVertical: 13,
  },
  specificationDivider: {
    borderTopColor: '#E6EAED',
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  specificationLabel: {
    flex: 1,
    fontSize: 12,
    lineHeight: 18,
  },
  specificationValue: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 18,
    textAlign: 'right',
  },
  productMeta: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 18,
  },
  relatedRow: { flexDirection: 'row', gap: 10, paddingRight: 18 },
  relatedCard: { width: 170, minHeight: 105, borderRadius: 14, padding: 13 },
  relatedBrand: { color: '#127C8A', fontSize: 9, fontWeight: '800', textTransform: 'uppercase' },
  relatedName: { fontSize: 12, fontWeight: '700', lineHeight: 17, marginTop: 6 },
  relatedMeta: { fontSize: 10, marginTop: 7 },
  metaText: {
    fontSize: 11,
  },
  quantityCard: {
    borderRadius: 16,
    padding: 14,
    marginTop: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  quantityCopy: { flex: 1 },
  quantityTitle: { fontSize: 13, fontWeight: '800' },
  quantityHint: { fontSize: 10, marginTop: 4 },
  quantityControl: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#D9E3E7',
    overflow: 'hidden',
  },
  quantityButton: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  quantityButtonText: { color: '#127C8A', fontSize: 20, fontWeight: '700' },
  quantityValue: { minWidth: 28, textAlign: 'center', fontSize: 13, fontWeight: '800' },
  disabledButton: { opacity: 0.35 },
  cartError: { color: '#B42318', fontSize: 12, marginTop: 10 },
  cartNotice: {
    marginTop: 12,
    borderRadius: 12,
    padding: 12,
    backgroundColor: '#E4F6EE',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cartNoticeText: { flex: 1, color: '#147A4A', fontSize: 12 },
  viewCartLink: { color: '#127C8A', fontSize: 12, fontWeight: '800' },
  addToCartButton: {
    minHeight: 52,
    borderRadius: 14,
    backgroundColor: '#127C8A',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 14,
  },
  addToCartText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  disabledAddButton: { backgroundColor: '#98A2B3' },
  errorPage: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'flex-start',
    padding: 24,
  },
  errorTitle: {
    fontSize: 22,
    fontWeight: '800',
    marginTop: 26,
  },
  errorBody: {
    fontSize: 14,
    lineHeight: 21,
    marginTop: 8,
  },
  catalogButton: {
    paddingHorizontal: 17,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#127C8A',
    marginTop: 22,
  },
  catalogButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  backToCatalogButton: {
    paddingVertical: 12,
    marginTop: 8,
  },
  backToCatalogText: {
    color: '#127C8A',
    fontSize: 13,
    fontWeight: '700',
  },
});
