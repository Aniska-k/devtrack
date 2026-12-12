import { useEffect, useState, type FormEvent } from "react";
import {
  addIssueComment,
  ApiError,
  createIssue,
  deleteIssue,
  getIssue,
  listIssueComments,
  listIssues,
  updateIssue,
  type Issue,
  type IssueComment,
  type IssuePriority,
  type IssueStatus,
  type Project,
  type WorkspaceDetail,
} from "./lib/api";

const priorities: IssuePriority[] = ["low", "medium", "high", "critical"];
const statuses: IssueStatus[] = ["open", "in-progress", "resolved", "closed"];

export default function ProjectIssues({
  workspace,
  project,
  canManage,
  initialIssueId = "",
  onBack,
}: {
  workspace: WorkspaceDetail;
  project: Project;
  canManage: boolean;
  initialIssueId?: string;
  onBack: () => void;
}) {
  const [issues, setIssues] = useState<Issue[]>([]);
  const [selectedId, setSelectedId] = useState(initialIssueId);
  const [selectedIssue, setSelectedIssue] = useState<Issue | null>(null);
  const [comments, setComments] = useState<IssueComment[]>([]);
  const [statusFilter, setStatusFilter] = useState<IssueStatus | "all">("all");
  const [priorityFilter, setPriorityFilter] = useState<IssuePriority | "all">("all");
  const [assigneeFilter, setAssigneeFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  useEffect(() => {
    setSelectedId(initialIssueId);
    setSelectedIssue(null);
    setComments([]);
  }, [project.id, initialIssueId]);

  useEffect(() => {
    let active = true;
    setError("");
    const timer = window.setTimeout(() => {
      setLoading(true);
      void listIssues(workspace.id, project.id, {
      status: statusFilter, priority: priorityFilter, assigneeId: assigneeFilter, q: search,
    })
      .then((items) => {
        if (!active) return;
        setIssues(items);
        if (selectedId && !items.some((issue) => issue.id === selectedId)) {
          setSelectedId("");
          setSelectedIssue(null);
        }
      })
      .catch((reason: unknown) => { if (active) setError(messageOf(reason)); })
      .finally(() => { if (active) setLoading(false); });
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [workspace.id, project.id, statusFilter, priorityFilter, assigneeFilter, search]);

  useEffect(() => {
    if (!selectedId) {
      setSelectedIssue(null);
      setComments([]);
      return;
    }
    let active = true;
    setDetailLoading(true);
    Promise.all([
      getIssue(workspace.id, project.id, selectedId),
      listIssueComments(workspace.id, project.id, selectedId),
    ])
      .then(([issue, issueComments]) => {
        if (!active) return;
        setSelectedIssue(issue);
        setComments(issueComments);
      })
      .catch((reason: unknown) => { if (active) setError(messageOf(reason)); })
      .finally(() => { if (active) setDetailLoading(false); });
    return () => { active = false; };
  }, [workspace.id, project.id, selectedId]);

  async function refreshIssues(selectId?: string) {
    const items = await listIssues(workspace.id, project.id, {
      status: statusFilter, priority: priorityFilter, assigneeId: assigneeFilter, q: search,
    });
    setIssues(items);
    if (selectId) setSelectedId(selectId);
  }

  async function submitIssue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const values = new FormData(event.currentTarget);
    const assigneeValue = String(values.get("assigneeId") ?? "");
    const input = {
      title: String(values.get("title") ?? "").trim(),
      description: String(values.get("description") ?? "").trim(),
      priority: String(values.get("priority") ?? "medium") as IssuePriority,
      status: String(values.get("status") ?? "open") as IssueStatus,
      assigneeId: assigneeValue || null,
    };
    try {
      const saved = editing && selectedIssue
        ? await updateIssue(workspace.id, project.id, selectedIssue.id, input)
        : await createIssue(workspace.id, project.id, input);
      setSelectedIssue(saved);
      setSelectedId(saved.id);
      setShowForm(false);
      setEditing(false);
      await refreshIssues(saved.id);
    } catch (reason) { setError(messageOf(reason)); }
  }

  async function removeIssue() {
    if (!selectedIssue || !window.confirm(`Delete “${selectedIssue.title}” and its comments?`)) return;
    setError("");
    try {
      await deleteIssue(workspace.id, project.id, selectedIssue.id);
      setIssues((items) => items.filter((issue) => issue.id !== selectedIssue.id));
      setSelectedId("");
      setSelectedIssue(null);
      setComments([]);
    } catch (reason) { setError(messageOf(reason)); }
  }

  async function changeIssueStatus(status: IssueStatus) {
    if (!selectedIssue || updatingStatus) return;
    setError("");
    setUpdatingStatus(true);
    try {
      const updated = await updateIssue(workspace.id, project.id, selectedIssue.id, { status });
      setSelectedIssue(updated);
      await refreshIssues(updated.id);
    } catch (reason) { setError(messageOf(reason)); }
    finally { setUpdatingStatus(false); }
  }

  async function submitComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedIssue) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const body = String(values.get("body") ?? "").trim();
    setError("");
    try {
      const comment = await addIssueComment(workspace.id, project.id, selectedIssue.id, body);
      setComments((items) => [...items, comment]);
      form.reset();
    } catch (reason) { setError(messageOf(reason)); }
  }

  return (
    <section className="issues-page" aria-labelledby="issues-heading">
      <div className="issues-header">
        <div>
          <button className="text-button issues-back" onClick={onBack}>← Back to {workspace.name}</button>
          <p className="eyebrow">Project issues</p>
          <h2 id="issues-heading">{project.name}</h2>
        </div>
        {canManage && <button className="button" onClick={() => { setEditing(false); setShowForm((value) => !value); }}>＋ New issue</button>}
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}
      {showForm && canManage && <IssueForm
        key={editing ? selectedIssue?.id : "new-issue"}
        issue={editing ? selectedIssue : null}
        workspace={workspace}
        onSubmit={(event) => void submitIssue(event)}
        onCancel={() => { setShowForm(false); setEditing(false); }}
      />}

      <div className="issue-toolbar">
        <label className="field issue-search"><span>Search issues</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Title or description" maxLength={100} /></label>
        <label className="field"><span>Status</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as IssueStatus | "all")}>
          <option value="all">All statuses</option>{statuses.map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}
        </select></label>
        <label className="field"><span>Priority</span><select value={priorityFilter} onChange={(event) => setPriorityFilter(event.target.value as IssuePriority | "all")}>
          <option value="all">All priorities</option>{priorities.map((priority) => <option key={priority} value={priority}>{priorityLabel(priority)}</option>)}
        </select></label>
        <label className="field"><span>Assignee</span><select value={assigneeFilter} onChange={(event) => setAssigneeFilter(event.target.value)}>
          <option value="all">Anyone</option><option value="unassigned">Unassigned</option>
          {workspace.members.map((member) => <option key={member.userId} value={member.userId}>{member.name}</option>)}
        </select></label>
      </div>

      <div className={`issues-layout${selectedId ? " has-selected-issue" : ""}`}>
        <section className="issue-list-panel" aria-label="Issue list">
          <div className="issue-list-heading"><h3>Issues</h3><span className="count-pill">{issues.length}</span></div>
          {loading ? <p className="loading" role="status">Loading issues…</p> : issues.length ? (
            <div className="issue-list">
              {issues.map((issue) => <button key={issue.id} className={`issue-list-item${selectedId === issue.id ? " is-selected" : ""}`} onClick={() => setSelectedId(issue.id)}>
                <span className={`priority-dot priority--${issue.priority}`} aria-hidden="true" />
                <span className="issue-list-copy"><strong>{issue.title}</strong><small>{issue.assignee?.name ?? "Unassigned"} · {statusLabel(issue.status)}</small></span>
                <span className="issue-key">{issue.id.slice(-6).toUpperCase()}</span>
              </button>)}
            </div>
          ) : <div className="empty-state issue-empty"><span className="empty-icon">◎</span><h4>No matching issues</h4><p>Adjust your filters or create an issue for this project.</p>{canManage && <button className="button" onClick={() => { setEditing(false); setShowForm(true); }}>Create issue</button>}</div>}
        </section>

        <section className="issue-detail-panel" aria-label="Issue details" aria-live="polite">
          {selectedId && <button className="text-button mobile-issue-back" onClick={() => { setSelectedId(""); setSelectedIssue(null); }}>← Back to issues</button>}
          {detailLoading ? <p className="loading" role="status">Loading issue…</p> : selectedIssue ? (
            <>
              <div className="issue-detail-actions">
                {canManage && <><button className="text-button" onClick={() => { setEditing(true); setShowForm(true); }}>Edit issue</button><button className="text-button text-button--danger" onClick={() => void removeIssue()}>Delete issue</button></>}
              </div>
              <div className="issue-detail-title"><span className={`status-badge priority-label priority--${selectedIssue.priority}`}>{priorityLabel(selectedIssue.priority)} priority</span>{canManage
                ? <span className={`status-badge issue-status--${selectedIssue.status}`}>{statusLabel(selectedIssue.status)}</span>
                : <label className="field issue-status-control"><span>Status</span><select aria-label={`Status for ${selectedIssue.title}`} value={selectedIssue.status} disabled={updatingStatus} onChange={(event) => void changeIssueStatus(event.target.value as IssueStatus)}>{statuses.map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}</select></label>}
              </div>
              <h3>{selectedIssue.title}</h3>
              <p className="issue-description">{selectedIssue.description || "No description provided."}</p>
              <dl className="issue-metadata">
                <div><dt>Assignee</dt><dd>{selectedIssue.assignee?.name ?? "Unassigned"}</dd></div>
                <div><dt>Created by</dt><dd>{selectedIssue.creator.name}</dd></div>
                <div><dt>Created</dt><dd>{dateLabel(selectedIssue.createdAt)}</dd></div>
                <div><dt>Updated</dt><dd>{dateLabel(selectedIssue.updatedAt)}</dd></div>
              </dl>
              <section className="issue-comments" aria-labelledby="comments-heading">
                <div className="issue-list-heading"><h4 id="comments-heading">Comments</h4><span className="count-pill">{comments.length}</span></div>
                {comments.length ? <div className="comment-list">{comments.map((comment) => <article className="comment-card" key={comment.id}>
                  <div className="comment-heading"><strong>{comment.author.name}</strong><time dateTime={comment.createdAt}>{dateLabel(comment.createdAt)}</time></div>
                  <p>{comment.body}</p>
                </article>)}</div> : <p className="no-comments">No comments yet. Add context for your team.</p>}
                <form className="comment-form" onSubmit={(event) => void submitComment(event)}>
                  <label className="field"><span>Add a comment</span><textarea name="body" rows={3} maxLength={5000} required placeholder="Share an update or ask a question…" /></label>
                  <button className="button button--secondary" type="submit">Add comment</button>
                </form>
              </section>
            </>
          ) : <div className="empty-state issue-detail-empty"><span className="empty-icon">←</span><h4>Select an issue</h4><p>Choose an issue from the list to view details and comments.</p></div>}
        </section>
      </div>
    </section>
  );
}

