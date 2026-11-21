import assert from "node:assert/strict";
import { test } from "node:test";
import {
  loginRequestSchema,
  registerRequestSchema,
  sessionSummarySchema,
} from "../dist/identity.js";

test("registration normalizes email and preserves password bytes", () => {
  const result = registerRequestSchema.parse({
    email: " Person@Example.com ",
    password: " a long secret ",
    device: { platform: "WEB" },
  });
  assert.equal(result.email, "person@example.com");
  assert.equal(result.password, " a long secret ");
});

test("registration rejects short passwords while login allows existing credentials", () => {
  const input = {
    email: "person@example.com",
    password: "short",
    device: { platform: "MOBILE" },
  };
  assert.equal(registerRequestSchema.safeParse(input).success, false);
  assert.equal(loginRequestSchema.safeParse(input).success, true);
});

test("session metadata rejects credential fields", () => {
  const id = "9638bb6a-7047-4c4a-a918-7482538d64a7";
  const session = {
    id,
    deviceId: id,
    platform: "DESKTOP",
    deviceName: null,
    createdAt: "2026-11-21T00:00:00Z",
    expiresAt: "2026-11-22T00:00:00Z",
    lastSeenAt: "2026-11-21T00:00:00Z",
    current: true,
  };
  assert.equal(sessionSummarySchema.safeParse(session).success, true);
  assert.equal(
    sessionSummarySchema.safeParse({ ...session, digest: "test" }).success,
    false,
  );
});
