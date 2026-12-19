import type {
  AppRole,
  CartLine,
  DealerWholesalePrice,
  Money,
  Product,
} from '@califnco/shared';

export interface CartSummary {
  itemCount: number;
  subtotal: Money;
}

export function calculateCartSummary(
  lines: readonly CartLine[],
  products: readonly Product[],
  wholesalePrices: Readonly<Record<string, DealerWholesalePrice>>,
  role: Exclude<AppRole, 'admin'>
): CartSummary {
  const productsById = new Map(products.map((product) => [product.id, product]));
  let itemCount = 0;
  let amountInPaise = 0;

  for (const line of lines) {
    if (!Number.isSafeInteger(line.quantity) || line.quantity < 1) {
      throw new Error('Cart quantities must be positive whole numbers.');
    }

    const product = productsById.get(line.productId);
    if (!product || !product.isActive) {
      throw new Error(`Product "${line.productId}" is no longer available.`);
    }
    if (line.quantity > product.stockQuantity) {
      throw new Error(`Only ${product.stockQuantity} units of "${product.name}" are in stock.`);
    }

    const price =
      role === 'dealer' ? wholesalePrices[line.productId]?.unitPrice : product.retailPrice;
    if (!price) {
      throw new Error(`Wholesale pricing is unavailable for "${product.name}".`);
    }
    if (price.currency !== product.retailPrice.currency) {
      throw new Error(`Pricing currency does not match for "${product.name}".`);
    }

    itemCount += line.quantity;
    amountInPaise += price.amountInPaise * line.quantity;
  }

  if (!Number.isSafeInteger(amountInPaise)) {
    throw new Error('Cart total exceeds the supported amount.');
  }

  return {
    itemCount,
    subtotal: {
      amountInPaise,
      currency: 'INR',
    },
  };
}

export function validateMinimumOrderQuantities(
  lines: readonly CartLine[],
  wholesalePrices: Readonly<Record<string, DealerWholesalePrice>>
): string[] {
  return lines.flatMap((line) => {
    const wholesalePrice = wholesalePrices[line.productId];
    if (!wholesalePrice || line.quantity >= wholesalePrice.minimumOrderQuantity) {
      return [];
    }

    return [
      `${line.productId} requires at least ${wholesalePrice.minimumOrderQuantity} units for dealer pricing.`,
    ];
  });
}
