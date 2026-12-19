import { useMemo, useState } from 'react';

import type { Order, PaymentRecord, ServiceBooking } from '@califnco/shared';

import { callAdminFunction } from '../admin-api';
import { formatCallableError } from '../errors';

type OperationsMode = 'orders' | 'services';

interface OperationsProps {
  mode: OperationsMode;
  orders: Order[];
  bookings: ServiceBooking[];
  payments: PaymentRecord[];
  onChanged(): Promise<void>;
}

function money(amountInPaise: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amountInPaise / 100);
}

function nextOrderStatus(status: Order['status']): Order['status'] | null {
  const transitions: Partial<Record<Order['status'], Order['status']>> = {
    pending: 'confirmed',
    confirmed: 'processing',
    processing: 'shipped',
    shipped: 'delivered',
  };
  return transitions[status] ?? null;
}

function nextBookingStatuses(status: ServiceBooking['status']): ServiceBooking['status'][] {
  const transitions: Record<ServiceBooking['status'], ServiceBooking['status'][]> = {
    requested: ['confirmed', 'cancelled'],
    confirmed: ['in-progress', 'cancelled'],
    'in-progress': ['completed', 'cancelled'],
    completed: [],
    cancelled: [],
  };
  return transitions[status];
}

export function Operations({ mode, orders, bookings, payments, onChanged }: OperationsProps) {
  const [search, setSearch] = useState('');
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const filteredOrders = useMemo(() => {
    const term = search.trim().toLowerCase();
    return orders.filter((order) =>
      !term ||
      [order.orderNumber, order.id, order.buyerId, ...order.lines.map((line) => line.productName)]
        .some((value) => value.toLowerCase().includes(term))
    );
  }, [orders, search]);

  const filteredBookings = useMemo(() => {
    const term = search.trim().toLowerCase();
    return bookings.filter((booking) =>
      !term ||
      [booking.id, booking.customerId, booking.serviceType, booking.address.city, booking.contactName ?? '']
        .some((value) => value.toLowerCase().includes(term))
    );
  }, [bookings, search]);

  async function changeOrderStatus(order: Order, status: Order['status']) {
    setError(null);
    setSuccess(null);
    setPendingId(order.id);
    try {
      await callAdminFunction('updateOrderStatus', { orderId: order.id, status });
      await onChanged();
      setSuccess(`Order ${order.orderNumber} moved to ${status}.`);
    } catch (changeError) {
      setError(formatCallableError(changeError));
    } finally {
      setPendingId(null);
    }
  }

  async function cancelUnpaidOrder(order: Order) {
    setError(null);
    setSuccess(null);
    setPendingId(order.id);
    try {
      await callAdminFunction('cancelUnpaidOrder', { orderId: order.id });
      await onChanged();
      setSuccess(`Unpaid order ${order.orderNumber} cancelled.`);
    } catch (changeError) {
      setError(formatCallableError(changeError));
    } finally {
      setPendingId(null);
    }
  }

  async function changeBookingStatus(booking: ServiceBooking, status: ServiceBooking['status']) {
    setError(null);
    setSuccess(null);
    setPendingId(booking.id);
    try {
      await callAdminFunction(
        'updateServiceBookingStatus',
        { bookingId: booking.id, status }
      );
      await onChanged();
      setSuccess(`Service booking moved to ${status}.`);
    } catch (changeError) {
      setError(formatCallableError(changeError));
    } finally {
      setPendingId(null);
    }
  }

  const pageTitle = mode === 'orders' ? 'Orders' : 'Services & payments';
  return (
    <div className="page-content">
      <header className="page-heading">
        <div>
          <p className="eyebrow">{mode === 'orders' ? 'FULFILLMENT' : 'CUSTOMER CARE'}</p>
          <h1>{pageTitle}</h1>
          <p className="muted">
            {mode === 'orders'
              ? 'Review payment state and move paid orders through fulfillment.'
              : 'Manage installation and maintenance requests, and inspect payment records.'}
          </p>
        </div>
        <span className="date-chip">
          {mode === 'orders' ? `${orders.length} orders` : `${bookings.length} bookings`}
        </span>
      </header>

      {error && <p className="inline-error" role="alert">{error}</p>}
      {success && <p className="inline-success" role="status">{success}</p>}

      {mode === 'orders' ? (
        <section className="panel">
          <div className="filter-bar">
            <label className="search-field">
              <span className="sr-only">Search orders</span>
              <input
                type="search"
                placeholder="Search order number, buyer or product"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <span className="result-count">{filteredOrders.length} shown</span>
          </div>
          {filteredOrders.length === 0 ? (
            <div className="empty-state"><strong>No orders found</strong><span>New orders appear after checkout.</span></div>
          ) : (
            <div className="order-list">
              {filteredOrders.map((order) => {
                const next = nextOrderStatus(order.status);
                const cancellable =
                  order.payment.status === 'pending' &&
                  ['pending', 'confirmed'].includes(order.status);
                return (
                  <article className="order-card" key={order.id}>
                    <div className="order-card-heading">
                      <div>
                        <strong>{order.orderNumber}</strong>
                        <span>{new Date(order.createdAt).toLocaleString()} · {order.buyerRole}</span>
                      </div>
                      <span className={`status-pill status-${order.status}`}>{order.status}</span>
                    </div>
                    <div className="order-lines">
                      {order.lines.map((line) => (
                        <div className="order-line" key={line.productId}>
                          <span>{line.productName} <small>× {line.quantity}</small></span>
                          <strong>{money(line.lineTotal.amountInPaise)}</strong>
                        </div>
                      ))}
                    </div>
                    <div className="order-card-footer">
                      <div className="payment-summary">
                        <span>Total <strong>{money(order.total.amountInPaise)}</strong></span>
                        <span>Payment <b className={`status-pill status-${order.payment.status}`}>{order.payment.status}</b></span>
                      </div>
                      <div className="table-actions">
                        {next && (
                          <button
                            className="primary-button small-button"
                            disabled={pendingId === order.id || order.payment.status !== 'paid'}
                            title={order.payment.status !== 'paid' ? 'Payment must be verified before fulfillment.' : undefined}
                            onClick={() => void changeOrderStatus(order, next)}
                          >
                            {pendingId === order.id ? 'Updating...' : `Mark ${next}`}
                          </button>
                        )}
                        {cancellable && (
                          <button
                            className="secondary-button small-button danger-action"
                            disabled={pendingId === order.id}
                            onClick={() => void cancelUnpaidOrder(order)}
                          >
                            Cancel unpaid
                          </button>
                        )}
                      </div>
                    </div>
                    <details className="order-details">
                      <summary>Delivery details</summary>
                      <p>
                        {order.shippingAddress.recipientName} · {order.shippingAddress.phoneNumber}<br />
                        {order.shippingAddress.addressLine1}, {order.shippingAddress.locality}, {order.shippingAddress.city}, {order.shippingAddress.state} {order.shippingAddress.postalCode}
                      </p>
                    </details>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      ) : (
        <>
          <section className="panel">
            <div className="panel-heading">
              <div><p className="eyebrow">SERVICE REQUESTS</p><h2>Bookings</h2></div>
              <label className="compact-search">
                <span className="sr-only">Search bookings</span>
                <input type="search" placeholder="Search bookings" value={search} onChange={(event) => setSearch(event.target.value)} />
              </label>
            </div>
            {filteredBookings.length === 0 ? (
              <div className="empty-state"><strong>No service bookings found</strong><span>Customer requests will appear here.</span></div>
            ) : (
              <div className="table-scroll">
                <table>
                  <thead><tr><th scope="col">Booking</th><th scope="col">Requested service</th><th scope="col">Address</th><th scope="col">Status</th><th scope="col">Update</th></tr></thead>
                  <tbody>
                    {filteredBookings.map((booking) => (
                      <tr key={booking.id}>
                        <td><strong>{booking.contactName || booking.customerId}</strong><small className="table-subline">{booking.contactPhone || booking.customerId}</small></td>
                        <td><strong>{booking.serviceType}</strong><small className="table-subline">{booking.scheduledDate || 'No requested date'} · {booking.timeSlot || 'No time selected'}</small></td>
                        <td>{booking.address.addressLine1}, {booking.address.city}</td>
                        <td><span className={`status-pill status-${booking.status}`}>{booking.status}</span></td>
                        <td>
                          <div className="table-actions">
                            {nextBookingStatuses(booking.status).map((next) => (
                              <button
                                key={next}
                                className={`text-button ${next === 'cancelled' ? 'danger-action' : ''}`}
                                disabled={pendingId === booking.id}
                                onClick={() => void changeBookingStatus(booking, next)}
                              >
                                {pendingId === booking.id ? 'Updating...' : next}
                              </button>
                            ))}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="panel payment-panel">
            <div className="panel-heading">
              <div><p className="eyebrow">RAZORPAY</p><h2>Payment records</h2></div>
              <span className="result-count">{payments.length} records</span>
            </div>
            {payments.length === 0 ? (
              <p className="empty-note">Payment records are created when an order is submitted.</p>
            ) : (
              <div className="table-scroll">
                <table>
                  <thead><tr><th scope="col">Payment</th><th scope="col">Order</th><th scope="col">Amount</th><th scope="col">Provider</th><th scope="col">Status</th><th scope="col">Updated</th></tr></thead>
                  <tbody>
                    {payments.map((payment) => (
                      <tr key={payment.id}>
                        <td><strong>{payment.id}</strong></td>
                        <td>{payment.orderId}</td>
                        <td>{money(payment.amount.amountInPaise)}</td>
                        <td>{payment.provider}</td>
                        <td><span className={`status-pill status-${payment.status}`}>{payment.status}</span></td>
                        <td>{new Date(payment.updatedAt).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="security-note">Payment status is written only after trusted backend verification.</p>
          </section>
        </>
      )}
    </div>
  );
}
