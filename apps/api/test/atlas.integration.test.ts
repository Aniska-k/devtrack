import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { after, before, test } from "node:test";
import { randomUUID } from "node:crypto";
import mongoose, { Types } from "mongoose";
import { createApp } from "../src/app.js";
import { env } from "../src/config/env.js";
import { connectToDatabase } from "../src/db/connect.js";
import { Project } from "../src/models/project.js";
import { Issue } from "../src/models/issue.js";
import { IssueComment } from "../src/models/issue-comment.js";
import { ActivityEvent } from "../src/models/activity-event.js";
import { User } from "../src/models/user.js";
import { Workspace } from "../src/models/workspace.js";

if (process.env.DEVTRACK_RUN_ATLAS_TESTS !== "1") {
  throw new Error("Set DEVTRACK_RUN_ATLAS_TESTS=1 to run the Atlas integration smoke test.");
}
if (env.NODE_ENV === "production") {
  throw new Error("Refusing to run integration test against NODE_ENV=production.");
}

const runId = randomUUID();
const emails = ["owner", "admin", "member", "outsider"].map((role) => `devtrack-phase3-${runId}-${role}@example.com`);
const password = "atlas-smoke-test-password-38!";
let workspaceId = "";
let server: Server | undefined;
let baseUrl = "";
let databaseConnected = false;

