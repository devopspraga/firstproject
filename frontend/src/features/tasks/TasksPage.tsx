import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Check, Plus, Search, Trash2 } from 'lucide-react';
import { FormEvent, useEffect, useState } from 'react';
import { api } from '../../services/api';
import { useAuthStore } from '../../stores/auth.store';

type TaskStatus = 'OPEN' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';

interface TaskRecord {
  id: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  dueAt: string | null;
  completedAt: string | null;
  assignee: { id: string; firstName: string; lastName: string };
  customer: {
    id: string;
    firstName: string;
    lastName: string;
    company: string | null;
  } | null;
  call: { id: string; direction: string; startedAt: string } | null;
}

interface Choice {
  id: string;
  firstName: string;
  lastName: string;
  company?: string | null;
  status?: string;
  role?: { code: string };
}

interface CallChoice {
  id: string;
  direction: string;
  startedAt: string;
  customer: { firstName: string; lastName: string } | null;
}

interface PageData<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
}

export function TasksPage() {
  const user = useAuthStore((state) => state.user);
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [callId, setCallId] = useState('');
  const [assigneeId, setAssigneeId] = useState(user?.id ?? '');
  const isEmployee = user?.role.code === 'EMPLOYEE';

  const tasks = useQuery({
    queryKey: ['tasks', search, page],
    queryFn: async () =>
      (
        await api.get<PageData<TaskRecord>>('/tasks', {
          params: { page, limit: 20, search: search.trim() || undefined },
        })
      ).data,
  });
  const customers = useQuery({
    queryKey: ['customers', 'task-customer-options'],
    queryFn: async () =>
      (
        await api.get<PageData<Choice>>('/customers', {
          params: { page: 1, limit: 100, sort: 'lastName' },
        })
      ).data.data,
  });
  const assignees = useQuery({
    queryKey: ['users', 'task-assignee-options'],
    enabled: !isEmployee,
    queryFn: async () =>
      (
        await api.get<PageData<Choice>>('/users', {
          params: { page: 1, limit: 100 },
        })
      ).data.data.filter(
        (item) => item.status === 'ACTIVE' && item.role?.code !== 'ADMIN',
      ),
  });
  useEffect(() => {
    if (
      !isEmployee &&
      assignees.data?.length &&
      !assignees.data.some((assignee) => assignee.id === assigneeId)
    ) {
      setAssigneeId(assignees.data[0].id);
    }
  }, [assigneeId, assignees.data, isEmployee]);
  const calls = useQuery({
    queryKey: ['calls', 'task-call-options', customerId],
    queryFn: async () =>
      (
        await api.get<PageData<CallChoice>>('/calls', {
          params: {
            page: 1,
            limit: 100,
            customerId: customerId || undefined,
          },
        })
      ).data.data,
  });
  const refreshTasks = () => queryClient.invalidateQueries({ queryKey: ['tasks'] });
  const createTask = useMutation({
    mutationFn: () =>
      api.post('/tasks', {
        title: title.trim(),
        description: description.trim() || null,
        dueAt: dueAt ? new Date(dueAt).toISOString() : null,
        customerId: customerId || null,
        callId: callId || null,
        assigneeId: isEmployee ? user?.id : assigneeId,
      }),
    onSuccess: async () => {
      setTitle('');
      setDescription('');
      setDueAt('');
      setCustomerId('');
      setCallId('');
      await refreshTasks();
    },
  });
  const updateTask = useMutation({
    mutationFn: ({ id, status }: { id: string; status: TaskStatus }) =>
      api.patch(`/tasks/${id}`, { status }),
    onSuccess: refreshTasks,
  });
  const deleteTask = useMutation({
    mutationFn: (id: string) => api.delete(`/tasks/${id}`),
    onSuccess: refreshTasks,
  });

  function submitTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    createTask.mutate();
  }

  return (
    <section className="page-section">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Follow-up workspace</p>
          <h1>Tasks &amp; follow-ups</h1>
          <p className="muted">
            {isEmployee
              ? 'Manage your follow-ups and due dates.'
              : 'Assign team follow-ups and track completion.'}
          </p>
        </div>
        <span className="status-pill">
          <CalendarDays size={15} aria-hidden="true" />
          {tasks.data?.total ?? 0} tasks
        </span>
      </div>

      <div className="table-card">
        <form className="form-grid call-entry-form" onSubmit={submitTask}>
          <h2 className="form-span">Create a follow-up task</h2>
          <label>
            Task title
            <input
              maxLength={180}
              onChange={(event) => setTitle(event.target.value)}
              required
              value={title}
            />
          </label>
          <label>
            Due date
            <input
              onChange={(event) => setDueAt(event.target.value)}
              type="datetime-local"
              value={dueAt}
            />
          </label>
          <label>
            Customer
            <select
              onChange={(event) => {
                setCustomerId(event.target.value);
                setCallId('');
              }}
              value={customerId}
            >
              <option value="">No linked customer</option>
              {customers.data?.map((customer) => (
                <option key={customer.id} value={customer.id}>
                  {customer.firstName} {customer.lastName}
                  {customer.company ? ` · ${customer.company}` : ''}
                </option>
              ))}
            </select>
          </label>
          <label>
            Related call
            <select onChange={(event) => setCallId(event.target.value)} value={callId}>
              <option value="">No linked call</option>
              {calls.data?.map((call) => (
                <option key={call.id} value={call.id}>
                  {call.customer
                    ? `${call.customer.firstName} ${call.customer.lastName}`
                    : 'Unlinked call'}{' '}
                  · {call.direction} · {new Date(call.startedAt).toLocaleDateString()}
                </option>
              ))}
            </select>
          </label>
          {!isEmployee && (
            <label>
              Assignee
              <select
                onChange={(event) => setAssigneeId(event.target.value)}
                required
                value={assigneeId}
              >
                <option value="">Select an assignee</option>
                {assignees.data?.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.firstName} {person.lastName}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="form-span">
            Description
            <input
              maxLength={5000}
              onChange={(event) => setDescription(event.target.value)}
              value={description}
            />
          </label>
          <div className="form-span">
            <button
              className="primary-button"
              disabled={
                createTask.isPending || !title.trim() || (!isEmployee && !assigneeId)
              }
              type="submit"
            >
              <Plus size={16} aria-hidden="true" /> Create task
            </button>
          </div>
        </form>
        {createTask.isError && (
          <p className="alert-error" role="alert">
            Task could not be created. Check the selected customer or assignee is in
            your scope.
          </p>
        )}
      </div>

      <div className="table-toolbar">
        <label className="search-field">
          <Search size={17} aria-hidden="true" />
          <span className="sr-only">Search tasks</span>
          <input
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder="Search task, description, customer"
            value={search}
          />
        </label>
        <span>{tasks.data?.total ?? 0} tasks</span>
      </div>

      <div className="table-card">
        {tasks.isLoading ? (
          <p className="table-message">Loading tasks…</p>
        ) : tasks.isError ? (
          <p className="table-message alert-error" role="alert">
            Could not load tasks. Please retry.
          </p>
        ) : tasks.data?.data.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Task</th>
                  <th>Customer</th>
                  <th>Assignee</th>
                  <th>Due</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {tasks.data.data.map((task) => {
                  const overdue =
                    task.dueAt &&
                    new Date(task.dueAt) < new Date() &&
                    ['OPEN', 'IN_PROGRESS'].includes(task.status);
                  return (
                    <tr key={task.id}>
                      <td>
                        <strong>{task.title}</strong>
                        {task.description && (
                          <span className="table-secondary">{task.description}</span>
                        )}
                        {task.call && (
                          <span className="table-secondary">
                            {task.call.direction} call ·{' '}
                            {new Date(task.call.startedAt).toLocaleDateString()}
                          </span>
                        )}
                      </td>
                      <td>
                        {task.customer
                          ? `${task.customer.firstName} ${task.customer.lastName}`
                          : '—'}
                      </td>
                      <td>
                        {task.assignee.firstName} {task.assignee.lastName}
                      </td>
                      <td className={overdue ? 'field-error' : ''}>
                        {task.dueAt
                          ? new Date(task.dueAt).toLocaleString()
                          : 'No due date'}
                        {overdue && <span className="table-secondary">Overdue</span>}
                      </td>
                      <td>
                        <span
                          className={`status-pill task-status-${task.status.toLowerCase()}`}
                        >
                          {task.status.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="row-action">
                        {task.status !== 'COMPLETED' && task.status !== 'CANCELLED' && (
                          <button
                            aria-label={`Complete ${task.title}`}
                            className="icon-button"
                            disabled={updateTask.isPending}
                            onClick={() =>
                              updateTask.mutate({ id: task.id, status: 'COMPLETED' })
                            }
                            title="Complete task"
                          >
                            <Check size={16} aria-hidden="true" />
                          </button>
                        )}
                        <button
                          aria-label={`Delete ${task.title}`}
                          className="icon-button"
                          disabled={deleteTask.isPending}
                          onClick={() => deleteTask.mutate(task.id)}
                          title="Delete task"
                        >
                          <Trash2 size={16} aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state">
            <CalendarDays size={24} aria-hidden="true" />
            <strong>No tasks found</strong>
            <span>Create a follow-up task to keep next steps on track.</span>
          </div>
        )}
        {(updateTask.isError || deleteTask.isError) && (
          <p className="alert-error" role="alert">
            Task changes could not be saved.
          </p>
        )}
      </div>
      {tasks.data && tasks.data.total > 0 && (
        <div className="pagination-bar">
          <span>
            Showing {(page - 1) * 20 + 1}–{Math.min(page * 20, tasks.data.total)} of{' '}
            {tasks.data.total}
          </span>
          <div>
            <button
              aria-label="Previous page"
              className="secondary-button pagination-button"
              disabled={page <= 1}
              onClick={() => setPage((current) => current - 1)}
              type="button"
            >
              Previous
            </button>
            <span>
              Page {page} of {Math.max(1, Math.ceil(tasks.data.total / 20))}
            </span>
            <button
              aria-label="Next page"
              className="secondary-button pagination-button"
              disabled={page >= Math.ceil(tasks.data.total / 20)}
              onClick={() => setPage((current) => current + 1)}
              type="button"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
