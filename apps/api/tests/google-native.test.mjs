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
  GOOGLE_NATIVE_FLOW,
  GoogleNativeController,
} from "../dist/auth/google-native-controller.js";
import {
  GoogleNativeFlow,
  readNativeGoogleReturns,
} from "../dist/auth/google-native.js";
import {
  digestRefresh,
  newRefreshToken,
  readAuthConfig,
} from "../dist/auth/policy.js";
import { AuthStore } from "../dist/auth/store.js";

const mobile = "dev.almostflow.mobile://google-callback";
const desktop = "dev.almostflow.desktop://google-callback";
const returns = { MOBILE: mobile, DESKTOP: desktop };
const clientId = "fixture-client";
const sha = (value) => createHash("sha256").update(value).digest("base64url");

function mockGoogle(
  subject = "google-native-subject",
  email = "google-native@example.com",
) {
  let original;
  return {
    exchanged: 0,
    authorizationUrl(input) {
      original = input;
      return (
        "https://accounts.google.com/o/oauth2/v2/auth?" +
        new URLSearchParams(input)
      );
    },
    async exchange(code, verifier) {
      assert.equal(code, "provider-code");
      assert.equal(sha(verifier), original.codeChallenge);
      this.exchanged++;
      return {
        iss: "https://accounts.google.com",
        aud: clientId,
        exp: Math.floor(Date.now() / 1000) + 60,
        nonce: original.nonce,
        sub: subject,
        email,
        email_verified: true,
      };
    },
  };
}

function mockStore() {
  const attempts = new Map();
  const exchanges = new Map();
  const store = {
    attempts,
    exchanges,
    sessions: 0,
    async createGoogleNativeAttempt(input) {
      attempts.set(input.stateDigest, {
        ...input,
        expiresAt: Date.now() + input.ttlSeconds * 1000,
      });
    },
    async consumeGoogleNativeAttempt(digest) {
      const attempt = attempts.get(digest);
      if (!attempt || attempt.expiresAt <= Date.now()) return;
      attempts.delete(digest);
      return attempt;
    },
    async createGoogleNativeExchange(input) {
      exchanges.set(input.codeDigest, {
        ...input,
        expiresAt: Date.now() + input.ttlSeconds * 1000,
      });
    },
    async redeemGoogleNativeExchange(digest, platform, challenge) {
      const exchange = exchanges.get(digest);
      if (
        !exchange ||
        exchange.platform !== platform ||
        exchange.clientChallenge !== challenge ||
        exchange.expiresAt <= Date.now()
      )
        return;
      exchanges.delete(digest);
      this.sessions++;
      const user = { id: randomUUID(), email: exchange.email };
      const now = new Date();
      return {
        user,
        now,
        refreshToken: newRefreshToken(),
        session: {
          id: randomUUID(),
          userId: user.id,
          platform,
          expiresAt: new Date(now.getTime() + 86_400_000),
        },
      };
    },
  };
  return store;
}

async function begin(flow, platform = "MOBILE") {
  const clientState = newRefreshToken(),
    verifier = newRefreshToken();
  const authorizationUrl = await flow.start(
    platform,
    sha(verifier),
    clientState,
  );
  const browserState = new URL(authorizationUrl).searchParams.get("state");
  return { browserState, clientState, verifier };
}

test("native return URI opt-in matches fixed per-platform app registrations", () => {
  assert.deepEqual(readNativeGoogleReturns({}, false), {});
  assert.deepEqual(
    readNativeGoogleReturns({ AUTH_GOOGLE_MOBILE_RETURN_URI: mobile }, true),
    { MOBILE: mobile },
  );
  assert.throws(() =>
    readNativeGoogleReturns({ AUTH_GOOGLE_MOBILE_RETURN_URI: mobile }, false),
  );
  assert.throws(() =>
    readNativeGoogleReturns({ AUTH_GOOGLE_MOBILE_RETURN_URI: desktop }, true),
  );
  assert.throws(() =>
    readNativeGoogleReturns(
      {
        AUTH_GOOGLE_MOBILE_RETURN_URI:
          mobile + "?redirect=https://evil.example",
      },
      true,
    ),
  );
});

