import { useMemo, useState } from 'react';

import type { UserProfile } from '@califnco/shared';

import { callAdminFunction } from '../admin-api';
import { formatDate } from '../dates';
import { formatCallableError } from '../errors';

interface PeopleProps {
  users: UserProfile[];
  onChanged(): Promise<void>;
}

export function People({ users, onChanged }: PeopleProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [pendingUserId, setPendingUserId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const filteredUsers = useMemo(() => {
    const term = search.trim().toLowerCase();
    return users.filter((user) => {
      const matchesSearch = !term || [
        user.displayName,
        user.email ?? '',
        user.phoneNumber ?? '',
        user.uid,
      ].some((value) => value.toLowerCase().includes(term));
      const matchesFilter =
        filter === 'all' ||
        (filter === 'customers' && user.role === 'customer') ||
        (filter === 'dealers' && user.requestedRole === 'dealer') ||
        (filter === 'pending' && user.requestedRole === 'dealer' && user.dealerStatus === 'pending');
      return matchesSearch && matchesFilter;
    });
  }, [users, search, filter]);

  async function reviewDealer(user: UserProfile, approved: boolean) {
    setError(null);
    setSuccess(null);
    setPendingUserId(user.uid);
    try {
      await callAdminFunction(
        'setDealerApproval',
        { userId: user.uid, approved }
      );
      await onChanged();
      setSuccess(`${user.displayName || user.email || 'Dealer'} ${approved ? 'approved' : 'declined'}.`);
    } catch (reviewError) {
      setError(formatCallableError(reviewError));
    } finally {
      setPendingUserId(null);
    }
  }

  return (
    <div className="page-content">
      <header className="page-heading">
        <div>
          <p className="eyebrow">CUSTOMER RELATIONSHIPS</p>
          <h1>Customers &amp; dealers</h1>
          <p className="muted">Review customer profiles and manage dealer access requests.</p>
        </div>
        <span className="date-chip">{users.length} accounts</span>
      </header>

      {error && <p className="inline-error" role="alert">{error}</p>}
      {success && <p className="inline-success" role="status">{success}</p>}
      <section className="panel">
        <div className="filter-bar">
          <label className="search-field">
            <span className="sr-only">Search accounts</span>
            <input
              type="search"
              placeholder="Search name, email, phone or user ID"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <label>
            <span className="sr-only">Filter accounts</span>
            <select value={filter} onChange={(event) => setFilter(event.target.value)}>
              <option value="all">All accounts</option>
              <option value="customers">Customers</option>
              <option value="dealers">All dealer requests</option>
              <option value="pending">Pending reviews</option>
            </select>
          </label>
          <span className="result-count">{filteredUsers.length} shown</span>
        </div>
        {filteredUsers.length === 0 ? (
          <div className="empty-state">
            <strong>No accounts match</strong>
            <span>Try a different search or filter.</span>
          </div>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th scope="col">Account</th>
                  <th scope="col">Role</th>
                  <th scope="col">Dealer status</th>
                  <th scope="col">Joined</th>
                  <th scope="col"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {filteredUsers.map((user) => (
                  <tr key={user.uid}>
                    <td>
                      <div className="person-cell">
                        <span className="avatar">{(user.displayName || user.email || 'U').slice(0, 1).toUpperCase()}</span>
                        <span>
                          <strong>{user.displayName || 'Unnamed account'}</strong>
                          <small>{user.email || user.phoneNumber || user.uid}</small>
                        </span>
                      </div>
                    </td>
                    <td><span className="role-label">{user.role}</span></td>
                    <td>
                      {user.requestedRole === 'dealer'
                        ? <span className={`status-pill status-${user.dealerStatus}`}>{user.dealerStatus || 'not requested'}</span>
                        : <span className="muted">Not requested</span>}
                    </td>
                    <td>{formatDate(user.createdAt)}</td>
                    <td>
                      {user.requestedRole === 'dealer' &&
                        ['pending', 'approved', 'rejected'].includes(String(user.dealerStatus)) && (
                        <div className="table-actions">
                          <button
                            className="text-button success-action"
                            disabled={pendingUserId === user.uid}
                            onClick={() => void reviewDealer(user, user.dealerStatus !== 'rejected')}
                          >
                            {user.dealerStatus === 'pending'
                              ? 'Approve'
                              : `Sync ${user.dealerStatus === 'rejected' ? 'decline' : 'access'}`}
                          </button>
                          {user.dealerStatus === 'pending' && (
                            <button
                              className="text-button danger-action"
                              disabled={pendingUserId === user.uid}
                              onClick={() => void reviewDealer(user, false)}
                            >
                              Decline
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
