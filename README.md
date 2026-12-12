# DevTrack

DevTrack is a developer project and issue tracker. It is organized as an npm
workspaces monorepo with a React web app and an Express API.

## Prerequisites

- Node.js 20.19 or newer
- npm (included with Node.js)
- A MongoDB Atlas account for running the API locally

## Project layout

- `apps/web`: React, Vite, and TypeScript frontend
- `apps/api`: Express and TypeScript API with Mongoose

## Getting started

After cloning the repository, install dependencies from the repository root
with `npm install`. Copy `apps/api/.env.example` to `apps/api/.env`, then
replace its example values with your local settings. In PowerShell, run:

```powershell
Copy-Item apps/api/.env.example apps/api/.env
```

Never commit `.env` files or put server credentials in frontend environment
variables.

### MongoDB Atlas

Create a MongoDB Atlas development cluster and a database user with only the
permissions the app needs. Add your current IP address to the Atlas network
access list; do not allow access from every IP address for convenience. Copy
the Atlas connection string into `MONGODB_URI` in `apps/api/.env`, replace the
username and password placeholders, and keep the database name as `devtrack`.
The API validates its settings at startup and connects to MongoDB before it
starts listening.

Use `npm run dev` from the root to start the frontend and API together. The
frontend forwards local `/api` requests to the API. Use `npm run typecheck`
and `npm run build` at the root to check the workspaces.
