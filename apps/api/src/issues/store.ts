import { Types } from "mongoose";
import { User } from "../models/user.js";
import { Issue, type IssuePriority, type IssueStatus } from "../models/issue.js";
import { IssueComment } from "../models/issue-comment.js";
import { ActivityEvent } from "../models/activity-event.js";
import { Project } from "../models/project.js";
import { Workspace } from "../models/workspace.js";

export type IssueUserView = { id: string; name: string; email: string };
export type IssueView = {
  id: string;
  workspaceId: string;
  projectId: string;
  title: string;
  description: string;
  priority: IssuePriority;
  status: IssueStatus;
  assignee: IssueUserView | null;
  creator: IssueUserView;
  createdAt: string;
  updatedAt: string;
};

export type IssueCommentView = {
  id: string;
  issueId: string;
  body: string;
  author: IssueUserView;
  createdAt: string;
  updatedAt: string;
};

export type IssueInput = {
  title: string;
  description: string;
  priority: IssuePriority;
  status: IssueStatus;
  assigneeId: string | null;
};
export type IssueUpdate = Partial<IssueInput>;
export type IssueFilters = {
  projectId?: string;
  status?: IssueStatus;
  priority?: IssuePriority;
  assigneeId?: string | "unassigned";
  q?: string;
};

export interface IssueStore {
  projectExists(workspaceId: string, projectId: string): Promise<boolean>;
  assigneeIsWorkspaceMember(workspaceId: string, assigneeId: string): Promise<boolean>;
  listIssues(workspaceId: string, projectId: string, filters: IssueFilters): Promise<IssueView[] | null>;
  listWorkspaceIssues(workspaceId: string, filters: IssueFilters): Promise<IssueView[]>;
  getIssue(workspaceId: string, projectId: string, issueId: string): Promise<IssueView | null>;
  createIssue(workspaceId: string, projectId: string, creatorId: string, input: IssueInput): Promise<IssueView | null>;
  updateIssue(workspaceId: string, projectId: string, issueId: string, input: IssueUpdate): Promise<IssueView | null>;
  deleteIssue(workspaceId: string, projectId: string, issueId: string): Promise<boolean>;
  listComments(workspaceId: string, projectId: string, issueId: string): Promise<IssueCommentView[] | null>;
  addComment(workspaceId: string, projectId: string, issueId: string, authorId: string, body: string): Promise<IssueCommentView | null>;
}

type UserRecord = { _id: Types.ObjectId; name: string; email: string };

