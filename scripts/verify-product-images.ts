import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

import { sampleProducts } from '../src/data/sample-products';

const projectId = process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID;

if (!projectId) {
  throw new Error('EXPO_PUBLIC_FIREBASE_PROJECT_ID is required to verify the catalogue.');
}

initializeApp({
  credential: applicationDefault(),
  projectId,
});

async function verifyProductImages(): Promise<void> {
  const firestore = getFirestore();
  const records = await Promise.all(
    sampleProducts.map(async (product) => {
      const snapshot = await firestore.collection('products').doc(product.id).get();
      if (!snapshot.exists) {
        throw new Error(`Firestore is missing seeded product "${product.id}".`);
      }

      const storedImageUrl = snapshot.data()?.images?.[0]?.secureUrl;
      if (storedImageUrl !== product.images[0].secureUrl) {
        throw new Error(`Firestore image URL for product "${product.id}" does not match the seed.`);
      }

      return storedImageUrl;
    })
  );
  const uniqueImageUrls = new Set(records);

  if (
    records.length !== 50 ||
    uniqueImageUrls.size !== 50 ||
    records.some((imageUrl) => typeof imageUrl !== 'string' || !imageUrl.startsWith('https://'))
  ) {
    throw new Error('Firestore must contain 50 products with unique HTTPS image URLs.');
  }

  console.info(`Verified ${records.length} unique HTTPS product image URLs in Firestore project ${projectId}.`);
}

void verifyProductImages().catch((error: unknown) => {
  console.error('Failed to verify Firestore product image URLs.', error);
  process.exitCode = 1;
});
