# ConnectCRM

ConnectCRM is a role-based CRM and contact-center operations platform delivered in approved phases. Phases 1–3 provide the monorepo, containerized local environment, PostgreSQL data model and seed, authentication and RBAC, customer management, lead pipeline, and responsive application shell. Phase 4 adds call logging, a mock click-to-call provider, recording metadata/playback authorization, and scoped follow-up tasks.

## Start locally with Docker

1. Copy `.env.example` to `.env`.
2. Replace the database password and both JWT secrets with local random values. Do not commit `.env`.
3. Run `docker compose up --build`.
4. Open the frontend at <http://localhost:5173>. Backend health is at <http://localhost:3000/api/v1/health>.
5. Stop the services with `docker compose down`. Add `-v` only when you intentionally want to remove the local database volume and all seeded/development data.

The backend container waits for PostgreSQL health, applies committed migrations, idempotently seeds initial records, then starts NestJS. On first startup, the seed password is `SEED_PASSWORD` from `.env`; change it before using the application beyond local development.

## Repository structure

```text
frontend/                 React 18 + TypeScript + Vite application
  src/features/           Customer, lead, call, and task workflows
  src/layout/             Role-aware, collapsible CRM shell
backend/                  NestJS REST API
  src/auth/                Authentication and session lifecycle
  src/customers/           Customer, contacts, notes, and duplicate detection
  src/calls/               Call logs, dispositions, recording metadata, provider abstraction
  src/tasks/               Scoped follow-up task management
  src/leads/               Team-scoped opportunity pipeline
  src/users/               User and role APIs
  src/teams/               Team management APIs
  prisma/schema.prisma    PostgreSQL schema and relations
  prisma/migrations/     Versioned schema migration history
docker-compose.yml        PostgreSQL, backend, and frontend services
docker/                   Supporting container configuration
```

## Architecture and data model

```mermaid
flowchart LR
  Browser[React + TypeScript] -->|REST /api/v1| API[NestJS API]
  API --> ORM[Prisma]
  ORM --> DB[(PostgreSQL)]
  API -. Phase 5 .-> WS[WebSocket Gateway]
```

```mermaid
erDiagram
  ROLES ||--o{ USERS : assigns
  USERS ||--o{ TEAM_MEMBERS : joins
  TEAMS ||--o{ TEAM_MEMBERS : includes
  USERS ||--o{ CUSTOMERS : owns
  CUSTOMERS ||--o{ CUSTOMER_CONTACTS : has
  CUSTOMERS ||--o{ CUSTOMER_NOTES : has
  USERS ||--o{ CUSTOMER_NOTES : authors
  USERS ||--o{ LEADS : owns
  CUSTOMERS o|--o{ LEADS : relates_to
  USERS ||--o{ CALLS : handles
  CUSTOMERS o|--o{ CALLS : involves
  QUEUES ||--o{ CALLS : routes
  CALL_DISPOSITIONS ||--o{ CALLS : classifies
  CALLS ||--o| CALL_RECORDINGS : records
  CALLS ||--o{ CALL_NOTES : has
  USERS ||--o{ CALL_NOTES : authors
  USERS ||--o{ AGENT_STATUS_LOGS : records
  QA_FORMS ||--o{ QA_FORM_QUESTIONS : defines
  QA_FORMS ||--o{ QA_EVALUATIONS : used_for
  CALLS ||--o{ QA_EVALUATIONS : evaluated
  USERS ||--o{ QA_EVALUATIONS : receives
  QA_EVALUATIONS ||--o{ QA_ANSWERS : contains
  QA_FORM_QUESTIONS ||--o{ QA_ANSWERS : answered
  USERS ||--o{ TASKS : assigned_to
  CUSTOMERS o|--o{ TASKS : concerns
  CALLS o|--o{ TASKS : follow_up_for
  USERS ||--o{ NOTIFICATIONS : receives
  USERS ||--o{ AUDIT_LOGS : performs
  USERS ||--o{ REFRESH_TOKENS : owns
```

The initial schema includes all requested domain tables, UUID keys, normalized foreign-key relations, timestamp fields, soft-delete columns, and list/query indexes. Password hashes and refresh-token hashes are stored rather than plaintext secrets. The seed uses bcrypt for initial credentials. Recordings are represented as provider/storage metadata and require a separately configured storage service before production use.

