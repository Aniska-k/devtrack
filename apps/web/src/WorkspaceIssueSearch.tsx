import { useEffect, useState } from "react";
import { ApiError, searchWorkspaceIssues, type Issue, type IssuePriority, type IssueStatus, type Project, type WorkspaceDetail } from "./lib/api";

const statuses: IssueStatus[] = ["open", "in-progress", "resolved", "closed"];
const priorities: IssuePriority[] = ["low", "medium", "high", "critical"];

export default function WorkspaceIssueSearch({ workspace, projects, myIssues, onOpenIssue }: {
  workspace: WorkspaceDetail; projects: Project[]; myIssues: boolean; onOpenIssue: (projectId: string, issueId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<IssueStatus | "all">("all");
  const [priority, setPriority] = useState<IssuePriority | "all">("all");
  const [assigneeId, setAssigneeId] = useState("all");
  const [projectId, setProjectId] = useState("all");
  const [results, setResults] = useState<Array<Issue & { projectName: string }>>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError("");
      void searchWorkspaceIssues(workspace.id, { q: query, status, priority,
        assigneeId: myIssues ? "me" : assigneeId, projectId })
        .then((items) => { if (active) setResults(items); })
        .catch((reason: unknown) => { if (active) setError(reason instanceof ApiError ? reason.message : "Could not search issues."); })
        .finally(() => { if (active) setLoading(false); });
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [workspace.id, query, status, priority, assigneeId, projectId, myIssues]);

  return <section id="global-issues" className="dashboard-section global-search" aria-labelledby="global-search-heading">
    <div className="section-heading"><div><p className="eyebrow">Across this workspace</p><h3 id="global-search-heading">{myIssues ? "My issues" : "All issues"}</h3></div></div>
    <div className="global-search-filters">
      <label className="field global-search-query"><span>Search</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Issue title or description" maxLength={100} /></label>
      <label className="field"><span>Status</span><select value={status} onChange={(event) => setStatus(event.target.value as IssueStatus | "all")}><option value="all">Any status</option>{statuses.map((value) => <option key={value} value={value}>{label(value)}</option>)}</select></label>
      <label className="field"><span>Priority</span><select value={priority} onChange={(event) => setPriority(event.target.value as IssuePriority | "all")}><option value="all">Any priority</option>{priorities.map((value) => <option key={value} value={value}>{label(value)}</option>)}</select></label>
      <label className="field"><span>Assignee</span><select value={assigneeId} disabled={myIssues} onChange={(event) => setAssigneeId(event.target.value)}><option value="all">Anyone</option><option value="unassigned">Unassigned</option>{workspace.members.map((member) => <option key={member.userId} value={member.userId}>{member.name}</option>)}</select></label>
      <label className="field"><span>Project</span><select value={projectId} onChange={(event) => setProjectId(event.target.value)}><option value="all">All projects</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select></label>
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {loading ? <p className="loading compact-loading" role="status">Searching issues…</p> : results.length ? <div className="global-search-results">
      {results.map((issue) => <article className="search-result" key={issue.id}>
        <span className={`priority-dot priority--${issue.priority}`} aria-hidden="true" />
        <div className="search-result-copy"><strong>{issue.title}</strong><small>{issue.projectName} · {label(issue.status)} · {issue.assignee?.name ?? "Unassigned"}</small></div>
        <button className="text-button" onClick={() => onOpenIssue(issue.projectId, issue.id)}>Open issue</button>
      </article>)}
    </div> : <div className="empty-state search-empty"><h4>No matching issues</h4><p>Try another search or adjust the filters.</p></div>}
  </section>;
}

function label(value: string): string {
  return value === "in-progress" ? "In progress" : value.charAt(0).toUpperCase() + value.slice(1);
}
