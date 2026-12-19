import type { Product, ProductCategory } from '@califnco/shared';

export function filterProducts(
  products: readonly Product[],
  selectedCategory: ProductCategory | null,
  search: string
): Product[] {
  const normalizedSearch = search.trim().toLowerCase();

  return products.filter((product) => {
    const matchesCategory = !selectedCategory || product.category === selectedCategory;
    const searchableText = [
      product.name,
      product.brand,
      product.sku,
      product.description,
    ]
      .join(' ')
      .toLowerCase();

    return matchesCategory && (!normalizedSearch || searchableText.includes(normalizedSearch));
  });
}
