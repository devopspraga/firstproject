import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Headset, Phone, PhoneOff, Play, Plus, Search } from 'lucide-react';
import { FormEvent, useEffect, useState } from 'react';
import { api } from '../../services/api';
import { useAuthStore } from '../../stores/auth.store';

interface CallRecord {
  id: string;
  direction: 'INBOUND' | 'OUTBOUND';
  status: 'IN_PROGRESS' | 'COMPLETED' | 'MISSED' | 'ABANDONED';
  startedAt: string;
  endedAt: string | null;
  durationSeconds: number;
  recordingConsent: boolean;
  agent: { id: string; firstName: string; lastName: string };
  customer: {
    id: string;
    firstName: string;
    lastName: string;
    phone: string | null;
  } | null;
  disposition: { id: string; code: string; label: string } | null;
  recording: {
    id: string;
    durationSeconds: number;
    retentionUntil: string | null;
  } | null;
  notes: { id: string; body: string; createdAt: string }[];
}

interface CustomerChoice {
  id: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  consentRecorded: boolean;
}

interface Disposition {
  id: string;
  label: string;
}

interface PageData<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
}

function durationLabel(seconds: number) {
  const safeSeconds = Math.max(0, seconds);
  const minutes = Math.floor(safeSeconds / 60);
  return `${String(minutes).padStart(2, '0')}:${String(safeSeconds % 60).padStart(2, '0')}`;
}

