import { model, Schema, Types } from "mongoose";

export const workspaceRoles = ["owner", "admin", "member"] as const;
export type WorkspaceRole = (typeof workspaceRoles)[number];

const memberSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    role: { type: String, enum: workspaceRoles, required: true },
    joinedAt: { type: Date, required: true, default: Date.now },
  },
  { _id: false },
);

const workspaceSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 1, maxlength: 100 },
    description: { type: String, trim: true, maxlength: 500, default: "" },
    ownerId: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
    members: { type: [memberSchema], default: [] },
  },
  { timestamps: true },
);

workspaceSchema.index({ "members.userId": 1 });

export type WorkspaceId = Types.ObjectId;
export const Workspace = model("Workspace", workspaceSchema);
