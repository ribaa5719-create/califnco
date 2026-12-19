import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  getPaymentFlowStatus,
  getPaymentFlowStatusAfterBrowserReturn,
  type PaymentOrderState,
} from './browser-flow';

const pendingOrder: PaymentOrderState = {
  status: 'pending',
  payment: { status: 'pending' },
};

test('browser dismissal and retryable payment attempts remain pending', () => {
  for (const browserResult of [{ type: 'cancel' }, { type: 'dismiss' }, { type: 'opened' }]) {
    assert.equal(
      getPaymentFlowStatusAfterBrowserReturn(browserResult, pendingOrder),
      'pending'
    );
  }
});

test('only Firestore paid or terminal order state changes the payment flow status', () => {
  assert.equal(
    getPaymentFlowStatus({ status: 'pending', payment: { status: 'paid' } }),
    'paid'
  );
  assert.equal(
    getPaymentFlowStatus({ status: 'cancelled', payment: { status: 'failed' } }),
    'terminal-failure'
  );
  assert.equal(
    getPaymentFlowStatus({ status: 'pending', payment: { status: 'failed' } }),
    'pending'
  );
});
