import { model, Schema } from "mongoose";

export const projectStatuses = ["planned", "active", "on-hold", "completed"] as const;
export type ProjectStatus = (typeof projectStatuses)[number];

const projectSchema = new Schema(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true, immutable: true },
    name: { type: String, required: true, trim: true, minlength: 1, maxlength: 120 },
    description: { type: String, trim: true, maxlength: 1000, default: "" },
    status: { type: String, enum: projectStatuses, required: true, default: "planned" },
    memberIds: { type: [{ type: Schema.Types.ObjectId, ref: "User" }], default: [] },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
  },
  { timestamps: true },
);

projectSchema.index({ workspaceId: 1, updatedAt: -1 });

export const Project = model("Project", projectSchema);
