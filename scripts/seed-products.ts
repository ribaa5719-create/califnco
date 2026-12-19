import { PRODUCT_CATEGORIES } from '@califnco/shared';
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

import { sampleProducts } from '../src/data/sample-products';

function hasUsableImages(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(
      (image) =>
        typeof image === 'object' &&
        image !== null &&
        'secureUrl' in image &&
        typeof image.secureUrl === 'string' &&
        image.secureUrl.startsWith('https://') &&
        'altText' in image &&
        typeof image.altText === 'string' &&
        image.altText.trim().length > 0
    )
  );
}

function readLegacyDealerPrice(
  value: unknown,
  product: (typeof sampleProducts)[number]
): { amountInPaise: number; minimumOrderQuantity: number } | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const data = value as Record<string, unknown>;
  const unitPrice = data.unitPrice;
  if (typeof unitPrice !== 'object' || unitPrice === null || Array.isArray(unitPrice)) {
    return null;
  }
  const money = unitPrice as Record<string, unknown>;
  if (
    data.productId !== product.id ||
    !Number.isSafeInteger(money.amountInPaise) ||
    (money.amountInPaise as number) < 0 ||
    money.currency !== product.retailPrice.currency ||
    !Number.isSafeInteger(data.minimumOrderQuantity) ||
    (data.minimumOrderQuantity as number) < 1
  ) {
    return null;
  }
  return {
    amountInPaise: money.amountInPaise as number,
    minimumOrderQuantity: data.minimumOrderQuantity as number,
  };
}

const projectId = process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID;

if (!projectId) {
  throw new Error('EXPO_PUBLIC_FIREBASE_PROJECT_ID is required to seed the catalogue.');
}

initializeApp({
  credential: applicationDefault(),
  projectId,
});

const firestore = getFirestore();
const batch = firestore.batch();
const updatedAt = new Date().toISOString();
const imagesOnly = process.argv.includes('--images-only');
const productRefs = sampleProducts.map((product) =>
  firestore.collection('products').doc(product.id)
);
const dealerCatalogRefs = sampleProducts.map((product) =>
  firestore.collection('dealerPriceCatalog').doc(product.id)
);
const legacyPriceRefs = sampleProducts.map((product) =>
  firestore.collection('dealerPrices').doc(product.id)
);

async function seedProducts(): Promise<void> {
  const snapshots = await firestore.getAll(
    ...productRefs,
    ...dealerCatalogRefs,
    ...legacyPriceRefs
  );
  const productSnapshots = snapshots.slice(0, sampleProducts.length);
  const dealerCatalogSnapshots = snapshots.slice(
    sampleProducts.length,
    sampleProducts.length * 2
  );
  const legacyPriceSnapshots = snapshots.slice(sampleProducts.length * 2);
  let createdProducts = 0;
  let createdDealerTemplates = 0;
  let repairedImages = 0;

  for (let index = 0; index < sampleProducts.length; index += 1) {
    const product = sampleProducts[index];
    const productSnapshot = productSnapshots[index];
    if (imagesOnly) {
      if (productSnapshot.exists && !hasUsableImages(productSnapshot.data()?.images)) {
        batch.update(productRefs[index], { images: product.images, updatedAt });
        repairedImages += 1;
      }
      continue;
    }

    if (!productSnapshot.exists) {
      batch.create(productRefs[index], product);
      createdProducts += 1;
    }

    if (!dealerCatalogSnapshots[index].exists) {
      const legacyPrice = legacyPriceSnapshots[index].exists
        ? readLegacyDealerPrice(legacyPriceSnapshots[index].data(), product)
        : null;
      const amountInPaise =
        legacyPrice?.amountInPaise ??
        Math.floor((product.retailPrice.amountInPaise * 0.82) / 100) * 100;
      batch.create(dealerCatalogRefs[index], {
        productId: product.id,
        unitPrice: {
          amountInPaise,
          currency: product.retailPrice.currency,
        },
        minimumOrderQuantity:
          legacyPrice?.minimumOrderQuantity ??
          (product.category === PRODUCT_CATEGORIES.filtersAccessories ? 5 : 2),
        updatedAt,
      });
      createdDealerTemplates += 1;
    }
  }

  const writeCount = imagesOnly ? repairedImages : createdProducts + createdDealerTemplates;
  if (writeCount > 0) {
    await batch.commit();
  }
  console.info(
    imagesOnly
      ? `Repaired images for ${repairedImages} products in Firestore project ${projectId}. Existing valid images were preserved.`
      : `Created ${createdProducts} missing products and ${createdDealerTemplates} missing dealer price templates in Firestore project ${projectId}. Existing documents were preserved.`
  );
}

void seedProducts().catch((error: unknown) => {
  console.error('Failed to seed the Firestore product catalogue.', error);
  process.exitCode = 1;
});
