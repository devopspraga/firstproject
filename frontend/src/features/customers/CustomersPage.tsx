import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  Mail,
  MoreHorizontal,
  Phone,
  Plus,
  Search,
  Tag,
  UserRound,
  UserRoundPlus,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { api } from '../../services/api';
import { useAuthStore } from '../../stores/auth.store';

interface CustomerRecord {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  company: string | null;
  tags: string[];
  consentRecorded: boolean;
  createdAt: string;
  updatedAt: string;
  owner: {
    id: string;
    firstName: string;
    lastName: string;
    role: { code: string };
  } | null;
  contacts?: CustomerContact[];
  notes?: CustomerNote[];
}

interface CustomerContact {
  id: string;
  type: string;
  value: string;
  label: string | null;
  isPrimary: boolean;
}

interface CustomerNote {
  id: string;
  body: string;
  createdAt: string;
  author: { id: string; firstName: string; lastName: string };
}

interface CustomerCall {
  id: string;
  direction: string;
  status: string;
  startedAt: string;
  durationSeconds: number;
  disposition: { label: string } | null;
  notes: { id: string; body: string; createdAt: string }[];
}

interface CustomerTask {
  id: string;
  title: string;
  status: string;
  dueAt: string | null;
  assignee: { firstName: string; lastName: string };
}

interface UserChoice {
  id: string;
  firstName: string;
  lastName: string;
  status: string;
  role: { code: string };
}

interface DuplicateMatch {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  company: string | null;
}

interface PageData<T> {
  data: T[];
  page: number;
  limit: number;
  total: number;
}

const customerSchema = z.object({
  firstName: z.string().trim().min(1, 'Enter a first name.').max(100),
  lastName: z.string().trim().min(1, 'Enter a last name.').max(100),
  email: z
    .string()
    .trim()
    .max(254)
    .refine((value) => !value || z.string().email().safeParse(value).success, {
      message: 'Enter a valid email address.',
    }),
  phone: z.string().trim().max(40),
  company: z.string().trim().max(160),
  tags: z.string(),
  consentRecorded: z.boolean(),
  ownerId: z.union([z.literal(''), z.string().uuid()]),
});

type CustomerForm = z.infer<typeof customerSchema>;