## Role-permission matrix

| Capability | Administrator | Manager | Employee |
|---|---|---|---|
| Dashboards and reporting | All teams | Own team(s) | Personal only |
| Users, roles, teams, queues | Full administration | Own-team scope; no admin management | None |
| Customers and leads | All | Own-team scope | Assigned records only |
| Calls and QA | All; configure system | Team calls; monitor and score | Own history and feedback |
| Listen, whisper, barge | All | Team agents, provider permitting | None |
| Presence | View/manage all | Team visibility | Set own status |
| Tasks, notes, dispositions | All | Team scope | Own/assigned scope |
| Settings, integrations, audit | Full | None | None |

## API and schema status

The API base path is `/api/v1`; `GET /api/v1/health` is provided for readiness checks and Swagger UI is available at `/docs`. Customer and lead lists accept `page`, `limit` (maximum 100), `sort`, `order`, and `search`; record visibility and writes are enforced by role and ownership/team scope in the backend.

Authentication and administration endpoints include:

| Method | Endpoint | Access |
|---|---|---|
| POST | `/api/v1/auth/login` | Public; sets the HttpOnly refresh cookie |
| POST | `/api/v1/auth/refresh` | Refresh cookie; rotates the session |
| POST | `/api/v1/auth/logout` | Public; revokes refresh session |
| GET | `/api/v1/auth/me` | Authenticated |
| POST | `/api/v1/auth/change-password` | Authenticated |
| POST | `/api/v1/auth/forgot-password` | Public; requires SMTP configuration |
| POST | `/api/v1/auth/reset-password` | Public; one-time reset token |
| GET/POST/PATCH/DELETE | `/api/v1/users` | Admin; managers scoped to team employees |
| GET/POST/PATCH/DELETE | `/api/v1/teams` | Admin writes; managers read own teams |
| GET | `/api/v1/roles` | Admin |
| GET/POST/PATCH/DELETE | `/api/v1/customers` | Admin global; managers team-scoped; employees assigned records |
| GET | `/api/v1/customers/duplicates` | Authenticated; matching is limited to records visible to the caller |
| POST | `/api/v1/customers/:id/notes` | Customer owner/team scope |
| POST | `/api/v1/customers/:id/contacts` | Customer owner/team scope |
| GET/POST/PATCH/DELETE | `/api/v1/leads` | Admin global; managers team-scoped; employees assigned leads |
| GET | `/api/v1/reports/leads` | Admin global; managers team-scoped. Lead summary and preview; filters: `status`, `ownerId`, `createdFrom`, `createdTo`, `timeZone` |
| GET | `/api/v1/reports/leads/export?format=pdf\|xlsx` | Admin global; managers team-scoped. Downloads the filtered report (up to 5,000 leads) |
| GET/POST | `/api/v1/calls` | Scoped call history and manual call logging |
| POST | `/api/v1/calls/dial` | Authenticated; starts a mock outbound call for a visible customer |
| POST | `/api/v1/calls/:id/complete` | Call owner or manager/admin within the team scope |
| GET | `/api/v1/calls/dispositions` | Authenticated active disposition codes |
| POST | `/api/v1/calls/:id/notes` | Call owner or manager/admin within the team scope |
| POST | `/api/v1/calls/:id/recording` | Manager/admin; consent required |
| GET | `/api/v1/calls/:id/recording` | Scoped call access; consent and retention checked |
| GET/POST/PATCH/DELETE | `/api/v1/tasks` | Admin global; managers team-scoped; employees assigned tasks only |
| POST | `/api/v1/chat` | Authenticated; CRM assistant chat, read-only and limited to records the caller can see. 10 requests/minute |
| POST | `/api/v1/ai/complete` | Authenticated; single prompt completion. 10 requests/minute |

Access JWTs expire after 15 minutes. Rotating opaque refresh tokens are stored only as HMAC hashes and delivered in an HttpOnly, SameSite=Strict cookie. Failed login attempts are locked for 15 minutes after five failures. Each protected request rechecks active account status and current role. Forgot-password delivery is disabled until `SMTP_HOST` and `SMTP_FROM` are configured; set SMTP credentials as needed in `.env`.

