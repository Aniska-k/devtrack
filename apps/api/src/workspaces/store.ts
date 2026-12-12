import { Types } from "mongoose";
import { User } from "../models/user.js";
import { Project, type ProjectStatus } from "../models/project.js";
import { Issue } from "../models/issue.js";
import { IssueComment } from "../models/issue-comment.js";
import { ActivityEvent } from "../models/activity-event.js";
import { Workspace, type WorkspaceRole } from "../models/workspace.js";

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

export type WorkspaceMemberView = { userId: string; name: string; email: string; role: WorkspaceRole };
export type WorkspaceDetail = WorkspaceSummary & { members: WorkspaceMemberView[] };
export type ProjectMemberView = { id: string; name: string; email: string };
export type ProjectView = {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  status: ProjectStatus;
  createdBy: string;
  members: ProjectMemberView[];
  createdAt: string;
  updatedAt: string;
};

export type WorkspaceInput = { name: string; description: string };
export type ProjectInput = {
  name: string;
  description: string;
  status: ProjectStatus;
  memberIds: string[];
};
export type ProjectUpdate = Partial<ProjectInput>;

export interface WorkspaceStore {
  createWorkspace(ownerId: string, input: WorkspaceInput): Promise<WorkspaceSummary>;
  listWorkspaces(userId: string): Promise<WorkspaceSummary[]>;
  getRole(workspaceId: string, userId: string): Promise<WorkspaceRole | null>;
  getWorkspace(workspaceId: string, userId: string): Promise<WorkspaceDetail | null>;
  updateWorkspace(workspaceId: string, input: Partial<WorkspaceInput>): Promise<boolean>;
  deleteWorkspace(workspaceId: string): Promise<boolean>;
  addMember(workspaceId: string, email: string, role: "admin" | "member"): Promise<"added" | "duplicate" | "missing-user" | "missing-workspace">;
  setMemberRole(workspaceId: string, memberId: string, role: "admin" | "member"): Promise<boolean>;
  removeMember(workspaceId: string, memberId: string, actorId: string): Promise<boolean>;
  listProjects(workspaceId: string): Promise<ProjectView[]>;
  createProject(workspaceId: string, createdBy: string, input: ProjectInput): Promise<ProjectView | null>;
  updateProject(workspaceId: string, projectId: string, input: ProjectUpdate): Promise<ProjectView | null>;
  deleteProject(workspaceId: string, projectId: string): Promise<boolean>;
  projectMembersBelongToWorkspace(workspaceId: string, memberIds: string[]): Promise<boolean>;
}

function objectId(value: string): Types.ObjectId {
  return new Types.ObjectId(value);
}

export class MongoWorkspaceStore implements WorkspaceStore {
  private summary(workspace: {
    id: string;
    name: string;
    description: string;
    ownerId: Types.ObjectId;
    members: Array<{ userId: Types.ObjectId; role: WorkspaceRole }>;
    createdAt: Date;
    updatedAt: Date;
  }, userId: string): WorkspaceSummary {
    const currentMember = workspace.members.find((member) => member.userId.toString() === userId);
    return {
      id: workspace.id,
      name: workspace.name,
      description: workspace.description,
      ownerId: workspace.ownerId.toString(),
      role: currentMember?.role ?? "member",
      memberCount: workspace.members.length,
      createdAt: workspace.createdAt.toISOString(),
      updatedAt: workspace.updatedAt.toISOString(),
    };
  }

  async createWorkspace(ownerId: string, input: WorkspaceInput): Promise<WorkspaceSummary> {
    const workspace = await Workspace.create({
      ...input,
      ownerId,
      members: [{ userId: ownerId, role: "owner" }],
    });
    return this.summary(workspace, ownerId);
  }

  async listWorkspaces(userId: string): Promise<WorkspaceSummary[]> {
    const workspaces = await Workspace.find({ "members.userId": userId }).sort({ updatedAt: -1 }).exec();
    return workspaces.map((workspace) => this.summary(workspace, userId));
  }

  async getRole(workspaceId: string, userId: string): Promise<WorkspaceRole | null> {
    const workspace = await Workspace.findOne({ _id: workspaceId, "members.userId": userId })
      .select("members")
      .exec();
    return workspace?.members.find((member) => member.userId.toString() === userId)?.role ?? null;
  }

  async getWorkspace(workspaceId: string, userId: string): Promise<WorkspaceDetail | null> {
    const workspace = await Workspace.findOne({ _id: workspaceId, "members.userId": userId }).exec();
    if (!workspace) return null;
    const users = await User.find({ _id: { $in: workspace.members.map((member) => member.userId) } })
      .select("name email")
      .lean()
      .exec();
    const userMap = new Map(users.map((user) => [user._id.toString(), user]));
    const members = workspace.members.flatMap((member) => {
      const user = userMap.get(member.userId.toString());
      return user ? [{ userId: user._id.toString(), name: user.name, email: user.email, role: member.role }] : [];
    });
    return { ...this.summary(workspace, userId), members };
  }

  async updateWorkspace(workspaceId: string, input: Partial<WorkspaceInput>): Promise<boolean> {
    const result = await Workspace.updateOne({ _id: workspaceId }, { $set: input }, { runValidators: true }).exec();
    return result.matchedCount > 0;
  }

