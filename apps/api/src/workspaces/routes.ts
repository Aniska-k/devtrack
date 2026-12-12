import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../auth/middleware.js";
import type { UserStore } from "../auth/user-store.js";
import { projectStatuses } from "../models/project.js";
import type { WorkspaceRole } from "../models/workspace.js";
import { isObjectId, type ProjectInput, type WorkspaceStore } from "./store.js";

const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i).transform((value) => value.toLowerCase());
const nameSchema = z.string().trim().min(1).max(100);
const descriptionSchema = z.string().trim().max(500);

const createWorkspaceBody = z.object({
  name: nameSchema,
  description: descriptionSchema.optional().default(""),
}).strict();

const updateWorkspaceBody = z.object({
  name: nameSchema.optional(),
  description: descriptionSchema.optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "Provide at least one field to update");

const addMemberBody = z.object({
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  role: z.enum(["admin", "member"]).optional().default("member"),
}).strict();

const changeRoleBody = z.object({ role: z.enum(["admin", "member"]) }).strict();

const memberIdsSchema = z.array(objectIdSchema).max(100).superRefine((values, context) => {
  if (new Set(values).size !== values.length) {
    context.addIssue({ code: "custom", message: "Project members must be unique" });
  }
});

const createProjectBody = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(1000).optional().default(""),
  status: z.enum(projectStatuses).optional().default("planned"),
  memberIds: memberIdsSchema.optional().default([]),
}).strict();

const updateProjectBody = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(1000).optional(),
  status: z.enum(projectStatuses).optional(),
  memberIds: memberIdsSchema.optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "Provide at least one field to update");

function invalidRequest(response: import("express").Response, error: z.ZodError) {
  response.status(400).json({ error: "Invalid request", details: error.flatten().fieldErrors });
}

function checkRole(role: WorkspaceRole | null, allowed: WorkspaceRole[]): "missing" | "forbidden" | "allowed" {
  if (!role) return "missing";
  return allowed.includes(role) ? "allowed" : "forbidden";
}

