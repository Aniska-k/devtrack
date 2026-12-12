import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { after, test } from "node:test";
import { createApp } from "../src/app.js";
import type { ActivityStore, ActivityView } from "../src/activity/store.js";
import type { DashboardStore, DashboardSummary, SearchIssueView } from "../src/dashboard/store.js";
import type { IssueFilters } from "../src/issues/store.js";
import type { NewUser, PublicUser, SessionUser, StoredUser, UserStore } from "../src/auth/user-store.js";
import type { ProjectStatus } from "../src/models/project.js";
import type { WorkspaceRole } from "../src/models/workspace.js";
import type {
  ProjectInput,
  ProjectUpdate,
  ProjectView,
  WorkspaceDetail,
  WorkspaceInput,
  WorkspaceStore,
  WorkspaceSummary,
} from "../src/workspaces/store.js";

const jwtSecret = "workspace-test-secret-with-more-than-thirty-two-characters";
let baseUrl = "";

class TestDashboard implements DashboardStore {
  async summary() : Promise<DashboardSummary> {
    return { totalProjects: 0, openIssues: 0, inProgressIssues: 0, resolvedIssues: 0, myIssues: 0, projectProgress: [] };
  }
  async search(_workspaceId: string, _filters: IssueFilters): Promise<SearchIssueView[]> { return []; }
}

class TestActivity implements ActivityStore {
  async record(): Promise<void> {}
  async list(): Promise<ActivityView[]> { return []; }
}

class TestUsers implements UserStore {
  private readonly records = new Map<string, StoredUser>();
  private sequence = 0;

  async create(input: NewUser): Promise<SessionUser> {
    if (await this.findByEmail(input.email)) throw Object.assign(new Error("duplicate"), { code: 11000 });
    const id = String(++this.sequence).padStart(24, "0");
    const record = { id, ...input, tokenVersion: 0 };
    this.records.set(id, record);
    return { user: { id, name: record.name, email: record.email }, tokenVersion: 0 };
  }

  async findByEmail(email: string): Promise<StoredUser | null> {
    return [...this.records.values()].find((record) => record.email === email) ?? null;
  }

  async findPublicById(id: string): Promise<SessionUser | null> {
    const record = this.records.get(id);
    return record ? {
      user: { id, name: record.name, email: record.email },
      tokenVersion: record.tokenVersion,
    } : null;
  }

  async revokeSessions(id: string): Promise<void> {
    const record = this.records.get(id);
    if (record) record.tokenVersion += 1;
  }
}

type FakeWorkspace = WorkspaceInput & {
  id: string;
  ownerId: string;
  members: Array<{ userId: string; role: WorkspaceRole }>;
};

class TestWorkspaces implements WorkspaceStore {
  private readonly records = new Map<string, FakeWorkspace>();
  private readonly projects = new Map<string, ProjectView>();
  private sequence = 100;

  constructor(private readonly accounts: UserStore) {}
  private id(): string { return String(++this.sequence).padStart(24, "0"); }

  private toSummary(record: FakeWorkspace, userId: string): WorkspaceSummary {
    return {
      id: record.id, name: record.name, description: record.description,
      ownerId: record.ownerId,
      role: record.members.find((member) => member.userId === userId)?.role ?? "member",
      memberCount: record.members.length, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
    };
  }

  async createWorkspace(ownerId: string, input: WorkspaceInput): Promise<WorkspaceSummary> {
    const record: FakeWorkspace = { id: this.id(), ownerId, ...input, members: [{ userId: ownerId, role: "owner" }] };
    this.records.set(record.id, record);
    return this.toSummary(record, ownerId);
  }

  async listWorkspaces(userId: string): Promise<WorkspaceSummary[]> {
    return [...this.records.values()].filter((record) => record.members.some((member) => member.userId === userId))
      .map((record) => this.toSummary(record, userId));
  }

  async getRole(workspaceId: string, userId: string): Promise<WorkspaceRole | null> {
    return this.records.get(workspaceId)?.members.find((member) => member.userId === userId)?.role ?? null;
  }

  async getWorkspace(workspaceId: string, userId: string): Promise<WorkspaceDetail | null> {
    const record = this.records.get(workspaceId);
    if (!record || !record.members.some((member) => member.userId === userId)) return null;
    const members = (await Promise.all(record.members.map(async (member) => {
      const session = await this.accounts.findPublicById(member.userId);
      return session ? { userId: member.userId, name: session.user.name, email: session.user.email, role: member.role } : null;
    }))).filter((member): member is NonNullable<typeof member> => member !== null);
    return { ...this.toSummary(record, userId), members };
  }

