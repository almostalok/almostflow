import "reflect-metadata";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { test } from "node:test";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { Pool } from "pg";
import { AUTH_CONFIG } from "../dist/auth/controller.js";
import {
  GOOGLE_WEB_FLOW,
  GoogleWebController,
} from "../dist/auth/google-controller.js";
import {
  GoogleOidcProvider,
  GoogleWebFlow,
  readGoogleWebConfig,
} from "../dist/auth/google.js";
import { digestRefresh, readAuthConfig } from "../dist/auth/policy.js";
import { AuthStore } from "../dist/auth/store.js";

const origin = "http://127.0.0.1:3000";
const env = {
  AUTH_WEB_ORIGIN: origin,
  AUTH_GOOGLE_CLIENT_ID: "fixture-client",
  AUTH_GOOGLE_CLIENT_SECRET: "fixture-secret",
  AUTH_GOOGLE_WEB_CALLBACK_URL: "http://127.0.0.1:3001/v1/auth/google/callback",
  AUTH_GOOGLE_WEB_RETURN_URL: origin + "/sign-in",
};
const auth = readAuthConfig(env);
const config = readGoogleWebConfig(env, auth);

function stubProvider() {
  let authorization;
  let overrides = {};
  const calls = [];
  return {
    calls,
    useClaims(value) {
      overrides = value;
    },
    authorizationUrl(input) {
      authorization = input;
      return (
        "https://accounts.google.com/o/oauth2/v2/auth?" +
        new URLSearchParams({
          state: input.state,
          nonce: input.nonce,
          code_challenge: input.codeChallenge,
        })
      );
    },
    async exchange(code, verifier) {
      calls.push({ code, verifier });
      assert.equal(
        createHash("sha256").update(verifier).digest("base64url"),
        authorization.codeChallenge,
      );
      return {
        iss: "https://accounts.google.com",
        aud: config.clientId,
        exp: Math.floor(Date.now() / 1000) + 60,
        sub: "fixture-google-subject",
        nonce: authorization.nonce,
        email: "  Fixture@example.com ",
        email_verified: true,
        ...overrides,
      };
    },
  };
}

function stubStore() {
  const attempts = new Map();
  const loginCalls = [];
  let rejectLogin = false;
  return {
    loginCalls,
    attempts,
    refuseLogin() {
      rejectLogin = true;
    },
    async createGoogleWebAttempt(input) {
      attempts.set(input.stateDigest, {
        ...input,
        expiresAt: Date.now() + input.ttlSeconds * 1000,
      });
    },
    async consumeGoogleWebAttempt(stateDigest, bindingDigest) {
      const record = attempts.get(stateDigest);
      if (
        !record ||
        record.bindingDigest !== bindingDigest ||
        record.expiresAt <= Date.now()
      )
        return;
      attempts.delete(stateDigest);
      return record;
    },
    async createGoogleLogin(subject, email) {
      loginCalls.push({ subject, email });
      if (rejectLogin) return;
      const user = {
        id: randomUUID(),
        email,
        displayName: null,
        emailVerifiedAt: new Date(),
      };
      const session = {
        id: randomUUID(),
        userId: user.id,
        deviceId: randomUUID(),
        platform: "WEB",
        expiresAt: new Date(Date.now() + 86_400_000),
      };
      return {
        session,
        user,
        now: new Date(),
        refreshToken: "fixture-refresh",
      };
    },
  };
}

async function freshAttempt(flow) {
  const { authorizationUrl, binding } = await flow.start();
  const { searchParams } = new URL(authorizationUrl);
  return { state: searchParams.get("state"), binding, code: "provider-code" };
}

test("Google configuration is optional, exact, and restricted to the configured web origin", () => {
  assert.equal(readGoogleWebConfig({}, auth), undefined);
  assert.throws(() =>
    readGoogleWebConfig({ AUTH_GOOGLE_CLIENT_ID: "partial" }, auth),
  );
  assert.throws(() =>
    readGoogleWebConfig(
      { ...env, AUTH_GOOGLE_WEB_RETURN_URL: "https://other.example/sign-in" },
      auth,
    ),
  );
  assert.throws(() =>
    readGoogleWebConfig(
      { ...env, AUTH_GOOGLE_WEB_RETURN_URL: origin + "/sign-in?next=ignored" },
      auth,
    ),
  );
  assert.throws(() =>
    readGoogleWebConfig(
      { ...env, AUTH_GOOGLE_WEB_CALLBACK_URL: "http://127.0.0.1:3001/other" },
      auth,
    ),
  );
  assert.throws(() =>
    readGoogleWebConfig(
      {
        ...env,
        AUTH_GOOGLE_WEB_CALLBACK_URL:
          "http://api.example/v1/auth/google/callback",
      },
      auth,
    ),
  );
  assert.throws(() =>
    readGoogleWebConfig(env, { ...auth, secureCookies: true }),
  );
});

