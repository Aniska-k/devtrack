import { Router, type Response } from "express";
import { z } from "zod";
import { requireAuth } from "../auth/middleware.js";
import type { UserStore } from "../auth/user-store.js";
import type { ActivityStore } from "../activity/store.js";
import { issuePriorities, issueStatuses } from "../models/issue.js";
import { isObjectId, type WorkspaceStore } from "../workspaces/store.js";
import type { IssueFilters } from "../issues/store.js";
import type { DashboardStore } from "./store.js";

const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i).transform((value) => value.toLowerCase());
const searchQuery = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(issueStatuses).optional(),
  priority: z.enum(issuePriorities).optional(),
  assigneeId: z.union([objectIdSchema, z.literal("me"), z.literal("unassigned")]).optional(),
  projectId: objectIdSchema.optional(),
}).strict();

function badQuery(response: Response, error: z.ZodError) {
  response.status(400).json({ error: "Invalid request", details: error.flatten().fieldErrors });
}

export function createDashboardRouter(
  dashboard: DashboardStore,
  activity: ActivityStore,
  workspaces: WorkspaceStore,
  users: UserStore,
  secret: string,
): Router {
  const router = Router();
  router.use(requireAuth(secret, users));
  router.use((_request, response, next) => { response.setHeader("Cache-Control", "no-store"); next(); });
  router.param("workspaceId", (request, response, next, value) => {
    const parsed = objectIdSchema.safeParse(value);
    if (!parsed.success || !isObjectId(parsed.data)) return response.status(400).json({ error: "Invalid workspaceId" });
    request.params.workspaceId = parsed.data;
    next();
  });

  router.get("/:workspaceId/dashboard", async (request, response, next) => {
    try {
      if (!(await workspaces.getRole(request.params.workspaceId, request.authUser!.id))) {
        return response.status(404).json({ error: "Workspace not found" });
      }
      response.json({ summary: await dashboard.summary(request.params.workspaceId, request.authUser!.id) });
    } catch (error) { next(error); }
  });

  router.get("/:workspaceId/issues/search", async (request, response, next) => {
    const parsed = searchQuery.safeParse(request.query);
    if (!parsed.success) return badQuery(response, parsed.error);
    try {
      if (!(await workspaces.getRole(request.params.workspaceId, request.authUser!.id))) {
        return response.status(404).json({ error: "Workspace not found" });
      }
      const filters: IssueFilters = { ...parsed.data, assigneeId: parsed.data.assigneeId === "me"
        ? request.authUser!.id : parsed.data.assigneeId };
      response.json({ issues: await dashboard.search(request.params.workspaceId, filters) });
    } catch (error) { next(error); }
  });

  router.get("/:workspaceId/activity", async (request, response, next) => {
    const limitValue = request.query.limit === undefined ? 20 : Number(request.query.limit);
    const parsedLimit = z.number().int().min(1).max(50).safeParse(limitValue);
    if (!parsedLimit.success || Object.keys(request.query).some((key) => key !== "limit")) {
      return response.status(400).json({ error: "Invalid activity limit" });
    }
    try {
      if (!(await workspaces.getRole(request.params.workspaceId, request.authUser!.id))) {
        return response.status(404).json({ error: "Workspace not found" });
      }
      response.json({ activities: await activity.list(request.params.workspaceId, parsedLimit.data) });
    } catch (error) { next(error); }
  });

  return router;
}