  async deleteWorkspace(workspaceId: string): Promise<boolean> {
    await IssueComment.deleteMany({ workspaceId }).exec();
    await ActivityEvent.deleteMany({ workspaceId }).exec();
    await Issue.deleteMany({ workspaceId }).exec();
    await Project.deleteMany({ workspaceId }).exec();
    const result = await Workspace.deleteOne({ _id: workspaceId }).exec();
    return result.deletedCount > 0;
  }

  async addMember(
    workspaceId: string,
    email: string,
    role: "admin" | "member",
  ): Promise<"added" | "duplicate" | "missing-user" | "missing-workspace"> {
    const user = await User.findOne({ email }).select("name email").exec();
    if (!user) return "missing-user";
    const workspace = await Workspace.findById(workspaceId).select("members")
      .lean<{ members: Array<{ userId: Types.ObjectId }> }>().exec();
    if (!workspace) return "missing-workspace";
    if (workspace.members.some((member) => member.userId.toString() === user.id)) return "duplicate";
    const result = await Workspace.updateOne(
      { _id: workspaceId, "members.userId": { $ne: user._id } },
      { $push: { members: { userId: user._id, role, joinedAt: new Date() } } },
    ).exec();
    return result.modifiedCount > 0 ? "added" : "duplicate";
  }

  async setMemberRole(workspaceId: string, memberId: string, role: "admin" | "member"): Promise<boolean> {
    const result = await Workspace.updateOne(
      { _id: workspaceId, ownerId: { $ne: memberId }, "members.userId": memberId },
      { $set: { "members.$.role": role } },
    ).exec();
    return result.matchedCount > 0;
  }

  async removeMember(workspaceId: string, memberId: string, actorId: string): Promise<boolean> {
    const result = await Workspace.updateOne(
      { _id: workspaceId, ownerId: { $ne: memberId }, "members.userId": memberId },
      { $pull: { members: { userId: memberId } } },
    ).exec();
    if (!result.matchedCount) return false;
    await Project.updateMany({ workspaceId }, { $pull: { memberIds: memberId } }).exec();
    const assignedIssues = await Issue.find({ workspaceId, assigneeId: memberId })
      .select("_id projectId title")
      .lean()
      .exec();
    if (assignedIssues.length) {
      await Issue.updateMany({ workspaceId, assigneeId: memberId }, { $set: { assigneeId: null } }).exec();
      const member = await User.findById(memberId).select("name").lean().exec();
      await ActivityEvent.insertMany(assignedIssues.map((issue) => ({
        workspaceId,
        projectId: issue.projectId,
        issueId: issue._id,
        actorId,
        type: "assignment-changed",
        issueTitle: issue.title,
        fromValue: member?.name.slice(0, 50) ?? "Former member",
        toValue: "Unassigned",
      })));
    }
    return true;
  }

  async listProjects(workspaceId: string): Promise<ProjectView[]> {
    const projects = await Project.find({ workspaceId }).sort({ updatedAt: -1 }).populate("memberIds", "name email").exec();
    return projects.map((project) => this.projectView(project));
  }

  async createProject(workspaceId: string, createdBy: string, input: ProjectInput): Promise<ProjectView | null> {
    const project = await Project.create({ ...input, workspaceId, createdBy });
    const populated = await project.populate("memberIds", "name email");
    return this.projectView(populated);
  }

  async updateProject(workspaceId: string, projectId: string, input: ProjectUpdate): Promise<ProjectView | null> {
    const project = await Project.findOneAndUpdate(
      { _id: projectId, workspaceId },
      { $set: input },
      { returnDocument: "after", runValidators: true },
    ).populate("memberIds", "name email").exec();
    return project ? this.projectView(project) : null;
  }

  async deleteProject(workspaceId: string, projectId: string): Promise<boolean> {
    await IssueComment.deleteMany({ workspaceId, projectId }).exec();
    await ActivityEvent.deleteMany({ workspaceId, projectId }).exec();
    await Issue.deleteMany({ workspaceId, projectId }).exec();
    const result = await Project.deleteOne({ _id: projectId, workspaceId }).exec();
    return result.deletedCount > 0;
  }

  async projectMembersBelongToWorkspace(workspaceId: string, memberIds: string[]): Promise<boolean> {
    if (!memberIds.length) return true;
    const workspace = await Workspace.findById(workspaceId).select("members.userId")
      .lean<{ members: Array<{ userId: Types.ObjectId }> }>().exec();
    if (!workspace) return false;
    const existing = new Set(workspace.members.map((member) => member.userId.toString()));
    return memberIds.every((id) => existing.has(id));
  }

  private projectView(project: {
    id: string;
    workspaceId: Types.ObjectId;
    name: string;
    description: string;
    status: ProjectStatus;
    createdBy: Types.ObjectId;
    memberIds: Array<Types.ObjectId | { _id: Types.ObjectId; name: string; email: string }>;
    createdAt: Date;
    updatedAt: Date;
  }): ProjectView {
    return {
      id: project.id,
      workspaceId: project.workspaceId.toString(),
      name: project.name,
      description: project.description,
      status: project.status,
      createdBy: project.createdBy.toString(),
      members: project.memberIds.flatMap((member) => {
        if (!("name" in member)) return [];
        return [{ id: member._id.toString(), name: member.name, email: member.email }];
      }),
      createdAt: project.createdAt.toISOString(),
      updatedAt: project.updatedAt.toISOString(),
    };
  }
}

export function isObjectId(value: string): boolean {
  return Types.ObjectId.isValid(value) && new Types.ObjectId(value).toString() === value.toLowerCase();
}
