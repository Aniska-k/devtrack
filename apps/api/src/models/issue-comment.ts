import { model, Schema } from "mongoose";

const issueCommentSchema = new Schema(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true, immutable: true },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true, immutable: true },
    issueId: { type: Schema.Types.ObjectId, ref: "Issue", required: true, immutable: true },
    authorId: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
    body: { type: String, required: true, trim: true, minlength: 1, maxlength: 5000 },
  },
  { timestamps: true },
);

issueCommentSchema.index({ workspaceId: 1, projectId: 1, issueId: 1, createdAt: 1 });

export const IssueComment = model("IssueComment", issueCommentSchema);
