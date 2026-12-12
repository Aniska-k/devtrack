import { model, Schema } from "mongoose";

export const activityTypes = ["issue-created", "status-changed", "assignment-changed", "comment-added"] as const;
export type ActivityType = (typeof activityTypes)[number];

const activityEventSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true, immutable: true },
  projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true, immutable: true },
  issueId: { type: Schema.Types.ObjectId, ref: "Issue", required: true, immutable: true },
  actorId: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
  type: { type: String, enum: activityTypes, required: true },
  issueTitle: { type: String, required: true, maxlength: 200 },
  fromValue: { type: String, default: null, maxlength: 50 },
  toValue: { type: String, default: null, maxlength: 50 },
}, { timestamps: true });

activityEventSchema.index({ workspaceId: 1, createdAt: -1 });
activityEventSchema.index({ issueId: 1, createdAt: -1 });

export const ActivityEvent = model("ActivityEvent", activityEventSchema);