  async updateWorkspace(workspaceId: string, input: Partial<WorkspaceInput>): Promise<boolean> {
    const record = this.records.get(workspaceId);
    if (!record) return false;
    Object.assign(record, input);
    return true;
  }

  async deleteWorkspace(workspaceId: string): Promise<boolean> {
    this.records.delete(workspaceId);
    for (const [id, project] of this.projects) if (project.workspaceId === workspaceId) this.projects.delete(id);
    return true;
  }

  async addMember(workspaceId: string, email: string, role: "admin" | "member"):
  Promise<"added" | "duplicate" | "missing-user" | "missing-workspace"> {
    const record = this.records.get(workspaceId);
    if (!record) return "missing-workspace";
    const user = await this.accounts.findByEmail(email);
    if (!user) return "missing-user";
    if (record.members.some((member) => member.userId === user.id)) return "duplicate";
    record.members.push({ userId: user.id, role });
    return "added";
  }

  async setMemberRole(workspaceId: string, memberId: string, role: "admin" | "member"): Promise<boolean> {
    const record = this.records.get(workspaceId);
    const target = record?.members.find((member) => member.userId === memberId);
    if (!record || !target || record.ownerId === memberId) return false;
    target.role = role;
    return true;
  }

  async removeMember(workspaceId: string, memberId: string, _actorId: string): Promise<boolean> {
    const record = this.records.get(workspaceId);
    if (!record || memberId === record.ownerId) return false;
    const remaining = record.members.filter((member) => member.userId !== memberId);
    if (remaining.length === record.members.length) return false;
    record.members = remaining;
    for (const [id, project] of this.projects) {
      if (project.workspaceId === workspaceId) this.projects.set(id, {
        ...project, members: project.members.filter((member) => member.id !== memberId),
      });
    }
    return true;
  }

  async listProjects(workspaceId: string): Promise<ProjectView[]> {
    return [...this.projects.values()].filter((project) => project.workspaceId === workspaceId);
  }

  async createProject(workspaceId: string, createdBy: string, input: ProjectInput): Promise<ProjectView | null> {
    const record = this.records.get(workspaceId);
    if (!record) return null;
    const id = this.id();
    const members = (await this.getWorkspace(workspaceId, createdBy))?.members ?? [];
    const project: ProjectView = {
      id, workspaceId, createdBy, ...input,
      members: members.filter((member) => input.memberIds.includes(member.userId))
        .map((member) => ({ id: member.userId, name: member.name, email: member.email })),
      createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
    };
    this.projects.set(id, project);
    return project;
  }

  async updateProject(workspaceId: string, projectId: string, input: ProjectUpdate): Promise<ProjectView | null> {
    const current = this.projects.get(projectId);
    if (!current || current.workspaceId !== workspaceId) return null;
    const members = input.memberIds ? (await this.getWorkspace(workspaceId, current.createdBy))?.members ?? [] : null;
    const updated = {
      ...current, ...input,
      members: members ? members.filter((member) => input.memberIds!.includes(member.userId))
        .map((member) => ({ id: member.userId, name: member.name, email: member.email })) : current.members,
    };
    this.projects.set(projectId, updated);
    return updated;
  }

  async deleteProject(workspaceId: string, projectId: string): Promise<boolean> {
    return this.projects.get(projectId)?.workspaceId === workspaceId && this.projects.delete(projectId);
  }

  async projectMembersBelongToWorkspace(workspaceId: string, memberIds: string[]): Promise<boolean> {
    const record = this.records.get(workspaceId);
    return !!record && memberIds.every((id) => record.members.some((member) => member.userId === id));
  }
}

const users = new TestUsers();
const workspaces = new TestWorkspaces(users);
const server: Server = createServer(createApp(jwtSecret, false, users, workspaces, undefined, new TestDashboard(), new TestActivity()));
const ready = new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve)).then(() => {
  const address = server.address();
  assert(address && typeof address !== "string");
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

async function register(email: string) {
  await ready;
  const response = await fetch(`${baseUrl}/api/v1/auth/register`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: email.split("@")[0], email, password: "correct-horse" }),
  });
  assert.equal(response.status, 201);
  const payload = await response.json() as { user: PublicUser };
  const cookie = (response.headers.get("set-cookie") ?? "").split(";")[0];
  return { ...payload.user, cookie };
}

