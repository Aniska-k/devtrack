import { model, Schema } from "mongoose";

export const issuePriorities = ["low", "medium", "high", "critical"] as const;
export type IssuePriority = (typeof issuePriorities)[number];

export const issueStatuses = ["open", "in-progress", "resolved", "closed"] as const;
export type IssueStatus = (typeof issueStatuses)[number];

const issueSchema = new Schema(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true, immutable: true },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true, immutable: true },
    title: { type: String, required: true, trim: true, minlength: 1, maxlength: 200 },
    description: { type: String, trim: true, maxlength: 10000, default: "" },
    priority: { type: String, enum: issuePriorities, required: true, default: "medium" },
    status: { type: String, enum: issueStatuses, required: true, default: "open" },
    assigneeId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
  },
  { timestamps: true },
);

issueSchema.index({ workspaceId: 1, projectId: 1, updatedAt: -1 });
issueSchema.index({ workspaceId: 1, assigneeId: 1 });

export const Issue = model("Issue", issueSchema);