test("native flow binds the app exchange code to platform and S256 before creating credentials", async () => {
  const provider = mockGoogle();
  const store = mockStore();
  const flow = new GoogleNativeFlow(returns, clientId, store, provider);
  const { browserState, clientState, verifier } = await begin(flow);
  assert.notEqual(browserState, clientState);
  const callbacks = await Promise.all([
    flow.complete({ state: browserState, code: "provider-code" }),
    flow.complete({ state: browserState, code: "provider-code" }),
  ]);
  assert.equal(callbacks.filter(Boolean).length, 1);
  assert.equal(provider.exchanged, 1);
  assert.equal(store.sessions, 0);
  const destination = new URL(callbacks.find(Boolean));
  assert.equal(destination.protocol, "dev.almostflow.mobile:");
  assert.equal(destination.hostname, "google-callback");
  assert.equal(destination.searchParams.get("state"), clientState);
  assert.deepEqual([...destination.searchParams.keys()].sort(), [
    "code",
    "state",
  ]);
  const code = destination.searchParams.get("code");
  assert.notEqual(code, "provider-code");
  assert.equal(store.exchanges.has(code), false);
  assert.equal(await flow.redeem("DESKTOP", code, verifier), undefined);
  assert.equal(await flow.redeem("MOBILE", code, newRefreshToken()), undefined);
  const redeemed = await Promise.all([
    flow.redeem("MOBILE", code, verifier),
    flow.redeem("MOBILE", code, verifier),
  ]);
  assert.equal(redeemed.filter(Boolean).length, 1);
  assert.equal(redeemed.find(Boolean).session.platform, "MOBILE");
  assert.equal(store.sessions, 1);
});

test("expired attempts, expired codes, and cancellation cannot create sessions", async () => {
  const store = mockStore();
  const flow = new GoogleNativeFlow(returns, clientId, store, mockGoogle());
  const old = await begin(flow);
  store.attempts.get(digestRefresh(old.browserState)).expiresAt =
    Date.now() - 1;
  assert.equal(
    await flow.complete({ state: old.browserState, code: "provider-code" }),
    undefined,
  );
  const pending = await begin(flow, "DESKTOP");
  const denied = new URL(
    await flow.complete({
      state: pending.browserState,
      error: "secret-provider-message",
    }),
  );
  assert.equal(
    denied.href,
    desktop + "?state=" + pending.clientState + "&error=google_failed",
  );
  assert.equal(
    await flow.complete({ state: pending.browserState, code: "provider-code" }),
    undefined,
  );
  const timely = await begin(flow);
  const good = new URL(
    await flow.complete({ state: timely.browserState, code: "provider-code" }),
  );
  const code = good.searchParams.get("code");
  store.exchanges.get(digestRefresh(code)).expiresAt = Date.now() - 1;
  assert.equal(await flow.redeem("MOBILE", code, timely.verifier), undefined);
  assert.equal(store.sessions, 0);
});