The UI includes sign-in and password recovery; user/team administration; searchable, paginated customer records with assignment, consent, tags, duplicate checks, a customer detail drawer, contact methods, notes, scoped call history, and follow-ups; a searchable kanban lead pipeline; call history/manual logging, mock click-to-call, dispositions, notes, recording metadata and consent-checked playback; and task creation, assignment, completion, and overdue indicators. The application shell has a collapsible navigation rail, global customer search, responsive layout, and light/dark theme toggle. Prisma schema: `backend/prisma/schema.prisma`; migration history: `backend/prisma/migrations/`.

## AI assistant

In the app, click **Assistant** in the top bar to open the chat panel (`frontend/src/features/assistant/`). The conversation is kept in memory while you move between pages and is cleared on sign-out, on reload, or with the clear button.

`POST /api/v1/chat` is a chat assistant for sales and support staff, built on the Claude API (`backend/src/ai/`). The client sends the conversation so far and gets the assistant's answer back:

```json
// Request
{ "messages": [{ "role": "user", "content": "What follow-ups are due today?" }] }

// Response
{ "reply": "..." }
```

`messages` holds 1–20 entries; each has a `role` of `user` or `assistant` and up to 4,000 characters of `content`, and the last entry must be from the user. The server keeps no chat history, so the client resends the conversation with each request.

The assistant answers by calling read-only tools, which run as the signed-in user and reuse the same role and team scoping as the REST endpoints:

| Tool | Returns |
|---|---|
| `get_followups` | Open and in-progress tasks that are overdue or due within the next 0–30 days (UTC) |
| `search_customers` | Up to 10 customers matching name, company, email, or phone |
| `get_stale_leads` | Leads that aren't won or lost and haven't been updated for 1–365 days |
| `get_customer_history` | A customer's 5 most recent notes (cut to 1,000 characters) and 5 most recent calls |

Deleted records are excluded. The assistant can't create or change records. A conversation stops after 6 tool-calling rounds. If the model declines a request, the endpoint returns 422; if the model can't be reached or isn't configured, it returns 503 or 502.

Configuration, in `.env` (or `backend/.env` without Docker):

| Variable | Default | Purpose |
|---|---|---|
| `ANTHROPIC_API_KEY` | — | Required for the AI endpoints. The rest of the API starts without it. |
| `ANTHROPIC_MODEL` | `claude-opus-5-5` | Model for chat and completions |
| `ANTHROPIC_EFFORT` | `medium` | `low`, `medium`, `high`, `xhigh`, or `max` |

`docker-compose.yml` passes only `ANTHROPIC_API_KEY` to the backend container; add `ANTHROPIC_MODEL` or `ANTHROPIC_EFFORT` to the backend service's `environment` to change them under Docker.

## Development seed

Seed accounts (all use `SEED_PASSWORD`, default `ChangeMe123!` for local setup):

| Role | Email |
|---|---|
| Administrator | `admin@connectcrm.local` |
| Manager | `manager1@connectcrm.local`, `manager2@connectcrm.local` |
| Employee | `agent1@connectcrm.local` through `agent6@connectcrm.local` |

The idempotent seed also inserts two teams, six dispositions, one queue per team, a basic QA form, 50 customers, and 200 completed sample calls assigned to seeded agents. Synthetic customer data is for development only.

## Build without Docker

Use Node.js 22 and PostgreSQL 16. Install dependencies from `backend/` and `frontend/`, set each app's environment from its `.env.example`, then run Prisma migrations and seed before starting the apps:

```powershell
Set-Location backend
npm install
npx prisma generate
npm run build
npx prisma migrate deploy
npx prisma db seed
npm run start:dev
```

In a second terminal:

```powershell
Set-Location frontend
npm install
npm run dev
```

Run `npm run lint` and `npm run format:check` in either app folder for the
configured ESLint and Prettier checks.

## Phase plan

1. Project scaffolding, Docker, schema, migrations, seed data — complete.
2. Authentication, RBAC, user and team management — complete.
3. Customer/lead modules and application shell — complete.
4. Call logging, dispositions, recordings, and tasks — in progress.
5. Real-time monitoring, presence, and notifications.
6. Quality management, reports, and dashboards.
7. Audit logs, settings, testing, security hardening, and final documentation.
