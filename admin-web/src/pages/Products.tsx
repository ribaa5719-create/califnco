import { useMemo, useState, type FormEvent } from 'react';

import {
  PRODUCT_CATEGORY_OPTIONS,
  type Product,
  type ProductCategory,
  type ProductImage,
} from '@califnco/shared';

import { callAdminFunction, uploadProductImage } from '../admin-api';
import { formatCallableError } from '../errors';

interface ProductsProps {
  products: Product[];
  onChanged(): Promise<void>;
}

interface ProductDraft {
  id: string;
  sku: string;
  slug: string;
  brand: string;
  name: string;
  description: string;
  category: ProductCategory;
  imageUrls: string;
  priceRupees: string;
  rating: string;
  reviewCount: string;
  stockQuantity: string;
  specifications: string;
  isActive: boolean;
}

const initialDraft = (): ProductDraft => ({
  id: '',
  sku: '',
  slug: '',
  brand: 'Califnco',
  name: '',
  description: '',
  category: 'ro-water-purifier',
  imageUrls: '',
  priceRupees: '',
  rating: '0',
  reviewCount: '0',
  stockQuantity: '0',
  specifications: '',
  isActive: true,
});

function draftFromProduct(product: Product): ProductDraft {
  return {
    id: product.id,
    sku: product.sku,
    slug: product.slug,
    brand: product.brand,
    name: product.name,
    description: product.description,
    category: product.category,
    imageUrls: product.images.map((image) => image.secureUrl).join('\n'),
    priceRupees: String(product.retailPrice.amountInPaise / 100),
    rating: String(product.rating),
    reviewCount: String(product.reviewCount),
    stockQuantity: String(product.stockQuantity),
    specifications: Object.entries(product.specifications)
      .map(([key, value]) => `${key}: ${value}`)
      .join('\n'),
    isActive: product.isActive,
  };
}

function parseSpecifications(value: string): Record<string, string> {
  return Object.fromEntries(
    value
      .split('\n')
      .map((line) => line.split(/:(.*)/s, 2))
      .filter((pair) => pair.length === 2 && pair[0].trim() && pair[1].trim())
      .map(([key, item]) => [key.trim(), item.trim()])
  );
}

function money(amountInPaise: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amountInPaise / 100);
}

