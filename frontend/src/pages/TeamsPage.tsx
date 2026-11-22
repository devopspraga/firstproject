import { zodResolver } from '@hookform/resolvers/zod';
import { Building2, Plus, UsersRound } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from '../services/api';
import { useAuthStore } from '../stores/auth.store';

interface Team {
  id: string;
  name: string;
  description: string | null;
  members: {
    isManager: boolean;
    user: {
      id: string;
      firstName: string;
      lastName: string;
      email: string;
      role: { code: string; name: string };
    };
  }[];
}

interface UserChoice {
  id: string;
  firstName: string;
  lastName: string;
  role: { code: string };
}

const teamSchema = z.object({
  name: z.string().min(2).max(120),
  description: z.string().max(1000),
  memberUserIds: z.array(z.string().uuid()),
});
type TeamForm = z.infer<typeof teamSchema>;

export function TeamsPage() {
  const user = useAuthStore((state) => state.user);
  const isAdmin = user?.role.code === 'ADMIN';
  const queryClient = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);
  const teams = useQuery({
    queryKey: ['teams'],
    queryFn: async () =>
      (
        await api.get<{ data: Team[]; total: number }>('/teams', {
          params: { page: 1, limit: 100 },
        })
      ).data.data,
  });
  const users = useQuery({
    queryKey: ['users', 'team-assignment'],
    enabled: isAdmin,
    queryFn: async () =>
      (
        await api.get<{ data: UserChoice[] }>('/users', {
          params: { page: 1, limit: 100 },
        })
      ).data.data,
  });
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<TeamForm>({
    resolver: zodResolver(teamSchema),
    defaultValues: { name: '', description: '', memberUserIds: [] },
  });
  const createMutation = useMutation({
    mutationFn: (values: TeamForm) => api.post('/teams', values),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['teams'] });
      reset({ name: '', description: '', memberUserIds: [] });
      setShowCreate(false);
    },
  });
  const deactivateMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/teams/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['teams'] }),
  });
  const updateMutation = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      api.patch(`/teams/${id}`, { name }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['teams'] }),
  });
  const onCreate = handleSubmit((values) => createMutation.mutateAsync(values));

  return (
    <section className="page-section">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Administration</p>
          <h1>Teams</h1>
          <p className="muted">
            {isAdmin
              ? 'Organize managers and employees into contact-center teams.'
              : 'Team membership and colleagues in your assigned teams.'}
          </p>
        </div>
        {isAdmin && (
          <button
            className="primary-button button-inline"
            onClick={() => setShowCreate((visible) => !visible)}
          >
            <Plus size={17} aria-hidden="true" />
            Add team
          </button>
        )}
      </div>

      {isAdmin && showCreate && (
        <form className="editor-card" onSubmit={onCreate} noValidate>
          <h2>Create team</h2>
          <div className="form-grid">
            <label>
              Team name
              <input {...register('name')} />
              {errors.name && (
                <span className="field-error">{errors.name.message}</span>
              )}
            </label>
            <label>
              Description
              <input {...register('description')} />
            </label>
          </div>
          <fieldset className="team-picker">
            <legend>Team members</legend>
            <div className="checkbox-grid">
              {users.data?.map((member) => (
                <label className="checkbox-label" key={member.id}>
                  <input
                    type="checkbox"
                    value={member.id}
                    {...register('memberUserIds')}
                  />
                  {member.firstName} {member.lastName}
                  <span className="muted">({member.role.code.toLowerCase()})</span>
                </label>
              ))}
            </div>
          </fieldset>
          {createMutation.isError && (
            <p className="alert-error">
              Could not create this team. The name may already be in use.
            </p>
          )}
          <div className="form-actions">
            <button className="primary-button">Create team</button>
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

      {teams.isLoading ? (
        <div className="table-card table-message">Loading teams…</div>
      ) : teams.isError ? (
        <div className="table-card table-message alert-error">
          Could not load teams.
        </div>
      ) : teams.data?.length ? (
        <div className="team-grid">
          {teams.data.map((team) => (
            <article className="team-card" key={team.id}>
              <div className="team-card-heading">
                <div className="team-icon">
                  <Building2 size={19} aria-hidden="true" />
                </div>
                <div className="team-title">
                  {isAdmin ? (
                    <TeamNameEditor
                      name={team.name}
                      onSave={(name) => updateMutation.mutate({ id: team.id, name })}
                    />
                  ) : (
                    <h2>{team.name}</h2>
                  )}
                  <span>{team.description || 'Contact center team'}</span>
                </div>
                {isAdmin && (
                  <button
                    className="text-action danger-action"
                    onClick={() => deactivateMutation.mutate(team.id)}
                  >
                    Deactivate
                  </button>
                )}
              </div>
              <div className="team-member-count">
                <UsersRound size={16} aria-hidden="true" />
                {team.members.length} members
              </div>
              <ul className="member-list">
                {team.members.map(({ user: member, isManager }) => (
                  <li key={member.id}>
                    <span className="avatar avatar-small">
                      {member.firstName[0]}
                      {member.lastName[0]}
                    </span>
                    <span className="member-name">
                      {member.firstName} {member.lastName}
                      <small>{member.email}</small>
                    </span>
                    <span className="member-role">
                      {isManager ? 'Manager' : member.role.name}
                    </span>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      ) : (
        <div className="table-card table-message">No teams are assigned.</div>
      )}
    </section>
  );
}

function TeamNameEditor({
  name,
  onSave,
}: {
  name: string;
  onSave: (name: string) => void;
}) {
  const [value, setValue] = useState(name);
  return (
    <form
      className="team-name-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (value.trim() && value !== name) onSave(value.trim());
      }}
    >
      <input
        aria-label={`Team name: ${name}`}
        onChange={(event) => setValue(event.target.value)}
        value={value}
      />
      {value !== name && <button className="text-link">Save</button>}
    </form>
  );
}
