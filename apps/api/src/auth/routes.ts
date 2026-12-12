import { compare, hash } from "bcryptjs";
import { Router, type Response } from "express";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { AUTH_COOKIE, requireAuth } from "./middleware.js";
import { createRateLimit } from "./rate-limit.js";
import type { UserStore } from "./user-store.js";

const registerBody = z.object({
  name: z.string().trim().min(1).max(80),
  email: z.string().trim().email().max(254).transform((email) => email.toLowerCase()),
  password: z.string().min(8).max(72).refine((password) => Buffer.byteLength(password, "utf8") <= 72, {
    message: "Password must be 72 bytes or fewer",
  }),
}).strict();

const loginBody = z.object({
  email: z.string().trim().email().max(254).transform((email) => email.toLowerCase()),
  password: z.string().min(1).max(72),
}).strict();

const dummyPasswordHash = hash("not-a-real-account-password", 12);

function setSessionCookie(response: Response, token: string, secure: boolean) {
  response.cookie(AUTH_COOKIE, token, {
    httpOnly: true,
    secure,
    sameSite: "strict",
    path: "/",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

function validationError(response: Response, error: z.ZodError) {
  response.status(400).json({ error: "Invalid request", details: error.flatten().fieldErrors });
}

function isDuplicateEmail(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === 11000;
}

export function createAuthRouter(users: UserStore, secret: string, secureCookies: boolean, rateLimitAuth = false): Router {
  const router = Router();
  const registrationLimit = createRateLimit({
    windowMs: 60 * 60 * 1000,
    maxRequests: 5,
    message: "Too many registration attempts. Try again later.",
    enabled: rateLimitAuth,
  });
  const loginLimit = createRateLimit({
    windowMs: 15 * 60 * 1000,
    maxRequests: 10,
    message: "Too many login attempts. Try again later.",
    enabled: rateLimitAuth,
  });
  router.use((_request, response, next) => {
    response.setHeader("Cache-Control", "no-store");
    next();
  });

  router.post("/register", registrationLimit, async (request, response, next) => {
    const parsed = registerBody.safeParse(request.body);
    if (!parsed.success) {
      validationError(response, parsed.error);
      return;
    }
    try {
      const passwordHash = await hash(parsed.data.password, 12);
      const user = await users.create({ ...parsed.data, passwordHash });
      const token = jwt.sign({ ver: user.tokenVersion }, secret, { subject: user.user.id, expiresIn: "7d" });
      setSessionCookie(response, token, secureCookies);
      response.status(201).json({ user: user.user });
    } catch (error) {
      if (isDuplicateEmail(error)) {
        response.status(409).json({ error: "An account with this email already exists" });
        return;
      }
      next(error);
    }
  });

  router.post("/login", loginLimit, async (request, response, next) => {
    const parsed = loginBody.safeParse(request.body);
    if (!parsed.success) {
      validationError(response, parsed.error);
      return;
    }
    try {
      const user = await users.findByEmail(parsed.data.email);
      const passwordHash = user?.passwordHash ?? await dummyPasswordHash;
      const valid = await compare(parsed.data.password, passwordHash);
      if (!user || !valid) {
        response.status(401).json({ error: "Email or password is incorrect" });
        return;
      }
      const token = jwt.sign({ ver: user.tokenVersion }, secret, { subject: user.id, expiresIn: "7d" });
      setSessionCookie(response, token, secureCookies);
      response.json({ user: { id: user.id, name: user.name, email: user.email } });
    } catch (error) {
      next(error);
    }
  });

  router.get("/me", requireAuth(secret, users), (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.json({ user: request.authUser });
  });

  router.post("/logout", requireAuth(secret, users), async (request, response, next) => {
    try {
      await users.revokeSessions(request.authUser!.id);
    } catch (error) {
      next(error);
      return;
    }
    response.clearCookie(AUTH_COOKIE, {
      httpOnly: true,
      secure: secureCookies,
      sameSite: "strict",
      path: "/",
    });
    response.status(204).end();
  });
  return router;
}