test("native HTTP callback redirects to the app and hands out credentials only on redeem", async (t) => {
  const flow = new GoogleNativeFlow(
    returns,
    clientId,
    mockStore(),
    mockGoogle(),
  );
  class FixtureModule {}
  Module({
    controllers: [GoogleNativeController, GoogleWebController],
    providers: [
      { provide: AUTH_CONFIG, useValue: readAuthConfig({}) },
      { provide: GOOGLE_WEB_FLOW, useValue: null },
      { provide: GOOGLE_NATIVE_FLOW, useValue: flow },
    ],
  })(FixtureModule);
  const app = await NestFactory.create(FixtureModule, {
    logger: false,
    abortOnError: false,
  });
  t.after(() => app.close());
  await app.listen(0, "127.0.0.1");
  const base = await app.getUrl();
  const verifier = newRefreshToken(),
    clientState = newRefreshToken();
  const post = (path, body, headers = {}) =>
    fetch(base + "/v1/auth/google/native/" + path, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
  const start = {
    platform: "DESKTOP",
    codeChallenge: sha(verifier),
    clientState,
  };
  assert.equal(
    (await post("start", start, { origin: "http://127.0.0.1:3000" })).status,
    403,
  );
  assert.equal(
    (await post("start", start, { cookie: "anything=anything" })).status,
    403,
  );
  assert.equal(
    (await post("start", { ...start, redirect: "https://example.com" })).status,
    400,
  );
  const started = await post("start", start);
  assert.equal(started.status, 200);
  assert.deepEqual(started.headers.getSetCookie(), []);
  const {
    data: { authorizationUrl },
  } = await started.json();
  const state = new URL(authorizationUrl).searchParams.get("state");
  const callback = await fetch(
    base + "/v1/auth/google/callback?state=" + state + "&code=provider-code",
    { redirect: "manual" },
  );
  assert.equal(callback.status, 303);
  assert.deepEqual(callback.headers.getSetCookie(), []);
  assert.equal(callback.headers.get("referrer-policy"), "no-referrer");
  const target = new URL(callback.headers.get("location"));
  assert.equal(target.protocol, "dev.almostflow.desktop:");
  assert.equal(target.searchParams.get("state"), clientState);
  const input = {
    platform: "DESKTOP",
    code: target.searchParams.get("code"),
    codeVerifier: verifier,
  };
  assert.equal(
    (await post("redeem", { ...input, codeVerifier: newRefreshToken() }))
      .status,
    401,
  );
  const result = await post("redeem", input);
  assert.equal(result.status, 200);
  const { data } = await result.json();
  assert.ok(data.user && data.accessToken && data.refreshToken);
  assert.equal((await post("redeem", input)).status, 401);
});

test(
  "PostgreSQL serializes redemption and rejects account collisions",
  { skip: !process.env.IDENTITY_TEST_DATABASE_URL },
  async (t) => {
    const databaseUrl = process.env.IDENTITY_TEST_DATABASE_URL;
    assert.equal(
      new URL(databaseUrl).hostname,
      "127.0.0.1",
      "Use an isolated local test database",
    );
    const store = new AuthStore(databaseUrl),
      pool = new Pool({ connectionString: databaseUrl });
    const fresh = "native-" + randomUUID() + "@example.com";
    const existing = "password-" + randomUUID() + "@example.com";
    t.after(async () => {
      try {
        await pool.query('DELETE FROM "User" WHERE "email" IN ($1, $2)', [
          fresh,
          existing,
        ]);
      } finally {
        await pool.end();
        await store.onApplicationShutdown();
      }
    });

    await store.register(
      {
        email: existing,
        password: "fixture-password",
        device: { platform: "DESKTOP" },
      },
      "unused",
    );
    for (const [email, expected] of [
      [fresh, 1],
      [existing, 0],
    ]) {
      const subject = "subject-" + randomUUID();
      const flow = new GoogleNativeFlow(
        returns,
        clientId,
        store,
        mockGoogle(subject, email),
      );
      const { browserState, verifier } = await begin(flow);
      const result = await flow.complete({
        state: browserState,
        code: "provider-code",
      });
      assert.equal(
        await flow.complete({ state: browserState, code: "provider-code" }),
        undefined,
      );
      assert.equal(
        (
          await pool.query(
            'SELECT "userId" FROM "AuthIdentity" WHERE "providerSubject" = $1',
            [subject],
          )
        ).rowCount,
        0,
      );
      const code = new URL(result).searchParams.get("code");
      assert.equal(await flow.redeem("DESKTOP", code, verifier), undefined);
      assert.equal(
        await flow.redeem("MOBILE", code, newRefreshToken()),
        undefined,
      );
      const raced = await Promise.all([
        flow.redeem("MOBILE", code, verifier),
        flow.redeem("MOBILE", code, verifier),
      ]);
      assert.equal(raced.filter(Boolean).length, expected);
      assert.equal(
        (
          await pool.query(
            'SELECT "userId" FROM "AuthIdentity" WHERE "providerSubject" = $1',
            [subject],
          )
        ).rowCount,
        expected,
      );
      assert.equal(await flow.redeem("MOBILE", code, verifier), undefined);
    }
  },
);
