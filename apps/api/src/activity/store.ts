import { ActivityEvent, type ActivityType } from "../models/activity-event.js";
import { User } from "../models/user.js";

export type ActivityInput = {
  workspaceId: string; projectId: string; issueId: string; actorId: string;
  type: ActivityType; issueTitle: string; fromValue?: string | null; toValue?: string | null;
};
export type ActivityView = ActivityInput & { id: string; actor: { id: string; name: string }; createdAt: string };

export interface ActivityStore {
  record(input: ActivityInput): Promise<void>;
  list(workspaceId: string, limit: number): Promise<ActivityView[]>;
}

export class MongoActivityStore implements ActivityStore {
  async record(input: ActivityInput): Promise<void> { await ActivityEvent.create(input); }

  async list(workspaceId: string, limit: number): Promise<ActivityView[]> {
    const events = await ActivityEvent.find({ workspaceId }).sort({ createdAt: -1 }).limit(limit).lean().exec();
    const actorIds = [...new Set(events.map((event) => event.actorId.toString()))];
    const actors = await User.find({ _id: { $in: actorIds } }).select("name").lean().exec();
    const actorMap = new Map(actors.map((actor) => [actor._id.toString(), actor]));
    return events.flatMap((event) => {
      const actor = actorMap.get(event.actorId.toString());
      if (!actor) return [];
      return [{
        id: event._id.toString(), workspaceId: event.workspaceId.toString(), projectId: event.projectId.toString(),
        issueId: event.issueId.toString(), actorId: event.actorId.toString(), actor: { id: actor._id.toString(), name: actor.name },
        type: event.type, issueTitle: event.issueTitle, fromValue: event.fromValue ?? null, toValue: event.toValue ?? null,
        createdAt: event.createdAt.toISOString(),
      }];
    });
  }
}