const emptyForm: CustomerForm = {
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  company: '',
  tags: '',
  consentRecorded: false,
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

export function CustomersPage() {
  const user = useAuthStore((state) => state.user);
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const [search, setSearch] = useState(() => searchParams.get('search') ?? '');
  const delayedSearch = useDelayedValue(search.trim());
  const [page, setPage] = useState(1);
  const [drawerMode, setDrawerMode] = useState<'create' | 'edit' | 'details' | null>(
    null,
  );
  const [activeCustomerId, setActiveCustomerId] = useState<string | null>(null);
  const [noteBody, setNoteBody] = useState('');
  const [duplicates, setDuplicates] = useState<DuplicateMatch[]>([]);
  const isAdmin = user?.role.code === 'ADMIN';
  const isEmployee = user?.role.code === 'EMPLOYEE';
  const pageSize = 20;

  useEffect(() => {
    setSearch(searchParams.get('search') ?? '');
    setPage(1);
  }, [searchParams]);

  const customers = useQuery({
    queryKey: ['customers', delayedSearch, page],
    queryFn: async () =>
      (
        await api.get<PageData<CustomerRecord>>('/customers', {
          params: { page, limit: pageSize, search: delayedSearch || undefined },
        })
      ).data,
  });
  const customerDetail = useQuery({
    queryKey: ['customer', activeCustomerId],
    enabled: drawerMode === 'details' && Boolean(activeCustomerId),
    queryFn: async () =>
      (await api.get<CustomerRecord>(`/customers/${activeCustomerId}`)).data,
  });
  const customerCalls = useQuery({
    queryKey: ['calls', 'customer', activeCustomerId],
    enabled: drawerMode === 'details' && Boolean(activeCustomerId),
    queryFn: async () =>
      (
        await api.get<PageData<CustomerCall>>('/calls', {
          params: { page: 1, limit: 50, customerId: activeCustomerId },
        })
      ).data.data,
  });
  const customerTasks = useQuery({
    queryKey: ['tasks', 'customer', activeCustomerId],
    enabled: drawerMode === 'details' && Boolean(activeCustomerId),
    queryFn: async () =>
      (
        await api.get<PageData<CustomerTask>>('/tasks', {
          params: { page: 1, limit: 50, customerId: activeCustomerId },
        })
      ).data.data,
  });
  const owners = useQuery({
    queryKey: ['users', 'customer-owner-options'],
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
    getValues,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<CustomerForm>({
    resolver: zodResolver(customerSchema),
    defaultValues: emptyForm,
  });

  function openCreate() {
    setActiveCustomerId(null);
    setDuplicates([]);
    reset({ ...emptyForm, ownerId: isAdmin ? '' : (user?.id ?? '') });
    setDrawerMode('create');
  }

  function openEdit(customer: CustomerRecord) {
    setActiveCustomerId(customer.id);
    setDuplicates([]);
    reset({
      firstName: customer.firstName,
      lastName: customer.lastName,
      email: customer.email ?? '',
      phone: customer.phone ?? '',
      company: customer.company ?? '',
      tags: customer.tags.join(', '),
      consentRecorded: customer.consentRecorded,
      ownerId: customer.owner?.id ?? '',
    });
    setDrawerMode('edit');
  }

  const saveMutation = useMutation({
    mutationFn: async (values: CustomerForm) => {
      const isCreating = drawerMode === 'create';
      const payload = {
        firstName: values.firstName,
        lastName: values.lastName,
        email: values.email || null,
        phone: values.phone || null,
        company: values.company || null,
        tags: values.tags
          .split(',')
          .map((tag) => tag.trim())
          .filter(Boolean),
        consentRecorded: values.consentRecorded,
        ...(!isEmployee
          ? {
              ownerId: values.ownerId || (isAdmin ? null : (user?.id ?? null)),
            }
          : isCreating
            ? { ownerId: user?.id }
            : {}),
      };
      if (isCreating) return api.post('/customers', payload);
      return api.patch(`/customers/${activeCustomerId}`, payload);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['customers'] });
      await queryClient.invalidateQueries({ queryKey: ['customer', activeCustomerId] });
      setDrawerMode(null);
      setActiveCustomerId(null);
    },
    onError: () =>
      setError('root', {
        message: 'Could not save this customer. Check the details and your access.',
      }),
  });

  const deleteMutation = useMutation({
    mutationFn: (customerId: string) => api.delete(`/customers/${customerId}`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['customers'] });
      setDrawerMode(null);
      setActiveCustomerId(null);
    },
  });
  const noteMutation = useMutation({
    mutationFn: (body: string) =>
      api.post(`/customers/${activeCustomerId}/notes`, { body }),
    onSuccess: async () => {
      setNoteBody('');
      await queryClient.invalidateQueries({
        queryKey: ['customer', activeCustomerId],
      });
    },
  });
  const contactMutation = useMutation({
    mutationFn: (payload: {
      type: string;
      value: string;
      label?: string;
      isPrimary: boolean;
    }) => api.post(`/customers/${activeCustomerId}/contacts`, payload),
    onSuccess: async () =>
      queryClient.invalidateQueries({ queryKey: ['customer', activeCustomerId] }),
  });

  async function checkForDuplicates() {
    const values = getValues();
    if (!values.email && !values.phone) {
      setError('root', {
        message: 'Enter an email or phone number to check for duplicates.',
      });
      return;
    }
    try {
      const response = await api.get<DuplicateMatch[]>('/customers/duplicates', {
        params: {
          email: values.email || undefined,
          phone: values.phone || undefined,
          excludeId: drawerMode === 'edit' ? activeCustomerId : undefined,
        },
      });
      setDuplicates(response.data);
    } catch {
      setError('root', { message: 'Could not check for duplicate customers.' });
    }
  }

  function openDetails(customerId: string) {
    setActiveCustomerId(customerId);
    setDrawerMode('details');
  }

  function closeDrawer() {
    setDrawerMode(null);
    setActiveCustomerId(null);
    setDuplicates([]);
  }

  const activeCustomer = customerDetail.data;
  const totalPages = Math.max(1, Math.ceil((customers.data?.total ?? 0) / pageSize));

  return (
    <section className="page-section">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Customer workspace</p>
          <h1>Customers</h1>
          <p className="muted">
            {isEmployee
              ? 'Manage the customers assigned to you.'
              : 'Search, assign, and maintain customer relationships.'}
          </p>
        </div>
        <button className="primary-button button-inline" onClick={openCreate}>
          <Plus size={17} aria-hidden="true" />
          Add customer
        </button>
      </div>

      <div className="table-toolbar">
        <label className="search-field">
          <Search size={17} aria-hidden="true" />
          <span className="sr-only">Search customers</span>
          <input
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder="Name, email, phone, or company"
            value={search}
          />
        </label>
        <span>{customers.data?.total ?? 0} customers</span>
      </div>

      <div className="table-card">
        {customers.isLoading ? (
          <p className="table-message" aria-live="polite">
            Loading customers…
          </p>
        ) : customers.isError ? (
          <p className="table-message alert-error" role="alert">
            Could not load customers. Please retry.
          </p>
        ) : customers.data?.data.length ? (
          <>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th>Company</th>
                    <th>Contact</th>
                    <th>Tags</th>
                    {!isEmployee && <th>Owner</th>}
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {customers.data.data.map((customer) => (
                    <tr key={customer.id}>
                      <td>
                        <button
                          className="table-name-button"
                          onClick={() => openDetails(customer.id)}
                        >
                          {customer.firstName} {customer.lastName}
                        </button>
                        <span className="table-secondary">
                          Added {new Date(customer.createdAt).toLocaleDateString()}
                        </span>
                      </td>
                      <td>{customer.company || '—'}</td>
                      <td>
                        <span className="table-contact">
                          <Mail size={13} aria-hidden="true" />
                          {customer.email || 'No email'}
                        </span>
                        <span className="table-secondary table-contact">
                          <Phone size={13} aria-hidden="true" />
                          {customer.phone || 'No phone'}
                        </span>
                      </td>
                      <td>
                        <div className="tag-list">
                          {customer.tags.slice(0, 3).map((tag) => (
                            <span className="tag-chip" key={tag}>
                              {tag}
                            </span>
                          ))}
                          {customer.tags.length > 3 && (
                            <span className="table-secondary">
                              +{customer.tags.length - 3}
                            </span>
                          )}
                        </div>
                      </td>
                      {!isEmployee && (
                        <td>
                          {customer.owner
                            ? `${customer.owner.firstName} ${customer.owner.lastName}`
                            : 'Unassigned'}
                        </td>
                      )}
                      <td className="row-action">
                        <button
                          aria-label={`View ${customer.firstName} ${customer.lastName}`}
                          className="icon-button"
                          onClick={() => openDetails(customer.id)}
                          title="View customer"
                        >
                          <MoreHorizontal size={18} aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pagination-bar">
              <span>
                Showing {(page - 1) * pageSize + 1}–
                {Math.min(page * pageSize, customers.data.total)} of{' '}
                {customers.data.total}
              </span>
              <div>
                <button
                  aria-label="Previous page"
                  className="secondary-button pagination-button"
                  disabled={page <= 1}
                  onClick={() => setPage((current) => current - 1)}
                >
                  <ArrowLeft size={15} aria-hidden="true" />
                  Previous
                </button>
                <span>
                  Page {page} of {totalPages}
                </span>
                <button
                  aria-label="Next page"
                  className="secondary-button pagination-button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((current) => current + 1)}
                >
                  Next
                  <ArrowRight size={15} aria-hidden="true" />
                </button>
              </div>
            </div>
          </>
        ) : (
          <div className="empty-state">
            <UserRoundPlus size={24} aria-hidden="true" />
            <strong>No customers found</strong>
            <span>Try another search, or add your first customer.</span>
          </div>
        )}
      </div>

      {drawerMode && (
        <div className="drawer-backdrop" onClick={closeDrawer}>
          <aside
            aria-label={
              drawerMode === 'details'
                ? 'Customer details'
                : drawerMode === 'edit'
                  ? 'Edit customer'
                  : 'Add customer'
            }
            aria-modal="true"
            className="detail-drawer"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
          >
            <div className="drawer-header">
              <div>
                <p className="eyebrow">
                  {drawerMode === 'details' ? 'Customer 360' : 'Customer record'}
                </p>
                <h2>
                  {drawerMode === 'create'
                    ? 'Add customer'
                    : drawerMode === 'edit'
                      ? 'Edit customer'
                      : activeCustomer
                        ? `${activeCustomer.firstName} ${activeCustomer.lastName}`
                        : 'Loading customer'}
                </h2>
              </div>
              <button
                aria-label="Close customer panel"
                className="icon-button"
                onClick={closeDrawer}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            {(drawerMode === 'create' || drawerMode === 'edit') && (
              <form
                className="drawer-content customer-editor"
                noValidate
                onSubmit={handleSubmit((values) => saveMutation.mutateAsync(values))}
              >
                <div className="form-grid">
                  <label>
                    First name
                    <input autoFocus {...register('firstName')} />
                    {errors.firstName && (
                      <span className="field-error">{errors.firstName.message}</span>
                    )}
                  </label>
                  <label>
                    Last name
                    <input {...register('lastName')} />
                    {errors.lastName && (
                      <span className="field-error">{errors.lastName.message}</span>
                    )}
                  </label>
                  <label>
                    Email
                    <input type="email" {...register('email')} />
                    {errors.email && (
                      <span className="field-error">{errors.email.message}</span>
                    )}
                  </label>
                  <label>
                    Phone
                    <input type="tel" {...register('phone')} />
                  </label>
                  <label className="form-span">
                    Company
                    <input {...register('company')} />
                  </label>
                  <label className="form-span">
                    Tags <span className="label-hint">Separate with commas</span>
                    <input placeholder="VIP, Renewal" {...register('tags')} />
                  </label>
                  {!isEmployee && (
                    <label className="form-span">
                      Assigned owner
                      <select {...register('ownerId')}>
                        {isAdmin && <option value="">Unassigned</option>}
                        {owners.data?.map((owner) => (
                          <option key={owner.id} value={owner.id}>
                            {owner.firstName} {owner.lastName}
                          </option>
                        ))}
                        {!owners.data?.some((owner) => owner.id === user?.id) &&
                          user && (
                            <option value={user.id}>
                              {user.firstName} {user.lastName} (me)
                            </option>
                          )}
                      </select>
                    </label>
                  )}
                  <label className="checkbox-label form-span">
                    <input type="checkbox" {...register('consentRecorded')} />
                    Recording/contact consent recorded
                  </label>
                </div>
                <div className="duplicate-tools">
                  <button
                    className="secondary-button"
                    onClick={checkForDuplicates}
                    type="button"
                  >
                    Check for duplicates
                  </button>
                  {duplicates.length > 0 ? (
                    <div className="duplicate-warning" role="status">
                      <strong>Possible matches</strong>
                      {duplicates.map((match) => (
                        <span key={match.id}>
                          {match.firstName} {match.lastName}
                          {match.email ? ` · ${match.email}` : ''}
                          {match.phone ? ` · ${match.phone}` : ''}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
                {errors.root && <p className="alert-error">{errors.root.message}</p>}
                {saveMutation.isError && (
                  <p className="alert-error">
                    Could not save this customer. Check the details and your access.
                  </p>
                )}
                <div className="drawer-actions">
                  <button
                    className="primary-button"
                    disabled={isSubmitting || saveMutation.isPending}
                  >
                    <Check size={16} aria-hidden="true" />
                    Save customer
                  </button>
                  <button
                    className="secondary-button"
                    onClick={closeDrawer}
                    type="button"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}

            {drawerMode === 'details' && (
              <div className="drawer-content">
                {customerDetail.isLoading ? (
                  <p className="table-message">Loading customer profile…</p>
                ) : customerDetail.isError || !activeCustomer ? (
                  <p className="alert-error" role="alert">
                    Could not load this customer profile.
                  </p>
                ) : (
                  <>
                    <section className="profile-summary">
                      <div className="profile-avatar" aria-hidden="true">
                        {activeCustomer.firstName[0]}
                        {activeCustomer.lastName[0]}
                      </div>
                      <div>
                        <h3>
                          {activeCustomer.firstName} {activeCustomer.lastName}
                        </h3>
                        <p>{activeCustomer.company || 'Individual customer'}</p>
                      </div>
                    </section>
                    <div className="profile-actions">
                      <button
                        className="secondary-button"
                        onClick={() => openEdit(activeCustomer)}
                      >
                        Edit profile
                      </button>
                      <button
                        className="text-action danger-action"
                        disabled={deleteMutation.isPending}
                        onClick={() => {
                          if (
                            window.confirm(
                              `Archive ${activeCustomer.firstName} ${activeCustomer.lastName}?`,
                            )
                          ) {
                            deleteMutation.mutate(activeCustomer.id);
                          }
                        }}
                      >
                        Archive customer
                      </button>
                    </div>
                    {deleteMutation.isError && (
                      <p className="alert-error">Could not archive this customer.</p>
                    )}
                    <section className="profile-section">
                      <h3>Contact information</h3>
                      <p className="profile-line">
                        <Mail size={15} aria-hidden="true" />
                        {activeCustomer.email || 'No email address'}
                      </p>
                      <p className="profile-line">
                        <Phone size={15} aria-hidden="true" />
                        {activeCustomer.phone || 'No phone number'}
                      </p>
                      {activeCustomer.contacts?.map((contact) => (
                        <p className="profile-line" key={contact.id}>
                          <span className="contact-type">{contact.type}</span>
                          {contact.value}
                          {contact.label ? ` · ${contact.label}` : ''}
                          {contact.isPrimary && (
                            <span className="primary-contact">Primary</span>
                          )}
                        </p>
                      ))}
                      <form
                        className="inline-contact-form"
                        onSubmit={(event) => {
                          event.preventDefault();
                          const form = event.currentTarget;
                          const formData = new FormData(form);
                          contactMutation.mutate(
                            {
                              type: String(formData.get('type') || 'phone'),
                              value: String(formData.get('value') || ''),
                              label: String(formData.get('label') || '') || undefined,
                              isPrimary: formData.get('isPrimary') === 'on',
                            },
                            { onSuccess: () => form.reset() },
                          );
                        }}
                      >
                        <label>
                          Add contact
                          <div className="inline-contact-fields">
                            <select aria-label="Contact type" name="type">
                              <option value="phone">Phone</option>
                              <option value="email">Email</option>
                              <option value="other">Other</option>
                            </select>
                            <input
                              aria-label="Contact value"
                              maxLength={254}
                              name="value"
                              placeholder="Contact value"
                              required
                            />
                          </div>
                        </label>
                        <div className="inline-contact-foot">
                          <label className="checkbox-label">
                            <input name="isPrimary" type="checkbox" />
                            Set as primary
                          </label>
                          <button
                            className="secondary-button"
                            disabled={contactMutation.isPending}
                            type="submit"
                          >
                            Add contact
                          </button>
                        </div>
                        {contactMutation.isError && (
                          <span className="field-error">
                            Could not add this contact.
                          </span>
                        )}
                      </form>
                    </section>
                    <section className="profile-section">
                      <h3>Customer details</h3>
                      <p className="profile-line">
                        <Building2 size={15} aria-hidden="true" />
                        {activeCustomer.company || 'No company'}
                      </p>
                      <p className="profile-line">
                        <UserRound size={15} aria-hidden="true" />
                        Owner:{' '}
                        {activeCustomer.owner
                          ? `${activeCustomer.owner.firstName} ${activeCustomer.owner.lastName}`
                          : 'Unassigned'}
                      </p>
                      <p className="profile-line">
                        <Check size={15} aria-hidden="true" />
                        Consent:{' '}
                        {activeCustomer.consentRecorded ? 'Recorded' : 'Not recorded'}
                      </p>
                      <div className="tag-list">
                        {activeCustomer.tags.map((tag) => (
                          <span className="tag-chip" key={tag}>
                            <Tag size={12} aria-hidden="true" />
                            {tag}
                          </span>
                        ))}
                        {!activeCustomer.tags.length && (
                          <span className="muted">No tags</span>
                        )}
                      </div>
                    </section>
                    <section className="profile-section">
                      <h3>Notes and activity</h3>
                      <form
                        className="note-form"
                        onSubmit={(event) => {
                          event.preventDefault();
                          if (noteBody.trim()) noteMutation.mutate(noteBody.trim());
                        }}
                      >
                        <label htmlFor="customer-note">Add a note</label>
                        <textarea
                          id="customer-note"
                          maxLength={5000}
                          onChange={(event) => setNoteBody(event.target.value)}
                          placeholder="Record an interaction or important detail…"
                          rows={3}
                          value={noteBody}
                        />
                        <button
                          className="secondary-button"
                          disabled={!noteBody.trim() || noteMutation.isPending}
                        >
                          Add note
                        </button>
                        {noteMutation.isError && (
                          <span className="field-error">Could not add this note.</span>
                        )}
                      </form>
                      <div className="activity-list">
                        {activeCustomer.notes?.map((note) => (
                          <article className="activity-item" key={note.id}>
                            <span className="activity-marker" />
                            <div>
                              <p>{note.body}</p>
                              <span className="table-secondary">
                                {note.author.firstName} {note.author.lastName} ·{' '}
                                {new Date(note.createdAt).toLocaleString()}
                              </span>
                            </div>
                          </article>
                        ))}
                        {!activeCustomer.notes?.length && (
                          <p className="muted">No notes have been added.</p>
                        )}
                      </div>
                    </section>
                    <section className="profile-section">
                      <h3>Call history</h3>
                      {customerCalls.isLoading ? (
                        <p className="muted">Loading call history…</p>
                      ) : customerCalls.isError ? (
                        <p className="field-error" role="alert">
                          Could not load call history.
                        </p>
                      ) : customerCalls.data?.length ? (
                        <div className="activity-list">
                          {customerCalls.data.map((call) => (
                            <article className="activity-item" key={call.id}>
                              <span className="activity-marker" />
                              <div>
                                <p>
                                  {call.direction} · {call.status.replace('_', ' ')} ·{' '}
                                  {call.durationSeconds}s
                                </p>
                                <span className="table-secondary">
                                  {call.disposition?.label ?? 'No disposition'} ·{' '}
                                  {new Date(call.startedAt).toLocaleString()}
                                </span>
                                {call.notes.map((note) => (
                                  <p className="table-secondary" key={note.id}>
                                    {note.body}
                                  </p>
                                ))}
                              </div>
                            </article>
                          ))}
                        </div>
                      ) : (
                        <p className="muted">No calls recorded for this customer.</p>
                      )}
                    </section>
                    <section className="profile-section">
                      <h3>Follow-ups</h3>
                      {customerTasks.isLoading ? (
                        <p className="muted">Loading follow-ups…</p>
                      ) : customerTasks.isError ? (
                        <p className="field-error" role="alert">
                          Could not load follow-up tasks.
                        </p>
                      ) : customerTasks.data?.length ? (
                        <div className="activity-list">
                          {customerTasks.data.map((task) => (
                            <article className="activity-item" key={task.id}>
                              <span className="activity-marker" />
                              <div>
                                <p>
                                  {task.title} · {task.status.replace('_', ' ')}
                                </p>
                                <span className="table-secondary">
                                  {task.dueAt
                                    ? `Due ${new Date(task.dueAt).toLocaleString()}`
                                    : 'No due date'}{' '}
                                  · {task.assignee.firstName} {task.assignee.lastName}
                                </span>
                              </div>
                            </article>
                          ))}
                        </div>
                      ) : (
                        <p className="muted">
                          No follow-ups are linked to this customer.
                        </p>
                      )}
                    </section>
                  </>
                )}
              </div>
            )}
          </aside>
        </div>
      )}
    </section>
  );
}