function IssueForm({ workspace, issue, onSubmit, onCancel }: {
  workspace: WorkspaceDetail;
  issue: Issue | null;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onCancel: () => void;
}) {
  return <form className="issue-form" onSubmit={onSubmit}>
    <div className="section-heading"><h3>{issue ? "Edit issue" : "Create issue"}</h3><button className="text-button" type="button" onClick={onCancel}>Cancel</button></div>
    <div className="issue-form-grid">
      <label className="field issue-title-field"><span>Title</span><input name="title" defaultValue={issue?.title} maxLength={200} required autoFocus /></label>
      <label className="field"><span>Priority</span><select name="priority" defaultValue={issue?.priority ?? "medium"}>{priorities.map((priority) => <option key={priority} value={priority}>{priorityLabel(priority)}</option>)}</select></label>
      <label className="field"><span>Status</span><select name="status" defaultValue={issue?.status ?? "open"}>{statuses.map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}</select></label>
      <label className="field"><span>Assignee</span><select name="assigneeId" defaultValue={issue?.assignee?.id ?? ""}><option value="">Unassigned</option>{workspace.members.map((member) => <option key={member.userId} value={member.userId}>{member.name}</option>)}</select></label>
      <label className="field issue-description-field"><span>Description</span><textarea name="description" defaultValue={issue?.description} rows={4} maxLength={10000} /></label>
    </div>
    <div className="form-actions"><button className="button" type="submit">{issue ? "Save issue" : "Create issue"}</button><button className="button button--secondary" type="button" onClick={onCancel}>Cancel</button></div>
  </form>;
}

function priorityLabel(priority: IssuePriority): string {
  return priority.charAt(0).toUpperCase() + priority.slice(1);
}

function statusLabel(status: IssueStatus): string {
  return status === "in-progress" ? "In progress" : status.charAt(0).toUpperCase() + status.slice(1);
}

function dateLabel(value: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function messageOf(error: unknown): string {
  return error instanceof ApiError ? error.message : "Something went wrong. Please try again.";
}
