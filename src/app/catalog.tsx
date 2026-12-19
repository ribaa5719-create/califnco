import {
  PRODUCT_CATEGORY_OPTIONS,
  type DealerWholesalePrice,
  type Product,
  type ProductCategory,
} from '@califnco/shared';
import { router, Redirect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { ProductCard } from '@/components/catalog/product-card';
import { AuthLoadingScreen } from '@/components/auth/loading-screen';
import { useAuth } from '@/contexts/auth-context';
import { useTheme } from '@/hooks/use-theme';
import {
  getActiveProducts,
  getDealerWholesalePrices,
} from '@/services/firebase/products';
import { filterProducts } from '@/utils/product-filter';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unable to load the catalogue. Try again.';
}

export default function CatalogScreen() {
  const { isLoading: isAuthLoading, user } = useAuth();
  const theme = useTheme();
  const [products, setProducts] = useState<Product[]>([]);
  const [wholesalePrices, setWholesalePrices] = useState<
    Record<string, DealerWholesalePrice>
  >({});
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<ProductCategory | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [pricingError, setPricingError] = useState<string | null>(null);

  const approvedDealer = user?.role === 'dealer' && user.dealerApproved === true;

  const fetchCatalogData = useCallback(async () => {
    const activeProducts = await getActiveProducts();
    let prices: Record<string, DealerWholesalePrice> = {};
    let dealerPricingError: string | null = null;
    if (approvedDealer && user) {
      try {
        prices = await getDealerWholesalePrices(user.uid);
      } catch {
        dealerPricingError =
          'Dealer pricing could not be loaded. Wholesale prices are unavailable.';
      }
    }

    return {
      products: activeProducts,
      wholesalePrices: prices,
      pricingError: dealerPricingError,
    };
  }, [approvedDealer, user]);

  const applyCatalogData = useCallback(
    (data: Awaited<ReturnType<typeof fetchCatalogData>>) => {
      setProducts(data.products);
      setWholesalePrices(data.wholesalePrices);
      setPricingError(data.pricingError);
      setCatalogError(null);
      setIsLoading(false);
    },
    []
  );

  const loadCatalog = useCallback(() => {
    setIsLoading(true);
    setCatalogError(null);
    setPricingError(null);

    void fetchCatalogData()
      .then(applyCatalogData)
      .catch((error: unknown) => {
        setCatalogError(errorMessage(error));
        setIsLoading(false);
      });
  }, [applyCatalogData, fetchCatalogData]);

  useEffect(() => {
    let active = true;

    void fetchCatalogData()
      .then((data) => {
        if (active) {
          applyCatalogData(data);
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setCatalogError(errorMessage(error));
          setIsLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [applyCatalogData, fetchCatalogData]);

  const filteredProducts = useMemo(
    () => filterProducts(products, selectedCategory, search),
    [products, search, selectedCategory]
  );

  if (isAuthLoading) {
    return <AuthLoadingScreen />;
  }

  if (!user) {
    return <Redirect href="/login" />;
  }

  if (isLoading && products.length === 0) {
    return <AuthLoadingScreen />;
  }

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: theme.background }]}>
      <FlatList
        contentContainerStyle={styles.listContent}
        columnWrapperStyle={styles.gridRow}
        data={filteredProducts}
        keyExtractor={(item) => item.id}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Text style={[styles.emptyTitle, { color: theme.text }]}>
              {products.length === 0 ? 'No products yet' : 'No matching products'}
            </Text>
            <Text style={[styles.emptyDescription, { color: theme.textSecondary }]}>
              {products.length === 0
                ? 'The catalogue is waiting for products to be published.'
                : 'Try another search or choose a different category.'}
            </Text>
          </View>
        }
        ListHeaderComponent={
          <View>
            <View style={styles.header}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Go back"
                onPress={() => router.back()}
                style={styles.backButton}>
                <Text style={styles.backButtonText}>‹</Text>
              </Pressable>
              <View style={styles.headingBlock}>
                <Text style={styles.eyebrow}>CALIFNCO CATALOGUE</Text>
                <Text style={[styles.heading, { color: theme.text }]}>Find your purifier</Text>
                <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
                  Explore clean-water solutions for every home.
                </Text>
              </View>
            </View>

            <View
              style={[
                styles.searchShell,
                {
                  backgroundColor: theme.backgroundElement,
                  borderColor: theme.backgroundSelected,
                },
              ]}>
              <Text style={styles.searchIcon}>⌕</Text>
              <TextInput
                accessibilityLabel="Search products"
                onChangeText={setSearch}
                placeholder="Search products or brands"
                placeholderTextColor={theme.textSecondary}
                returnKeyType="search"
                style={[styles.searchInput, { color: theme.text }]}
                value={search}
              />
              {isLoading ? <ActivityIndicator color="#127C8A" /> : null}
            </View>

            {user.requestedRole === 'dealer' && !user.dealerApproved ? (
              <View style={styles.infoBanner}>
                <Text style={styles.infoBannerText}>
                  {user.dealerStatus === 'approved'
                    ? 'Your dealer account is approved. Sign out and back in to refresh dealer pricing.'
                    : user.dealerStatus === 'rejected'
                      ? 'Your dealer request was not approved. Retail prices are shown.'
                      : 'Dealer approval is pending. Retail prices are shown until your account is approved.'}
                </Text>
              </View>
            ) : null}
            {pricingError ? (
              <View style={styles.warningBanner}>
                <Text style={styles.warningText}>{pricingError}</Text>
              </View>
            ) : null}
            {catalogError ? (
              <View style={styles.errorBanner}>
                <Text style={styles.errorText}>{catalogError}</Text>
                <Pressable accessibilityRole="button" onPress={() => void loadCatalog()}>
                  <Text style={styles.retryText}>Retry</Text>
                </Pressable>
              </View>
            ) : null}

            <View style={styles.sectionHeading}>
              <Text style={[styles.sectionTitle, { color: theme.text }]}>Categories</Text>
              <Text style={[styles.resultCount, { color: theme.textSecondary }]}>
                {filteredProducts.length} items
              </Text>
            </View>
            <ScrollView
              contentContainerStyle={styles.categoryRow}
              horizontal
              showsHorizontalScrollIndicator={false}>
              <CategoryChip
                active={selectedCategory === null}
                label="All"
                onPress={() => setSelectedCategory(null)}
              />
              {PRODUCT_CATEGORY_OPTIONS.map((category) => (
                <CategoryChip
                  active={selectedCategory === category.value}
                  key={category.value}
                  label={category.label}
                  onPress={() => setSelectedCategory(category.value)}
                />
              ))}
            </ScrollView>

            <Text style={[styles.sectionTitle, styles.productsTitle, { color: theme.text }]}>
              Popular products
            </Text>
          </View>
        }
        numColumns={2}
        renderItem={({ item }) => (
          <ProductCard
            onPress={() =>
              router.push({ pathname: '/product/[id]', params: { id: item.id } })
            }
            product={item}
            showWholesalePrice={approvedDealer}
            wholesalePrice={wholesalePrices[item.id]}
          />
        )}
        refreshing={isLoading}
        onRefresh={() => void loadCatalog()}
      />
    </SafeAreaView>
  );
}

