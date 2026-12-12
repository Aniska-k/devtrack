export type ApiHealth = {
  status: "ok";
};

export type ApiUser = { id: string; name: string; email: string };
export type WorkspaceRole = "owner" | "admin" | "member";
export type ProjectStatus = "planned" | "active" | "on-hold" | "completed";
export type IssuePriority = "low" | "medium" | "high" | "critical";
export type IssueStatus = "open" | "in-progress" | "resolved" | "closed";
export type WorkspaceSummary = {
  id: string;
  name: string;
  description: string;
  ownerId: string;
  role: WorkspaceRole;
  memberCount: number;
  createdAt: string;
  updatedAt: string;
};
export type WorkspaceMember = { userId: string; name: string; email: string; role: WorkspaceRole };
export type WorkspaceDetail = WorkspaceSummary & { members: WorkspaceMember[] };
export type ProjectMember = { id: string; name: string; email: string };
export type Project = {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  status: ProjectStatus;
  createdBy: string;
  members: ProjectMember[];
  createdAt: string;
  updatedAt: string;
};
export type IssueUser = { id: string; name: string; email: string };
export type Issue = {
  id: string;
  workspaceId: string;
  projectId: string;
  title: string;
  description: string;
  priority: IssuePriority;
  status: IssueStatus;
  assignee: IssueUser | null;
  creator: IssueUser;
  createdAt: string;
  updatedAt: string;
};
export type IssueComment = {
  id: string;
  issueId: string;
  body: string;
  author: IssueUser;
  createdAt: string;
  updatedAt: string;
};
export type DashboardSummary = {
  totalProjects: number; openIssues: number; inProgressIssues: number; resolvedIssues: number; myIssues: number;
  projectProgress: Array<{ projectId: string; totalIssues: number; completedIssues: number; completionPercent: number }>;
};
export type WorkspaceActivity = {
  id: string; workspaceId: string; projectId: string; issueId: string; actorId: string;
  actor: { id: string; name: string }; type: "issue-created" | "status-changed" | "assignment-changed" | "comment-added";
  issueTitle: string; fromValue: string | null; toValue: string | null; createdAt: string;
};

type AuthResponse = { user: ApiUser };

export class ApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ApiError";
  }
}

async function readError(response: Response): Promise<never> {
  const result: unknown = await response.json().catch(() => null);
  let message =
    typeof result === "object" && result !== null && "error" in result &&
    typeof result.error === "string"
      ? result.error
      : "Something went wrong. Please try again.";
  if (typeof result === "object" && result !== null && "details" in result &&
      typeof result.details === "object" && result.details !== null) {
    const first = Object.entries(result.details).find((entry) => Array.isArray(entry[1]) && entry[1].length > 0);
    if (first) message += ` (${first[0]}: ${String(first[1][0])})`;
  }
  throw new ApiError(message);
}

function isApiHealth(value: unknown): value is ApiHealth {
  return (
    typeof value === "object" &&
    value !== null &&
    "status" in value &&
    value.status === "ok"
  );
}

export async function getApiHealth(signal: AbortSignal): Promise<ApiHealth> {
  const response = await fetch("/api/v1/health/live", { signal });

  if (!response.ok) {
    throw new Error(`API health check failed with HTTP ${response.status}.`);
  }

  const result: unknown = await response.json();

  if (!isApiHealth(result)) {
    throw new Error("API health check returned an unexpected response.");
  }

  return result;
}

