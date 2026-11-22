import { useMutation, useQuery } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { FileSpreadsheet, FileText } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { useAuthStore } from '../../stores/auth.store';

const stages = ['NEW', 'CONTACTED', 'QUALIFIED', 'PROPOSAL', 'WON', 'LOST'] as const;
type LeadStage = (typeof stages)[number];
type ReportFormat = 'pdf' | 'xlsx';

const stageLabels: Record<LeadStage, string> = {
  NEW: 'New',
  CONTACTED: 'Contacted',
  QUALIFIED: 'Qualified',
  PROPOSAL: 'Proposal',
  WON: 'Won',
  LOST: 'Lost',
};

interface LeadReport {
  summary: {
    totalLeads: number;
    totalValue: number;
    openValue: number;
    wonValue: number;
    winRate: number | null;
    byStatus: { status: LeadStage; count: number; value: number }[];
    byOwner: {
      ownerId: string | null;
      ownerName: string;
      count: number;
      value: number;
      wonCount: number;
      lostCount: number;
      winRate: number | null;
    }[];
  };
  preview: {
    id: string;
    title: string;
    status: LeadStage;
    value: number | null;
    ownerName: string | null;
    customerName: string | null;
    company: string | null;
    createdAt: string;
  }[];
  exportLimit: number;
}

interface UserChoice {
  id: string;
  firstName: string;
  lastName: string;
  role: { code: string };
}

const currency = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

function formatRate(rate: number | null): string {
  return rate === null ? '—' : `${(rate * 100).toFixed(1)}%`;
}

const exportFallbackMessage = 'Could not create the report. Please retry.';

async function exportErrorMessage(error: unknown): Promise<string> {
  // Export requests ask for a blob, so their JSON error bodies arrive as one too.
  if (!isAxiosError(error) || !(error.response?.data instanceof Blob)) {
    return exportFallbackMessage;
  }
  try {
    const { message } = JSON.parse(await error.response.data.text()) as {
      message?: unknown;
    };
    return typeof message === 'string' ? message : exportFallbackMessage;
  } catch {
    return exportFallbackMessage;
  }
}

