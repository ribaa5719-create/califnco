import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';

const projectId = 'demo-califnco-rules';
let testEnvironment;

before(async () => {
  const rules = await readFile(new URL('../firestore.rules', import.meta.url), 'utf8');
  testEnvironment = await initializeTestEnvironment({
    projectId,
    firestore: { rules },
  });

  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const firestore = context.firestore();
    await Promise.all([
      setDoc(doc(firestore, 'products', 'active-product'), {
        isActive: true,
        category: 'ro-water-purifier',
      }),
      setDoc(doc(firestore, 'products', 'inactive-product'), {
        isActive: false,
        category: 'ro-water-purifier',
      }),
      setDoc(doc(firestore, 'users', 'customer-1'), {
        uid: 'customer-1',
        role: 'customer',
        requestedRole: 'customer',
        dealerStatus: 'not-requested',
        displayName: 'Customer',
      }),
      setDoc(doc(firestore, 'users', 'customer-2'), {
        uid: 'customer-2',
        role: 'customer',
        requestedRole: 'customer',
        dealerStatus: 'not-requested',
        displayName: 'Other customer',
      }),
      setDoc(doc(firestore, 'users', 'dealer-1'), {
        uid: 'dealer-1',
        role: 'dealer',
        requestedRole: 'dealer',
        dealerStatus: 'approved',
        displayName: 'Dealer',
      }),
      setDoc(doc(firestore, 'orders', 'customer-order'), {
        buyerId: 'customer-1',
        createdAt: '2026-01-01T00:00:00.000Z',
      }),
      setDoc(doc(firestore, 'orders', 'other-order'), {
        buyerId: 'customer-2',
        createdAt: '2026-01-01T00:00:00.000Z',
      }),
      setDoc(doc(firestore, 'payments', 'customer-payment'), {
        buyerId: 'customer-1',
        createdAt: '2026-01-01T00:00:00.000Z',
      }),
      setDoc(doc(firestore, 'serviceBookings', 'customer-booking'), {
        customerId: 'customer-1',
        createdAt: '2026-01-01T00:00:00.000Z',
      }),
      setDoc(doc(firestore, 'serviceBookings', 'other-booking'), {
        customerId: 'customer-2',
        createdAt: '2026-01-01T00:00:00.000Z',
      }),
      setDoc(doc(firestore, 'dealerPrices', 'dealer-1', 'products', 'active-product'), {
        productId: 'active-product',
        unitPrice: { amountInPaise: 10000, currency: 'INR' },
      }),
      setDoc(doc(firestore, 'dealerPrices', 'dealer-2', 'products', 'active-product'), {
        productId: 'active-product',
        unitPrice: { amountInPaise: 9000, currency: 'INR' },
      }),
      setDoc(doc(firestore, 'dealerPrices', 'active-product'), {
        productId: 'active-product',
        unitPrice: { amountInPaise: 8000, currency: 'INR' },
        minimumOrderQuantity: 2,
      }),
    ]);
  });
});

after(async () => {
  await testEnvironment?.cleanup();
});

test('active products are publicly readable; inactive products are not', async () => {
  const firestore = testEnvironment.unauthenticatedContext().firestore();
  await assertSucceeds(getDoc(doc(firestore, 'products', 'active-product')));
  await assertSucceeds(
    getDocs(query(collection(firestore, 'products'), where('isActive', '==', true)))
  );
  await assertSucceeds(
    getDocs(query(
      collection(firestore, 'products'),
      where('category', '==', 'ro-water-purifier'),
      where('isActive', '==', true)
    ))
  );
  await assertFails(
    getDocs(query(collection(firestore, 'products'), where('category', '==', 'ro-water-purifier')))
  );
  await assertFails(getDoc(doc(firestore, 'products', 'inactive-product')));
});

test('only an approved dealer can read that dealer’s prices', async () => {
  const approvedDealer = testEnvironment
    .authenticatedContext('dealer-1', { role: 'dealer', dealerApproved: true })
    .firestore();
  const anotherDealer = testEnvironment
    .authenticatedContext('dealer-2', { role: 'dealer', dealerApproved: true })
    .firestore();
  const pendingDealer = testEnvironment
    .authenticatedContext('customer-1', { role: 'dealer', dealerApproved: false })
    .firestore();
  const unauthenticated = testEnvironment.unauthenticatedContext().firestore();
  const customer = testEnvironment
    .authenticatedContext('customer-1', { role: 'customer' })
    .firestore();
  const ownPrice = doc(
    approvedDealer,
    'dealerPrices',
    'dealer-1',
    'products',
    'active-product'
  );

  await assertSucceeds(getDoc(ownPrice));
  await assertFails(
    getDoc(doc(anotherDealer, 'dealerPrices', 'dealer-1', 'products', 'active-product'))
  );
  await assertFails(
    getDoc(doc(pendingDealer, 'dealerPrices', 'customer-1', 'products', 'active-product'))
  );
  await assertFails(
    getDoc(doc(unauthenticated, 'dealerPrices', 'dealer-1', 'products', 'active-product'))
  );
  await assertFails(getDoc(doc(approvedDealer, 'dealerPrices', 'active-product')));
  await assertFails(getDoc(doc(customer, 'dealerPrices', 'active-product')));
  await assertFails(
    getDocs(collection(approvedDealer, 'dealerPrices'))
  );
  await assertSucceeds(
    getDocs(collection(approvedDealer, 'dealerPrices', 'dealer-1', 'products'))
  );
});