test("Google authorization requests use a fixed callback, identity scopes, nonce and S256 PKCE", () => {
  const provider = new GoogleOidcProvider(config);
  const target = new URL(
    provider.authorizationUrl({
      state: "state",
      nonce: "nonce",
      codeChallenge: "challenge",
    }),
  );
  assert.equal(target.origin, "https://accounts.google.com");
  assert.equal(target.searchParams.get("client_id"), config.clientId);
  assert.equal(target.searchParams.get("redirect_uri"), config.callbackUrl);
  assert.equal(target.searchParams.get("scope"), "openid email");
  assert.equal(target.searchParams.get("access_type"), "online");
  assert.equal(target.searchParams.get("response_type"), "code");
  assert.equal(target.searchParams.get("state"), "state");
  assert.equal(target.searchParams.get("nonce"), "nonce");
  assert.equal(target.searchParams.get("code_challenge"), "challenge");
  assert.equal(target.searchParams.get("code_challenge_method"), "S256");
  assert.equal(target.searchParams.has("client_secret"), false);
});

test("a callback needs both state and browser binding, and simultaneous replay exchanges one code", async () => {
  const store = stubStore();
  const provider = stubProvider();
  const flow = new GoogleWebFlow(config, store, provider);
  const attempt = await freshAttempt(flow);
  assert.equal(store.attempts.has(attempt.state), false);
  const stored = store.attempts.get(digestRefresh(attempt.state));
  assert.equal(stored.bindingDigest, digestRefresh(attempt.binding));
  assert.equal(stored.ttlSeconds, 600);
  const wrong = await flow.complete({ ...attempt, binding: "x".repeat(43) });
  assert.equal(wrong.kind, "invalid-state");
  assert.equal(provider.calls.length, 0);
  const results = await Promise.all([
    flow.complete(attempt),
    flow.complete(attempt),
  ]);
  assert.deepEqual(results.map(({ kind }) => kind).sort(), [
    "authenticated",
    "invalid-state",
  ]);
  assert.equal(provider.calls.length, 1);
  assert.deepEqual(store.loginCalls, [
    { subject: "fixture-google-subject", email: "fixture@example.com" },
  ]);
});

test("expired, abandoned, and invalid provider responses cannot create a session", async () => {
  const store = stubStore();
  const provider = stubProvider();
  const flow = new GoogleWebFlow(config, store, provider);
  const expired = await freshAttempt(flow);
  store.attempts.get(digestRefresh(expired.state)).expiresAt = Date.now() - 1;
  assert.equal((await flow.complete(expired)).kind, "invalid-state");
  const abandoned = await freshAttempt(flow);
  assert.equal(
    (await flow.complete({ ...abandoned, error: "access_denied" })).kind,
    "failed",
  );
  assert.equal((await flow.complete(abandoned)).kind, "invalid-state");
  assert.equal(provider.calls.length, 0);

  for (const claims of [
    { iss: "https://untrusted.example" },
    { aud: "another-client" },
    { azp: "another-client" },
    { exp: Math.floor(Date.now() / 1000) - 1 },
    { nonce: "x".repeat(43) },
    { sub: "" },
    { email_verified: false },
    { email: "not-an-email" },
  ]) {
    provider.useClaims(claims);
    const attempt = await freshAttempt(flow);
    assert.equal(
      (await flow.complete(attempt)).kind,
      "failed",
      JSON.stringify(claims),
    );
    assert.equal((await flow.complete(attempt)).kind, "invalid-state");
  }
  assert.deepEqual(store.loginCalls, []);
  provider.useClaims({});
  store.refuseLogin();
  assert.equal((await flow.complete(await freshAttempt(flow))).kind, "failed");
});

