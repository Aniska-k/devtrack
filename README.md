# DevTrack – Project & Issue Management Platform

DevTrack is a full-stack project and issue management application designed to help development teams organize projects, track issues, assign responsibilities, collaborate, and monitor progress through a centralized workspace.

**Live Demo:** [Open DevTrack](https://devtrack-woad-eta.vercel.app/app)

## Features

- **Authentication:** Secure user registration, login, and logout.
- **Workspace Management:** Create workspaces and manage team members.
- **Role-Based Access Control:** Owner, admin, and member permissions.
- **Project Management:** Create, view, update, and delete projects.
- **Issue Tracking:** Create, assign, update, and manage issues.
- **Priority & Status Management:** Organize issues by priority and status.
- **Comments:** Collaborate through issue discussions.
- **Dashboard:** View project statistics, issue summaries, and progress.
- **My Issues:** Track issues assigned to the logged-in user.
- **Activity Tracking:** Monitor recent workspace activity.
- **Search & Filtering:** Search and filter issues across workspaces.
- **Responsive Interface:** Access the application across different screen sizes.

## Tech Stack

| Category | Technologies |
|---|---|
| Frontend | React, TypeScript, Vite, CSS |
| Backend | Node.js, Express.js, TypeScript |
| Database | MongoDB, Mongoose |
| Authentication | JWT, HTTP-only Cookies, bcrypt |
| Validation | Zod |
| Deployment | Vercel, Render |
| Database Hosting | MongoDB Atlas |

## Architecture

DevTrack follows a client-server architecture within a monorepo structure.

- **Frontend:** React and TypeScript provide the user interface, with Vite managing development and production builds.
- **Backend:** Node.js and Express.js provide REST API endpoints for authentication, workspaces, projects, issues, comments, and activity tracking.
- **Database:** MongoDB stores application data, with Mongoose handling database models and persistence.
- **Authentication:** JWT-based authentication using HTTP-only cookies.
- **Validation:** Zod validates incoming API requests.
- **Authorization:** Role-based access control ensures users can perform only actions permitted by their workspace roles.

The frontend communicates with the backend through API requests. The backend handles business logic, authorization, validation, and database operations.

## Project Structure

```text
devtrack/
├── apps/
│   ├── web/             # React frontend
│   └── api/             # Express backend
├── screenshots/         # Application screenshots
├── package.json         # Root workspace configuration
└── README.md
```

## Getting Started

### Prerequisites

- Node.js 20.19 or later
- npm
- MongoDB Atlas account or a MongoDB instance

### Installation

**1. Clone the repository**

```bash
git clone https://github.com/Aniska-k/devtrack.git
```

**2. Navigate to the project directory**

```bash
cd devtrack
```

**3. Install dependencies**

```bash
npm install
```

**4. Configure environment variables**

- Refer to `apps/api/.env.example`.
- Create an `apps/api/.env` file.
- Configure the required MongoDB connection string and authentication environment variables.
- Keep secret values private and never commit your `.env` file.

**5. Start the development servers**

```bash
npm run dev
```

### Build and Type Checking

Run TypeScript checks:

```bash
npm run typecheck
```

Build the frontend and backend:

```bash
npm run build
```

## Testing & Verification

The project was verified through automated tests, database integration checks, and production build checks.

- **API Tests:** 11 API tests passed in the final integration test suite.
- **MongoDB Atlas Integration:** Verified database connectivity and application flows involving authentication, workspaces, projects, issues, activity, and member-removal cleanup.
- **TypeScript:** Type checking passed for the frontend and backend.
- **Production Build:** Frontend and backend production builds completed successfully.
- **Deployment:** Backend deployment on Render and frontend deployment on Vercel were verified.

## CodeZero Development Experience

CodeZero was used as an AI-assisted development tool throughout the development of DevTrack. Development was carried out in smaller implementation phases, with code review, debugging, testing, and verification.

Examples of tasks completed with CodeZero:

1. **Project Scaffolding:** Established the MERN monorepo using npm workspaces, React, Vite, TypeScript, Express, and Mongoose.
2. **Authentication:** Implemented registration, login, logout, password hashing, JWT authentication, and HTTP-only cookie handling.
3. **Workspace & Project Management:** Developed workspace and project CRUD operations with role-based access control.
4. **Issue Tracking:** Implemented issue creation, assignment, status and priority management, comments, filtering, and member-specific permissions.
5. **Dashboard & Activity Tracking:** Developed dashboard statistics, project completion tracking, workspace-wide issue search, and recent activity tracking.

CodeZero also assisted with debugging, resolving implementation issues, improving existing functionality, and verifying production builds.

## Screenshots

Application screenshots are available in the [screenshots](screenshots/) directory.

## Deployment

The application uses the following services:

- **Frontend:** [Vercel](https://vercel.com/)
- **Backend:** [Render](https://render.com/)
- **Database:** [MongoDB Atlas](https://www.mongodb.com/atlas)

**Live Application:** [https://devtrack-woad-eta.vercel.app/app](https://devtrack-woad-eta.vercel.app/app)

## Author

**Aniska K**

B.Tech Information Technology Student

- **GitHub:** [Aniska-k](https://github.com/Aniska-k)

---

Built with React, Node.js, Express, and MongoDB.
