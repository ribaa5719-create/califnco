import type { Order, Product, ServiceBooking, UserProfile } from '@califnco/shared';

interface OverviewProps {
  products: Product[];
  orders: Order[];
  users: UserProfile[];
  bookings: ServiceBooking[];
  onNavigate(section: string): void;
}

function money(amountInPaise: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amountInPaise / 100);
}

export function Overview({
  products,
  orders,
  users,
  bookings,
  onNavigate,
}: OverviewProps) {
  const pendingOrders = orders.filter((order) => order.status === 'pending').length;
  const pendingDealers = users.filter(
    (user) => user.requestedRole === 'dealer' && user.dealerStatus === 'pending'
  ).length;
  const lowStock = products.filter(
    (product) => product.isActive && product.stockQuantity > 0 && product.stockQuantity <= 5
  ).length;
  const paidRevenue = orders
    .filter((order) => order.payment.status === 'paid')
    .reduce((sum, order) => sum + order.total.amountInPaise, 0);

  return (
    <div className="page-content">
      <header className="page-heading">
        <div>
          <p className="eyebrow">STORE OVERVIEW</p>
          <h1>Good business starts with clear visibility.</h1>
          <p className="muted">A live view of products, orders, and service requests.</p>
        </div>
        <span className="date-chip">{new Date().toLocaleDateString('en-IN', {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        })}</span>
      </header>

      <section className="metric-grid" aria-label="Store metrics">
        <article className="metric-card">
          <span className="metric-label">Active products</span>
          <strong>{products.filter((product) => product.isActive).length}</strong>
          <button className="text-button" onClick={() => onNavigate('Products')}>Manage catalog</button>
        </article>
        <article className="metric-card">
          <span className="metric-label">Orders to review</span>
          <strong>{pendingOrders}</strong>
          <button className="text-button" onClick={() => onNavigate('Orders')}>Open orders</button>
        </article>
        <article className="metric-card">
          <span className="metric-label">Paid order value</span>
          <strong>{money(paidRevenue)}</strong>
          <button className="text-button" onClick={() => onNavigate('Services & payments')}>View payments</button>
        </article>
        <article className="metric-card">
          <span className="metric-label">Dealer reviews</span>
          <strong>{pendingDealers}</strong>
          <button className="text-button" onClick={() => onNavigate('Customers & dealers')}>Review accounts</button>
        </article>
      </section>

      <section className="overview-grid">
        <article className="panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">OPERATIONS</p>
              <h2>Recent orders</h2>
            </div>
            <button className="text-button" onClick={() => onNavigate('Orders')}>See all</button>
          </div>
          {orders.length === 0 ? (
            <p className="empty-note">Orders will appear here after customers check out.</p>
          ) : (
            <div className="compact-list">
              {orders.slice(0, 5).map((order) => (
                <div className="compact-row" key={order.id}>
                  <div>
                    <strong>{order.orderNumber}</strong>
                    <span>{order.lines.length} items · {new Date(order.createdAt).toLocaleDateString()}</span>
                  </div>
                  <div className="row-end">
                    <strong>{money(order.total.amountInPaise)}</strong>
                    <span className={`status-pill status-${order.status}`}>{order.status}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </article>

        <article className="panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">CUSTOMER CARE</p>
              <h2>Service bookings</h2>
            </div>
            <button className="text-button" onClick={() => onNavigate('Services & payments')}>Manage</button>
          </div>
          <div className="service-summary">
            <strong>{bookings.filter((booking) => booking.status === 'requested').length}</strong>
            <span>requests waiting for review</span>
          </div>
          {bookings.slice(0, 4).map((booking) => (
            <div className="compact-row service-row" key={booking.id}>
              <div>
                <strong>{booking.serviceType}</strong>
                <span>{booking.scheduledDate || 'Date not set'} · {booking.address.city}</span>
              </div>
              <span className={`status-pill status-${booking.status}`}>{booking.status}</span>
            </div>
          ))}
          {bookings.length === 0 && (
            <p className="empty-note">No service bookings have been submitted.</p>
          )}
        </article>
      </section>

      <section className="notice-strip">
        <div>
          <strong>{lowStock} low-stock products</strong>
          <span>Keep popular purifier essentials available for customers.</span>
        </div>
        <button className="secondary-button" onClick={() => onNavigate('Products')}>Review stock</button>
      </section>
    </div>
  );
}
