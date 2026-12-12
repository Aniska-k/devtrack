# DevTrack

DevTrack is a team project and issue tracker built as a TypeScript npm-workspaces monorepo. It includes an authenticated React frontend and an Express API backed by MongoDB Atlas.

## Features

- Account registration, sign-in, session restoration, and sign-out with an HTTP-only cookie.
- Workspaces with owner, admin, and member roles, plus registered-user invitations.
- Projects with status, descriptions, and workspace-member lists.
- Project issue tracking with priorities, statuses, workspace-member assignments, and comments.
- Workspace dashboard statistics, project completion indicators, workspace-wide issue search, My Issues, and recent activity.
- Responsive workspace navigation with Overview, All Issues, My Issues, Projects, and Team Members views.

Workspace membership is enforced by the API. Owners and admins can manage workspaces, projects, and issues. Workspace members can view and comment on issues and update issue status; they cannot change other issue fields or delete issues.

## Architecture

- `apps/web`: React, Vite, and TypeScript single-page frontend.
- `apps/api`: Express and TypeScript REST API, Zod request validation, Mongoose models/stores, and MongoDB Atlas connection.
- `apps/api/src/auth`: password hashing, JWT cookie sessions, and authentication middleware.
- `apps/api/src/workspaces`: workspace membership, roles, and project APIs.
- `apps/api/src/issues`: issue and comment APIs and persistence.
- `apps/api/src/dashboard` and `apps/api/src/activity`: workspace summaries, search, activity persistence, and feed APIs.

The frontend uses relative `/api/...` requests. Vite proxies these to the local API during development.

## Prerequisites

- Node.js 22.24.0 (the repository pin is in `.node-version`)
- npm
- A MongoDB Atlas cluster and database user for local API development

## Local setup

From the repository root, install dependencies:

```powershell
npm install
Copy-Item apps/api/.env.example apps/api/.env
```

Edit `apps/api/.env` locally and set:

- `NODE_ENV=development`
- `HOST=127.0.0.1` (the local-only default)
- `PORT=3001`
- `TRUST_PROXY_HOPS=0` (the local default; change only when running behind a known reverse proxy)
- `MONGODB_URI` to your Atlas SRV connection string, using the `devtrack` database name
- `JWT_SECRET` to a private random value of at least 32 characters

Generate a suitable secret with:

```powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

In Atlas, create a database user with only the access this app needs and add the network address used by your development machine. Do not allow unrestricted network access for convenience. Never put the Atlas URI or JWT secret in frontend variables or commit `.env` files.

Start both apps from the repository root:

```powershell
npm run dev
```

Open the Vite URL printed by the frontend process. Register at `/register` or sign in at `/login`; the authenticated workspace is at `/app`. The API validates required settings and connects to MongoDB before it starts listening. Its liveness endpoint is `/api/v1/health/live`.

Login and registration limits are enabled only when `NODE_ENV=production`: 10 login attempts per 15 minutes and 5 registrations per hour per client IP. Development and test app instances leave these limits disabled. Behind a trusted reverse proxy, set `TRUST_PROXY_HOPS` to the exact number of proxy hops so Express can identify client IPs safely; leave it at `0` when requests connect directly.

## Verification

Run from the repository root:

```powershell
npm.cmd run typecheck
npm.cmd test --workspace @devtrack/api
npm.cmd run build
```

The API test suite uses in-memory stores for authentication, workspace authorization, dashboard endpoint checks, rate-limit responses, and environment parsing. To run the Atlas-backed integration smoke test against the configured local `apps/api/.env`, use PowerShell:

```powershell
$env:DEVTRACK_RUN_ATLAS_TESTS = '1'
npm.cmd run test:atlas --workspace @devtrack/api
Remove-Item Env:DEVTRACK_RUN_ATLAS_TESTS
```

The integration test creates uniquely named temporary accounts, workspace, projects, issues, comments, and activity events, then removes the test data during teardown. Run it only with a non-production Atlas database.

## API outline

- `POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `GET /api/v1/auth/me`, `POST /api/v1/auth/logout`
- `/api/v1/workspaces`: create/list workspaces; workspace-scoped routes provide details, member/role management, and project CRUD.
- `/api/v1/workspaces/:workspaceId/projects/:projectId/issues`: issue CRUD and comments.
- `/api/v1/workspaces/:workspaceId/dashboard`: workspace statistics and per-project progress.
- `/api/v1/workspaces/:workspaceId/issues/search`: membership-scoped cross-project search.
- `/api/v1/workspaces/:workspaceId/activity`: recent membership-scoped activity.

All protected routes use the HTTP-only session cookie and enforce workspace membership in the API. Request bodies, filters, and route IDs are validated.

## Submission and deployment notes

No screenshots or demo recordings are currently included in the repository. Add genuine screenshots of the login, dashboard, project issues, and mobile navigation if the submission rubric requests visual evidence.

The API binds to `HOST` and `PORT`; use `HOST=127.0.0.1` for local development and configure the hosting platform's required public interface (commonly `0.0.0.0`) for a public service. A public deployment also needs a frontend/API routing setup that preserves same-origin `/api` requests and secure cookies, correct `TRUST_PROXY_HOPS`, production environment variables, a suitable Atlas network path, and a live deployment smoke test. Do not use the development cluster or unrestricted Atlas access for production.

The Render Blueprint in `render.yaml` pins Node.js 22.24.0, binds the API to `0.0.0.0`, and builds the API from the monorepo root. Its build command uses `npm ci --include=dev` because TypeScript, `@types/node`, `@types/express`, and `@types/jsonwebtoken` are build-time development dependencies. A production `NODE_ENV` otherwise makes npm omit those packages during a plain `npm ci`. Supply the Atlas `MONGODB_URI` when configuring the Blueprint; Render generates `JWT_SECRET`.