test("web routes issue a binding cookie and redirect only to the configured frontend", async (t) => {
  const provider = stubProvider();
  const flow = new GoogleWebFlow(config, stubStore(), provider);
  class FixtureModule {}
  Module({
    controllers: [GoogleWebController],
    providers: [
      { provide: AUTH_CONFIG, useValue: auth },
      { provide: GOOGLE_WEB_FLOW, useValue: flow },
    ],
  })(FixtureModule);
  const app = await NestFactory.create(FixtureModule, {
    logger: false,
    abortOnError: false,
  });
  t.after(() => app.close());
  await app.listen(0, "127.0.0.1");
  const target = await app.getUrl();
  const start = target + "/v1/auth/google/start";
  assert.equal((await fetch(start, { method: "POST" })).status, 403);
  const initiated = await fetch(start, { method: "POST", headers: { origin } });
  assert.equal(initiated.status, 200);
  const binding = initiated.headers.getSetCookie()[0];
  assert.match(binding, /^af_google_flow=[^;]+; HttpOnly; SameSite=Lax;/);
  const {
    data: { authorizationUrl },
  } = await initiated.json();
  const state = new URL(authorizationUrl).searchParams.get("state");
  const callback =
    target +
    "/v1/auth/google/callback?" +
    new URLSearchParams({
      state,
      code: "provider-code",
      next: "https://untrusted.example",
    });
  const missing = await fetch(callback, { redirect: "manual" });
  assert.equal(missing.status, 303);
  assert.equal(
    missing.headers.get("location"),
    config.returnUrl + "?google=failed",
  );
  const answer = await fetch(callback, {
    redirect: "manual",
    headers: { cookie: binding.split(";", 1)[0] },
  });
  assert.equal(answer.status, 303);
  assert.equal(answer.headers.get("location"), config.returnUrl);
  assert.equal(answer.headers.get("referrer-policy"), "no-referrer");
  assert.equal(answer.headers.get("cache-control"), "no-store");
  const cookies = answer.headers.getSetCookie();
  assert.equal(cookies.length, 3);
  assert.match(cookies[0], /^af_google_flow=; .*Max-Age=0$/);
  assert.match(cookies[1], /^af_access=[^;]+; HttpOnly; SameSite=Strict;/);
  assert.match(cookies[2], /^af_refresh=[^;]+; HttpOnly; SameSite=Strict;/);
  assert.equal(await answer.text(), "");
});

test(
  "PostgreSQL enforces one-use state and subject-based identity without linking by email",
  { skip: !process.env.IDENTITY_TEST_DATABASE_URL },
  async (t) => {
    const databaseUrl = process.env.IDENTITY_TEST_DATABASE_URL;
    assert.equal(
      new URL(databaseUrl).hostname,
      "127.0.0.1",
      "Use an isolated local test database",
    );
    const store = new AuthStore(databaseUrl);
    const pool = new Pool({ connectionString: databaseUrl });
    const passwordEmail = "password-" + randomUUID() + "@example.com";
    const googleEmail = "google-" + randomUUID() + "@example.com";
    const googleSubject = "subject-" + randomUUID();
    t.after(async () => {
      try {
        await pool.query('DELETE FROM "User" WHERE "email" IN ($1, $2)', [
          passwordEmail,
          googleEmail,
        ]);
      } finally {
        await pool.end();
        await store.onApplicationShutdown();
      }
    });
    assert.ok(
      await store.register(
        {
          email: passwordEmail,
          password: "fixture-password",
          device: { platform: "MOBILE" },
        },
        "fixture-unused-verifier",
      ),
    );

    const provider = stubProvider();
    const flow = new GoogleWebFlow(config, store, provider);
    provider.useClaims({ sub: googleSubject, email: passwordEmail });
    assert.equal(
      (await flow.complete(await freshAttempt(flow))).kind,
      "failed",
    );

    provider.useClaims({ sub: googleSubject, email: googleEmail });
    const attempt = await freshAttempt(flow);
    const raced = await Promise.all([
      flow.complete(attempt),
      flow.complete(attempt),
    ]);
    assert.deepEqual(raced.map(({ kind }) => kind).sort(), [
      "authenticated",
      "invalid-state",
    ]);
    const first = raced.find(({ kind }) => kind === "authenticated");
    assert.equal(first.grant.user.email, googleEmail);

    provider.useClaims({ sub: googleSubject, email: passwordEmail });
    const returning = await flow.complete(await freshAttempt(flow));
    assert.equal(returning.kind, "authenticated");
    assert.equal(returning.grant.user.id, first.grant.user.id);
    assert.equal(returning.grant.user.email, googleEmail);
    const links = await pool.query(
      'SELECT "userId" FROM "AuthIdentity" WHERE "providerSubject" = $1',
      [googleSubject],
    );
    assert.deepEqual(links.rows, [{ userId: first.grant.user.id }]);
  },
);
