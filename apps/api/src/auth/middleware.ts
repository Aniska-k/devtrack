import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import type { PublicUser, UserStore } from "./user-store.js";

export const AUTH_COOKIE = "devtrack_token";

declare global {
  namespace Express {
    interface Request {
      authUser?: PublicUser;
    }
  }
}

function readCookie(request: Request, name: string): string | undefined {
  const pair = request.headers.cookie
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));
  if (!pair) return undefined;
  try {
    return decodeURIComponent(pair.slice(name.length + 1));
  } catch {
    return undefined;
  }
}

export function requireAuth(secret: string, users: UserStore) {
  return async (request: Request, response: Response, next: NextFunction) => {
    const token = readCookie(request, AUTH_COOKIE);
    if (!token) {
      response.status(401).json({ error: "Authentication required" });
      return;
    }

    try {
      const payload = jwt.verify(token, secret);
      if (typeof payload === "string" || typeof payload.sub !== "string") {
        response.status(401).json({ error: "Invalid or expired session" });
        return;
      }
      const session = await users.findPublicById(payload.sub);
      if (!session || payload.ver !== session.tokenVersion) {
        response.status(401).json({ error: "Invalid or expired session" });
        return;
      }
      request.authUser = session.user;
      next();
    } catch (error) {
      if (error instanceof jwt.JsonWebTokenError) {
        response.status(401).json({ error: "Invalid or expired session" });
        return;
      }
      next(error);
    }
  };
}
