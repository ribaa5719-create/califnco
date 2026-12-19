import assert from 'node:assert/strict';
import test from 'node:test';

import type { DealerWholesalePrice, Product } from '@califnco/shared';

import { calculateCartSummary, validateMinimumOrderQuantities } from './cart-calculations';

const product: Product = {
  id: 'ro-101',
  sku: 'CFN-RO-101',
  slug: 'pureflow-ro-101',
  brand: 'Califnco',
  name: 'PureFlow R8',
  description: 'Household reverse-osmosis purifier.',
  category: 'ro-water-purifier',
  images: [],
  retailPrice: { amountInPaise: 100_000, currency: 'INR' },
  rating: 4.5,
  reviewCount: 10,
  stockQuantity: 8,
  specifications: {},
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const dealerPrice: DealerWholesalePrice = {
  productId: product.id,
  dealerId: 'dealer-1',
  unitPrice: { amountInPaise: 80_000, currency: 'INR' },
  minimumOrderQuantity: 2,
  updatedAt: '2026-01-01T00:00:00.000Z',
};

test('cart totals use retail pricing for customers', () => {
  assert.deepEqual(
    calculateCartSummary([{ productId: product.id, quantity: 2 }], [product], {}, 'customer'),
    { itemCount: 2, subtotal: { amountInPaise: 200_000, currency: 'INR' } }
  );
});

test('cart totals use dealer pricing only when provided', () => {
  assert.deepEqual(
    calculateCartSummary(
      [{ productId: product.id, quantity: 3 }],
      [product],
      { [product.id]: dealerPrice },
      'dealer'
    ),
    { itemCount: 3, subtotal: { amountInPaise: 240_000, currency: 'INR' } }
  );
  assert.throws(
    () => calculateCartSummary([{ productId: product.id, quantity: 1 }], [product], {}, 'dealer'),
    /Wholesale pricing is unavailable/
  );
});

test('cart totals reject inactive products and quantities above stock', () => {
  assert.throws(
    () =>
      calculateCartSummary([{ productId: product.id, quantity: 9 }], [product], {}, 'customer'),
    /Only 8 units/
  );
  assert.throws(
    () =>
      calculateCartSummary(
        [{ productId: product.id, quantity: 1 }],
        [{ ...product, isActive: false }],
        {},
        'customer'
      ),
    /no longer available/
  );
});

test('dealer minimum quantities are surfaced without changing customer pricing', () => {
  assert.deepEqual(
    validateMinimumOrderQuantities([{ productId: product.id, quantity: 1 }], {
      [product.id]: dealerPrice,
    }),
    ['ro-101 requires at least 2 units for dealer pricing.']
  );
  assert.deepEqual(
    validateMinimumOrderQuantities([{ productId: product.id, quantity: 2 }], {
      [product.id]: dealerPrice,
    }),
    []
  );
});