interface CategoryChipProps {
  label: string;
  active: boolean;
  onPress: () => void;
}

function CategoryChip({ label, active, onPress }: CategoryChipProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[styles.categoryChip, active && styles.categoryChipActive]}>
      <Text style={[styles.categoryText, active && styles.categoryTextActive]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: 16,
    paddingBottom: 32,
  },
  gridRow: {
    gap: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingTop: 16,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#E8F4F4',
    marginTop: 8,
  },
  backButtonText: {
    color: '#127C8A',
    fontSize: 30,
    lineHeight: 32,
    marginTop: -4,
  },
  headingBlock: {
    flex: 1,
    paddingTop: 8,
    paddingBottom: 20,
  },
  eyebrow: {
    color: '#127C8A',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.5,
  },
  heading: {
    fontSize: 26,
    fontWeight: '800',
    letterSpacing: -0.5,
    marginTop: 5,
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 19,
    marginTop: 6,
  },
  searchShell: {
    minHeight: 52,
    borderRadius: 15,
    borderWidth: 1,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  searchIcon: {
    color: '#127C8A',
    fontSize: 25,
    lineHeight: 29,
  },
  searchInput: {
    flex: 1,
    minHeight: 48,
    fontSize: 14,
  },
  infoBanner: {
    marginTop: 12,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#EAF4FF',
  },
  infoBannerText: {
    color: '#285B88',
    fontSize: 12,
    lineHeight: 18,
  },
  warningBanner: {
    marginTop: 12,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#FFF5D6',
  },
  warningText: {
    color: '#805B00',
    fontSize: 12,
    lineHeight: 18,
  },
  errorBanner: {
    marginTop: 12,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#FEECEB',
  },
  errorText: {
    color: '#B42318',
    fontSize: 12,
    lineHeight: 18,
  },
  retryText: {
    color: '#127C8A',
    fontSize: 13,
    fontWeight: '800',
    marginTop: 8,
  },
  sectionHeading: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 24,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  resultCount: {
    fontSize: 12,
  },
  categoryRow: {
    gap: 8,
    paddingTop: 12,
    paddingBottom: 4,
  },
  categoryChip: {
    borderRadius: 22,
    borderColor: '#D9E3E7',
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: 9,
    backgroundColor: '#FFFFFF',
  },
  categoryChipActive: {
    borderColor: '#127C8A',
    backgroundColor: '#127C8A',
  },
  categoryText: {
    color: '#475467',
    fontSize: 12,
    fontWeight: '600',
  },
  categoryTextActive: {
    color: '#FFFFFF',
  },
  productsTitle: {
    marginTop: 22,
    marginBottom: 14,
  },
  emptyState: {
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingVertical: 44,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '800',
    textAlign: 'center',
  },
  emptyDescription: {
    fontSize: 13,
    lineHeight: 19,
    marginTop: 7,
    textAlign: 'center',
  },
});
