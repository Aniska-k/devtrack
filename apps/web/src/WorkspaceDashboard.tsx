import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ApiError,
  createProject,
  createWorkspace,
  changeWorkspaceMemberRole,
  deleteProject,
  getWorkspace,
  getWorkspaceActivity,
  getWorkspaceDashboard,
  inviteWorkspaceMember,
  listProjects,
  listWorkspaces,
  logoutUser,
  removeWorkspaceMember,
  updateProject,
  type ApiUser,
  type Project,
  type ProjectStatus,
  type WorkspaceDetail,
  type WorkspaceSummary,
  type DashboardSummary,
  type WorkspaceActivity,
} from "./lib/api";
import ProjectIssues from "./ProjectIssues";
import WorkspaceIssueSearch from "./WorkspaceIssueSearch";

const statuses: ProjectStatus[] = ["planned", "active", "on-hold", "completed"];

export default function WorkspaceDashboard({ user, onLogout }: { user: ApiUser; onLogout: () => void }) {
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [workspaceId, setWorkspaceId] = useState("");
  const [workspace, setWorkspace] = useState<WorkspaceDetail | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [activity, setActivity] = useState<WorkspaceActivity[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [selectedIssueId, setSelectedIssueId] = useState("");
  const [activeNav, setActiveNav] = useState("overview");
  const [projectReturnNav, setProjectReturnNav] = useState("projects");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [error, setError] = useState("");
  const [showWorkspaceForm, setShowWorkspaceForm] = useState(false);
  const [showInviteForm, setShowInviteForm] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [showProjectForm, setShowProjectForm] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(() => window.matchMedia("(max-width: 760px)").matches);
  const [workspaceFormError, setWorkspaceFormError] = useState("");
  const [inviteError, setInviteError] = useState("");
  const [projectError, setProjectError] = useState("");
  const [memberActionError, setMemberActionError] = useState("");
  const [memberActionBusy, setMemberActionBusy] = useState("");
  const [roleDrafts, setRoleDrafts] = useState<Record<string, "admin" | "member">>({});
  const mobileNavToggleRef = useRef<HTMLButtonElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const drawerWasOpen = useRef(false);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 760px)");
    const update = () => setIsMobileViewport(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (!mobileNavOpen || !isMobileViewport) {
      if (drawerWasOpen.current && isMobileViewport) mobileNavToggleRef.current?.focus();
      drawerWasOpen.current = false;
      return;
    }
    drawerWasOpen.current = true;
    const sidebar = sidebarRef.current;
    const focusable = () => sidebar?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    (focusable()?.[0] ?? sidebar)?.focus();
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setMobileNavOpen(false);
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusable();
      if (!items?.length) { event.preventDefault(); sidebar?.focus(); return; }
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [mobileNavOpen, isMobileViewport]);

  useEffect(() => {
    let active = true;
    void listWorkspaces()
      .then((items) => {
        if (!active) return;
        setWorkspaces(items);
        setWorkspaceId((current) => current && items.some((item) => item.id === current) ? current : items[0]?.id ?? "");
      })
      .catch((reason: unknown) => { if (active) setError(messageOf(reason)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!workspaceId) {
      setWorkspace(null);
      setProjects([]);
      setSelectedIssueId("");
      return;
    }
    let active = true;
    setWorkspaceLoading(true);
    setError("");
    setSelectedProjectId("");
    setActiveNav("overview");
    Promise.all([getWorkspace(workspaceId), listProjects(workspaceId), getWorkspaceDashboard(workspaceId), getWorkspaceActivity(workspaceId, 50)])
      .then(([detail, items, dashboardSummary, recentActivity]) => {
        if (!active) return;
        setWorkspace(detail);
        setProjects(items);
        setSummary(dashboardSummary);
        setActivity(recentActivity);
      })
      .catch((reason: unknown) => { if (active) setError(messageOf(reason)); })
      .finally(() => { if (active) setWorkspaceLoading(false); });
    return () => { active = false; };
  }, [workspaceId]);

  const canManage = workspace?.role === "owner" || workspace?.role === "admin";
  const canInviteAdmin = workspace?.role === "owner";
  const selectedProject = projects.find((project) => project.id === selectedProjectId) ?? null;
  const currentWorkspace = workspace ?? workspaces.find((item) => item.id === workspaceId) ?? null;

  function navigateTo(section: string) {
    setSelectedProjectId("");
    setSelectedIssueId("");
    setActiveNav(section);
    setMobileNavOpen(false);
  }

  function openProject(projectId: string) {
    setProjectReturnNav(activeNav);
    setActiveNav("projects");
    setSelectedIssueId("");
    setSelectedProjectId(projectId);
    setMobileNavOpen(false);
  }

  function openIssue(projectId: string, issueId: string) {
    setProjectReturnNav(activeNav);
    setActiveNav("projects");
    setSelectedIssueId(issueId);
    setSelectedProjectId(projectId);
    setMobileNavOpen(false);
  }

  async function reloadWorkspace() {
    if (!workspaceId) return;
    const [detail, items, dashboardSummary, recentActivity] = await Promise.all([
      getWorkspace(workspaceId), listProjects(workspaceId), getWorkspaceDashboard(workspaceId), getWorkspaceActivity(workspaceId, 50),
    ]);
    setWorkspace(detail);
    setProjects(items);
    setSummary(dashboardSummary);
    setActivity(recentActivity);
    setWorkspaces((current) => current.map((entry) => entry.id === detail.id ? detail : entry));
  }

  async function submitWorkspace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setWorkspaceFormError("");
    const values = new FormData(event.currentTarget);
    try {
      const created = await createWorkspace({
        name: String(values.get("name") ?? "").trim(),
        description: String(values.get("description") ?? "").trim(),
      });
      setWorkspaces((current) => [created, ...current]);
      setWorkspaceId(created.id);
      setShowWorkspaceForm(false);
    } catch (reason) { setWorkspaceFormError(messageOf(reason)); }
  }

  async function submitInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!workspace) return;
    setInviteError("");
    const values = new FormData(event.currentTarget);
    try {
      const updated = await inviteWorkspaceMember(
        workspace.id,
        String(values.get("email") ?? "").trim(),
        canInviteAdmin && values.get("role") === "admin" ? "admin" : "member",
      );
      setWorkspace(updated);
      setWorkspaces((current) => current.map((entry) => entry.id === updated.id ? updated : entry));
      setShowInviteForm(false);
    } catch (reason) { setInviteError(messageOf(reason)); }
  }

  async function submitProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!workspace) return;
    setProjectError("");
    const values = new FormData(event.currentTarget);
    const input = {
      name: String(values.get("name") ?? "").trim(),
      description: String(values.get("description") ?? "").trim(),
      status: String(values.get("status") ?? "planned") as ProjectStatus,
      memberIds: values.getAll("memberIds").map(String),
    };
    try {
      if (editingProject) await updateProject(workspace.id, editingProject.id, input);
      else await createProject(workspace.id, input);
      await reloadWorkspace();
      setEditingProject(null);
      setShowProjectForm(false);
    } catch (reason) { setProjectError(messageOf(reason)); }
  }

  async function removeProject(project: Project) {
    if (!workspace || !window.confirm(`Delete “${project.name}”? This cannot be undone.`)) return;
    setProjectError("");
    try {
      await deleteProject(workspace.id, project.id);
      if (selectedProjectId === project.id) setSelectedProjectId("");
      await reloadWorkspace();
    } catch (reason) { setProjectError(messageOf(reason)); }
  }

  async function handleLogout() {
    try { await logoutUser(); onLogout(); }
    catch (reason) { setError(messageOf(reason)); }
  }

  async function saveMemberRole(memberId: string) {
    if (!workspace || workspace.role !== "owner") return;
    const role = roleDrafts[memberId];
    if (!role) return;
    const member = workspace.members.find((item) => item.userId === memberId);
    if (!member || !window.confirm(`Change ${member.name}'s role to ${role}?`)) return;
    setMemberActionError("");
    setMemberActionBusy(memberId);
    try {
      const updated = await changeWorkspaceMemberRole(workspace.id, memberId, role);
      setWorkspace(updated);
      setWorkspaces((items) => items.map((item) => item.id === updated.id ? updated : item));
      setRoleDrafts((drafts) => { const next = { ...drafts }; delete next[memberId]; return next; });
    } catch (reason) { setMemberActionError(messageOf(reason)); }
    finally { setMemberActionBusy(""); }
  }

  async function removeMember(memberId: string, name: string) {
    if (!workspace || !canManage || !window.confirm(`Remove ${name} from ${workspace.name}? They will lose workspace access and their issue assignments will be cleared.`)) return;
    setMemberActionError("");
    setMemberActionBusy(memberId);
    try {
      await removeWorkspaceMember(workspace.id, memberId);
      await reloadWorkspace();
    } catch (reason) { setMemberActionError(messageOf(reason)); }
    finally { setMemberActionBusy(""); }
  }

  if (loading) return <main className="dashboard-page"><p className="loading" role="status">Loading your workspaces…</p></main>;

  return (
    <main className="dashboard-page">
      <header className="dashboard-header">
        <button ref={mobileNavToggleRef} className="mobile-nav-toggle" type="button" aria-label={mobileNavOpen ? "Close workspace navigation" : "Open workspace navigation"} aria-expanded={mobileNavOpen} aria-controls="workspace-sidebar" onClick={() => setMobileNavOpen((value) => !value)}>
          <span aria-hidden="true">{mobileNavOpen ? "×" : "☰"}</span><span className="mobile-nav-label">Menu</span>
        </button>
        <a className="brand" href="/app" aria-label="DevTrack workspace">
          <span className="brand-mark" aria-hidden="true">D</span><span>DevTrack</span>
        </a>
        <div className="account-menu"><span>{user.name}</span><button className="text-button" onClick={() => void handleLogout()}>Sign out</button></div>
      </header>

      {error && <p className="form-error dashboard-error" role="alert">{error}</p>}

      <div className="dashboard-layout">
        {mobileNavOpen && <button className="nav-backdrop" aria-label="Close workspace navigation" onClick={() => setMobileNavOpen(false)} />}
        <aside ref={sidebarRef} id="workspace-sidebar" className={`workspace-sidebar${mobileNavOpen ? " is-open" : ""}`} aria-label="Workspace navigation"
          role={isMobileViewport && mobileNavOpen ? "dialog" : undefined} aria-modal={isMobileViewport && mobileNavOpen ? true : undefined}
          aria-hidden={isMobileViewport && !mobileNavOpen} inert={isMobileViewport && !mobileNavOpen} tabIndex={-1}>
          <div className="sidebar-heading"><div><p className="eyebrow">Workspace</p><h1>Navigation</h1></div>
            <button className="mobile-drawer-close" type="button" onClick={() => setMobileNavOpen(false)}>Close</button>
            <button className="icon-button" aria-label="Create workspace" onClick={() => setShowWorkspaceForm((value) => !value)}>＋</button>
          </div>
          {workspaces.length > 0 && (
            <label className="field workspace-switcher"><span>Switch workspace</span>
              <select value={workspaceId} onChange={(event) => { setWorkspaceId(event.target.value); setMobileNavOpen(false); }}>
                {workspaces.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
          )}
          {currentWorkspace && <div className="current-workspace-card">
            <span className="workspace-avatar" aria-hidden="true">{currentWorkspace.name.slice(0, 1).toUpperCase()}</span>
            <div className="workspace-link-copy"><strong>{currentWorkspace.name}</strong><small>{currentWorkspace.memberCount} {currentWorkspace.memberCount === 1 ? "member" : "members"} · {currentWorkspace.role}</small></div>
          </div>}
          {currentWorkspace && <nav className="primary-nav" aria-label="Workspace sections">
            <p className="nav-section-label">Workspace</p>
            <NavButton id="overview" label="Overview" icon="▦" active={activeNav === "overview"} onClick={() => navigateTo("overview")} />
            <NavButton id="all-issues" label="All Issues" icon="◉" active={activeNav === "all-issues"} onClick={() => navigateTo("all-issues")} />
            <NavButton id="my-issues" label="My Issues" icon="✓" active={activeNav === "my-issues"} onClick={() => navigateTo("my-issues")} />
            <NavButton id="projects" label="Projects" icon="▤" active={activeNav === "projects"} onClick={() => navigateTo("projects")} />
            <NavButton id="team" label="Team Members" icon="♧" active={activeNav === "team"} onClick={() => navigateTo("team")} />
          </nav>}
          {showWorkspaceForm && <WorkspaceForm error={workspaceFormError} onSubmit={(event) => void submitWorkspace(event)} onCancel={() => setShowWorkspaceForm(false)} />}
          {!workspaces.length && !showWorkspaceForm && <div className="empty-state sidebar-empty"><p>You don’t belong to a workspace yet.</p><button className="button" onClick={() => setShowWorkspaceForm(true)}>Create a workspace</button></div>}
        </aside>

        <section className="workspace-main" aria-live="polite">
          {workspaceLoading ? <p className="loading" role="status">Loading workspace…</p> : workspace ? (
            <>
              <div className="workspace-heading">
                <div><p className="eyebrow">Workspace · {workspace.role}</p><h2>{workspace.name}</h2>
                  {workspace.description && <p className="description">{workspace.description}</p>}
                </div>
                {canManage && activeNav === "projects" && !selectedProject && <button className="button" onClick={() => { setEditingProject(null); setShowProjectForm((value) => !value); }}>＋ New project</button>}
              </div>

              {selectedProject ? (
                <ProjectIssues workspace={workspace} project={selectedProject} canManage={canManage} initialIssueId={selectedIssueId} onBack={() => {
                  setSelectedProjectId("");
                  setSelectedIssueId("");
                  setActiveNav(projectReturnNav);
                  void reloadWorkspace().catch((reason: unknown) => setError(messageOf(reason)));
                }} />
              ) : <>
              {activeNav === "projects" && showProjectForm && canManage && <ProjectForm key={editingProject?.id ?? "new-project"} workspace={workspace} project={editingProject} error={projectError} onSubmit={(event) => void submitProject(event)} onCancel={() => { setShowProjectForm(false); setEditingProject(null); }} />}

              {activeNav === "overview" && summary && <section className="dashboard-section" aria-label="Workspace overview">
                <div className="section-heading"><div><p className="eyebrow">Workspace overview</p><h3>At a glance</h3></div></div>
                <div className="stat-grid">
                  <StatCard label="Projects" value={summary.totalProjects} tone="blue" />
                  <StatCard label="Open issues" value={summary.openIssues} tone="amber" />
                  <StatCard label="In progress" value={summary.inProgressIssues} tone="violet" />
                  <StatCard label="Resolved" value={summary.resolvedIssues} tone="green" />
                  <StatCard label="Assigned to me" value={summary.myIssues} tone="rose" />
                </div>
              </section>}

              {(activeNav === "all-issues" || activeNav === "my-issues") && <WorkspaceIssueSearch workspace={workspace} projects={projects} myIssues={activeNav === "my-issues"} onOpenIssue={openIssue} />}

              {activeNav === "projects" && <section className="dashboard-section" aria-labelledby="projects-heading">
                <div className="section-heading"><div><p className="eyebrow">The work</p><h3 id="projects-heading">Projects</h3></div><span className="count-pill">{projects.length}</span></div>
                {projectError && !showProjectForm && <p className="form-error action-error" role="alert">{projectError}</p>}
                {projects.length ? <div className="project-grid">
                  {projects.map((project) => <article className="project-card" key={project.id}>
                    {(() => {
                      const progress = summary?.projectProgress.find((entry) => entry.projectId === project.id);
                      return <>
                    <div className="project-card-top"><span className={`status-badge status--${project.status}`}>{statusLabel(project.status)}</span>
                      {canManage && <div className="project-actions"><button className="text-button" onClick={() => { setEditingProject(project); setShowProjectForm(true); }}>Edit</button><button className="text-button text-button--danger" onClick={() => void removeProject(project)}>Delete</button></div>}
                    </div>
                    <h4>{project.name}</h4><p className="project-description">{project.description || "No description yet."}</p>
                    <div className="project-progress"><div className="project-progress-label"><span>{progress?.completedIssues ?? 0} of {progress?.totalIssues ?? 0} issues complete</span><strong>{progress?.completionPercent ?? 0}%</strong></div>
                      <div className="progress-track" role="progressbar" aria-label={`${project.name} completion`} aria-valuenow={progress?.completionPercent ?? 0} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${progress?.completionPercent ?? 0}%` }} /></div>
                    </div>
                    <button className="text-button project-issues-link" onClick={() => openProject(project.id)}>View issues</button>
                    <div className="project-members"><span className="muted-label">Members</span>
                      {project.members.length ? <div className="member-avatars" aria-label={project.members.map((member) => member.name).join(", ")}>
                        {project.members.slice(0, 4).map((member) => <span key={member.id} title={member.name}>{member.name.slice(0, 1).toUpperCase()}</span>)}
                        {project.members.length > 4 && <small>+{project.members.length - 4}</small>}
                      </div> : <span className="muted-value">No members assigned</span>}
                    </div>
                      </>;
                    })()}
                  </article>)}
                </div> : <div className="empty-state"><span className="empty-icon">▧</span><h4>No projects yet</h4><p>Create a project to give your team’s work a home.</p>{canManage && <button className="button" onClick={() => setShowProjectForm(true)}>Create first project</button>}</div>}
              </section>}

              {activeNav === "overview" && <ActivityFeed activities={activity} onOpenIssue={openIssue} />}

              {activeNav === "team" && <section className="dashboard-section members-section" aria-labelledby="members-heading">
                <div className="section-heading"><div><p className="eyebrow">The team</p><h3 id="members-heading">Members <span className="inline-count">{workspace.members.length}</span></h3></div>
                  {canManage && <button className="button button--secondary" onClick={() => setShowInviteForm((value) => !value)}>Invite member</button>}
                </div>
                {showInviteForm && canManage && <InviteForm canInviteAdmin={canInviteAdmin} error={inviteError} onSubmit={(event) => void submitInvite(event)} onCancel={() => setShowInviteForm(false)} />}
                {memberActionError && <p className="form-error action-error" role="alert">{memberActionError}</p>}
                <div className="members-list">
                  {workspace.members.map((member) => <div className="member-row" key={member.userId}>
                    <span className="member-avatar">{member.name.slice(0, 1).toUpperCase()}</span>
                    <span className="member-name"><strong>{member.name}</strong><small>{member.email}</small></span>
                    <span className={`role-badge role--${member.role}`}>{member.role}</span>
                    <div className="member-actions">
                      {workspace.role === "owner" && member.role !== "owner" && <>
                        <label className="sr-only" htmlFor={`member-role-${member.userId}`}>Role for {member.name}</label>
                        <select id={`member-role-${member.userId}`} aria-label={`Role for ${member.name}`} value={roleDrafts[member.userId] ?? member.role}
                          disabled={memberActionBusy === member.userId} onChange={(event) => setRoleDrafts((drafts) => ({ ...drafts, [member.userId]: event.target.value as "admin" | "member" }))}>
                          <option value="member">Member</option><option value="admin">Admin</option>
                        </select>
                        {roleDrafts[member.userId] && roleDrafts[member.userId] !== member.role && <button className="text-button" disabled={memberActionBusy === member.userId} onClick={() => void saveMemberRole(member.userId)}>{memberActionBusy === member.userId ? "Saving…" : "Save role"}</button>}
                      </>}
                      {canManage && member.role !== "owner" && !(workspace.role === "admin" && member.role === "admin") && <button className="text-button text-button--danger" disabled={memberActionBusy === member.userId} onClick={() => void removeMember(member.userId, member.name)}>{memberActionBusy === member.userId ? "Removing…" : "Remove"}</button>}
                    </div>
                  </div>)}
                </div>
              </section>}
              </>}
            </>
          ) : workspaces.length ? <div className="empty-state"><p>Choose a workspace to see its projects.</p></div> : !showWorkspaceForm ? <div className="empty-state"><p>Create a workspace to start collaborating.</p><button className="button" onClick={() => setShowWorkspaceForm(true)}>Create workspace</button></div> : null}
        </section>
      </div>
    </main>
  );
}

function NavButton({ id, label, icon, active, onClick }: { id: string; label: string; icon: string; active: boolean; onClick: () => void }) {
  return <button id={`nav-${id}`} className={`primary-nav-link${active ? " is-active" : ""}`} type="button" aria-current={active ? "page" : undefined} onClick={onClick}>
    <span className="primary-nav-icon" aria-hidden="true">{icon}</span><span>{label}</span>
  </button>;
}

function StatCard({ label, value, tone }: { label: string; value: number; tone: string }) {
  return <article className={`stat-card stat--${tone}`}><span>{label}</span><strong>{value}</strong></article>;
}

function ActivityFeed({ activities, onOpenIssue }: { activities: WorkspaceActivity[]; onOpenIssue: (projectId: string, issueId: string) => void }) {
  return <section className="dashboard-section activity-section" aria-labelledby="activity-heading">
    <div className="section-heading"><div><p className="eyebrow">Team updates</p><h3 id="activity-heading">Recent activity</h3><p className="muted-value">{activities.length === 50 ? "Showing the latest 50 updates. Older activity is not available here." : `Showing the latest ${activities.length} updates.`}</p></div></div>
    {activities.length ? <ol className="activity-list">{activities.map((item) => <li className="activity-item" key={item.id}>
      <span className="activity-marker" aria-hidden="true" />
      <div className="activity-copy"><p><strong>{item.actor.name}</strong> {activityText(item)} <button className="text-button" onClick={() => onOpenIssue(item.projectId, item.issueId)}>{item.issueTitle}</button></p><time dateTime={item.createdAt}>{dateLabel(item.createdAt)}</time></div>
    </li>)}</ol> : <div className="empty-state activity-empty"><h4>No activity yet</h4><p>Issue changes and comments will appear here.</p></div>}
  </section>;
}

function activityText(item: WorkspaceActivity): string {
  if (item.type === "issue-created") return "created issue";
  if (item.type === "status-changed") return `changed status from ${item.fromValue} to ${item.toValue} on`;
  if (item.type === "assignment-changed") return `updated assignment from ${item.fromValue} to ${item.toValue} on`;
  return "commented on";
}

function dateLabel(value: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function WorkspaceForm({ error, onSubmit, onCancel }: { error: string; onSubmit: (event: FormEvent<HTMLFormElement>) => void; onCancel: () => void }) {
  return <form className="inline-form" onSubmit={onSubmit}>
    <h3>Create workspace</h3>
    <label className="field"><span>Name</span><input name="name" maxLength={100} required autoFocus /></label>
    <label className="field"><span>Description</span><textarea name="description" maxLength={500} rows={3} /></label>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="form-actions"><button className="button" type="submit">Create</button><button className="button button--secondary" type="button" onClick={onCancel}>Cancel</button></div>
  </form>;
}

function InviteForm({ canInviteAdmin, error, onSubmit, onCancel }: { canInviteAdmin: boolean; error: string; onSubmit: (event: FormEvent<HTMLFormElement>) => void; onCancel: () => void }) {
  return <form className="inline-form invite-form" onSubmit={onSubmit}>
    <label className="field"><span>Registered user email</span><input name="email" type="email" maxLength={254} required autoFocus /></label>
    {canInviteAdmin && <label className="field"><span>Workspace role</span><select name="role" defaultValue="member"><option value="member">Member</option><option value="admin">Admin</option></select></label>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="form-actions"><button className="button" type="submit">Add member</button><button className="button button--secondary" type="button" onClick={onCancel}>Cancel</button></div>
  </form>;
}

function ProjectForm({ workspace, project, error, onSubmit, onCancel }: {
  workspace: WorkspaceDetail;
  project: Project | null;
  error: string;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onCancel: () => void;
}) {
  const initialIds = new Set(project?.members.map((member) => member.id) ?? []);
  return <form className="project-form" onSubmit={onSubmit}>
    <div className="section-heading"><h3>{project ? "Edit project" : "New project"}</h3><button className="text-button" type="button" onClick={onCancel}>Close</button></div>
    <div className="project-form-grid">
      <label className="field"><span>Project name</span><input name="name" defaultValue={project?.name} maxLength={120} required /></label>
      <label className="field"><span>Status</span><select name="status" defaultValue={project?.status ?? "planned"}>{statuses.map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}</select></label>
      <label className="field project-description-field"><span>Description</span><textarea name="description" defaultValue={project?.description} rows={3} maxLength={1000} /></label>
    </div>
    <fieldset className="project-assignees"><legend>Project members</legend>
      {workspace.members.map((member) => <label key={member.userId} className="checkbox-field"><input type="checkbox" name="memberIds" value={member.userId} defaultChecked={initialIds.has(member.userId)} /><span>{member.name}</span></label>)}
    </fieldset>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="form-actions"><button className="button" type="submit">{project ? "Save project" : "Create project"}</button><button className="button button--secondary" type="button" onClick={onCancel}>Cancel</button></div>
  </form>;
}

function statusLabel(status: ProjectStatus): string {
  return status === "on-hold" ? "On hold" : status.charAt(0).toUpperCase() + status.slice(1);
}

function messageOf(error: unknown): string {
  return error instanceof ApiError ? error.message : "Something went wrong. Please try again.";
}
