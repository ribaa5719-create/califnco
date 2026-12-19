import type { Order } from '@califnco/shared';

export type PaymentFlowStatus = 'pending' | 'paid' | 'terminal-failure';

export type PaymentOrderState = Pick<Order, 'status'> & {
  payment: Pick<Order['payment'], 'status'>;
};

export function getPaymentFlowStatus(order: PaymentOrderState | null): PaymentFlowStatus {
  if (!order) {
    return 'pending';
  }
  if (order.payment.status === 'paid') {
    return 'paid';
  }
  if (order.status === 'cancelled' && order.payment.status === 'failed') {
    return 'terminal-failure';
  }
  return 'pending';
}

export function getPaymentFlowStatusAfterBrowserReturn(
  _browserResult: { type: string },
  order: PaymentOrderState | null
): PaymentFlowStatus {
  return getPaymentFlowStatus(order);
}
