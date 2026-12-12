import assert from "node:assert/strict";
import { test } from "node:test";
import { parseEnvironment } from "../src/config/schema.js";

const requiredEnvironment = {
  MONGODB_URI: "mongodb+srv://user:pass@cluster.example.com/devtrack",
  JWT_SECRET: "test-configuration-secret-with-at-least-thirty-two-characters",
};

test("environment configuration defaults the server to localhost and the development port", () => {
  const parsed = parseEnvironment(requiredEnvironment);
  assert.equal(parsed.HOST, "127.0.0.1");
  assert.equal(parsed.PORT, 3001);
  assert.equal(parsed.TRUST_PROXY_HOPS, 0);
  assert.equal(parsed.NODE_ENV, "development");
});

test("environment configuration accepts a configured host and numeric port", () => {
  const parsed = parseEnvironment({ ...requiredEnvironment, HOST: "0.0.0.0", PORT: "4321" });
  assert.equal(parsed.HOST, "0.0.0.0");
  assert.equal(parsed.PORT, 4321);
  assert.equal(parseEnvironment({ ...requiredEnvironment, TRUST_PROXY_HOPS: "1" }).TRUST_PROXY_HOPS, 1);
});

test("environment configuration rejects invalid host and port values", () => {
  assert.throws(() => parseEnvironment({ ...requiredEnvironment, HOST: " " }), /Invalid API environment configuration/);
  assert.throws(() => parseEnvironment({ ...requiredEnvironment, PORT: "70000" }), /Invalid API environment configuration/);
  assert.throws(() => parseEnvironment({ ...requiredEnvironment, PORT: "not-a-port" }), /Invalid API environment configuration/);
  assert.throws(() => parseEnvironment({ ...requiredEnvironment, TRUST_PROXY_HOPS: "-1" }), /Invalid API environment configuration/);
});