export function CallsPage() {
  const user = useAuthStore((state) => state.user);
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [customerId, setCustomerId] = useState('');
  const [dialCustomerId, setDialCustomerId] = useState('');
  const [direction, setDirection] = useState<'INBOUND' | 'OUTBOUND'>('OUTBOUND');
  const [duration, setDuration] = useState('0');
  const [dispositionId, setDispositionId] = useState('');
  const [notes, setNotes] = useState('');
  const [recordingConsent, setRecordingConsent] = useState(false);
  const [completion, setCompletion] = useState<{
    callId: string;
    dispositionId: string;
    notes: string;
  }>({
    callId: '',
    dispositionId: '',
    notes: '',
  });
  const [recordingInput, setRecordingInput] = useState<{
    callId: string;
    storageUri: string;
    durationSeconds: string;
  }>({
    callId: '',
    storageUri: '',
    durationSeconds: '0',
  });
  const [playback, setPlayback] = useState<{ callId: string; url: string } | null>(
    null,
  );
  const [now, setNow] = useState(Date.now());
  const isEmployee = user?.role.code === 'EMPLOYEE';

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const calls = useQuery({
    queryKey: ['calls', search, page],
    queryFn: async () =>
      (
        await api.get<PageData<CallRecord>>('/calls', {
          params: { page, limit: 20, search: search.trim() || undefined },
        })
      ).data,
    refetchInterval: 15000,
  });
  const activeCalls = useQuery({
    queryKey: ['calls', 'active-count'],
    queryFn: async () =>
      (
        await api.get<PageData<CallRecord>>('/calls', {
          params: { page: 1, limit: 1, status: 'IN_PROGRESS' },
        })
      ).data,
    refetchInterval: 15000,
  });
  const customers = useQuery({
    queryKey: ['customers', 'call-customer-options'],
    queryFn: async () =>
      (
        await api.get<PageData<CustomerChoice>>('/customers', {
          params: { page: 1, limit: 100, sort: 'lastName' },
        })
      ).data.data,
  });
  const dispositions = useQuery({
    queryKey: ['call-dispositions'],
    queryFn: async () => (await api.get<Disposition[]>('/calls/dispositions')).data,
  });
  const refreshCalls = () => queryClient.invalidateQueries({ queryKey: ['calls'] });

  const logCall = useMutation({
    mutationFn: () =>
      api.post('/calls', {
        direction,
        customerId: customerId || null,
        durationSeconds: Number(duration),
        dispositionId: dispositionId || null,
        notes: notes.trim() || undefined,
      }),
    onSuccess: async () => {
      setNotes('');
      setDuration('0');
      await refreshCalls();
    },
  });
  const dialCall = useMutation({
    mutationFn: () =>
      api.post<CallRecord>('/calls/dial', {
        customerId: dialCustomerId,
        recordingConsent,
      }),
    onSuccess: async () => {
      await refreshCalls();
    },
  });
  const completeCall = useMutation({
    mutationFn: () =>
      api.post(`/calls/${completion.callId}/complete`, {
        dispositionId: completion.dispositionId || null,
        notes: completion.notes.trim() || undefined,
      }),
    onSuccess: async () => {
      setCompletion({ callId: '', dispositionId: '', notes: '' });
      await refreshCalls();
    },
  });
  const addRecording = useMutation({
    mutationFn: () =>
      api.post(`/calls/${recordingInput.callId}/recording`, {
        storageUri: recordingInput.storageUri,
        durationSeconds: Number(recordingInput.durationSeconds),
      }),
    onSuccess: async () => {
      setRecordingInput({ callId: '', storageUri: '', durationSeconds: '0' });
      await refreshCalls();
    },
  });
  const getPlayback = useMutation({
    mutationFn: async (callId: string) =>
      (await api.get<{ playbackUrl: string }>(`/calls/${callId}/recording`)).data,
    onSuccess: (response, callId) => setPlayback({ callId, url: response.playbackUrl }),
  });

  function submitLog(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    logCall.mutate();
  }

  const totalPages = Math.max(1, Math.ceil((calls.data?.total ?? 0) / 20));

  return (
    <section className="page-section">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Contact center</p>
          <h1>Calls</h1>
          <p className="muted">
            Log interactions, complete mock-provider calls, and access consented
            recordings.
          </p>
        </div>

        <span className="status-pill status-available">
          <Headset size={15} aria-hidden="true" />
          {activeCalls.data?.total ?? 0} active
        </span>
      </div>

      <div className="table-card">
        <form className="form-grid call-entry-form" onSubmit={submitLog}>
          <h2 className="form-span">Log a completed call</h2>
          <label>
            Direction
            <select
              value={direction}
              onChange={(event) => setDirection(event.target.value as typeof direction)}
            >
              <option value="OUTBOUND">Outbound</option>
              <option value="INBOUND">Inbound</option>
            </select>
          </label>
          <label>
            Customer
            <select
              value={customerId}
              onChange={(event) => setCustomerId(event.target.value)}
            >
              <option value="">No linked customer</option>
              {customers.data?.map((customer) => (
                <option key={customer.id} value={customer.id}>
                  {customer.firstName} {customer.lastName}
                </option>
              ))}
            </select>
          </label>
          <label>
            Duration (seconds)
            <input
              min="0"
              max="86400"
              onChange={(event) => setDuration(event.target.value)}
              type="number"
              value={duration}
            />
          </label>
          <label>
            Disposition
            <select
              value={dispositionId}
              onChange={(event) => setDispositionId(event.target.value)}
            >
              <option value="">No disposition</option>
              {dispositions.data?.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <label className="form-span">
            Call notes
            <input
              maxLength={5000}
              onChange={(event) => setNotes(event.target.value)}
              value={notes}
            />
          </label>
          <div className="form-span">
            <button
              className="primary-button"
              disabled={logCall.isPending}
              type="submit"
            >
              <Plus size={16} aria-hidden="true" /> Log call
            </button>
          </div>
        </form>
        {logCall.isError && (
          <p className="alert-error" role="alert">
            Call could not be logged. Verify customer access and call details.
          </p>
        )}
      </div>

      <div className="table-card">
        <form
          className="form-grid call-entry-form"
          onSubmit={(event) => {
            event.preventDefault();
            dialCall.mutate();
          }}
        >
          <h2 className="form-span">Mock click-to-call</h2>
          <label className="form-span">
            Customer with a phone number
            <select
              value={dialCustomerId}
              onChange={(event) => {
                setDialCustomerId(event.target.value);
                setRecordingConsent(false);
              }}
              required
            >
              <option value="">Select customer</option>
              {customers.data
                ?.filter((item) => item.phone)
                .map((customer) => (
                  <option key={customer.id} value={customer.id}>
                    {customer.firstName} {customer.lastName} · {customer.phone}
                  </option>
                ))}
            </select>
          </label>
          <label className="checkbox-label form-span">
            <input
              checked={recordingConsent}
              disabled={
                !customers.data?.find((item) => item.id === dialCustomerId)
                  ?.consentRecorded
              }
              onChange={(event) => setRecordingConsent(event.target.checked)}
              type="checkbox"
            />
            Record call (customer consent required)
          </label>
          <div className="form-span">
            <button
              className="secondary-button"
              disabled={dialCall.isPending}
              type="submit"
            >
              <Phone size={16} aria-hidden="true" /> Start mock call
            </button>
          </div>
        </form>
        {dialCall.isError && (
          <p className="alert-error" role="alert">
            Could not start the call. The customer must be in your scope and have a
            phone number.
          </p>
        )}
      </div>

      <div className="table-toolbar">
        <label className="search-field">
          <Search size={17} aria-hidden="true" />
          <span className="sr-only">Search calls</span>
          <input
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder="Search customer, agent, disposition"
            value={search}
          />
        </label>
        <span>{calls.data?.total ?? 0} calls</span>
      </div>

      <div className="table-card">
        {calls.isLoading ? (
          <p className="table-message">Loading calls…</p>
        ) : calls.isError ? (
          <p className="table-message alert-error" role="alert">
            Could not load call history. Please retry.
          </p>
        ) : calls.data?.data.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Agent</th>
                  <th>Direction / status</th>
                  <th>Started</th>
                  <th>Duration</th>
                  <th>Disposition</th>
                  <th>Recording</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {calls.data.data.map((call) => {
                  const elapsed =
                    call.status === 'IN_PROGRESS'
                      ? Math.floor((now - new Date(call.startedAt).getTime()) / 1000)
                      : call.durationSeconds;
                  return (
                    <tr key={call.id}>
                      <td>
                        {call.customer
                          ? `${call.customer.firstName} ${call.customer.lastName}`
                          : 'Unlinked call'}
                      </td>
                      <td>
                        {call.agent.firstName} {call.agent.lastName}
                      </td>
                      <td>
                        {call.direction}
                        <span className="table-secondary">
                          {call.status.replace('_', ' ')}
                        </span>
                      </td>
                      <td>{new Date(call.startedAt).toLocaleString()}</td>
                      <td>{durationLabel(elapsed)}</td>
                      <td>{call.disposition?.label ?? '—'}</td>
                      <td>
                        {call.recording ? (
                          <button
                            className="secondary-button"
                            disabled={getPlayback.isPending}
                            onClick={() => getPlayback.mutate(call.id)}
                            type="button"
                          >
                            <Play size={14} aria-hidden="true" /> Play
                          </button>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>
                        {call.status === 'IN_PROGRESS' &&
                          (call.agent.id === user?.id ||
                            user?.role.code === 'MANAGER' ||
                            user?.role.code === 'ADMIN') && (
                            <button
                              className="secondary-button"
                              onClick={() =>
                                setCompletion({
                                  callId: call.id,
                                  dispositionId: '',
                                  notes: '',
                                })
                              }
                              type="button"
                            >
                              <PhoneOff size={14} aria-hidden="true" /> End call
                            </button>
                          )}
                        {!isEmployee &&
                          call.status !== 'IN_PROGRESS' &&
                          call.recordingConsent && (
                            <button
                              className="secondary-button"
                              onClick={() =>
                                setRecordingInput({
                                  callId: call.id,
                                  storageUri: '',
                                  durationSeconds: String(call.durationSeconds),
                                })
                              }
                              type="button"
                            >
                              Link recording
                            </button>
                          )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state">
            <Phone size={24} aria-hidden="true" />
            <strong>No calls found</strong>
            <span>Log a completed call to begin call history.</span>
          </div>
        )}
      </div>

      {calls.data && calls.data.total > 0 && (
        <div className="pagination-bar">
          <span>
            Showing {(page - 1) * 20 + 1}–{Math.min(page * 20, calls.data.total)} of{' '}
            {calls.data.total}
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
              Page {page} of {totalPages}
            </span>
            <button
              aria-label="Next page"
              className="secondary-button pagination-button"
              disabled={page >= totalPages}
              onClick={() => setPage((current) => current + 1)}
              type="button"
            >
              Next
            </button>
          </div>
        </div>
      )}

      {completion.callId && (
        <div
          className="drawer-backdrop"
          onClick={() => setCompletion({ callId: '', dispositionId: '', notes: '' })}
        >
          <section
            aria-label="Complete call"
            aria-modal="true"
            className="detail-drawer"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
          >
            <div className="drawer-header">
              <div>
                <p className="eyebrow">Call controls</p>
                <h2>Complete call</h2>
              </div>
            </div>
            <div className="drawer-content form-stack">
              <label>
                Disposition
                <select
                  value={completion.dispositionId}
                  onChange={(event) =>
                    setCompletion({ ...completion, dispositionId: event.target.value })
                  }
                >
                  <option value="">No disposition</option>
                  {dispositions.data?.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Notes
                <input
                  value={completion.notes}
                  onChange={(event) =>
                    setCompletion({ ...completion, notes: event.target.value })
                  }
                />
              </label>
              {completeCall.isError && (
                <p className="alert-error" role="alert">
                  Could not complete this call.
                </p>
              )}
              <button
                className="primary-button"
                disabled={completeCall.isPending}
                onClick={() => completeCall.mutate()}
                type="button"
              >
                Save and end call
              </button>
            </div>
          </section>
        </div>
      )}

      {recordingInput.callId && (
        <div
          className="drawer-backdrop"
          onClick={() =>
            setRecordingInput({ callId: '', storageUri: '', durationSeconds: '0' })
          }
        >
          <section
            aria-label="Link recording metadata"
            aria-modal="true"
            className="detail-drawer"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
          >
            <div className="drawer-header">
              <div>
                <p className="eyebrow">Recording metadata</p>
                <h2>Link call recording</h2>
              </div>
            </div>
            <form
              className="drawer-content form-stack"
              onSubmit={(event) => {
                event.preventDefault();
                addRecording.mutate();
              }}
            >
              <label>
                HTTPS recording URL
                <input
                  required
                  type="url"
                  value={recordingInput.storageUri}
                  onChange={(event) =>
                    setRecordingInput({
                      ...recordingInput,
                      storageUri: event.target.value,
                    })
                  }
                />
              </label>
              <label>
                Recording duration (seconds)
                <input
                  min="0"
                  max="86400"
                  required
                  type="number"
                  value={recordingInput.durationSeconds}
                  onChange={(event) =>
                    setRecordingInput({
                      ...recordingInput,
                      durationSeconds: event.target.value,
                    })
                  }
                />
              </label>
              {addRecording.isError && (
                <p className="alert-error" role="alert">
                  Recording metadata could not be saved.
                </p>
              )}
              <button
                className="primary-button"
                disabled={addRecording.isPending}
                type="submit"
              >
                Save recording
              </button>
            </form>
          </section>
        </div>
      )}
      {getPlayback.isError && (
        <p className="alert-error" role="alert">
          Recording is not available, may have expired, or is outside your access scope.
        </p>
      )}
      {playback && (
        <audio autoPlay controls onEnded={() => setPlayback(null)} src={playback.url} />
      )}
    </section>
  );
}
