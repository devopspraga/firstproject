import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  IndianRupee,
  Plus,
  Search,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { api } from '../../services/api';
import { useAuthStore } from '../../stores/auth.store';

const stages = ['NEW', 'CONTACTED', 'QUALIFIED', 'PROPOSAL', 'WON', 'LOST'] as const;
type LeadStage = (typeof stages)[number];

interface LeadRecord {
  id: string;
  title: string;
  status: LeadStage;
  value: string | number | null;
  source: string | null;
  expectedAt: string | null;
  owner: { id: string; firstName: string; lastName: string } | null;
  customer: {
    id: string;
    firstName: string;
    lastName: string;
    company: string | null;
    email: string | null;
  } | null;
}

interface CustomerChoice {
  id: string;
  firstName: string;
  lastName: string;
  company: string | null;
}

interface UserChoice {
  id: string;
  firstName: string;
  lastName: string;
  status: string;
  role: { code: string };
}

interface PageData<T> {
  data: T[];
  page: number;
  limit: number;
  total: number;
}

const leadSchema = z.object({
  title: z.string().trim().min(1, 'Enter a lead title.').max(180),
  status: z.enum(stages),
  value: z
    .string()
    .refine(
      (value) =>
        value === '' ||
        (/^\d{1,10}(\.\d{1,2})?$/.test(value) && Number(value) <= 9999999999.99),
      'Enter a positive value with up to two decimal places.',
    ),
  source: z.string().trim().max(100),
  expectedAt: z.string(),
  customerId: z.union([z.literal(''), z.string().uuid()]),
  ownerId: z.union([z.literal(''), z.string().uuid()]),
});
type LeadForm = z.infer<typeof leadSchema>;

const emptyForm: LeadForm = {
  title: '',
  status: 'NEW',
  value: '',
  source: '',
  expectedAt: '',
  customerId: '',
  ownerId: '',
};

function useDelayedValue<T>(value: T, delay = 250): T {
  const [delayed, setDelayed] = useState(value);
  useEffect(() => {
    const timeout = window.setTimeout(() => setDelayed(value), delay);
    return () => window.clearTimeout(timeout);
  }, [delay, value]);
  return delayed;
}

function localDateTime(value: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
}

const stageLabels: Record<LeadStage, string> = {
  NEW: 'New',
  CONTACTED: 'Contacted',
  QUALIFIED: 'Qualified',
  PROPOSAL: 'Proposal',
  WON: 'Won',
  LOST: 'Lost',
};

