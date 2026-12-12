import { User } from "../models/user.js";

export type PublicUser = { id: string; name: string; email: string };
export type SessionUser = { user: PublicUser; tokenVersion: number };
export type StoredUser = PublicUser & { passwordHash: string; tokenVersion: number };
export type NewUser = { name: string; email: string; passwordHash: string };

export interface UserStore {
  create(user: NewUser): Promise<SessionUser>;
  findByEmail(email: string): Promise<StoredUser | null>;
  findPublicById(id: string): Promise<SessionUser | null>;
  revokeSessions(id: string): Promise<void>;
}

export class MongoUserStore implements UserStore {
  async create(user: NewUser): Promise<SessionUser> {
    const created = await User.create(user);
    return {
      user: { id: created.id, name: created.name, email: created.email },
      tokenVersion: created.tokenVersion,
    };
  }

  async findByEmail(email: string): Promise<StoredUser | null> {
    const user = await User.findOne({ email }).select("+passwordHash").exec();
    return user
      ? {
          id: user.id,
          name: user.name,
          email: user.email,
          passwordHash: user.passwordHash,
          tokenVersion: user.tokenVersion,
        }
      : null;
  }

  async findPublicById(id: string): Promise<SessionUser | null> {
    const user = await User.findById(id).exec();
    return user
      ? { user: { id: user.id, name: user.name, email: user.email }, tokenVersion: user.tokenVersion }
      : null;
  }

  async revokeSessions(id: string): Promise<void> {
    await User.updateOne({ _id: id }, { $inc: { tokenVersion: 1 } }).exec();
  }
}
