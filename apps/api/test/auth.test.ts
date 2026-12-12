import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { afterEach, test } from "node:test";
import { compare } from "bcryptjs";
import { createApp } from "../src/app.js";
import type { NewUser, PublicUser, SessionUser, StoredUser, UserStore } from "../src/auth/user-store.js";

const secret = "test-only-secret-with-more-than-thirty-two-characters";
const servers: Server[] = [];

class MemoryUserStore implements UserStore {
  private readonly records = new Map<string, StoredUser>();
  private sequence = 0;

  async create(input: NewUser): Promise<SessionUser> {
    if ([...this.records.values()].some((user) => user.email === input.email)) {
      throw Object.assign(new Error("duplicate"), { code: 11000 });
    }
    const user = { id: String(++this.sequence), ...input, tokenVersion: 0 };
    this.records.set(user.id, user);
    return { user: { id: user.id, name: user.name, email: user.email }, tokenVersion: user.tokenVersion };
  }

  async findByEmail(email: string): Promise<StoredUser | null> {
    return [...this.records.values()].find((user) => user.email === email) ?? null;
  }

  async findPublicById(id: string): Promise<SessionUser | null> {
    const user = this.records.get(id);
    return user
      ? { user: { id: user.id, name: user.name, email: user.email }, tokenVersion: user.tokenVersion }
      : null;
  }

  async revokeSessions(id: string): Promise<void> {
    const user = this.records.get(id);
    if (user) user.tokenVersion += 1;
  }
}

async function start(store = new MemoryUserStore(), rateLimitAuth = false) {
  const server = createServer(createApp(secret, false, store, undefined, undefined, undefined, undefined, { rateLimitAuth }));
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert(address && typeof address !== "string");
  return { base: `http://127.0.0.1:${address.port}`, store };
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  })));
});

test("registration hashes the password, sets an HTTP-only cookie, and rejects duplicate emails", async () => {
  const { base, store } = await start();
  const response = await fetch(`${base}/api/v1/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Ada", email: "ADA@example.com", password: "correct-horse" }),
  });
  assert.equal(response.status, 201);
  const body = await response.json() as { user: PublicUser & { passwordHash?: string } };
  assert.deepEqual(body.user, { id: "1", name: "Ada", email: "ada@example.com" });
  assert.equal("passwordHash" in body.user, false);
  const stored = await store.findByEmail("ada@example.com");
  assert(stored);
  assert.notEqual(stored.passwordHash, "correct-horse");
  assert.equal(await compare("correct-horse", stored.passwordHash), true);
  const cookie = response.headers.get("set-cookie") ?? "";
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=Strict/i);
  assert.doesNotMatch(cookie, /Secure/i);

  const duplicate = await fetch(`${base}/api/v1/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Ada", email: "ada@example.com", password: "correct-horse" }),
  });
  assert.equal(duplicate.status, 409);
});

test("registration validates request bodies and reports field errors", async () => {
  const { base } = await start();
  const response = await fetch(`${base}/api/v1/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "", email: "not-an-email", password: "short" }),
  });
  assert.equal(response.status, 400);
  const body = await response.json() as { error: string; details: Record<string, unknown> };
  assert.equal(body.error, "Invalid request");
  assert("email" in body.details);
  assert("password" in body.details);
});

test("login rejects incorrect credentials with the same generic response", async () => {
  const { base } = await start();
  await fetch(`${base}/api/v1/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Ada", email: "ada@example.com", password: "correct-horse" }),
  });
  const successfulLogin = await fetch(`${base}/api/v1/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "ADA@example.com", password: "correct-horse" }),
  });
  assert.equal(successfulLogin.status, 200);
  assert.match(successfulLogin.headers.get("set-cookie") ?? "", /HttpOnly/i);

  const badPassword = await fetch(`${base}/api/v1/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "ada@example.com", password: "wrong-password" }),
  });
  const unknownEmail = await fetch(`${base}/api/v1/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "nobody@example.com", password: "wrong-password" }),
  });
  assert.equal(badPassword.status, 401);
  assert.equal(unknownEmail.status, 401);
  assert.deepEqual(await badPassword.json(), await unknownEmail.json());
});

test("current-user route requires a valid session and logout clears the cookie", async () => {
  const { base } = await start();
  const anonymous = await fetch(`${base}/api/v1/auth/me`);
  assert.equal(anonymous.status, 401);

  const registration = await fetch(`${base}/api/v1/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Ada", email: "ada@example.com", password: "correct-horse" }),
  });
  const cookie = (registration.headers.get("set-cookie") ?? "").split(";")[0];
  assert.match(cookie, /^devtrack_token=/);

  const current = await fetch(`${base}/api/v1/auth/me`, { headers: { Cookie: cookie } });
  assert.equal(current.status, 200);
  assert.deepEqual(await current.json(), { user: { id: "1", name: "Ada", email: "ada@example.com" } });

  const logout = await fetch(`${base}/api/v1/auth/logout`, { method: "POST", headers: { Cookie: cookie } });
  assert.equal(logout.status, 204);
  const clearedCookie = logout.headers.get("set-cookie") ?? "";
  assert.match(clearedCookie, /devtrack_token=;/i);
  assert.match(clearedCookie, /Expires=Thu, 01 Jan 1970/i);
  const revoked = await fetch(`${base}/api/v1/auth/me`, { headers: { Cookie: cookie } });
  assert.equal(revoked.status, 401);
});

test("malformed JSON is reported as a client validation error", async () => {
  const { base } = await start();
  const response = await fetch(`${base}/api/v1/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{invalid json",
  });
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: "Invalid JSON body" });
});

test("production login and registration limits return clear 429 responses", async () => {
  const { base } = await start(new MemoryUserStore(), true);
  for (let index = 0; index < 5; index += 1) {
    const response = await fetch(`${base}/api/v1/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Ada", email: `ada-${index}@example.com`, password: "correct-horse" }),
    });
    assert.equal(response.status, 201);
  }
  const registrationLimited = await fetch(`${base}/api/v1/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Ada", email: "ada-6@example.com", password: "correct-horse" }),
  });
  assert.equal(registrationLimited.status, 429);
  assert.match(registrationLimited.headers.get("retry-after") ?? "", /^\d+$/);
  assert.match((await registrationLimited.json() as { error: string }).error, /registration attempts/i);

  let loginLimited: Response | undefined;
  for (let index = 0; index < 11; index += 1) {
    loginLimited = await fetch(`${base}/api/v1/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "nobody@example.com", password: "incorrect-password" }),
    });
    assert.equal(loginLimited.status, index < 10 ? 401 : 429);
  }
  assert.match(loginLimited!.headers.get("retry-after") ?? "", /^\d+$/);
  assert.match((await loginLimited!.json() as { error: string }).error, /login attempts/i);
});

test("login and registration limits are disabled by default for local development and tests", async () => {
  const { base } = await start();
  for (let index = 0; index < 6; index += 1) {
    const response = await fetch(`${base}/api/v1/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(response.status, 400);
  }
  for (let index = 0; index < 11; index += 1) {
    const response = await fetch(`${base}/api/v1/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "nobody@example.com", password: "incorrect-password" }),
    });
    assert.equal(response.status, 401);
  }
});