export function Products({ products, onChanged }: ProductsProps) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [editing, setEditing] = useState<Product | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [draft, setDraft] = useState<ProductDraft>(initialDraft);
  const [cloudinaryIds, setCloudinaryIds] = useState<Record<string, string>>({});
  const [uploadingImage, setUploadingImage] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const filteredProducts = useMemo(() => {
    const term = search.trim().toLowerCase();
    return products.filter((product) => {
      const matchesSearch =
        !term ||
        [product.name, product.brand, product.sku, product.id]
          .some((value) => value.toLowerCase().includes(term));
      return matchesSearch && (category === 'all' || product.category === category);
    });
  }, [products, search, category]);

  function openForm(product?: Product) {
    setEditing(product ?? null);
    setDraft(product ? draftFromProduct(product) : initialDraft());
    setCloudinaryIds(
      Object.fromEntries(
        (product?.images ?? [])
          .filter((image) => image.cloudinaryPublicId)
          .map((image) => [image.secureUrl, image.cloudinaryPublicId!])
      )
    );
    setError(null);
    setSuccess(null);
    setShowForm(true);
  }

  async function saveProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);
    const id = draft.id.trim();
    const imageUrls = [...new Set(draft.imageUrls.split('\n').map((url) => url.trim()).filter(Boolean))];
    const priceRupees = Number(draft.priceRupees);
    const rating = Number(draft.rating);
    const reviewCount = Number(draft.reviewCount);
    const stockQuantity = Number(draft.stockQuantity);
    const specifications = parseSpecifications(draft.specifications);

    if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) {
      setError('Use a product ID with letters, numbers, hyphens, or underscores.');
      return;
    }
    if (
      imageUrls.length === 0 ||
      imageUrls.some((url) => !url.startsWith('https://')) ||
      !Number.isFinite(priceRupees) ||
      priceRupees <= 0 ||
      !Number.isFinite(rating) ||
      rating < 0 ||
      rating > 5 ||
      !Number.isSafeInteger(reviewCount) ||
      reviewCount < 0 ||
      !Number.isSafeInteger(stockQuantity) ||
      stockQuantity < 0
    ) {
      setError('Check that price, images, rating, reviews, and stock values are valid.');
      return;
    }
    if (Object.keys(specifications).length === 0) {
      setError('Add at least one product specification in “Label: value” format.');
      return;
    }
    if (imageUrls.length > 10) {
      setError('A product can have up to 10 images.');
      return;
    }

    const existingImages = new Map(
      (editing?.images ?? []).map((image) => [image.secureUrl, image])
    );
    const images: ProductImage[] = imageUrls.map((secureUrl) => {
      const existing = existingImages.get(secureUrl);
      return existing ?? {
        secureUrl,
        ...(cloudinaryIds[secureUrl]
          ? { cloudinaryPublicId: cloudinaryIds[secureUrl] }
          : {}),
        altText: `${draft.name.trim()} product image`,
      };
    });
    const now = new Date().toISOString();
    const product: Product = {
      id,
      sku: draft.sku.trim(),
      slug: (draft.slug.trim() || draft.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-')),
      brand: draft.brand.trim(),
      name: draft.name.trim(),
      description: draft.description.trim(),
      category: draft.category,
      images,
      retailPrice: { amountInPaise: Math.round(priceRupees * 100), currency: 'INR' },
      rating,
      reviewCount,
      stockQuantity,
      specifications,
      isActive: draft.isActive,
      createdAt: editing?.createdAt ?? now,
      updatedAt: now,
    };

    setSaving(true);
    try {
      await callAdminFunction<{ id: string; product: Product }, { productId: string }>(
        'upsertProduct',
        { id, product }
      );
      await onChanged();
      setShowForm(false);
      setSuccess(`${product.name} saved.`);
    } catch (saveError) {
      setError(formatCallableError(saveError));
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(product: Product) {
    setError(null);
    setSuccess(null);
    try {
      await callAdminFunction(
        'setProductActive',
        { productId: product.id, isActive: !product.isActive }
      );
      await onChanged();
      setSuccess(`${product.name} marked ${product.isActive ? 'inactive' : 'active'}.`);
    } catch (changeError) {
      setError(formatCallableError(changeError));
    }
  }

  async function handleUpload(file: File | undefined) {
    if (!file) return;
    setError(null);
    setUploadingImage(true);
    try {
      const uploaded = await uploadProductImage(file);
      const lines = draft.imageUrls.split('\n').map((line) => line.trim()).filter(Boolean);
      setDraft((current) => ({
        ...current,
        imageUrls: [...lines, uploaded.secureUrl].join('\n'),
      }));
      setCloudinaryIds((current) => ({
        ...current,
        [uploaded.secureUrl]: uploaded.publicId,
      }));
      setSuccess('Image uploaded to Cloudinary and added to the product.');
    } catch (uploadError) {
      setError(formatCallableError(uploadError));
    } finally {
      setUploadingImage(false);
    }
  }

  return (
    <div className="page-content">
      <header className="page-heading">
        <div>
          <p className="eyebrow">CATALOG MANAGEMENT</p>
          <h1>Products</h1>
          <p className="muted">Update product details, availability, and inventory.</p>
        </div>
        <button className="primary-button" onClick={() => openForm()}>Add product</button>
      </header>

      {error && <p className="inline-error" role="alert">{error}</p>}
      {success && <p className="inline-success" role="status">{success}</p>}

      <section className="panel catalog-panel">
        <div className="filter-bar">
          <label className="search-field">
            <span className="sr-only">Search products</span>
            <input
              type="search"
              placeholder="Search name, brand, SKU or ID"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <label>
            <span className="sr-only">Filter by category</span>
            <select value={category} onChange={(event) => setCategory(event.target.value)}>
              <option value="all">All categories</option>
              {PRODUCT_CATEGORY_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
          <span className="result-count">{filteredProducts.length} products</span>
        </div>

        {filteredProducts.length === 0 ? (
          <div className="empty-state">
            <strong>No products found</strong>
            <span>Try a different search or add a new product to the catalog.</span>
          </div>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th scope="col">Product</th>
                  <th scope="col">Category</th>
                  <th scope="col">Retail price</th>
                  <th scope="col">Stock</th>
                  <th scope="col">Availability</th>
                  <th scope="col"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {filteredProducts.map((product) => (
                  <tr key={product.id}>
                    <td>
                      <div className="product-cell">
                        <img
                          src={product.images[0]?.secureUrl || '/product-fallback.svg'}
                          alt=""
                          loading="lazy"
                          onError={(event) => {
                            event.currentTarget.src = '/product-fallback.svg';
                          }}
                        />
                        <span>
                          <strong>{product.name}</strong>
                          <small>{product.brand} · {product.sku}</small>
                        </span>
                      </div>
                    </td>
                    <td>{PRODUCT_CATEGORY_OPTIONS.find((item) => item.value === product.category)?.label ?? product.category}</td>
                    <td>{money(product.retailPrice.amountInPaise)}</td>
                    <td><span className={product.stockQuantity <= 5 ? 'stock-low' : ''}>{product.stockQuantity}</span></td>
                    <td>
                      <span className={`status-pill ${product.isActive ? 'status-active' : 'status-inactive'}`}>
                        {product.isActive ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td>
                      <div className="table-actions">
                        <button className="text-button" onClick={() => openForm(product)}>Edit</button>
                        <button className="text-button" onClick={() => void toggleActive(product)}>
                          {product.isActive ? 'Deactivate' : 'Activate'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {showForm && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !saving) setShowForm(false);
        }}>
          <section className="modal-card product-modal" role="dialog" aria-modal="true" aria-labelledby="product-form-title">
            <header className="modal-heading">
              <div>
                <p className="eyebrow">{editing ? 'EDIT CATALOG ITEM' : 'NEW CATALOG ITEM'}</p>
                <h2 id="product-form-title">{editing ? 'Update product' : 'Add product'}</h2>
              </div>
              <button className="icon-button" aria-label="Close dialog" disabled={saving} onClick={() => setShowForm(false)}>×</button>
            </header>
            <form className="product-form" onSubmit={(event) => void saveProduct(event)}>
              <div className="form-grid">
                <label>Product ID
                  <input value={draft.id} onChange={(event) => setDraft({ ...draft, id: event.target.value })} required disabled={Boolean(editing)} />
                </label>
                <label>SKU
                  <input value={draft.sku} onChange={(event) => setDraft({ ...draft, sku: event.target.value })} required />
                </label>
                <label>Product name
                  <input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} required />
                </label>
                <label>Brand
                  <input value={draft.brand} onChange={(event) => setDraft({ ...draft, brand: event.target.value })} required />
                </label>
                <label>Category
                  <select value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value as ProductCategory })}>
                    {PRODUCT_CATEGORY_OPTIONS.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
                  </select>
                </label>
                <label>URL slug
                  <input value={draft.slug} onChange={(event) => setDraft({ ...draft, slug: event.target.value })} placeholder="Generated from product name" />
                </label>
                <label>Retail price (INR)
                  <input type="number" min="0.01" step="0.01" value={draft.priceRupees} onChange={(event) => setDraft({ ...draft, priceRupees: event.target.value })} required />
                </label>
                <label>Stock quantity
                  <input type="number" min="0" step="1" value={draft.stockQuantity} onChange={(event) => setDraft({ ...draft, stockQuantity: event.target.value })} required />
                </label>
                <label>Rating (0–5)
                  <input type="number" min="0" max="5" step="0.1" value={draft.rating} onChange={(event) => setDraft({ ...draft, rating: event.target.value })} required />
                </label>
                <label>Review count
                  <input type="number" min="0" step="1" value={draft.reviewCount} onChange={(event) => setDraft({ ...draft, reviewCount: event.target.value })} required />
                </label>
              </div>
              <label>Description
                <textarea rows={3} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} required />
              </label>
              <label>Product image URLs (one HTTPS URL per line)
                <textarea rows={3} value={draft.imageUrls} onChange={(event) => setDraft({ ...draft, imageUrls: event.target.value })} required />
              </label>
              <label className="upload-field">Upload a product image to Cloudinary
                <input type="file" accept="image/*" disabled={uploadingImage} onChange={(event) => {
                  void handleUpload(event.target.files?.[0]);
                  event.target.value = '';
                }} />
                <small>{uploadingImage ? 'Uploading image...' : 'Uploads use a short-lived signature from a protected Firebase Function.'}</small>
              </label>
              <label>Specifications (one “Label: value” per line)
                <textarea rows={4} value={draft.specifications} onChange={(event) => setDraft({ ...draft, specifications: event.target.value })} required />
              </label>
              <label className="checkbox-label">
                <input type="checkbox" checked={draft.isActive} onChange={(event) => setDraft({ ...draft, isActive: event.target.checked })} />
                Product is available in the catalog
              </label>
              {error && <p className="inline-error" role="alert">{error}</p>}
              <footer className="modal-actions">
                <button type="button" className="secondary-button" disabled={saving} onClick={() => setShowForm(false)}>Cancel</button>
                <button className="primary-button" disabled={saving || uploadingImage}>
                  {saving ? 'Saving...' : 'Save product'}
                </button>
              </footer>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