export function LeadsPage() {
  const user = useAuthStore((state) => state.user);
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const delayedSearch = useDelayedValue(search.trim());
  const [page, setPage] = useState(1);
  const [isEditorOpen, setEditorOpen] = useState(false);
  const [activeLead, setActiveLead] = useState<LeadRecord | null>(null);
  const isAdmin = user?.role.code === 'ADMIN';
  const isEmployee = user?.role.code === 'EMPLOYEE';
  const pageSize = 60;

  const leads = useQuery({
    queryKey: ['leads', delayedSearch, page],
    queryFn: async () =>
      (
        await api.get<PageData<LeadRecord>>('/leads', {
          params: {
            page,
            limit: pageSize,
            search: delayedSearch || undefined,
            sort: 'updatedAt',
            order: 'desc',
          },
        })
      ).data,
  });
  const customers = useQuery({
    queryKey: ['customers', 'lead-customer-options'],
    queryFn: async () =>
      (
        await api.get<PageData<CustomerChoice>>('/customers', {
          params: { page: 1, limit: 100, sort: 'lastName' },
        })
      ).data.data,
  });
  const owners = useQuery({
    queryKey: ['users', 'lead-owner-options'],
    enabled: !isEmployee,
    queryFn: async () =>
      (
        await api.get<PageData<UserChoice>>('/users', {
          params: { page: 1, limit: 100 },
        })
      ).data.data.filter(
        (record) => record.role.code !== 'ADMIN' && record.status === 'ACTIVE',
      ),
  });

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<LeadForm>({
    resolver: zodResolver(leadSchema),
    defaultValues: emptyForm,
  });

  function openCreate() {
    setActiveLead(null);
    reset({ ...emptyForm, ownerId: isAdmin ? '' : (user?.id ?? '') });
    setEditorOpen(true);
  }

  function openEdit(lead: LeadRecord) {
    setActiveLead(lead);
    reset({
      title: lead.title,
      status: lead.status,
      value: lead.value == null ? '' : String(lead.value),
      source: lead.source ?? '',
      expectedAt: localDateTime(lead.expectedAt),
      customerId: lead.customer?.id ?? '',
      ownerId: lead.owner?.id ?? '',
    });
    setEditorOpen(true);
  }

  const saveMutation = useMutation({
    mutationFn: async (values: LeadForm) => {
      const payload = {
        title: values.title,
        status: values.status,
        value: values.value === '' ? null : Number(values.value),
        source: values.source || null,
        expectedAt: values.expectedAt
          ? new Date(values.expectedAt).toISOString()
          : null,
        customerId: values.customerId || null,
        ...(!isEmployee
          ? { ownerId: values.ownerId || (isAdmin ? null : (user?.id ?? null)) }
          : activeLead
            ? {}
            : { ownerId: user?.id }),
      };
      if (activeLead) return api.patch(`/leads/${activeLead.id}`, payload);
      return api.post('/leads', payload);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['leads'] });
      setEditorOpen(false);
      setActiveLead(null);
    },
    onError: () =>
      setError('root', {
        message: 'Could not save this lead. Check the details and your access.',
      }),
  });

  const stageMutation = useMutation({
    mutationFn: ({ leadId, status }: { leadId: string; status: LeadStage }) =>
      api.patch(`/leads/${leadId}`, { status }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['leads'] }),
  });
  const deleteMutation = useMutation({
    mutationFn: (leadId: string) => api.delete(`/leads/${leadId}`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['leads'] });
      setEditorOpen(false);
      setActiveLead(null);
    },
  });

  const totalPages = Math.max(1, Math.ceil((leads.data?.total ?? 0) / pageSize));
  const pageLeads = leads.data?.data ?? [];

  return (
    <section className="page-section">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Sales workspace</p>
          <h1>Lead pipeline</h1>
          <p className="muted">
            {isEmployee
              ? 'Track your opportunities from first contact to close.'
              : 'Review team opportunities and move them through the pipeline.'}
          </p>
        </div>
        <button className="primary-button button-inline" onClick={openCreate}>
          <Plus size={17} aria-hidden="true" />
          Add lead
        </button>
      </div>

      <div className="pipeline-toolbar">
        <label className="search-field">
          <Search size={17} aria-hidden="true" />
          <span className="sr-only">Search leads</span>
          <input
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder="Search leads, source, or customer"
            value={search}
          />
        </label>
        <span>{leads.data?.total ?? 0} opportunities</span>
      </div>

      {leads.isLoading ? (
        <div className="table-card table-message" aria-live="polite">
          Loading pipeline…
        </div>
      ) : leads.isError ? (
        <p className="table-card table-message alert-error" role="alert">
          Could not load leads. Please retry.
        </p>
      ) : (
        <div className="kanban-viewport">
          <div className="kanban-board">
            {stages.map((stage) => {
              const stageLeads = pageLeads.filter((lead) => lead.status === stage);
              const stageValue = stageLeads.reduce(
                (sum, lead) => sum + Number(lead.value ?? 0),
                0,
              );
              return (
                <section
                  aria-label={`${stageLabels[stage]} leads`}
                  className={`kanban-column kanban-${stage.toLowerCase()}`}
                  key={stage}
                >
                  <header className="kanban-column-header">
                    <div>
                      <span className="stage-indicator" />
                      <strong>{stageLabels[stage]}</strong>
                      <span className="stage-count">{stageLeads.length}</span>
                    </div>
                    <span className="stage-value">
                      {new Intl.NumberFormat('en-IN', {
                        style: 'currency',
                        currency: 'INR',
                        maximumFractionDigits: 0,
                      }).format(stageValue)}
                    </span>
                  </header>
                  <div className="kanban-cards">
                    {stageLeads.map((lead) => (
                      <article className="lead-card" key={lead.id}>
                        <button
                          className="lead-card-title"
                          onClick={() => openEdit(lead)}
                        >
                          {lead.title}
                        </button>
                        {lead.customer && (
                          <p className="lead-customer">
                            {lead.customer.firstName} {lead.customer.lastName}
                            {lead.customer.company ? ` · ${lead.customer.company}` : ''}
                          </p>
                        )}
                        <div className="lead-card-meta">
                          <span>
                            <IndianRupee size={14} aria-hidden="true" />
                            {lead.value == null
                              ? 'No value'
                              : new Intl.NumberFormat('en-IN', {
                                  style: 'currency',
                                  currency: 'INR',
                                  maximumFractionDigits: 0,
                                }).format(Number(lead.value))}
                          </span>
                          <span>
                            <UserRound size={14} aria-hidden="true" />
                            {lead.owner
                              ? `${lead.owner.firstName} ${lead.owner.lastName}`
                              : 'Unassigned'}
                          </span>
                        </div>
                        {lead.expectedAt && (
                          <div className="lead-date">
                            <CalendarDays size={13} aria-hidden="true" />
                            Expected {new Date(lead.expectedAt).toLocaleDateString()}
                          </div>
                        )}
                        <label className="stage-change">
                          <span className="sr-only">Move {lead.title} to stage</span>
                          <select
                            aria-label={`Move ${lead.title} to stage`}
                            disabled={stageMutation.isPending}
                            onChange={(event) =>
                              stageMutation.mutate({
                                leadId: lead.id,
                                status: event.target.value as LeadStage,
                              })
                            }
                            value={lead.status}
                          >
                            {stages.map((option) => (
                              <option key={option} value={option}>
                                Move to {stageLabels[option]}
                              </option>
                            ))}
                          </select>
                        </label>
                      </article>
                    ))}
                    {!stageLeads.length && (
                      <div className="kanban-empty">No leads in this stage</div>
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      )}
      {stageMutation.isError && (
        <p className="alert-error" role="alert">
          Could not update the lead stage.
        </p>
      )}
      {deleteMutation.isError && (
        <p className="alert-error" role="alert">
          Could not archive this lead.
        </p>
      )}
      {leads.data && leads.data.total > pageSize && (
        <div className="pagination-bar">
          <span>
            Page {page} of {totalPages}
          </span>
          <div>
            <button
              className="secondary-button pagination-button"
              disabled={page <= 1}
              onClick={() => setPage((current) => current - 1)}
            >
              <ArrowLeft size={15} aria-hidden="true" />
              Previous
            </button>
            <button
              className="secondary-button pagination-button"
              disabled={page >= totalPages}
              onClick={() => setPage((current) => current + 1)}
            >
              Next
              <ArrowRight size={15} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {isEditorOpen && (
        <div className="drawer-backdrop" onClick={() => setEditorOpen(false)}>
          <aside
            aria-label={activeLead ? 'Edit lead' : 'Create lead'}
            aria-modal="true"
            className="detail-drawer"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
          >
            <div className="drawer-header">
              <div>
                <p className="eyebrow">Pipeline opportunity</p>
                <h2>{activeLead ? 'Edit lead' : 'Add lead'}</h2>
              </div>
              <button
                aria-label="Close lead editor"
                className="icon-button"
                onClick={() => setEditorOpen(false)}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <form
              className="drawer-content customer-editor"
              noValidate
              onSubmit={handleSubmit((values) => saveMutation.mutateAsync(values))}
            >
              <div className="form-grid">
                <label className="form-span">
                  Lead title
                  <input autoFocus {...register('title')} />
                  {errors.title && (
                    <span className="field-error">{errors.title.message}</span>
                  )}
                </label>
                <label>
                  Pipeline stage
                  <select {...register('status')}>
                    {stages.map((stage) => (
                      <option key={stage} value={stage}>
                        {stageLabels[stage]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Expected value (INR)
                  <input
                    inputMode="decimal"
                    placeholder="0.00"
                    {...register('value')}
                  />
                  {errors.value && (
                    <span className="field-error">{errors.value.message}</span>
                  )}
                </label>
                <label className="form-span">
                  Related customer
                  <select {...register('customerId')}>
                    <option value="">No linked customer</option>
                    {customers.data?.map((customer) => (
                      <option key={customer.id} value={customer.id}>
                        {customer.firstName} {customer.lastName}
                        {customer.company ? ` · ${customer.company}` : ''}
                      </option>
                    ))}
                  </select>
                </label>
                {!isEmployee && (
                  <label className="form-span">
                    Lead owner
                    <select {...register('ownerId')}>
                      {isAdmin && <option value="">Unassigned</option>}
                      {owners.data?.map((owner) => (
                        <option key={owner.id} value={owner.id}>
                          {owner.firstName} {owner.lastName}
                        </option>
                      ))}
                      {!owners.data?.some((owner) => owner.id === user?.id) && user && (
                        <option value={user.id}>
                          {user.firstName} {user.lastName} (me)
                        </option>
                      )}
                    </select>
                  </label>
                )}
                <label>
                  Source
                  <input placeholder="Referral, website…" {...register('source')} />
                </label>
                <label>
                  Expected close
                  <input type="datetime-local" {...register('expectedAt')} />
                </label>
              </div>
              {errors.root && <p className="alert-error">{errors.root.message}</p>}
              {saveMutation.isError && (
                <p className="alert-error">
                  Could not save this lead. Check the details and your access.
                </p>
              )}
              <div className="drawer-actions">
                <button
                  className="primary-button"
                  disabled={isSubmitting || saveMutation.isPending}
                >
                  Save lead
                </button>
                {activeLead && (
                  <button
                    className="text-action danger-action"
                    disabled={deleteMutation.isPending}
                    onClick={(event) => {
                      event.preventDefault();
                      if (window.confirm(`Archive lead "${activeLead.title}"?`)) {
                        deleteMutation.mutate(activeLead.id);
                      }
                    }}
                    type="button"
                  >
                    <Trash2 size={15} aria-hidden="true" />
                    Archive
                  </button>
                )}
                <button
                  className="secondary-button"
                  onClick={() => setEditorOpen(false)}
                  type="button"
                >
                  Cancel
                </button>
              </div>
            </form>
          </aside>
        </div>
      )}
    </section>
  );
}
