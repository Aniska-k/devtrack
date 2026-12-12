import express, { type ErrorRequestHandler } from "express";
import { createAuthRouter } from "./auth/routes.js";
import { MongoUserStore, type UserStore } from "./auth/user-store.js";
import { createWorkspaceRouter } from "./workspaces/routes.js";
import { MongoWorkspaceStore, type WorkspaceStore } from "./workspaces/store.js";
import { createIssueRouter } from "./issues/routes.js";
import { MongoIssueStore, type IssueStore } from "./issues/store.js";
import { createDashboardRouter } from "./dashboard/routes.js";
import { MongoDashboardStore, type DashboardStore } from "./dashboard/store.js";
import { MongoActivityStore, type ActivityStore } from "./activity/store.js";

export type AppRuntimeOptions = { rateLimitAuth?: boolean; trustProxyHops?: number };

export function createApp(
  jwtSecret: string,
  secureCookies = false,
  users: UserStore = new MongoUserStore(),
  workspaces: WorkspaceStore = new MongoWorkspaceStore(),
  issues: IssueStore = new MongoIssueStore(),
  dashboard: DashboardStore = new MongoDashboardStore(),
  activity: ActivityStore = new MongoActivityStore(),
  options: AppRuntimeOptions = {},
) {
  const app = express();
  app.set("trust proxy", options.trustProxyHops ?? 0);

  app.use(express.json({ limit: "10kb" }));

  app.get("/api/v1/health/live", (_request, response) => {
    response.status(200).json({ status: "ok" });
  });

  app.use("/api/v1/auth", createAuthRouter(users, jwtSecret, secureCookies, options.rateLimitAuth ?? false));
  app.use("/api/v1/workspaces", createWorkspaceRouter(workspaces, users, jwtSecret));
  app.use("/api/v1/workspaces", createIssueRouter(issues, workspaces, users, jwtSecret, activity));
  app.use("/api/v1/workspaces", createDashboardRouter(dashboard, activity, workspaces, users, jwtSecret));

  app.use((_request, response) => {
    response.status(404).json({ error: "Not found" });
  });

  const errorHandler: ErrorRequestHandler = (error, _request, response, _next) => {
    if (error instanceof SyntaxError && "body" in error) {
      response.status(400).json({ error: "Invalid JSON body" });
      return;
    }
    if (typeof error === "object" && error !== null && "type" in error && error.type === "entity.too.large") {
      response.status(413).json({ error: "Request body is too large" });
      return;
    }
    console.error(error);
    response.status(500).json({ error: "Internal server error" });
  };
  app.use(errorHandler);

  return app;
}
