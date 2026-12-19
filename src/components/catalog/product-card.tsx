import type { DealerWholesalePrice, Money, Product } from '@califnco/shared';
import { Image } from 'expo-image';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { formatMoney } from '@/utils/format-money';
import { useTheme } from '@/hooks/use-theme';

interface ProductCardProps {
  product: Product;
  wholesalePrice?: DealerWholesalePrice;
  showWholesalePrice: boolean;
  onPress: () => void;
}

export function ProductCard({
  product,
  wholesalePrice,
  showWholesalePrice,
  onPress,
}: ProductCardProps) {
  const theme = useTheme();
  const [imageFailed, setImageFailed] = useState(false);
  const image = product.images[0];
  const price: Money | undefined = showWholesalePrice
    ? wholesalePrice?.unitPrice
    : product.retailPrice;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${product.brand} ${product.name}, ${price ? formatMoney(price) : 'price unavailable'}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: theme.backgroundElement },
        pressed && styles.pressed,
      ]}>
      <View style={styles.imageFrame}>
        {image && !imageFailed ? (
          <Image
            accessibilityLabel={image.altText}
            contentFit="cover"
            onError={() => setImageFailed(true)}
            source={{ uri: image.secureUrl }}
            style={styles.image}
            transition={180}
          />
        ) : (
          <View style={styles.imageFallback}>
            <Text style={styles.fallbackMark}>C</Text>
            <Text style={styles.fallbackText}>CLEAN WATER</Text>
          </View>
        )}
        <View
          style={[
            styles.availabilityBadge,
            product.stockQuantity > 0 ? styles.inStockBadge : styles.outOfStockBadge,
          ]}>
          <Text
            style={[
              styles.availabilityText,
              product.stockQuantity > 0 ? styles.inStockText : styles.outOfStockText,
            ]}>
            {product.stockQuantity > 0 ? 'In stock' : 'Out of stock'}
          </Text>
        </View>
      </View>

      <View style={styles.cardContent}>
        <Text style={styles.brand}>{product.brand}</Text>
        <Text numberOfLines={2} style={[styles.name, { color: theme.text }]}>
          {product.name}
        </Text>
        <Text style={styles.rating}>
          <Text style={styles.star}>★</Text> {product.rating.toFixed(1)}{' '}
          <Text style={[styles.reviewCount, { color: theme.textSecondary }]}>
            ({product.reviewCount})
          </Text>
        </Text>
        <Text style={[styles.price, { color: theme.text }]}>
          {price ? formatMoney(price) : 'Price unavailable'}
        </Text>
        <Text style={styles.priceLabel}>
          {showWholesalePrice
            ? wholesalePrice
              ? `Dealer · MOQ ${wholesalePrice.minimumOrderQuantity}`
              : 'Wholesale price unavailable'
            : 'Retail price'}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    minWidth: 0,
    borderRadius: 18,
    overflow: 'hidden',
    marginBottom: 14,
  },
  pressed: {
    opacity: 0.82,
  },
  imageFrame: {
    aspectRatio: 1.08,
    backgroundColor: '#E8F1F4',
    position: 'relative',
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
    fontSize: 44,
    fontWeight: '800',
  },
  fallbackText: {
    color: '#3E747A',
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1.3,
    marginTop: 4,
  },
  availabilityBadge: {
    position: 'absolute',
    left: 9,
    top: 9,
    borderRadius: 20,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  inStockBadge: {
    backgroundColor: '#E4F6EE',
  },
  outOfStockBadge: {
    backgroundColor: '#FDE9E7',
  },
  availabilityText: {
    fontSize: 10,
    fontWeight: '700',
  },
  inStockText: {
    color: '#147A4A',
  },
  outOfStockText: {
    color: '#B42318',
  },
  cardContent: {
    paddingHorizontal: 12,
    paddingTop: 11,
    paddingBottom: 13,
  },
  brand: {
    color: '#127C8A',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  name: {
    minHeight: 40,
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 19,
    marginTop: 4,
  },
  rating: {
    color: '#344054',
    fontSize: 11,
    fontWeight: '700',
    marginTop: 7,
  },
  star: {
    color: '#E4A11B',
  },
  reviewCount: {
    fontWeight: '400',
  },
  price: {
    fontSize: 16,
    fontWeight: '800',
    marginTop: 9,
  },
  priceLabel: {
    color: '#667085',
    fontSize: 10,
    marginTop: 3,
  },
});