export function createWorkspaceRouter(store: WorkspaceStore, users: UserStore, secret: string): Router {
  const router = Router();
  router.use(requireAuth(secret, users));
  router.use((_request, response, next) => {
    response.setHeader("Cache-Control", "no-store");
    next();
  });

  for (const param of ["workspaceId", "projectId", "memberId"]) {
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

  router.get("/", async (request, response, next) => {
    try {
      response.json({ workspaces: await store.listWorkspaces(request.authUser!.id) });
    } catch (error) { next(error); }
  });

  router.post("/", async (request, response, next) => {
    const parsed = createWorkspaceBody.safeParse(request.body);
    if (!parsed.success) return invalidRequest(response, parsed.error);
    try {
      const workspace = await store.createWorkspace(request.authUser!.id, parsed.data);
      response.status(201).json({ workspace });
    } catch (error) { next(error); }
  });

  router.get("/:workspaceId", async (request, response, next) => {
    try {
      const workspace = await store.getWorkspace(request.params.workspaceId, request.authUser!.id);
      if (!workspace) return response.status(404).json({ error: "Workspace not found" });
      response.json({ workspace });
    } catch (error) { next(error); }
  });

  router.patch("/:workspaceId", async (request, response, next) => {
    const parsed = updateWorkspaceBody.safeParse(request.body);
    if (!parsed.success) return invalidRequest(response, parsed.error);
    try {
      const role = await store.getRole(request.params.workspaceId, request.authUser!.id);
      const access = checkRole(role, ["owner", "admin"]);
      if (access === "missing") return response.status(404).json({ error: "Workspace not found" });
      if (access === "forbidden") return response.status(403).json({ error: "Insufficient workspace permissions" });
      await store.updateWorkspace(request.params.workspaceId, parsed.data);
      const workspace = await store.getWorkspace(request.params.workspaceId, request.authUser!.id);
      response.json({ workspace });
    } catch (error) { next(error); }
  });

  router.delete("/:workspaceId", async (request, response, next) => {
    try {
      const role = await store.getRole(request.params.workspaceId, request.authUser!.id);
      const access = checkRole(role, ["owner"]);
      if (access === "missing") return response.status(404).json({ error: "Workspace not found" });
      if (access === "forbidden") return response.status(403).json({ error: "Only the workspace owner can delete it" });
      await store.deleteWorkspace(request.params.workspaceId);
      response.status(204).end();
    } catch (error) { next(error); }
  });

  router.post("/:workspaceId/members", async (request, response, next) => {
    const parsed = addMemberBody.safeParse(request.body);
    if (!parsed.success) return invalidRequest(response, parsed.error);
    try {
      const role = await store.getRole(request.params.workspaceId, request.authUser!.id);
      const access = checkRole(role, ["owner", "admin"]);
      if (access === "missing") return response.status(404).json({ error: "Workspace not found" });
      if (access === "forbidden") return response.status(403).json({ error: "Insufficient workspace permissions" });
      if (parsed.data.role === "admin" && role !== "owner") {
        return response.status(403).json({ error: "Only the owner can add an admin" });
      }
      const result = await store.addMember(request.params.workspaceId, parsed.data.email, parsed.data.role);
      if (result === "missing-user") return response.status(404).json({ error: "Registered user not found" });
      if (result === "missing-workspace") return response.status(404).json({ error: "Workspace not found" });
      if (result === "duplicate") return response.status(409).json({ error: "User is already a workspace member" });
      const workspace = await store.getWorkspace(request.params.workspaceId, request.authUser!.id);
      response.status(201).json({ workspace });
    } catch (error) { next(error); }
  });

  router.patch("/:workspaceId/members/:memberId", async (request, response, next) => {
    const parsed = changeRoleBody.safeParse(request.body);
    if (!parsed.success) return invalidRequest(response, parsed.error);
    try {
      const role = await store.getRole(request.params.workspaceId, request.authUser!.id);
      const access = checkRole(role, ["owner"]);
      if (access === "missing") return response.status(404).json({ error: "Workspace not found" });
      if (access === "forbidden") return response.status(403).json({ error: "Only the workspace owner can change roles" });
      const workspace = await store.getWorkspace(request.params.workspaceId, request.authUser!.id);
      const target = workspace?.members.find((member) => member.userId === request.params.memberId);
      if (!target) return response.status(404).json({ error: "Workspace member not found" });
      if (target.role === "owner") return response.status(409).json({ error: "Workspace ownership cannot be changed here" });
      await store.setMemberRole(request.params.workspaceId, request.params.memberId, parsed.data.role);
      response.json({ workspace: await store.getWorkspace(request.params.workspaceId, request.authUser!.id) });
    } catch (error) { next(error); }
  });

  router.delete("/:workspaceId/members/:memberId", async (request, response, next) => {
    try {
      const role = await store.getRole(request.params.workspaceId, request.authUser!.id);
      const access = checkRole(role, ["owner", "admin"]);
      if (access === "missing") return response.status(404).json({ error: "Workspace not found" });
      if (access === "forbidden") return response.status(403).json({ error: "Insufficient workspace permissions" });
      const workspace = await store.getWorkspace(request.params.workspaceId, request.authUser!.id);
      const target = workspace?.members.find((member) => member.userId === request.params.memberId);
      if (!target) return response.status(404).json({ error: "Workspace member not found" });
      if (target.role === "owner") return response.status(409).json({ error: "The workspace owner cannot be removed" });
      if (role === "admin" && target.role === "admin") {
        return response.status(403).json({ error: "Admins cannot remove other admins" });
      }
      await store.removeMember(request.params.workspaceId, request.params.memberId, request.authUser!.id);
      response.status(204).end();
    } catch (error) { next(error); }
  });

  router.get("/:workspaceId/projects", async (request, response, next) => {
    try {
      const role = await store.getRole(request.params.workspaceId, request.authUser!.id);
      if (!role) return response.status(404).json({ error: "Workspace not found" });
      response.json({ projects: await store.listProjects(request.params.workspaceId) });
    } catch (error) { next(error); }
  });

  router.post("/:workspaceId/projects", async (request, response, next) => {
    const parsed = createProjectBody.safeParse(request.body);
    if (!parsed.success) return invalidRequest(response, parsed.error);
    try {
      const role = await store.getRole(request.params.workspaceId, request.authUser!.id);
      const access = checkRole(role, ["owner", "admin"]);
      if (access === "missing") return response.status(404).json({ error: "Workspace not found" });
      if (access === "forbidden") return response.status(403).json({ error: "Only owners and admins can manage projects" });
      if (!(await store.projectMembersBelongToWorkspace(request.params.workspaceId, parsed.data.memberIds))) {
        return response.status(400).json({ error: "Project members must belong to this workspace" });
      }
      const project = await store.createProject(request.params.workspaceId, request.authUser!.id, parsed.data as ProjectInput);
      response.status(201).json({ project });
    } catch (error) { next(error); }
  });

  router.patch("/:workspaceId/projects/:projectId", async (request, response, next) => {
    const parsed = updateProjectBody.safeParse(request.body);
    if (!parsed.success) return invalidRequest(response, parsed.error);
    try {
      const role = await store.getRole(request.params.workspaceId, request.authUser!.id);
      const access = checkRole(role, ["owner", "admin"]);
      if (access === "missing") return response.status(404).json({ error: "Workspace not found" });
      if (access === "forbidden") return response.status(403).json({ error: "Only owners and admins can manage projects" });
      if (parsed.data.memberIds && !(await store.projectMembersBelongToWorkspace(request.params.workspaceId, parsed.data.memberIds))) {
        return response.status(400).json({ error: "Project members must belong to this workspace" });
      }
      const project = await store.updateProject(request.params.workspaceId, request.params.projectId, parsed.data);
      if (!project) return response.status(404).json({ error: "Project not found" });
      response.json({ project });
    } catch (error) { next(error); }
  });

  router.delete("/:workspaceId/projects/:projectId", async (request, response, next) => {
    try {
      const role = await store.getRole(request.params.workspaceId, request.authUser!.id);
      const access = checkRole(role, ["owner", "admin"]);
      if (access === "missing") return response.status(404).json({ error: "Workspace not found" });
      if (access === "forbidden") return response.status(403).json({ error: "Only owners and admins can manage projects" });
      const deleted = await store.deleteProject(request.params.workspaceId, request.params.projectId);
      if (!deleted) return response.status(404).json({ error: "Project not found" });
      response.status(204).end();
    } catch (error) { next(error); }
  });

  return router;
}