function saveFile(content: Blob, fileName: string) {
  const url = URL.createObjectURL(content);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

export function LeadReportsPage() {
  const user = useAuthStore((state) => state.user);
  const [status, setStatus] = useState('');
  const [ownerId, setOwnerId] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const isRangeInverted = Boolean(fromDate && toDate && fromDate > toDate);

  const params = {
    status: status || undefined,
    ownerId: ownerId || undefined,
    createdFrom: fromDate ? new Date(`${fromDate}T00:00:00`).toISOString() : undefined,
    createdTo: toDate ? new Date(`${toDate}T23:59:59.999`).toISOString() : undefined,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };

  const report = useQuery({
    queryKey: ['reports', 'leads', params],
    enabled: !isRangeInverted,
    queryFn: async () => (await api.get<LeadReport>('/reports/leads', { params })).data,
  });
  const owners = useQuery({
    queryKey: ['users', 'report-owner-options'],
    queryFn: async () =>
      (
        await api.get<{ data: UserChoice[] }>('/users', {
          params: { page: 1, limit: 100 },
        })
      ).data.data.filter((record) => record.role.code !== 'ADMIN'),
  });
  const exportMutation = useMutation({
    mutationFn: async (format: ReportFormat) => {
      try {
        const response = await api.get<Blob>('/reports/leads/export', {
          params: { ...params, format },
          responseType: 'blob',
        });
        const stamp = new Intl.DateTimeFormat('en-CA').format(new Date());
        saveFile(response.data, `lead-report-${stamp}.${format}`);
      } catch (error) {
        throw new Error(await exportErrorMessage(error));
      }
    },
  });

  const { reset: resetExport } = exportMutation;
  useEffect(() => {
    resetExport();
  }, [fromDate, ownerId, resetExport, status, toDate]);

  const summary = report.data?.summary;
  const isOverLimit = Boolean(
    report.data && summary && summary.totalLeads > report.data.exportLimit,
  );
  const canExport =
    !isRangeInverted && !exportMutation.isPending && Boolean(summary?.totalLeads);

  return (
    <section className="page-section">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Reports</p>
          <h1>Lead report</h1>
          <p className="muted">
            {user?.role.code === 'ADMIN'
              ? 'Pipeline performance across all teams.'
              : 'Pipeline performance across your team(s).'}
          </p>
        </div>
        <div className="report-actions">
          <button
            className="secondary-button button-inline"
            disabled={!canExport || isOverLimit}
            onClick={() => exportMutation.mutate('pdf')}
          >
            <FileText size={17} aria-hidden="true" />
            Download PDF
          </button>
          <button
            className="primary-button button-inline"
            disabled={!canExport || isOverLimit}
            onClick={() => exportMutation.mutate('xlsx')}
          >
            <FileSpreadsheet size={17} aria-hidden="true" />
            Download worksheet
          </button>
        </div>
      </div>

      <div className="report-filters">
        <label>
          Pipeline stage
          <select onChange={(event) => setStatus(event.target.value)} value={status}>
            <option value="">All stages</option>
            {stages.map((stage) => (
              <option key={stage} value={stage}>
                {stageLabels[stage]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Lead owner
          <select onChange={(event) => setOwnerId(event.target.value)} value={ownerId}>
            <option value="">All owners</option>
            {owners.data?.map((owner) => (
              <option key={owner.id} value={owner.id}>
                {owner.firstName} {owner.lastName}
              </option>
            ))}
          </select>
        </label>
        <label>
          Created from
          <input
            onChange={(event) => setFromDate(event.target.value)}
            type="date"
            value={fromDate}
          />
        </label>
        <label>
          Created to
          <input
            onChange={(event) => setToDate(event.target.value)}
            type="date"
            value={toDate}
          />
        </label>
      </div>

      {isRangeInverted && (
        <p className="alert-error" role="alert">
          The start date must be on or before the end date.
        </p>
      )}
      {exportMutation.isPending && (
        <p className="muted" aria-live="polite">
          Preparing your report…
        </p>
      )}
      {exportMutation.isError && (
        <p className="alert-error" role="alert">
          {exportMutation.error.message}
        </p>
      )}
      {isOverLimit && report.data && (
        <p className="alert-error" role="alert">
          This report has {report.data.summary.totalLeads.toLocaleString()} leads.
          Narrow the filters to {report.data.exportLimit.toLocaleString()} or fewer to
          download it.
        </p>
      )}

      {report.isLoading ? (
        <div className="table-card table-message" aria-live="polite">
          Loading report…
        </div>
      ) : report.isError ? (
        <p className="table-card table-message alert-error" role="alert">
          Could not load the report. Please retry.
        </p>
      ) : summary && report.data ? (
        <>
          <div className="report-metrics">
            <article className="report-metric">
              <span className="metric-label">Total leads</span>
              <strong>{summary.totalLeads.toLocaleString()}</strong>
            </article>
            <article className="report-metric">
              <span className="metric-label">Total value</span>
              <strong>{currency.format(summary.totalValue)}</strong>
            </article>
            <article className="report-metric">
              <span className="metric-label">Open value</span>
              <strong>{currency.format(summary.openValue)}</strong>
            </article>
            <article className="report-metric">
              <span className="metric-label">Won value</span>
              <strong>{currency.format(summary.wonValue)}</strong>
            </article>
            <article className="report-metric">
              <span className="metric-label">Win rate (won / closed)</span>
              <strong>{formatRate(summary.winRate)}</strong>
            </article>
          </div>

          <div className="report-breakdowns">
            <div className="table-card">
              <h2 className="report-table-title">By pipeline stage</h2>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Stage</th>
                      <th scope="col">Leads</th>
                      <th scope="col">Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.byStatus.map((row) => (
                      <tr key={row.status}>
                        <td>{stageLabels[row.status]}</td>
                        <td>{row.count.toLocaleString()}</td>
                        <td>{currency.format(row.value)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="table-card">
              <h2 className="report-table-title">By owner</h2>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Owner</th>
                      <th scope="col">Leads</th>
                      <th scope="col">Value</th>
                      <th scope="col">Won</th>
                      <th scope="col">Lost</th>
                      <th scope="col">Win rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.byOwner.map((row) => (
                      <tr key={row.ownerId ?? 'unassigned'}>
                        <td>{row.ownerName}</td>
                        <td>{row.count.toLocaleString()}</td>
                        <td>{currency.format(row.value)}</td>
                        <td>{row.wonCount.toLocaleString()}</td>
                        <td>{row.lostCount.toLocaleString()}</td>
                        <td>{formatRate(row.winRate)}</td>
                      </tr>
                    ))}
                    {!summary.byOwner.length && (
                      <tr>
                        <td className="table-message" colSpan={6}>
                          No leads match these filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="table-card">
            <h2 className="report-table-title">
              Latest leads
              <span className="table-secondary">
                Showing {report.data.preview.length.toLocaleString()} of{' '}
                {summary.totalLeads.toLocaleString()}. Downloads include every matching
                lead.
              </span>
            </h2>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Lead</th>
                    <th scope="col">Stage</th>
                    <th scope="col">Value</th>
                    <th scope="col">Owner</th>
                    <th scope="col">Customer</th>
                    <th scope="col">Created</th>
                  </tr>
                </thead>
                <tbody>
                  {report.data.preview.map((lead) => (
                    <tr key={lead.id}>
                      <td>
                        <strong>{lead.title}</strong>
                      </td>
                      <td>{stageLabels[lead.status]}</td>
                      <td>{lead.value === null ? '—' : currency.format(lead.value)}</td>
                      <td>{lead.ownerName ?? 'Unassigned'}</td>
                      <td>
                        {lead.customerName ?? '—'}
                        {lead.company && (
                          <span className="table-secondary">{lead.company}</span>
                        )}
                      </td>
                      <td>{new Date(lead.createdAt).toLocaleDateString()}</td>
                    </tr>
                  ))}
                  {!report.data.preview.length && (
                    <tr>
                      <td className="table-message" colSpan={6}>
                        No leads match these filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : null}
    </section>
  );
}
