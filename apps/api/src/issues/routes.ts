import { Router, type Response } from "express";
import { z } from "zod";
import { requireAuth } from "../auth/middleware.js";
import type { UserStore } from "../auth/user-store.js";
import type { ActivityStore } from "../activity/store.js";
import { issuePriorities, issueStatuses } from "../models/issue.js";
import type { WorkspaceRole } from "../models/workspace.js";
import { isObjectId, type WorkspaceStore } from "../workspaces/store.js";
import type { IssueFilters, IssueStore } from "./store.js";

const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i).transform((value) => value.toLowerCase());
const createIssueBody = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(10000).optional().default(""),
  priority: z.enum(issuePriorities).optional().default("medium"),
  status: z.enum(issueStatuses).optional().default("open"),
  assigneeId: objectIdSchema.nullable().optional().default(null),
}).strict();

const updateIssueBody = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(10000).optional(),
  priority: z.enum(issuePriorities).optional(),
  status: z.enum(issueStatuses).optional(),
  assigneeId: objectIdSchema.nullable().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "Provide at least one field to update");
const memberStatusBody = z.object({ status: z.enum(issueStatuses) }).strict();

const commentBody = z.object({ body: z.string().trim().min(1).max(5000) }).strict();
const issueQuery = z.object({
  status: z.enum(issueStatuses).optional(),
  priority: z.enum(issuePriorities).optional(),
  assigneeId: z.union([objectIdSchema, z.literal("unassigned")]).optional(),
  q: z.string().trim().max(100).optional(),
}).strict();

function invalidRequest(response: Response, error: z.ZodError) {
  response.status(400).json({ error: "Invalid request", details: error.flatten().fieldErrors });
}

function roleAccess(role: WorkspaceRole | null, allowed: WorkspaceRole[]): "missing" | "forbidden" | "allowed" {
  if (!role) return "missing";
  return allowed.includes(role) ? "allowed" : "forbidden";
}

