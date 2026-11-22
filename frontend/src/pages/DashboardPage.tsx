import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  ContactRound,
  Headset,
  ShieldCheck,
  TrendingUp,
  Users,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../services/api';
import { useAuthStore } from '../stores/auth.store';

interface CountResponse {
  total: number;
}

export function DashboardPage() {
  const user = useAuthStore((state) => state.user);
  const customers = useQuery({
    queryKey: ['dashboard', 'customer-count'],
    queryFn: async () =>
      (
        await api.get<CountResponse>('/customers', {
          params: { page: 1, limit: 1 },
        })
      ).data.total,
  });
  const leads = useQuery({
    queryKey: ['dashboard', 'lead-count'],
    queryFn: async () =>
      (
        await api.get<CountResponse>('/leads', {
          params: { page: 1, limit: 1 },
        })
      ).data.total,
  });
  const roleDescription =
    user?.role.code === 'ADMIN'
      ? 'A global view of your customer and pipeline workspace.'
      : user?.role.code === 'MANAGER'
        ? 'A team-scoped view of your customer and pipeline workspace.'
        : 'Your assigned customers and personal pipeline at a glance.';

  return (
    <section className="page-section">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Overview</p>
          <h1>Good to see you, {user?.firstName}</h1>
          <p className="muted">{roleDescription}</p>
        </div>
        <div className="secure-badge">
          <ShieldCheck size={17} aria-hidden="true" />
          Authenticated as {user?.role.name}
        </div>
      </div>

      <div className="metric-grid">
        <article className="metric-card">
          <span className="metric-icon metric-icon-blue">
            <ContactRound size={19} aria-hidden="true" />
          </span>
          <span className="metric-label">Customers in scope</span>
          <strong className="metric-value">
            {customers.isLoading
              ? '—'
              : (customers.data?.toLocaleString() ?? 'Unavailable')}
          </strong>
          <Link to="/customers">
            Open customers <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </article>
        <article className="metric-card">
          <span className="metric-icon metric-icon-violet">
            <TrendingUp size={19} aria-hidden="true" />
          </span>
          <span className="metric-label">Leads in scope</span>
          <strong className="metric-value">
            {leads.isLoading ? '—' : (leads.data?.toLocaleString() ?? 'Unavailable')}
          </strong>
          <Link to="/leads">
            View lead pipeline <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </article>
        {user?.role.code !== 'EMPLOYEE' && (
          <article className="metric-card">
            <span className="metric-icon metric-icon-green">
              <Users size={19} aria-hidden="true" />
            </span>
            <span className="metric-label">
              {user?.role.code === 'ADMIN' ? 'User administration' : 'Team workspace'}
            </span>
            <strong className="metric-value metric-label-value">
              {user?.role.code === 'ADMIN' ? 'Accounts' : 'Your teams'}
            </strong>
            <Link to={user?.role.code === 'ADMIN' ? '/users' : '/teams'}>
              {user?.role.code === 'ADMIN' ? 'Manage users' : 'View teams'}
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </article>
        )}
      </div>

      {(customers.isError || leads.isError) && (
        <p className="alert-error" role="alert">
          Some dashboard totals are unavailable. Refresh to retry.
        </p>
      )}

      <div className="dashboard-welcome">
        <div className="welcome-copy">
          <p className="eyebrow">ConnectCRM workspace</p>
          <h2>Customer context, all in one place</h2>
          <p>
            Keep customer records, ownership, contact consent, and sales opportunities
            organized. Open any customer to review notes and contact details, or move
            leads through the team pipeline.
          </p>
          <div className="quick-links">
            <Link to="/customers">
              Browse customers <ArrowRight size={16} aria-hidden="true" />
            </Link>
            <Link to="/leads">
              Work the pipeline <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </div>
        </div>
        <div className="welcome-art" aria-hidden="true">
          <Headset size={48} strokeWidth={1.4} />
          <span>ConnectCRM</span>
        </div>
      </div>
    </section>
  );
}