function toUserView(user: UserRecord | undefined): IssueUserView | null {
  return user ? { id: user._id.toString(), name: user.name, email: user.email } : null;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export class MongoIssueStore implements IssueStore {
  async projectExists(workspaceId: string, projectId: string): Promise<boolean> {
    return !!(await Project.exists({ _id: projectId, workspaceId }).exec());
  }

  async assigneeIsWorkspaceMember(workspaceId: string, assigneeId: string): Promise<boolean> {
    return !!(await Workspace.exists({ _id: workspaceId, "members.userId": assigneeId }).exec());
  }

  private async issueViews(issues: Array<{
    _id: Types.ObjectId;
    workspaceId: Types.ObjectId;
    projectId: Types.ObjectId;
    title: string;
    description: string;
    priority: IssuePriority;
    status: IssueStatus;
    assigneeId?: Types.ObjectId | null;
    createdBy: Types.ObjectId;
    createdAt: Date;
    updatedAt: Date;
  }>): Promise<IssueView[]> {
    const ids = [...new Set(issues.flatMap((issue) => [issue.createdBy.toString(), issue.assigneeId?.toString() ?? ""]))]
      .filter(Boolean);
    const users = await User.find({ _id: { $in: ids } }).select("name email").lean().exec();
    const userMap = new Map(users.map((user) => [user._id.toString(), user]));
    return issues.flatMap((issue) => {
      const creator = toUserView(userMap.get(issue.createdBy.toString()));
      if (!creator) return [];
      return [{
        id: issue._id.toString(),
        workspaceId: issue.workspaceId.toString(),
        projectId: issue.projectId.toString(),
        title: issue.title,
        description: issue.description,
        priority: issue.priority,
        status: issue.status,
        assignee: issue.assigneeId ? toUserView(userMap.get(issue.assigneeId.toString())) : null,
        creator,
        createdAt: issue.createdAt.toISOString(),
        updatedAt: issue.updatedAt.toISOString(),
      }];
    });
  }

  async listIssues(workspaceId: string, projectId: string, filters: IssueFilters): Promise<IssueView[] | null> {
    if (!(await this.projectExists(workspaceId, projectId))) return null;
    const query = this.issueQuery({ workspaceId, projectId }, filters);
    const issues = await Issue.find(query).sort({ updatedAt: -1 }).limit(200).lean().exec();
    return this.issueViews(issues);
  }

  async listWorkspaceIssues(workspaceId: string, filters: IssueFilters): Promise<IssueView[]> {
    const query = this.issueQuery({ workspaceId }, filters);
    const issues = await Issue.find(query).sort({ updatedAt: -1 }).limit(200).lean().exec();
    return this.issueViews(issues);
  }

  private issueQuery(base: Record<string, unknown>, filters: IssueFilters): Record<string, unknown> {
    const query: Record<string, unknown> = { ...base };
    if (filters.projectId) query.projectId = filters.projectId;
    if (filters.status) query.status = filters.status;
    if (filters.priority) query.priority = filters.priority;
    if (filters.assigneeId === "unassigned") query.assigneeId = null;
    else if (filters.assigneeId) query.assigneeId = filters.assigneeId;
    if (filters.q) {
      const search = new RegExp(escapeRegex(filters.q), "i");
      query.$or = [{ title: search }, { description: search }];
    }
    return query;
  }

  async getIssue(workspaceId: string, projectId: string, issueId: string): Promise<IssueView | null> {
    const issue = await Issue.findOne({ _id: issueId, workspaceId, projectId }).lean().exec();
    if (!issue) return null;
    return (await this.issueViews([issue]))[0] ?? null;
  }

  async createIssue(workspaceId: string, projectId: string, creatorId: string, input: IssueInput): Promise<IssueView | null> {
    if (!(await this.projectExists(workspaceId, projectId))) return null;
    const issue = await Issue.create({ ...input, workspaceId, projectId, createdBy: creatorId });
    return this.getIssue(workspaceId, projectId, issue.id);
  }

  async updateIssue(workspaceId: string, projectId: string, issueId: string, input: IssueUpdate): Promise<IssueView | null> {
    const issue = await Issue.findOneAndUpdate(
      { _id: issueId, workspaceId, projectId },
      { $set: input },
      { returnDocument: "after", runValidators: true },
    ).lean().exec();
    if (!issue) return null;
    return (await this.issueViews([issue]))[0] ?? null;
  }

  async deleteIssue(workspaceId: string, projectId: string, issueId: string): Promise<boolean> {
    const issue = await Issue.findOneAndDelete({ _id: issueId, workspaceId, projectId }).exec();
    if (!issue) return false;
    await IssueComment.deleteMany({ workspaceId, projectId, issueId }).exec();
    await ActivityEvent.deleteMany({ workspaceId, projectId, issueId }).exec();
    return true;
  }

  private async commentViews(comments: Array<{
    _id: Types.ObjectId;
    issueId: Types.ObjectId;
    body: string;
    authorId: Types.ObjectId;
    createdAt: Date;
    updatedAt: Date;
  }>): Promise<IssueCommentView[]> {
    const authorIds = [...new Set(comments.map((comment) => comment.authorId.toString()))];
    const users = await User.find({ _id: { $in: authorIds } }).select("name email").lean().exec();
    const userMap = new Map(users.map((user) => [user._id.toString(), user]));
    return comments.flatMap((comment) => {
      const author = toUserView(userMap.get(comment.authorId.toString()));
      return author ? [{
        id: comment._id.toString(),
        issueId: comment.issueId.toString(),
        body: comment.body,
        author,
        createdAt: comment.createdAt.toISOString(),
        updatedAt: comment.updatedAt.toISOString(),
      }] : [];
    });
  }

  async listComments(workspaceId: string, projectId: string, issueId: string): Promise<IssueCommentView[] | null> {
    if (!(await Issue.exists({ _id: issueId, workspaceId, projectId }).exec())) return null;
    const comments = await IssueComment.find({ workspaceId, projectId, issueId }).sort({ createdAt: 1 }).lean().exec();
    return this.commentViews(comments);
  }

  async addComment(
    workspaceId: string,
    projectId: string,
    issueId: string,
    authorId: string,
    body: string,
  ): Promise<IssueCommentView | null> {
    if (!(await Issue.exists({ _id: issueId, workspaceId, projectId }).exec())) return null;
    const comment = await IssueComment.create({ workspaceId, projectId, issueId, authorId, body });
    return (await this.commentViews([comment.toObject()]))[0] ?? null;
  }
}
