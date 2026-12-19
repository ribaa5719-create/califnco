import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { doc, getDoc } from 'firebase/firestore';

import type { DealerWholesalePrice, Product, UserProfile } from '@califnco/shared';

import { callAdminFunction } from '../admin-api';
import { formatCallableError } from '../errors';
import { firestore } from '../firebase-services';

interface DealerPricingProps {
  products: Product[];
  users: UserProfile[];
  onChanged(): Promise<void>;
}

export function DealerPricing({ products, users, onChanged }: DealerPricingProps) {
  const dealers = useMemo(
    () => users.filter((user) => user.role === 'dealer' && user.dealerStatus === 'approved'),
    [users]
  );
  const availableProducts = useMemo(
    () => products.filter((product) => product.isActive),
    [products]
  );
  const [dealerId, setDealerId] = useState('');
  const [productId, setProductId] = useState('');
  const [priceRupees, setPriceRupees] = useState('');
  const [minimumOrderQuantity, setMinimumOrderQuantity] = useState('1');
  const [currentPrice, setCurrentPrice] = useState<DealerWholesalePrice | null>(null);
  const [loadingPrice, setLoadingPrice] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!dealerId || !productId) {
      setCurrentPrice(null);
      setPriceRupees('');
      return;
    }
    let active = true;
    setLoadingPrice(true);
    setError(null);
    void getDoc(doc(firestore, 'dealerPrices', dealerId, 'products', productId))
      .then((snapshot) => {
        if (!active) return;
        if (!snapshot.exists()) {
          setCurrentPrice(null);
          setPriceRupees('');
          setMinimumOrderQuantity('1');
          return;
        }
        const price = snapshot.data() as DealerWholesalePrice;
        setCurrentPrice(price);
        setPriceRupees(String(price.unitPrice.amountInPaise / 100));
        setMinimumOrderQuantity(String(price.minimumOrderQuantity));
      })
      .catch((loadError: unknown) => {
        if (active) setError(formatCallableError(loadError));
      })
      .finally(() => {
        if (active) setLoadingPrice(false);
      });
    return () => {
      active = false;
    };
  }, [dealerId, productId]);

  const selectedProduct = availableProducts.find((product) => product.id === productId);
  const selectedDealer = dealers.find((dealer) => dealer.uid === dealerId);

  async function savePrice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);
    const rupees = Number(priceRupees);
    const minimum = Number(minimumOrderQuantity);
    if (!dealerId || !productId || !Number.isFinite(rupees) || rupees < 0 || !Number.isSafeInteger(minimum) || minimum < 1) {
      setError('Choose an approved dealer and product, then enter a valid price and minimum quantity.');
      return;
    }

    setSaving(true);
    try {
      await callAdminFunction('setDealerPrice', {
        dealerId,
        productId,
        unitPrice: { amountInPaise: Math.round(rupees * 100), currency: 'INR' },
        minimumOrderQuantity: minimum,
      });
      setCurrentPrice({
        productId,
        dealerId,
        unitPrice: { amountInPaise: Math.round(rupees * 100), currency: 'INR' },
        minimumOrderQuantity: minimum,
        updatedAt: new Date().toISOString(),
      });
      setSuccess('Dealer price saved securely.');
      await onChanged();
    } catch (saveError) {
      setError(formatCallableError(saveError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page-content">
      <header className="page-heading">
        <div>
          <p className="eyebrow">WHOLESALE CONTROLS</p>
          <h1>Dealer pricing</h1>
          <p className="muted">Set dealer-specific prices and minimum order quantities.</p>
        </div>
        <span className="date-chip">{dealers.length} approved dealers</span>
      </header>

      <section className="pricing-layout">
        <article className="panel pricing-panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">PRICE ASSIGNMENT</p>
              <h2>Wholesale price</h2>
            </div>
            <span className="secure-tag">Server validated</span>
          </div>
          {error && <p className="inline-error" role="alert">{error}</p>}
          {success && <p className="inline-success" role="status">{success}</p>}
          <form className="stack-form" onSubmit={(event) => void savePrice(event)}>
            <label>Approved dealer
              <select value={dealerId} onChange={(event) => setDealerId(event.target.value)} required>
                <option value="">Select dealer</option>
                {dealers.map((dealer) => (
                  <option value={dealer.uid} key={dealer.uid}>
                    {dealer.displayName || dealer.email || dealer.uid}
                  </option>
                ))}
              </select>
            </label>
            <label>Product
              <select value={productId} onChange={(event) => setProductId(event.target.value)} required>
                <option value="">Select product</option>
                {availableProducts.map((product) => (
                  <option value={product.id} key={product.id}>
                    {product.name} · {product.id}
                  </option>
                ))}
              </select>
            </label>
            {selectedProduct && (
              <div className="price-reference">
                <span>Retail price</span>
                <strong>₹{(selectedProduct.retailPrice.amountInPaise / 100).toLocaleString('en-IN')}</strong>
              </div>
            )}
            {loadingPrice && <p className="muted">Loading current dealer price...</p>}
            <label>Dealer unit price (INR)
              <input
                type="number"
                min="0"
                step="0.01"
                value={priceRupees}
                onChange={(event) => setPriceRupees(event.target.value)}
                required
              />
            </label>
            <label>Minimum order quantity
              <input
                type="number"
                min="1"
                step="1"
                value={minimumOrderQuantity}
                onChange={(event) => setMinimumOrderQuantity(event.target.value)}
                required
              />
            </label>
            <button className="primary-button" disabled={saving || loadingPrice || dealers.length === 0 || availableProducts.length === 0}>
              {saving ? 'Saving price...' : currentPrice ? 'Update dealer price' : 'Set dealer price'}
            </button>
          </form>
        </article>
        <aside className="panel pricing-aside">
          <div className="notice-icon">i</div>
          <h2>Pricing stays private</h2>
          <p>
            Dealer prices are stored under the individual dealer account. Approved dealers can
            read only their own prices; customers cannot read wholesale records.
          </p>
          <div className="price-reference">
            <span>Selected dealer</span>
            <strong>{selectedDealer?.displayName || selectedDealer?.email || 'None selected'}</strong>
          </div>
          <div className="price-reference">
            <span>Selected product</span>
            <strong>{selectedProduct?.name || 'None selected'}</strong>
          </div>
          {dealers.length === 0 && (
            <p className="empty-note">Approve a dealer account before assigning wholesale pricing.</p>
          )}
        </aside>
      </section>
    </div>
  );
}
