# DevTrack – Project & Issue Management Platform

DevTrack is a full-stack project and issue management application designed to help teams organize projects, track issues, assign responsibilities, and monitor development progress through a centralized workspace.

Live Demo

Try DevTrack: "https://devtrack-woad-eta.vercel.app/app" (https://devtrack-woad-eta.vercel.app/app)

The application is deployed using Vercel, Render, and MongoDB Atlas.

Features

- Authentication: Secure user registration and login.
- Workspace Management: Create workspaces and manage team members.
- Role-Based Access Control: Owner, admin, and member permissions.
- Project Management: Create, view, update, and delete projects.
- Issue Tracking: Create, assign, update, and manage issues.
- Priority & Status Management: Organize issues by priority and status.
- Comments: Collaborate through issue discussions.
- Dashboard: View project statistics, issue summaries, and progress.
- My Issues: Track issues assigned to the logged-in user.
- Activity Tracking: Monitor recent workspace activity.
- Search & Filtering: Find issues across workspaces.
- Responsive UI: Access the application across different screen sizes.

Tech Stack

Frontend

- React
- TypeScript
- Vite
- CSS

Backend

- Node.js
- Express.js
- TypeScript

Database

- MongoDB
- Mongoose

Authentication & Validation

- JWT
- HTTP-only Cookies
- bcrypt
- Zod

Architecture

DevTrack follows a client-server architecture using a monorepo structure.

- Frontend: React and TypeScript provide the user interface, with Vite handling development and production builds.
- Backend: Node.js and Express.js provide REST API endpoints for authentication, workspaces, projects, issues, comments, and activity tracking.
- Database: MongoDB stores application data, with Mongoose managing database models and operations.
- Authentication: JWT-based authentication using HTTP-only cookies.
- Validation: Zod validates incoming API requests.
- Authorization: Role-based access control ensures users can perform only the actions permitted by their workspace roles.

The frontend communicates with the backend through API requests, while the backend handles business logic and database operations.

Testing & Verification

The application was verified through the following checks:

- API Tests: Six API tests passed.
- MongoDB Atlas Integration: Verified authentication, workspace, project, issue, activity, and member-removal cleanup flows.
- TypeScript: Type checking passed for frontend and backend.
- Production Build: Frontend and backend production builds completed successfully.
- Code Quality: Git diff whitespace and formatting checks passed.

Verification Commands

npm run typecheck
npm run build

The application was also tested against the deployed backend and MongoDB Atlas configuration.

CodeZero Development Experience

CodeZero was used as an AI-assisted development tool throughout the development of DevTrack.

The following are examples of tasks completed with CodeZero:

1. Project Scaffolding: Set up the MERN monorepo structure using npm workspaces, React, Vite, TypeScript, Express, and Mongoose.

2. Authentication: Implemented user registration, login, logout, password hashing, JWT authentication, and HTTP-only cookie handling.

3. Workspace & Project Management: Developed workspace and project CRUD operations with role-based access control for owners, admins, and members.

4. Issue Tracking: Implemented issue creation, assignment, status and priority management, comments, filtering, and member-specific permissions.

5. Dashboard & Activity Tracking: Built dashboard statistics, project completion tracking, workspace-wide issue search, and recent activity tracking.

CodeZero also assisted with debugging, implementation improvements, and build verification during development.

Project Structure

devtrack/
├── apps/
│   ├── web/       # React frontend
│   └── api/       # Express backend
├── screenshots/  # Application screenshots
├── package.json
└── README.md

Getting Started

Prerequisites

- Node.js 20.19 or later
- npm
- MongoDB Atlas account or MongoDB instance

Installation

1. Clone the repository:

git clone https://github.com/Aniska-k/devtrack.git

2. Navigate to the project:

cd devtrack

3. Install dependencies:

npm install

4. Configure the environment variables using the provided ".env.example" file in "apps/api".

5. Start the development servers:

npm run dev

Build

To build the application:

npm run build

Screenshots

Application screenshots are available in the ""screenshots"" (screenshots/) folder.

Deployment

The application is deployed using:

- Vercel – Frontend hosting
- Render – Backend hosting
- MongoDB Atlas – Database hosting

Author

Aniska K

B.Tech Information Technology Student

GitHub: "Aniska-k" (https://github.com/Aniska-k)

---

Built with React, Node.js, Express, and MongoDB.
