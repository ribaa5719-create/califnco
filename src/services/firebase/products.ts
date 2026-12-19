import type {
  DealerWholesalePrice,
  Money,
  Product,
  ProductCategory,
  ProductImage,
} from '@califnco/shared';
import { isProductCategory } from '@califnco/shared';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  where,
  type DocumentData,
} from 'firebase/firestore';

import { initializeFirebaseClient } from '@/services/firebase/client';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`Catalogue data is missing a valid "${field}" value.`);
  }

  return value;
}

function readMoney(value: unknown, field: string): Money {
  if (
    !isRecord(value) ||
    typeof value.amountInPaise !== 'number' ||
    !Number.isInteger(value.amountInPaise) ||
    value.amountInPaise < 0 ||
    value.currency !== 'INR'
  ) {
    throw new Error(`Catalogue data contains an invalid "${field}" value.`);
  }

  return {
    amountInPaise: value.amountInPaise,
    currency: value.currency,
  };
}

function readProductImage(value: unknown): ProductImage {
  if (!isRecord(value)) {
    throw new Error('Catalogue data contains an invalid product image.');
  }

  const image: ProductImage = {
    secureUrl: readString(value.secureUrl, 'image.secureUrl'),
    altText: readString(value.altText, 'image.altText'),
  };

  if (typeof value.cloudinaryPublicId === 'string') {
    image.cloudinaryPublicId = value.cloudinaryPublicId;
  }

  return image;
}

function parseProduct(id: string, data: DocumentData): Product {
  if (!isProductCategory(data.category)) {
    throw new Error(`Product "${id}" has an unsupported category.`);
  }
  if (!Array.isArray(data.images)) {
    throw new Error(`Product "${id}" is missing its image list.`);
  }
  if (!isRecord(data.specifications)) {
    throw new Error(`Product "${id}" has invalid specifications.`);
  }

  const specifications: Record<string, string> = {};
  for (const [key, value] of Object.entries(data.specifications)) {
    if (typeof value !== 'string') {
      throw new Error(`Product "${id}" has an invalid specification for "${key}".`);
    }
    specifications[key] = value;
  }

  if (
    typeof data.rating !== 'number' ||
    data.rating < 0 ||
    data.rating > 5 ||
    !Number.isInteger(data.reviewCount) ||
    typeof data.reviewCount !== 'number' ||
    !Number.isInteger(data.stockQuantity) ||
    typeof data.stockQuantity !== 'number' ||
    data.stockQuantity < 0 ||
    typeof data.isActive !== 'boolean'
  ) {
    throw new Error(`Product "${id}" has invalid catalogue metrics.`);
  }

  return {
    id,
    sku: readString(data.sku, 'sku'),
    slug: readString(data.slug, 'slug'),
    brand: readString(data.brand, 'brand'),
    name: readString(data.name, 'name'),
    description: readString(data.description, 'description'),
    category: data.category,
    images: data.images.map(readProductImage),
    retailPrice: readMoney(data.retailPrice, 'retailPrice'),
    rating: data.rating,
    reviewCount: data.reviewCount,
    stockQuantity: data.stockQuantity,
    specifications,
    isActive: data.isActive,
    createdAt: readString(data.createdAt, 'createdAt'),
    updatedAt: readString(data.updatedAt, 'updatedAt'),
  };
}

function parseWholesalePrice(
  dealerId: string,
  productId: string,
  data: DocumentData
): DealerWholesalePrice {
  if (
    data.dealerId !== dealerId ||
    data.productId !== productId ||
    !Number.isInteger(data.minimumOrderQuantity) ||
    typeof data.minimumOrderQuantity !== 'number' ||
    data.minimumOrderQuantity < 1
  ) {
    throw new Error(`Wholesale pricing for product "${productId}" is invalid.`);
  }

  return {
    dealerId,
    productId,
    unitPrice: readMoney(data.unitPrice, 'unitPrice'),
    minimumOrderQuantity: data.minimumOrderQuantity,
    updatedAt: readString(data.updatedAt, 'updatedAt'),
  };
}

export async function getActiveProducts(): Promise<Product[]> {
  const { firestore } = initializeFirebaseClient();
  const productsQuery = query(
    collection(firestore, 'products'),
    where('isActive', '==', true),
    limit(200)
  );
  const snapshot = await getDocs(productsQuery);

  return snapshot.docs
    .map((productDocument) => parseProduct(productDocument.id, productDocument.data()))
    .sort((left, right) => left.name.localeCompare(right.name));
}

export async function getActiveProductById(productId: string): Promise<Product | null> {
  const { firestore } = initializeFirebaseClient();
  const productDocument = await getDoc(doc(firestore, 'products', productId));

  if (!productDocument.exists()) {
    return null;
  }

  const product = parseProduct(productDocument.id, productDocument.data());
  return product.isActive ? product : null;
}

export async function getRelatedProducts(
  category: ProductCategory,
  currentProductId: string
): Promise<Product[]> {
  const { firestore } = initializeFirebaseClient();
  const relatedQuery = query(
    collection(firestore, 'products'),
    where('category', '==', category),
    where('isActive', '==', true),
    limit(50)
  );
  const snapshot = await getDocs(relatedQuery);
  return snapshot.docs
    .map((productDocument) => parseProduct(productDocument.id, productDocument.data()))
    .filter((product) => product.isActive && product.id !== currentProductId)
    .sort((left, right) => left.name.localeCompare(right.name))
    .slice(0, 6);
}

export async function getDealerWholesalePrices(
  dealerId: string
): Promise<
  Record<string, DealerWholesalePrice>
> {
  if (!dealerId) {
    throw new Error('An approved dealer ID is required to read wholesale prices.');
  }
  const { firestore } = initializeFirebaseClient();
  const snapshot = await getDocs(
    collection(firestore, 'dealerPrices', dealerId, 'products')
  );

  return Object.fromEntries(
    snapshot.docs.map((priceDocument) => [
      priceDocument.id,
      parseWholesalePrice(dealerId, priceDocument.id, priceDocument.data()),
    ])
  );
}

export async function getDealerWholesalePrice(
  dealerId: string,
  productId: string
): Promise<DealerWholesalePrice | null> {
  if (!dealerId) {
    throw new Error('An approved dealer ID is required to read wholesale prices.');
  }
  const { firestore } = initializeFirebaseClient();
  const priceDocument = await getDoc(
    doc(firestore, 'dealerPrices', dealerId, 'products', productId)
  );

  return priceDocument.exists()
    ? parseWholesalePrice(dealerId, productId, priceDocument.data())
    : null;
}
