# ConnectCRM repository guide

## Build, test, and lint

Use Node.js 22 and PostgreSQL 16 as described in [README.md](../README.md). The frontend and backend are independent npm packages; run commands from the indicated directory.

Backend (`backend/`):

- `npm run build` — build the NestJS API and Prisma seed.
- `npm test` — run Jest tests.
- `npm test -- --runTestsByPath src/auth/auth.service.spec.ts` — run one test file.
- `npm test -- --runTestsByPath src/auth/auth.service.spec.ts -t "test name"` — filter to one named test.
- `npm run lint` and `npm run format:check` — ESLint and Prettier checks.

Frontend (`frontend/`):

- `npm run build` — type-check and create the Vite production build.
- `npm run lint` and `npm run format:check` — ESLint and Prettier checks.

For the full local stack, `docker compose up --build` starts PostgreSQL, the API, and the web app. Follow the README for environment setup and database lifecycle commands.

## Architecture

- The frontend is a React 18 + TypeScript + Vite SPA. [App.tsx](../frontend/src/App.tsx) defines routes and access boundaries; workflow pages live in `frontend/src/features/`, with shared shell/layout under `frontend/src/layout/`.
- The NestJS API is organized by domain modules under `backend/src/`. [app.module.ts](../backend/src/app.module.ts) composes them, and [main.ts](../backend/src/main.ts) sets the `/api/v1` prefix, global request validation, CORS, security middleware, and Swagger at `/docs`.
- Domain modules use controllers for HTTP routing and services for business logic and Prisma access. [Prisma schema](../backend/prisma/schema.prisma) defines the PostgreSQL data model; committed migrations in `backend/prisma/migrations/` are its versioned database history.
- The browser calls the API through the shared Axios client in `frontend/src/services/api.ts`. Vite proxies `/api` to the backend in development; the shared client handles credentials and access-token refresh. React Query is shared via `frontend/src/services/queryClient.ts`, while auth state is in `frontend/src/stores/`.

## Repository-specific conventions

- Keep authorization in the backend: controllers apply JWT/role guards, and services derive record visibility from the authenticated `AuthUser` (including team/ownership scope). A role guard alone does not enforce per-record access.
- Use DTO classes with `class-validator` for API input. The global `ValidationPipe` transforms input, strips unknown fields, and rejects non-whitelisted fields; route IDs are validated with Nest pipes.
- Preserve soft-delete and visibility behavior in Prisma queries: records commonly use `deletedAt: null`, and list/detail queries apply actor scope before reading or mutating data.
- When changing the data model, update `backend/prisma/schema.prisma` and add a migration; keep migration history committed and use the Prisma scripts documented in the backend package.
- Keep frontend API calls on the shared Axios client so requests retain the configured base URL, cookies, and refresh behavior. Use the shared React Query client for server-state cache operations.
- Root Prettier settings are in `.prettierrc.json`; each package’s scripts and ESLint config define its checks.