async function sendAuthRequest(path: "register" | "login", body: unknown): Promise<AuthResponse> {
  const response = await fetch(`/api/v1/auth/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) return readError(response);
  return response.json();
}

export async function getCurrentUser(): Promise<ApiUser | null> {
  const response = await fetch("/api/v1/auth/me");
  if (response.status === 401) return null;
  if (!response.ok) return readError(response);
  const result: AuthResponse = await response.json();
  return result.user;
}

export async function registerUser(input: { name: string; email: string; password: string }): Promise<ApiUser> {
  return (await sendAuthRequest("register", input)).user;
}

export async function loginUser(input: { email: string; password: string }): Promise<ApiUser> {
  return (await sendAuthRequest("login", input)).user;
}

export async function logoutUser(): Promise<void> {
  const response = await fetch("/api/v1/auth/logout", { method: "POST" });
  if (!response.ok) return readError(response);
}

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  if (!response.ok) return readError(response);
  if (response.status === 204) return undefined as T;
  return response.json();
}

export async function listWorkspaces(): Promise<WorkspaceSummary[]> {
  return (await apiRequest<{ workspaces: WorkspaceSummary[] }>("/api/v1/workspaces")).workspaces;
}

export async function createWorkspace(input: { name: string; description: string }): Promise<WorkspaceSummary> {
  return (await apiRequest<{ workspace: WorkspaceSummary }>("/api/v1/workspaces", {
    method: "POST", body: JSON.stringify(input),
  })).workspace;
}

export async function getWorkspace(id: string): Promise<WorkspaceDetail> {
  return (await apiRequest<{ workspace: WorkspaceDetail }>(`/api/v1/workspaces/${id}`)).workspace;
}

export async function updateWorkspace(id: string, input: { name?: string; description?: string }): Promise<WorkspaceDetail> {
  return (await apiRequest<{ workspace: WorkspaceDetail }>(`/api/v1/workspaces/${id}`, {
    method: "PATCH", body: JSON.stringify(input),
  })).workspace;
}

export async function deleteWorkspace(id: string): Promise<void> {
  return apiRequest<void>(`/api/v1/workspaces/${id}`, { method: "DELETE" });
}

export async function inviteWorkspaceMember(id: string, email: string, role: "admin" | "member"): Promise<WorkspaceDetail> {
  return (await apiRequest<{ workspace: WorkspaceDetail }>(`/api/v1/workspaces/${id}/members`, {
    method: "POST", body: JSON.stringify({ email, role }),
  })).workspace;
}

export async function changeWorkspaceMemberRole(id: string, memberId: string, role: "admin" | "member"): Promise<WorkspaceDetail> {
  return (await apiRequest<{ workspace: WorkspaceDetail }>(`/api/v1/workspaces/${id}/members/${memberId}`, {
    method: "PATCH", body: JSON.stringify({ role }),
  })).workspace;
}

export async function removeWorkspaceMember(id: string, memberId: string): Promise<void> {
  return apiRequest<void>(`/api/v1/workspaces/${id}/members/${memberId}`, { method: "DELETE" });
}

export async function listProjects(workspaceId: string): Promise<Project[]> {
  return (await apiRequest<{ projects: Project[] }>(`/api/v1/workspaces/${workspaceId}/projects`)).projects;
}

export async function createProject(workspaceId: string, input: {
  name: string; description: string; status: ProjectStatus; memberIds: string[];
}): Promise<Project> {
  return (await apiRequest<{ project: Project }>(`/api/v1/workspaces/${workspaceId}/projects`, {
    method: "POST", body: JSON.stringify(input),
  })).project;
}

export async function updateProject(workspaceId: string, projectId: string, input: {
  name: string; description: string; status: ProjectStatus; memberIds: string[];
}): Promise<Project> {
  return (await apiRequest<{ project: Project }>(`/api/v1/workspaces/${workspaceId}/projects/${projectId}`, {
    method: "PATCH", body: JSON.stringify(input),
  })).project;
}

export async function deleteProject(workspaceId: string, projectId: string): Promise<void> {
  return apiRequest<void>(`/api/v1/workspaces/${workspaceId}/projects/${projectId}`, { method: "DELETE" });
}

const projectIssuesPath = (workspaceId: string, projectId: string) =>
  `/api/v1/workspaces/${workspaceId}/projects/${projectId}/issues`;

export async function listIssues(workspaceId: string, projectId: string, filters: {
  status?: IssueStatus | "all";
  priority?: IssuePriority | "all";
  assigneeId?: string | "all";
  q?: string;
} = {}): Promise<Issue[]> {
  const query = new URLSearchParams();
  if (filters.status && filters.status !== "all") query.set("status", filters.status);
  if (filters.priority && filters.priority !== "all") query.set("priority", filters.priority);
  if (filters.assigneeId && filters.assigneeId !== "all") query.set("assigneeId", filters.assigneeId);
  if (filters.q?.trim()) query.set("q", filters.q.trim());
  const suffix = query.size ? `?${query.toString()}` : "";
  return (await apiRequest<{ issues: Issue[] }>(`${projectIssuesPath(workspaceId, projectId)}${suffix}`)).issues;
}

export async function getIssue(workspaceId: string, projectId: string, issueId: string): Promise<Issue> {
  return (await apiRequest<{ issue: Issue }>(`${projectIssuesPath(workspaceId, projectId)}/${issueId}`)).issue;
}

export async function createIssue(workspaceId: string, projectId: string, input: {
  title: string;
  description: string;
  priority: IssuePriority;
  status: IssueStatus;
  assigneeId: string | null;
}): Promise<Issue> {
  return (await apiRequest<{ issue: Issue }>(projectIssuesPath(workspaceId, projectId), {
    method: "POST", body: JSON.stringify(input),
  })).issue;
}

export async function updateIssue(workspaceId: string, projectId: string, issueId: string, input: {
  title?: string;
  description?: string;
  priority?: IssuePriority;
  status?: IssueStatus;
  assigneeId?: string | null;
}): Promise<Issue> {
  return (await apiRequest<{ issue: Issue }>(`${projectIssuesPath(workspaceId, projectId)}/${issueId}`, {
    method: "PATCH", body: JSON.stringify(input),
  })).issue;
}

export async function deleteIssue(workspaceId: string, projectId: string, issueId: string): Promise<void> {
  return apiRequest<void>(`${projectIssuesPath(workspaceId, projectId)}/${issueId}`, { method: "DELETE" });
}

export async function listIssueComments(workspaceId: string, projectId: string, issueId: string): Promise<IssueComment[]> {
  return (await apiRequest<{ comments: IssueComment[] }>(`${projectIssuesPath(workspaceId, projectId)}/${issueId}/comments`)).comments;
}

export async function addIssueComment(workspaceId: string, projectId: string, issueId: string, body: string): Promise<IssueComment> {
  return (await apiRequest<{ comment: IssueComment }>(`${projectIssuesPath(workspaceId, projectId)}/${issueId}/comments`, {
    method: "POST", body: JSON.stringify({ body }),
  })).comment;
}

export async function getWorkspaceDashboard(workspaceId: string): Promise<DashboardSummary> {
  return (await apiRequest<{ summary: DashboardSummary }>(`/api/v1/workspaces/${workspaceId}/dashboard`)).summary;
}

export async function searchWorkspaceIssues(workspaceId: string, filters: {
  q?: string; status?: IssueStatus | "all"; priority?: IssuePriority | "all";
  assigneeId?: string | "all"; projectId?: string | "all";
} = {}): Promise<Array<Issue & { projectName: string }>> {
  const query = new URLSearchParams();
  if (filters.q?.trim()) query.set("q", filters.q.trim());
  if (filters.status && filters.status !== "all") query.set("status", filters.status);
  if (filters.priority && filters.priority !== "all") query.set("priority", filters.priority);
  if (filters.assigneeId && filters.assigneeId !== "all") query.set("assigneeId", filters.assigneeId);
  if (filters.projectId && filters.projectId !== "all") query.set("projectId", filters.projectId);
  const suffix = query.size ? `?${query.toString()}` : "";
  return (await apiRequest<{ issues: Array<Issue & { projectName: string }> }>(`/api/v1/workspaces/${workspaceId}/issues/search${suffix}`)).issues;
}

export async function getWorkspaceActivity(workspaceId: string, limit = 20): Promise<WorkspaceActivity[]> {
  return (await apiRequest<{ activities: WorkspaceActivity[] }>(`/api/v1/workspaces/${workspaceId}/activity?limit=${limit}`)).activities;
}