before(async () => {
  await connectToDatabase();
  databaseConnected = true;
  server = createServer(createApp(env.JWT_SECRET, false));
  await new Promise<void>((resolve, reject) => {
    server!.once("error", reject);
    server!.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  assert(address && typeof address !== "string");
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  if (server?.listening) {
    await new Promise<void>((resolve, reject) => server!.close((error) => error ? reject(error) : resolve()));
  }
  if (databaseConnected) {
    const testUsers = await User.find({ email: { $in: emails } }).select("_id").lean().exec();
    const testUserIds = testUsers.map((user) => user._id);
    const relatedWorkspaceFilters: Record<string, unknown>[] = [];
    if (testUserIds.length) {
      relatedWorkspaceFilters.push(
        { ownerId: { $in: testUserIds } },
        { "members.userId": { $in: testUserIds } },
      );
    }
    if (workspaceId && Types.ObjectId.isValid(workspaceId)) {
      relatedWorkspaceFilters.push({ _id: new Types.ObjectId(workspaceId) });
    }
    const workspaceIds = relatedWorkspaceFilters.length
      ? await Workspace.distinct("_id", { $or: relatedWorkspaceFilters }).exec()
      : [];
    if (workspaceIds.length) {
      await ActivityEvent.deleteMany({ workspaceId: { $in: workspaceIds } }).exec();
      await IssueComment.deleteMany({ workspaceId: { $in: workspaceIds } }).exec();
      await Issue.deleteMany({ workspaceId: { $in: workspaceIds } }).exec();
      await Project.deleteMany({ workspaceId: { $in: workspaceIds } }).exec();
      await Workspace.deleteMany({ _id: { $in: workspaceIds } }).exec();
    }
    await User.deleteMany({ email: { $in: emails } }).exec();
    assert.equal(await User.countDocuments({ email: { $in: emails } }).exec(), 0, "temporary test accounts should be removed");
    assert.equal(await Workspace.countDocuments({ _id: { $in: workspaceIds } }).exec(), 0, "temporary workspaces should be removed");
    assert.equal(await Project.countDocuments({ workspaceId: { $in: workspaceIds } }).exec(), 0, "temporary projects should be removed");
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  }
});

type HttpResult<T> = { response: Response; data: T; cookie: string };

async function request<T>(path: string, options: {
  method?: string;
  cookie?: string;
  body?: unknown;
} = {}): Promise<HttpResult<T>> {
  const headers = new Headers();
  if (options.cookie) headers.set("Cookie", options.cookie);
  if (options.body !== undefined) headers.set("Content-Type", "application/json");
  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const cookie = response.headers.get("set-cookie")?.split(";")[0] ?? options.cookie ?? "";
  const data = response.status === 204 ? undefined as T : await response.json() as T;
  return { response, data, cookie };
}

async function register(email: string): Promise<{ id: string; email: string; cookie: string }> {
  const result = await request<{ user: { id: string; email: string; passwordHash?: string } }>("/api/v1/auth/register", {
    method: "POST",
    body: { name: email.split("@")[0], email, password },
  });
  assert.equal(result.response.status, 201, "test account registration should succeed");
  assert.equal("passwordHash" in result.data.user, false, "registration must not expose password hashes");
  assert.match(result.cookie, /^devtrack_token=/);
  return { ...result.data.user, cookie: result.cookie };
}

test("Atlas-backed auth, workspace membership/roles, projects, and cleanup", async () => {
  const owner = await register(emails[0]);
  const adminCandidate = await register(emails[1]);
  const member = await register(emails[2]);
  const outsider = await register(emails[3]);

  const login = await request<{ user: { id: string; email: string } }>("/api/v1/auth/login", {
    method: "POST",
    body: { email: owner.email, password },
  });
  assert.equal(login.response.status, 200, "owner login should succeed");
  assert.equal(login.data.user.id, owner.id);
  const session = await request<{ user: { id: string; email: string } }>("/api/v1/auth/me", { cookie: login.cookie });
  assert.equal(session.response.status, 200, "session restoration should succeed");
  assert.equal(session.data.user.email, owner.email);

  const created = await request<{ workspace: { id: string; name: string; role: string } }>("/api/v1/workspaces", {
    method: "POST", cookie: login.cookie,
    body: { name: `Atlas smoke ${runId.slice(0, 8)}`, description: "Temporary integration-test workspace" },
  });
  assert.equal(created.response.status, 201, "workspace creation should persist");
  workspaceId = created.data.workspace.id;
  assert.equal(created.data.workspace.role, "owner");

  const retrieved = await request<{ workspace: { id: string; members: Array<{ email: string; role: string }> } }>(
    `/api/v1/workspaces/${workspaceId}`, { cookie: login.cookie },
  );
  assert.equal(retrieved.response.status, 200, "workspace retrieval should succeed");
  assert.equal(retrieved.data.workspace.members.length, 1);

  const addedAdmin = await request<{ workspace: { members: Array<{ email: string; role: string }> } }>(
    `/api/v1/workspaces/${workspaceId}/members`, {
      method: "POST", cookie: login.cookie, body: { email: adminCandidate.email, role: "admin" },
    },
  );
  assert.equal(addedAdmin.response.status, 201, "owner should add a registered admin");
  const addedMember = await request(`/api/v1/workspaces/${workspaceId}/members`, {
    method: "POST", cookie: login.cookie, body: { email: member.email },
  });
  assert.equal(addedMember.response.status, 201, "owner should add a registered member");

  const duplicate = await request(`/api/v1/workspaces/${workspaceId}/members`, {
    method: "POST", cookie: login.cookie, body: { email: member.email },
  });
  assert.equal(duplicate.response.status, 409, "duplicate membership should be rejected");

  const adminLogin = await request<{ user: { id: string } }>("/api/v1/auth/login", {
    method: "POST", body: { email: adminCandidate.email, password },
  });
  assert.equal(adminLogin.response.status, 200);
  const adminRoleChange = await request(`/api/v1/workspaces/${workspaceId}/members/${member.id}`, {
    method: "PATCH", cookie: adminLogin.cookie, body: { role: "admin" },
  });
  assert.equal(adminRoleChange.response.status, 403, "admins must not assign roles");

  const changedRole = await request<{ workspace: { members: Array<{ email: string; role: string }> } }>(
    `/api/v1/workspaces/${workspaceId}/members/${member.id}`, {
      method: "PATCH", cookie: login.cookie, body: { role: "admin" },
    },
  );
  assert.equal(changedRole.response.status, 200, "owner should change a member role");
  assert.equal(changedRole.data.workspace.members.find((entry) => entry.email === member.email)?.role, "admin");
  const restoredMemberRole = await request(`/api/v1/workspaces/${workspaceId}/members/${member.id}`, {
    method: "PATCH", cookie: login.cookie, body: { role: "member" },
  });
  assert.equal(restoredMemberRole.response.status, 200, "owner should restore the member role for issue permission checks");

  const project = await request<{ project: { id: string; name: string; status: string; members: Array<{ email: string }> } }>(
    `/api/v1/workspaces/${workspaceId}/projects`, {
      method: "POST", cookie: login.cookie,
      body: { name: "Persistence check", description: "Created in Atlas", status: "active", memberIds: [member.id] },
    },
  );
  assert.equal(project.response.status, 201, "project creation should persist");
  assert.equal(project.data.project.members[0]?.email, member.email);
  const projectId = project.data.project.id;

  const issuePath = `/api/v1/workspaces/${workspaceId}/projects/${projectId}/issues`;
  const forbiddenIssue = await request(issuePath, { method: "POST", cookie: member.cookie, body: { title: "Blocked" } });
  assert.equal(forbiddenIssue.response.status, 403, "workspace members cannot manage issues");
  const invalidAssignee = await request(issuePath, {
    method: "POST", cookie: login.cookie, body: { title: "Invalid assignee", assigneeId: outsider.id },
  });
  assert.equal(invalidAssignee.response.status, 400, "assignees must belong to the workspace");
  const createdIssue = await request<{ issue: { id: string; title: string; creator: { email: string }; assignee: { email: string } | null } }>(issuePath, {
    method: "POST", cookie: login.cookie,
    body: { title: "Atlas issue", description: "Initial description", priority: "high" },
  });
  assert.equal(createdIssue.response.status, 201, "issue creation should persist");
  const issueId = createdIssue.data.issue.id;
  assert.equal(createdIssue.data.issue.assignee, null);
  assert.equal(createdIssue.data.issue.creator.email, owner.email);
  const issueDetailPath = `${issuePath}/${issueId}`;
  assert.equal((await request(issueDetailPath, { cookie: member.cookie })).response.status, 200);
  const summaryBefore = await request<{ summary: { totalProjects: number; openIssues: number; myIssues: number; projectProgress: Array<{ projectId: string; totalIssues: number; completedIssues: number; completionPercent: number }> } }>(
    `/api/v1/workspaces/${workspaceId}/dashboard`, { cookie: member.cookie },
  );
  assert.equal(summaryBefore.response.status, 200);
  assert.equal(summaryBefore.data.summary.totalProjects, 1);
  assert.equal(summaryBefore.data.summary.openIssues, 1);
  assert.equal(summaryBefore.data.summary.myIssues, 0);
  assert.equal(summaryBefore.data.summary.projectProgress.find((row) => row.projectId === projectId)?.completionPercent, 0);
  assert.equal((await request(`/api/v1/workspaces/${workspaceId}/dashboard`, { cookie: outsider.cookie })).response.status, 404);
  const postedComment = await request<{ comment: { body: string; author: { email: string } } }>(`${issueDetailPath}/comments`, {
    method: "POST", cookie: member.cookie, body: { body: "I am investigating" },
  });
  assert.equal(postedComment.response.status, 201, "workspace members can comment");
  assert.equal(postedComment.data.comment.author.email, member.email);
  const comments = await request<{ comments: Array<{ body: string }> }>(`${issueDetailPath}/comments`, { cookie: login.cookie });
  assert.equal(comments.data.comments[0]?.body, "I am investigating");
  const editedIssue = await request<{ issue: { title: string; status: string; priority: string } }>(issueDetailPath, {
    method: "PATCH", cookie: login.cookie, body: { title: "Updated Atlas issue", status: "in-progress", priority: "critical" },
  });
  assert.equal(editedIssue.response.status, 200);
  assert.equal(editedIssue.data.issue.status, "in-progress");
  assert.equal(editedIssue.data.issue.priority, "critical");
  const assignedIssue = await request<{ issue: { assignee: { email: string } | null } }>(issueDetailPath, {
    method: "PATCH", cookie: login.cookie, body: { assigneeId: member.id },
  });
  assert.equal(assignedIssue.response.status, 200);
  assert.equal(assignedIssue.data.issue.assignee?.email, member.email);
  const myIssues = await request<{ issues: Array<{ id: string; projectName: string }> }>(
    `/api/v1/workspaces/${workspaceId}/issues/search?assigneeId=me&projectId=${projectId}`, { cookie: member.cookie },
  );
  assert.equal(myIssues.response.status, 200);
  assert.equal(myIssues.data.issues.some((row) => row.id === issueId && row.projectName === "Persistence check"), true);
  assert.equal((await request(`/api/v1/workspaces/${workspaceId}/issues/search`, { cookie: outsider.cookie })).response.status, 404);
  const summaryAfter = await request<{ summary: { inProgressIssues: number; myIssues: number; projectProgress: Array<{ projectId: string; totalIssues: number }> } }>(
    `/api/v1/workspaces/${workspaceId}/dashboard`, { cookie: member.cookie },
  );
  assert.equal(summaryAfter.data.summary.inProgressIssues, 1);
  assert.equal(summaryAfter.data.summary.myIssues, 1);
  assert.equal(summaryAfter.data.summary.projectProgress.find((row) => row.projectId === projectId)?.totalIssues, 1);
  const activityFeed = await request<{ activities: Array<{ type: string; actor: { name: string }; issueTitle: string }> }>(
    `/api/v1/workspaces/${workspaceId}/activity`, { cookie: member.cookie },
  );
  assert.equal(activityFeed.response.status, 200);
  assert.deepEqual(new Set(activityFeed.data.activities.map((item) => item.type)), new Set(["issue-created", "comment-added", "status-changed", "assignment-changed"]));
  assert.equal(activityFeed.data.activities.every((item) => item.actor.name && ["Atlas issue", "Updated Atlas issue"].includes(item.issueTitle)), true);
  assert.equal((await request(`/api/v1/workspaces/${workspaceId}/activity`, { cookie: outsider.cookie })).response.status, 404);
  const filteredIssues = await request<{ issues: Array<{ id: string }> }>(`${issuePath}?status=in-progress&priority=critical`, { cookie: login.cookie });
  assert.equal(filteredIssues.data.issues.some((entry) => entry.id === issueId), true, "issue filters should match persisted data");
  assert.equal((await request(issuePath, { cookie: outsider.cookie })).response.status, 404);
  const memberStatusUpdate = await request<{ issue: { status: string } }>(issueDetailPath, {
    method: "PATCH", cookie: member.cookie, body: { status: "resolved" },
  });
  assert.equal(memberStatusUpdate.response.status, 200, "members can update issue status");
  assert.equal(memberStatusUpdate.data.issue.status, "resolved");
  const invalidMemberStatus = await request(issueDetailPath, { method: "PATCH", cookie: member.cookie, body: { status: "blocked" } });
  assert.equal(invalidMemberStatus.response.status, 400, "members cannot set an unknown status");
  for (const body of [
    { title: "Changed by member" },
    { description: "Changed by member" },
    { priority: "low" },
    { assigneeId: null },
    { status: "closed", title: "Combined restricted change" },
  ]) {
    const restrictedUpdate = await request(issueDetailPath, { method: "PATCH", cookie: member.cookie, body });
    assert.equal(restrictedUpdate.response.status, 403, `members cannot update restricted fields: ${Object.keys(body).join(", ")}`);
  }
  assert.equal((await request(issueDetailPath, { method: "DELETE", cookie: member.cookie })).response.status, 403);
  const removedMember = await request(`/api/v1/workspaces/${workspaceId}/members/${member.id}`, {
    method: "DELETE", cookie: login.cookie,
  });
  assert.equal(removedMember.response.status, 204, "owner can remove a workspace member");
  const unassignedIssue = await request<{ issue: { assignee: { id: string } | null } }>(issueDetailPath, { cookie: login.cookie });
  assert.equal(unassignedIssue.data.issue.assignee, null, "removing a member clears their issue assignments");
  assert.equal(await ActivityEvent.countDocuments({ issueId, type: "assignment-changed", toValue: "Unassigned" }).exec(), 1,
    "member removal records the automatic unassignment");
  assert.equal((await request(issueDetailPath, { method: "DELETE", cookie: login.cookie })).response.status, 204);
  assert.equal(await Issue.countDocuments({ _id: issueId }).exec(), 0);
  assert.equal(await IssueComment.countDocuments({ issueId }).exec(), 0, "issue deletion removes comments");
  assert.equal(await ActivityEvent.countDocuments({ issueId }).exec(), 0, "issue deletion removes related activity");

  const edited = await request<{ project: { name: string; status: string; description: string } }>(
    `/api/v1/workspaces/${workspaceId}/projects/${projectId}`, {
      method: "PATCH", cookie: login.cookie, body: { name: "Updated persistence check", status: "completed" },
    },
  );
  assert.equal(edited.response.status, 200, "project edit should persist");
  assert.equal(edited.data.project.name, "Updated persistence check");
  assert.equal(edited.data.project.status, "completed");

  const listed = await request<{ projects: Array<{ id: string; name: string }> }>(
    `/api/v1/workspaces/${workspaceId}/projects`, { cookie: login.cookie },
  );
  assert.equal(listed.response.status, 200, "project retrieval should succeed");
  assert.equal(listed.data.projects.find((item) => item.id === projectId)?.name, "Updated persistence check");

  const cascadeProject = await request<{ project: { id: string } }>(`/api/v1/workspaces/${workspaceId}/projects`, {
    method: "POST", cookie: login.cookie, body: { name: "Workspace cascade check" },
  });
  assert.equal(cascadeProject.response.status, 201);
  const cascadeIssue = await request<{ issue: { id: string } }>(`/api/v1/workspaces/${workspaceId}/projects/${cascadeProject.data.project.id}/issues`, {
    method: "POST", cookie: login.cookie, body: { title: "Cascade issue" },
  });
  assert.equal(cascadeIssue.response.status, 201);

  const projectDelete = await request(`/api/v1/workspaces/${workspaceId}/projects/${cascadeProject.data.project.id}`, {
    method: "DELETE", cookie: login.cookie,
  });
  assert.equal(projectDelete.response.status, 204, "project deletion should succeed");
  assert.equal(await Issue.countDocuments({ _id: cascadeIssue.data.issue.id }).exec(), 0, "project deletion removes issues");
  assert.equal(await ActivityEvent.countDocuments({ issueId: cascadeIssue.data.issue.id }).exec(), 0, "project deletion removes activity");

  const workspaceDelete = await request(`/api/v1/workspaces/${workspaceId}`, {
    method: "DELETE", cookie: login.cookie,
  });
  assert.equal(workspaceDelete.response.status, 204, "owner should delete the workspace");
  const missingWorkspace = await request(`/api/v1/workspaces/${workspaceId}`, { cookie: login.cookie });
  assert.equal(missingWorkspace.response.status, 404);
  assert.equal(await Project.countDocuments({ workspaceId }).exec(), 0, "workspace deletion should remove related projects");
  assert.equal(await Workspace.countDocuments({ _id: workspaceId }).exec(), 0);
  workspaceId = "";

  const logout = await request("/api/v1/auth/logout", { method: "POST", cookie: login.cookie });
  assert.equal(logout.response.status, 204, "logout should revoke the session");
  const loggedOut = await request("/api/v1/auth/me", { cookie: login.cookie });
  assert.equal(loggedOut.response.status, 401, "revoked session should no longer restore");
});
