import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import {
  getIdTokenResult,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from 'firebase/auth';

import type {
  Order,
  PaymentRecord,
  Product,
  ServiceBooking,
  UserProfile,
} from '@califnco/shared';

import { formatCallableError } from './errors';
import { auth, authPersistence } from './firebase';
import { SignIn } from './components/SignIn';

const DealerPricing = lazy(() =>
  import('./pages/DealerPricing').then((module) => ({ default: module.DealerPricing }))
);
const Operations = lazy(() =>
  import('./pages/Operations').then((module) => ({ default: module.Operations }))
);
const Overview = lazy(() =>
  import('./pages/Overview').then((module) => ({ default: module.Overview }))
);
const People = lazy(() =>
  import('./pages/People').then((module) => ({ default: module.People }))
);
const Products = lazy(() =>
  import('./pages/Products').then((module) => ({ default: module.Products }))
);

type Section =
  | 'Overview'
  | 'Products'
  | 'Orders'
  | 'Customers & dealers'
  | 'Dealer pricing'
  | 'Services & payments';

interface AdminData {
  products: Product[];
  orders: Order[];
  users: UserProfile[];
  bookings: ServiceBooking[];
  payments: PaymentRecord[];
}

const navigation: Section[] = [
  'Overview',
  'Products',
  'Orders',
  'Customers & dealers',
  'Dealer pricing',
  'Services & payments',
];

const emptyData: AdminData = {
  products: [],
  orders: [],
  users: [],
  bookings: [],
  payments: [],
};

export function AdminApp() {
  const [status, setStatus] = useState<'loading' | 'signed-out' | 'checking' | 'authorized'>(
    'loading'
  );
  const [admin, setAdmin] = useState<User | null>(null);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [dataError, setDataError] = useState<string | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [data, setData] = useState<AdminData>(emptyData);
  const [section, setSection] = useState<Section>('Overview');

  const refresh = useCallback(async () => {
    setLoadingData(true);
    setDataError(null);
    try {
      const {
        loadOrders,
        loadPayments,
        loadProducts,
        loadServiceBookings,
        loadUsers,
      } = await import('./admin-api');
      const [products, orders, users, bookings, payments] = await Promise.all([
        loadProducts(),
        loadOrders(),
        loadUsers(),
        loadServiceBookings(),
        loadPayments(),
      ]);
      setData({ products, orders, users, bookings, payments });
    } catch (error) {
      setDataError(formatCallableError(error));
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        setAdmin(null);
        setStatus('signed-out');
        return;
      }

      setStatus('checking');
      try {
        const token = await getIdTokenResult(user);
        if (token.claims.role !== 'admin') {
          setLoginError('This account does not have administrator access.');
          await signOut(auth);
          setStatus('signed-out');
          return;
        }
        setAdmin(user);
        setStatus('authorized');
      } catch (error) {
        setLoginError(formatCallableError(error));
        await signOut(auth);
        setStatus('signed-out');
      }
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (status === 'authorized') {
      void refresh();
    }
  }, [status, refresh]);

  async function login(email: string, password: string) {
    setLoginError(null);
    setStatus('checking');
    try {
      await authPersistence;
      await signInWithEmailAndPassword(auth, email, password);
    } catch (error) {
      setStatus('signed-out');
      setLoginError(formatCallableError(error));
    }
  }

  async function logout() {
    await signOut(auth);
    setData(emptyData);
  }

  if (status === 'loading' || status === 'checking') {
    return (
      <main className="loading-screen">
        <div className="brand-mark">C</div>
        <p>{status === 'checking' ? 'Verifying administrator access...' : 'Loading secure workspace...'}</p>
      </main>
    );
  }

  if (status !== 'authorized' || !admin) {
    return <SignIn error={loginError} submitting={false} onSubmit={login} />;
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand-lockup" href="/" aria-label="Califnco Admin home">
          <span className="brand-mark">C</span>
          <span><strong>califnco</strong><small>ADMIN CONSOLE</small></span>
        </a>
        <p className="nav-caption">WORKSPACE</p>
        <nav aria-label="Admin sections">
          {navigation.map((item, index) => (
            <button
              className={`nav-item ${section === item ? 'nav-item-active' : ''}`}
              key={item}
              onClick={() => setSection(item)}
              aria-current={section === item ? 'page' : undefined}
            >
              <span className="nav-index">{String(index + 1).padStart(2, '0')}</span>
              {item}
            </button>
          ))}
        </nav>
        <div className="sidebar-footer">
          <span className="online-dot" />
          <span>Connected to Califnco Firebase</span>
        </div>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <div>
            <span className="breadcrumb">Califnco / </span>
            <strong>{section}</strong>
          </div>
          <div className="account-menu">
            <span className="avatar">{(admin.displayName || admin.email || 'A').slice(0, 1).toUpperCase()}</span>
            <span className="account-name">{admin.displayName || admin.email}</span>
            <button className="secondary-button small-button" onClick={() => void logout()}>
              Sign out
            </button>
          </div>
        </header>

        {dataError && (
          <div className="global-error" role="alert">
            <span>{dataError}</span>
            <button className="text-button" onClick={() => void refresh()}>Retry</button>
          </div>
        )}
        {loadingData && <div className="loading-bar" aria-label="Refreshing dashboard data" />}

        <main className="main-content">
          <Suspense fallback={<div className="loading-screen">Loading workspace section...</div>}>
            {section === 'Overview' && (
              <Overview
                products={data.products}
                orders={data.orders}
                users={data.users}
                bookings={data.bookings}
                onNavigate={(target) => setSection(target as Section)}
              />
            )}
            {section === 'Products' && (
              <Products products={data.products} onChanged={refresh} />
            )}
            {section === 'Orders' && (
              <Operations
                mode="orders"
                orders={data.orders}
                bookings={data.bookings}
                payments={data.payments}
                onChanged={refresh}
              />
            )}
            {section === 'Customers & dealers' && (
              <People users={data.users} onChanged={refresh} />
            )}
            {section === 'Dealer pricing' && (
              <DealerPricing products={data.products} users={data.users} onChanged={refresh} />
            )}
            {section === 'Services & payments' && (
              <Operations
                mode="services"
                orders={data.orders}
                bookings={data.bookings}
                payments={data.payments}
                onChanged={refresh}
              />
            )}
          </Suspense>
        </main>
      </div>
    </div>
  );
}
