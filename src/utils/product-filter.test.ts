import assert from 'node:assert/strict';
import test from 'node:test';

import {
  PRODUCT_CATEGORIES,
  PRODUCT_CATEGORY_OPTIONS,
} from '@califnco/shared';

import { sampleProducts } from '../data/sample-products';
import { filterProducts } from './product-filter';

const expectedCategoryCounts = {
  [PRODUCT_CATEGORIES.roWaterPurifier]: 10,
  [PRODUCT_CATEGORIES.uvWaterPurifier]: 8,
  [PRODUCT_CATEGORIES.ufWaterPurifier]: 7,
  [PRODUCT_CATEGORIES.roUvWaterPurifier]: 10,
  [PRODUCT_CATEGORIES.waterDispenser]: 5,
  [PRODUCT_CATEGORIES.filtersAccessories]: 10,
};

test('All returns all 50 products', () => {
  assert.equal(filterProducts(sampleProducts, null, '').length, 50);
});

test('sample catalog products have unique IDs and unique HTTPS image URLs', () => {
  const productIds = sampleProducts.map((product) => product.id);
  const imageUrls = sampleProducts.map((product) => product.images[0]?.secureUrl);

  assert.equal(new Set(productIds).size, 50);
  assert.equal(new Set(imageUrls).size, 50);
  assert.ok(
    imageUrls.every((imageUrl) => typeof imageUrl === 'string' && imageUrl.startsWith('https://'))
  );
});

for (const category of PRODUCT_CATEGORY_OPTIONS) {
  test(`${category.label} returns only its products`, () => {
    const filteredProducts = filterProducts(sampleProducts, category.value, '');

    assert.equal(filteredProducts.length, expectedCategoryCounts[category.value]);
    assert.ok(filteredProducts.every((product) => product.category === category.value));
  });
}

test('search and category filters are applied together', () => {
  const filteredProducts = filterProducts(
    sampleProducts,
    PRODUCT_CATEGORIES.roWaterPurifier,
    '  PUREFLOW  '
  );

  assert.deepEqual(filteredProducts.map((product) => product.id), ['ro-101']);
  assert.deepEqual(
    filterProducts(sampleProducts, PRODUCT_CATEGORIES.filtersAccessories, 'PureFlow'),
    []
  );
});