test("workspace roles restrict management and projects stay within member workspaces", async () => {
  await ready;
  const anonymous = await fetch(`${baseUrl}/api/v1/workspaces`);
  assert.equal(anonymous.status, 401);

  const owner = await register("owner@example.com");
  const member = await register("member@example.com");
  const outsider = await register("outsider@example.com");

  const created = await fetch(`${baseUrl}/api/v1/workspaces`, {
    method: "POST", headers: { Cookie: owner.cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Platform", description: "Core work" }),
  });
  assert.equal(created.status, 201);
  const createdBody = await created.json() as { workspace: WorkspaceSummary };
  const workspaceId = createdBody.workspace.id;
  assert.equal(createdBody.workspace.role, "owner");

  const invite = await fetch(`${baseUrl}/api/v1/workspaces/${workspaceId}/members`, {
    method: "POST", headers: { Cookie: owner.cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ email: member.email }),
  });
  assert.equal(invite.status, 201);

  const duplicate = await fetch(`${baseUrl}/api/v1/workspaces/${workspaceId}/members`, {
    method: "POST", headers: { Cookie: owner.cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ email: member.email }),
  });
  assert.equal(duplicate.status, 409);

  const hidden = await fetch(`${baseUrl}/api/v1/workspaces/${workspaceId}`, { headers: { Cookie: outsider.cookie } });
  assert.equal(hidden.status, 404);

  const dashboard = await fetch(`${baseUrl}/api/v1/workspaces/${workspaceId}/dashboard`, { headers: { Cookie: owner.cookie } });
  assert.equal(dashboard.status, 200);
  assert.deepEqual((await dashboard.json() as { summary: DashboardSummary }).summary.projectProgress, []);
  const hiddenDashboard = await fetch(`${baseUrl}/api/v1/workspaces/${workspaceId}/dashboard`, { headers: { Cookie: outsider.cookie } });
  assert.equal(hiddenDashboard.status, 404, "dashboard API must reject workspace outsiders");
  const search = await fetch(`${baseUrl}/api/v1/workspaces/${workspaceId}/issues/search?assigneeId=me`, { headers: { Cookie: owner.cookie } });
  assert.equal(search.status, 200);
  assert.deepEqual((await search.json() as { issues: unknown[] }).issues, []);
  const invalidSearch = await fetch(`${baseUrl}/api/v1/workspaces/${workspaceId}/issues/search?status=unknown`, { headers: { Cookie: owner.cookie } });
  assert.equal(invalidSearch.status, 400, "global issue search validates filters");
  const hiddenSearch = await fetch(`${baseUrl}/api/v1/workspaces/${workspaceId}/issues/search`, { headers: { Cookie: outsider.cookie } });
  assert.equal(hiddenSearch.status, 404, "global issue search must reject workspace outsiders");
  const activityFeed = await fetch(`${baseUrl}/api/v1/workspaces/${workspaceId}/activity`, { headers: { Cookie: owner.cookie } });
  assert.equal(activityFeed.status, 200);
  const hiddenActivity = await fetch(`${baseUrl}/api/v1/workspaces/${workspaceId}/activity`, { headers: { Cookie: outsider.cookie } });
  assert.equal(hiddenActivity.status, 404, "activity API must reject workspace outsiders");

  const memberDetails = await fetch(`${baseUrl}/api/v1/workspaces/${workspaceId}`, { headers: { Cookie: member.cookie } });
  assert.equal(memberDetails.status, 200);
  const detailsBody = await memberDetails.json() as { workspace: WorkspaceDetail };
  assert.deepEqual(detailsBody.workspace.members.map(({ email, role }) => ({ email, role })), [
    { email: "owner@example.com", role: "owner" }, { email: "member@example.com", role: "member" },
  ]);
  assert.equal("passwordHash" in detailsBody.workspace.members[0], false);

  const memberUpdate = await fetch(`${baseUrl}/api/v1/workspaces/${workspaceId}`, {
    method: "PATCH", headers: { Cookie: member.cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Changed" }),
  });
  assert.equal(memberUpdate.status, 403);

  const memberProjectCreate = await fetch(`${baseUrl}/api/v1/workspaces/${workspaceId}/projects`, {
    method: "POST", headers: { Cookie: member.cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Blocked project" }),
  });
  assert.equal(memberProjectCreate.status, 403);

  const invalidProjectMember = await fetch(`${baseUrl}/api/v1/workspaces/${workspaceId}/projects`, {
    method: "POST", headers: { Cookie: owner.cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Project", memberIds: [outsider.id] }),
  });
  assert.equal(invalidProjectMember.status, 400);

  const projectResponse = await fetch(`${baseUrl}/api/v1/workspaces/${workspaceId}/projects`, {
    method: "POST", headers: { Cookie: owner.cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Launch", description: "Ship the platform", status: "active", memberIds: [member.id] }),
  });
  assert.equal(projectResponse.status, 201);
  const project = (await projectResponse.json() as { project: ProjectView }).project;
  assert.deepEqual(project.members.map((item) => item.email), ["member@example.com"]);

  const visibleProjects = await fetch(`${baseUrl}/api/v1/workspaces/${workspaceId}/projects`, { headers: { Cookie: member.cookie } });
  assert.equal(visibleProjects.status, 200);
  const memberProjectEdit = await fetch(`${baseUrl}/api/v1/workspaces/${workspaceId}/projects/${project.id}`, {
    method: "PATCH", headers: { Cookie: member.cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ status: "completed" }),
  });
  assert.equal(memberProjectEdit.status, 403);
  const memberProjectDelete = await fetch(`${baseUrl}/api/v1/workspaces/${workspaceId}/projects/${project.id}`, {
    method: "DELETE", headers: { Cookie: member.cookie },
  });
  assert.equal(memberProjectDelete.status, 403);
  const invisibleProjects = await fetch(`${baseUrl}/api/v1/workspaces/${workspaceId}/projects`, { headers: { Cookie: outsider.cookie } });
  assert.equal(invisibleProjects.status, 404);

  const invalidId = await fetch(`${baseUrl}/api/v1/workspaces/not-an-id`, { headers: { Cookie: owner.cookie } });
  assert.equal(invalidId.status, 400);

  const forbiddenRoleChange = await fetch(`${baseUrl}/api/v1/workspaces/${workspaceId}/members/${owner.id}`, {
    method: "PATCH", headers: { Cookie: member.cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ role: "admin" }),
  });
  assert.equal(forbiddenRoleChange.status, 403);

  const promoteOwner = await fetch(`${baseUrl}/api/v1/workspaces/${workspaceId}/members/${owner.id}`, {
    method: "PATCH", headers: { Cookie: owner.cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ role: "member" }),
  });
  assert.equal(promoteOwner.status, 409);

  const addedAdmin = await fetch(`${baseUrl}/api/v1/workspaces/${workspaceId}/members`, {
    method: "POST", headers: { Cookie: owner.cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ email: outsider.email, role: "admin" }),
  });
  assert.equal(addedAdmin.status, 201);

  const adminCannotAssignRoles = await fetch(`${baseUrl}/api/v1/workspaces/${workspaceId}/members/${member.id}`, {
    method: "PATCH", headers: { Cookie: outsider.cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ role: "admin" }),
  });
  assert.equal(adminCannotAssignRoles.status, 403);

  const projectStatusEdit = await fetch(`${baseUrl}/api/v1/workspaces/${workspaceId}/projects/${project.id}`, {
    method: "PATCH", headers: { Cookie: owner.cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ status: "completed" }),
  });
  assert.equal(projectStatusEdit.status, 200);
  assert.equal((await projectStatusEdit.json() as { project: ProjectView }).project.status, "completed" satisfies ProjectStatus);

  const projectDelete = await fetch(`${baseUrl}/api/v1/workspaces/${workspaceId}/projects/${project.id}`, {
    method: "DELETE", headers: { Cookie: owner.cookie },
  });
  assert.equal(projectDelete.status, 204);
  const workspaceUpdate = await fetch(`${baseUrl}/api/v1/workspaces/${workspaceId}`, {
    method: "PATCH", headers: { Cookie: owner.cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Platform Team" }),
  });
  assert.equal(workspaceUpdate.status, 200);
  assert.equal((await workspaceUpdate.json() as { workspace: WorkspaceDetail }).workspace.name, "Platform Team");

  const workspaceDelete = await fetch(`${baseUrl}/api/v1/workspaces/${workspaceId}`, {
    method: "DELETE", headers: { Cookie: owner.cookie },
  });
  assert.equal(workspaceDelete.status, 204);
  const removedWorkspace = await fetch(`${baseUrl}/api/v1/workspaces/${workspaceId}`, { headers: { Cookie: member.cookie } });
  assert.equal(removedWorkspace.status, 404);
});
