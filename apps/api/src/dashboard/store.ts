import { Types } from "mongoose";
import { Issue } from "../models/issue.js";
import { Project } from "../models/project.js";
import { MongoIssueStore, type IssueFilters, type IssueView } from "../issues/store.js";

export type ProjectProgress = { projectId: string; totalIssues: number; completedIssues: number; completionPercent: number };
export type DashboardSummary = {
  totalProjects: number; openIssues: number; inProgressIssues: number; resolvedIssues: number;
  myIssues: number; projectProgress: ProjectProgress[];
};
export type SearchIssueView = IssueView & { projectName: string };

export interface DashboardStore {
  summary(workspaceId: string, userId: string): Promise<DashboardSummary>;
  search(workspaceId: string, filters: IssueFilters): Promise<SearchIssueView[]>;
}

export class MongoDashboardStore implements DashboardStore {
  async summary(workspaceId: string, userId: string): Promise<DashboardSummary> {
    const [totalProjects, statusCounts, myIssues, progressRows, projects] = await Promise.all([
      Project.countDocuments({ workspaceId }).exec(),
      Issue.aggregate<{ _id: string; count: number }>([
        { $match: { workspaceId: new Types.ObjectId(workspaceId) } },
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]).exec(),
      Issue.countDocuments({ workspaceId, assigneeId: userId }).exec(),
      Issue.aggregate<{ _id: Types.ObjectId; totalIssues: number; completedIssues: number }>([
        { $match: { workspaceId: new Types.ObjectId(workspaceId) } },
        { $group: { _id: "$projectId", totalIssues: { $sum: 1 }, completedIssues: { $sum: { $cond: [{ $in: ["$status", ["resolved", "closed"]] }, 1, 0] } } } },
      ]).exec(),
      Project.find({ workspaceId }).select("_id").lean().exec(),
    ]);
    const countFor = (status: string) => statusCounts.find((row) => row._id === status)?.count ?? 0;
    const byProject = new Map(progressRows.map((row) => [row._id.toString(), row]));
    const projectProgress = projects.map((project) => {
      const row = byProject.get(project._id.toString());
      const totalIssues = row?.totalIssues ?? 0;
      const completedIssues = row?.completedIssues ?? 0;
      return { projectId: project._id.toString(), totalIssues, completedIssues, completionPercent: totalIssues ? Math.round(completedIssues / totalIssues * 100) : 0 };
    });
    return { totalProjects, openIssues: countFor("open"), inProgressIssues: countFor("in-progress"), resolvedIssues: countFor("resolved"), myIssues, projectProgress };
  }

  async search(workspaceId: string, filters: IssueFilters): Promise<SearchIssueView[]> {
    const issues = await new MongoIssueStore().listWorkspaceIssues(workspaceId, filters);
    if (!issues.length) return [];
    const projectIds = [...new Set(issues.map((issue) => issue.projectId))];
    const projects = await Project.find({ workspaceId, _id: { $in: projectIds } }).select("name").lean().exec();
    const names = new Map(projects.map((project) => [project._id.toString(), project.name]));
    return issues.flatMap((issue) => {
      const projectName = names.get(issue.projectId);
      return projectName ? [{ ...issue, projectName }] : [];
    });
  }
}