export function createIssueRouter(
  issues: IssueStore,
  workspaces: WorkspaceStore,
  users: UserStore,
  secret: string,
  activity: ActivityStore,
): Router {
  const router = Router();
  router.use(requireAuth(secret, users));
  router.use((_request, response, next) => {
    response.setHeader("Cache-Control", "no-store");
    next();
  });

  for (const param of ["workspaceId", "projectId", "issueId"]) {
    router.param(param, (request, response, next, value) => {
      const parsed = objectIdSchema.safeParse(value);
      if (!parsed.success || !isObjectId(parsed.data)) {
        response.status(400).json({ error: `Invalid ${param}` });
        return;
      }
      request.params[param] = parsed.data;
      next();
    });
  }

  router.get("/:workspaceId/projects/:projectId/issues", async (request, response, next) => {
    const parsed = issueQuery.safeParse(request.query);
    if (!parsed.success) return invalidRequest(response, parsed.error);
    try {
      const role = await workspaces.getRole(request.params.workspaceId, request.authUser!.id);
      if (!role) return response.status(404).json({ error: "Project not found" });
      const issuesResult = await issues.listIssues(
        request.params.workspaceId,
        request.params.projectId,
        parsed.data as IssueFilters,
      );
      if (!issuesResult) return response.status(404).json({ error: "Project not found" });
      response.json({ issues: issuesResult });
    } catch (error) { next(error); }
  });

  router.post("/:workspaceId/projects/:projectId/issues", async (request, response, next) => {
    const parsed = createIssueBody.safeParse(request.body);
    if (!parsed.success) return invalidRequest(response, parsed.error);
    try {
      const role = await workspaces.getRole(request.params.workspaceId, request.authUser!.id);
      const access = roleAccess(role, ["owner", "admin"]);
      if (access === "missing") return response.status(404).json({ error: "Project not found" });
      if (access === "forbidden") return response.status(403).json({ error: "Only owners and admins can manage issues" });
      if (!(await issues.projectExists(request.params.workspaceId, request.params.projectId))) {
        return response.status(404).json({ error: "Project not found" });
      }
      if (parsed.data.assigneeId && !(await issues.assigneeIsWorkspaceMember(request.params.workspaceId, parsed.data.assigneeId))) {
        return response.status(400).json({ error: "Assignee must belong to this workspace" });
      }
      const issue = await issues.createIssue(
        request.params.workspaceId,
        request.params.projectId,
        request.authUser!.id,
        parsed.data,
      );
      if (!issue) return response.status(404).json({ error: "Project not found" });
      await activity.record({ workspaceId: issue.workspaceId, projectId: issue.projectId, issueId: issue.id,
        actorId: request.authUser!.id, type: "issue-created", issueTitle: issue.title });
      response.status(201).json({ issue });
    } catch (error) { next(error); }
  });

  router.get("/:workspaceId/projects/:projectId/issues/:issueId", async (request, response, next) => {
    try {
      const role = await workspaces.getRole(request.params.workspaceId, request.authUser!.id);
      if (!role) return response.status(404).json({ error: "Issue not found" });
      const issue = await issues.getIssue(request.params.workspaceId, request.params.projectId, request.params.issueId);
      if (!issue) return response.status(404).json({ error: "Issue not found" });
      response.json({ issue });
    } catch (error) { next(error); }
  });

  router.patch("/:workspaceId/projects/:projectId/issues/:issueId", async (request, response, next) => {
    try {
      const role = await workspaces.getRole(request.params.workspaceId, request.authUser!.id);
      if (!role) return response.status(404).json({ error: "Issue not found" });
      if (role === "member" && typeof request.body === "object" && request.body !== null &&
        Object.keys(request.body).some((key) => key !== "status")) {
        return response.status(403).json({ error: "Members can only update issue status" });
      }
      const parsed = (role === "member" ? memberStatusBody : updateIssueBody).safeParse(request.body);
      if (!parsed.success) return invalidRequest(response, parsed.error);
      if ("assigneeId" in parsed.data && parsed.data.assigneeId && !(await issues.assigneeIsWorkspaceMember(request.params.workspaceId, parsed.data.assigneeId))) {
        return response.status(400).json({ error: "Assignee must belong to this workspace" });
      }
      const previous = await issues.getIssue(request.params.workspaceId, request.params.projectId, request.params.issueId);
      if (!previous) return response.status(404).json({ error: "Issue not found" });
      const issue = await issues.updateIssue(
        request.params.workspaceId,
        request.params.projectId,
        request.params.issueId,
        parsed.data,
      );
      if (!issue) return response.status(404).json({ error: "Issue not found" });
      if (previous.status !== issue.status) await activity.record({ workspaceId: issue.workspaceId, projectId: issue.projectId,
        issueId: issue.id, actorId: request.authUser!.id, type: "status-changed", issueTitle: issue.title,
        fromValue: previous.status, toValue: issue.status });
      if (previous.assignee?.id !== issue.assignee?.id) await activity.record({ workspaceId: issue.workspaceId, projectId: issue.projectId,
        issueId: issue.id, actorId: request.authUser!.id, type: "assignment-changed", issueTitle: issue.title,
        fromValue: previous.assignee?.name.slice(0, 50) ?? "Unassigned", toValue: issue.assignee?.name.slice(0, 50) ?? "Unassigned" });
      response.json({ issue });
    } catch (error) { next(error); }
  });

  router.delete("/:workspaceId/projects/:projectId/issues/:issueId", async (request, response, next) => {
    try {
      const role = await workspaces.getRole(request.params.workspaceId, request.authUser!.id);
      const access = roleAccess(role, ["owner", "admin"]);
      if (access === "missing") return response.status(404).json({ error: "Issue not found" });
      if (access === "forbidden") return response.status(403).json({ error: "Only owners and admins can manage issues" });
      const deleted = await issues.deleteIssue(request.params.workspaceId, request.params.projectId, request.params.issueId);
      if (!deleted) return response.status(404).json({ error: "Issue not found" });
      response.status(204).end();
    } catch (error) { next(error); }
  });

  router.get("/:workspaceId/projects/:projectId/issues/:issueId/comments", async (request, response, next) => {
    try {
      const role = await workspaces.getRole(request.params.workspaceId, request.authUser!.id);
      if (!role) return response.status(404).json({ error: "Issue not found" });
      const comments = await issues.listComments(request.params.workspaceId, request.params.projectId, request.params.issueId);
      if (!comments) return response.status(404).json({ error: "Issue not found" });
      response.json({ comments });
    } catch (error) { next(error); }
  });

  router.post("/:workspaceId/projects/:projectId/issues/:issueId/comments", async (request, response, next) => {
    const parsed = commentBody.safeParse(request.body);
    if (!parsed.success) return invalidRequest(response, parsed.error);
    try {
      const role = await workspaces.getRole(request.params.workspaceId, request.authUser!.id);
      if (!role) return response.status(404).json({ error: "Issue not found" });
      const comment = await issues.addComment(
        request.params.workspaceId,
        request.params.projectId,
        request.params.issueId,
        request.authUser!.id,
        parsed.data.body,
      );
      if (!comment) return response.status(404).json({ error: "Issue not found" });
      const issue = await issues.getIssue(request.params.workspaceId, request.params.projectId, request.params.issueId);
      if (issue) await activity.record({ workspaceId: issue.workspaceId, projectId: issue.projectId, issueId: issue.id,
        actorId: request.authUser!.id, type: "comment-added", issueTitle: issue.title });
      response.status(201).json({ comment });
    } catch (error) { next(error); }
  });

  return router;
}