test('customers can read only their own order and cannot write orders or prices', async () => {
  const customer = testEnvironment
    .authenticatedContext('customer-1', { role: 'customer' })
    .firestore();
  await assertSucceeds(getDoc(doc(customer, 'users', 'customer-1')));
  await assertFails(
    updateDoc(doc(customer, 'users', 'customer-1'), { role: 'admin' })
  );
  await assertSucceeds(getDoc(doc(customer, 'orders', 'customer-order')));
  await assertFails(getDoc(doc(customer, 'orders', 'other-order')));
  await assertSucceeds(
    getDocs(query(collection(customer, 'orders'), where('buyerId', '==', 'customer-1')))
  );
  await assertFails(getDocs(collection(customer, 'orders')));
  await assertFails(
    setDoc(doc(customer, 'orders', 'forged-order'), { buyerId: 'customer-1' })
  );
  await assertFails(
    updateDoc(doc(customer, 'dealerPrices', 'dealer-1', 'products', 'active-product'), {
      unitPrice: { amountInPaise: 1, currency: 'INR' },
    })
  );
});

test('customers can query only their own payments and service bookings', async () => {
  const customer = testEnvironment
    .authenticatedContext('customer-1', { role: 'customer' })
    .firestore();
  await assertSucceeds(
    getDocs(query(collection(customer, 'payments'), where('buyerId', '==', 'customer-1')))
  );
  await assertFails(getDocs(collection(customer, 'payments')));
  await assertSucceeds(
    getDocs(
      query(
        collection(customer, 'serviceBookings'),
        where('customerId', '==', 'customer-1')
      )
    )
  );
  await assertFails(getDocs(collection(customer, 'serviceBookings')));
});

test('profile access is scoped to the auth UID, with admin read access', async () => {
  const customerId = 'new-customer';
  const customer = testEnvironment.authenticatedContext(customerId).firestore();
  const ownProfile = doc(customer, 'users', customerId);

  await assertSucceeds(getDoc(ownProfile));
  await assertSucceeds(
    setDoc(ownProfile, {
      uid: customerId,
      role: 'customer',
      requestedRole: 'customer',
      dealerStatus: 'not-requested',
      displayName: 'New customer',
    })
  );
  await assertSucceeds(getDoc(ownProfile));
  await assertFails(getDoc(doc(customer, 'users', 'customer-2')));
  await assertFails(getDocs(collection(customer, 'users')));
  await assertFails(
    getDoc(doc(testEnvironment.unauthenticatedContext().firestore(), 'users', customerId))
  );
  await assertFails(
    setDoc(doc(customer, 'users', 'different-document-id'), {
      uid: customerId,
      role: 'customer',
      requestedRole: 'customer',
      dealerStatus: 'not-requested',
    })
  );

  const dealer = testEnvironment
    .authenticatedContext('dealer-1', { role: 'dealer', dealerApproved: true })
    .firestore();
  await assertSucceeds(getDoc(doc(dealer, 'users', 'dealer-1')));
  await assertFails(getDoc(doc(dealer, 'users', 'customer-1')));
  await assertFails(getDocs(collection(dealer, 'users')));

  const admin = testEnvironment
    .authenticatedContext('admin-1', { role: 'admin' })
    .firestore();
  await assertSucceeds(getDoc(doc(admin, 'dealerPrices', 'active-product')));
  await assertSucceeds(getDocs(collection(admin, 'dealerPrices')));
  await assertSucceeds(getDoc(doc(admin, 'users', 'customer-1')));
  await assertSucceeds(getDoc(doc(admin, 'users', 'dealer-1')));
  for (const [collectionName, orderField] of [
    ['products', 'updatedAt'],
    ['users', 'createdAt'],
    ['orders', 'createdAt'],
    ['payments', 'createdAt'],
    ['serviceBookings', 'createdAt'],
  ]) {
    await assertSucceeds(
      getDocs(query(collection(admin, collectionName), orderBy(orderField, 'desc'), limit(300)))
    );
  }
});

test('customers can write their own cart but not another user’s cart', async () => {
  const customer = testEnvironment
    .authenticatedContext('customer-1', { role: 'customer' })
    .firestore();
  await assertSucceeds(
    setDoc(doc(customer, 'carts', 'customer-1'), {
      userId: 'customer-1',
      lines: [],
      updatedAt: new Date().toISOString(),
    })
  );
  await assertFails(
    setDoc(doc(customer, 'carts', 'customer-2'), {
      userId: 'customer-2',
      lines: [],
      updatedAt: new Date().toISOString(),
    })
  );
});
