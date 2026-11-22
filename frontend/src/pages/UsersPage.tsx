import { zodResolver } from '@hookform/resolvers/zod';
import { Plus, Search, UserRoundX } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from '../services/api';
import { useAuthStore } from '../stores/auth.store';
import { RoleCode } from '../types/auth';

interface TeamChoice {
  id: string;
  name: string;
}

interface UserRecord {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  status: string;
  role: { code: RoleCode; name: string };
  teamMemberships: { team: TeamChoice; isManager: boolean }[];
}

interface PageData<T> {
  data: T[];
  total: number;
}

const makeUserSchema = (requireTeam: boolean) =>
  z
    .object({
      firstName: z.string().min(1).max(100),
      lastName: z.string().min(1).max(100),
      email: z.string().email(),
      password: z.string().min(12).max(200),
      roleCode: z.enum(['ADMIN', 'MANAGER', 'EMPLOYEE']),
      teamIds: z.array(z.string().uuid()),
    })
    .superRefine((values, context) => {
      if (requireTeam && values.teamIds.length === 0) {
        context.addIssue({
          code: 'custom',
          path: ['teamIds'],
          message: 'Select at least one of your teams.',
        });
      }
    });
type UserForm = z.infer<ReturnType<typeof makeUserSchema>>;

export function UsersPage() {
  const user = useAuthStore((state) => state.user);
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const isAdmin = user?.role.code === 'ADMIN';
  const [showCreate, setShowCreate] = useState(false);
  const { data, isLoading, isError } = useQuery({
    queryKey: ['users', search],
    queryFn: async () =>
      (
        await api.get<PageData<UserRecord>>('/users', {
          params: { page: 1, limit: 100, search: search || undefined },
        })
      ).data,
  });
  const teams = useQuery({
    queryKey: ['teams', 'choices'],
    queryFn: async () =>
      (
        await api.get<PageData<{ id: string; name: string }>>('/teams', {
          params: { page: 1, limit: 100 },
        })
      ).data.data,
  });
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<UserForm>({
    resolver: zodResolver(makeUserSchema(!isAdmin)),
    defaultValues: { roleCode: 'EMPLOYEE', teamIds: [] },
  });

  const createMutation = useMutation({
    mutationFn: (values: UserForm) => api.post('/users', values),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['users'] });
      reset({ roleCode: 'EMPLOYEE', teamIds: [] });
      setShowCreate(false);
    },
    onError: () => setError('root', { message: 'Unable to create this user.' }),
  });
  const deactivateMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/users/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['users'] }),
  });

  const onCreate = handleSubmit((values) => createMutation.mutateAsync(values));

  return (
    <section className="page-section">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Administration</p>
          <h1>Users</h1>
          <p className="muted">
            {isAdmin
              ? 'Manage accounts, roles, and team assignments.'
              : 'Manage employees in your teams.'}
          </p>
        </div>
        <button
          className="primary-button button-inline"
          onClick={() => setShowCreate((visible) => !visible)}
        >
          <Plus size={17} aria-hidden="true" />
          Add user
        </button>
      </div>

      {showCreate && (
        <form className="editor-card user-form" onSubmit={onCreate} noValidate>
          <h2>Create user</h2>
          <div className="form-grid">
            <label>
              First name
              <input {...register('firstName')} />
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
              Work email
              <input type="email" {...register('email')} />
              {errors.email && (
                <span className="field-error">{errors.email.message}</span>
              )}
            </label>
            <label>
              Temporary password
              <input type="password" {...register('password')} />
              {errors.password && (
                <span className="field-error">{errors.password.message}</span>
              )}
            </label>
            {isAdmin && (
              <label>
                Role
                <select {...register('roleCode')}>
                  <option value="EMPLOYEE">Employee</option>
                  <option value="MANAGER">Manager</option>
                  <option value="ADMIN">Administrator</option>
                </select>
              </label>
            )}
          </div>
          <fieldset className="team-picker">
            <legend>Assign teams</legend>
            {teams.data?.map((team) => (
              <label className="checkbox-label" key={team.id}>
                <input type="checkbox" value={team.id} {...register('teamIds')} />
                {team.name}
              </label>
            ))}
            {errors.teamIds && (
              <span className="field-error">{errors.teamIds.message}</span>
            )}
          </fieldset>
          {errors.root && <p className="alert-error">{errors.root.message}</p>}
          {createMutation.isError && (
            <p className="alert-error">
              User creation failed. Check the details and team permissions.
            </p>
          )}
          <div className="form-actions">
            <button className="primary-button" disabled={isSubmitting}>
              Create user
            </button>
            <button
              className="secondary-button"
              onClick={() => setShowCreate(false)}
              type="button"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="table-toolbar">
        <label className="search-field">
          <Search size={17} aria-hidden="true" />
          <span className="sr-only">Search users</span>
          <input
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search name or email"
            value={search}
          />
        </label>
        <span>{data?.total ?? 0} users</span>
      </div>

      <div className="table-card">
        {isLoading ? (
          <p className="table-message">Loading users…</p>
        ) : isError ? (
          <p className="table-message alert-error">Could not load users.</p>
        ) : data?.data.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Role</th>
                  <th>Teams</th>
                  <th>Status</th>
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.data.map((record) => (
                  <tr key={record.id}>
                    <td>
                      <strong>
                        {record.firstName} {record.lastName}
                      </strong>
                      <span className="table-secondary">{record.email}</span>
                    </td>
                    <td>{record.role.name}</td>
                    <td>
                      {record.teamMemberships.map(({ team }) => team.name).join(', ') ||
                        '—'}
                    </td>
                    <td>
                      <span
                        className={`status-pill status-${record.status.toLowerCase()}`}
                      >
                        {record.status}
                      </span>
                    </td>
                    <td className="row-action">
                      {record.id !== user?.id && record.status === 'ACTIVE' && (
                        <button
                          aria-label={`Deactivate ${record.firstName} ${record.lastName}`}
                          className="text-action"
                          disabled={deactivateMutation.isPending}
                          onClick={() => deactivateMutation.mutate(record.id)}
                        >
                          <UserRoundX size={16} aria-hidden="true" />
                          Deactivate
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="table-message">No users match your search.</p>
        )}
      </div>
    </section>
  );
}
