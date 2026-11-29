import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { once } from "node:events";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const main = fileURLToPath(
  new URL("../apps/api/dist/main.js", import.meta.url),
);
const password = "almostflow integration password";
const webOrigin = "http://127.0.0.1:3000";

async function startApi(t, configure = () => ({})) {
  const databaseUrl = process.env.IDENTITY_TEST_DATABASE_URL;
  assert.ok(
    databaseUrl,
    "Set IDENTITY_TEST_DATABASE_URL to a migrated test database",
  );
  assert.equal(
    new URL(databaseUrl).hostname,
    "127.0.0.1",
    "Use an isolated local test database",
  );
  const socket = createServer();
  socket.listen(0, "127.0.0.1");
  await once(socket, "listening");
  const { port } = socket.address();
  await new Promise((resolve, reject) =>
    socket.close((error) => (error ? reject(error) : resolve())),
  );
  const service = spawn(process.execPath, [main], {
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
      NODE_ENV: "test",
      PORT: String(port),
      HOST: "127.0.0.1",
      AUTH_WEB_ORIGIN: webOrigin,
      ...configure(port),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(() => service.kill());
  let logs = "";
  for (const stream of [service.stdout, service.stderr]) {
    stream.on("data", (data) => (logs += data.toString()));
  }

  const base = `http://127.0.0.1:${port}`;
  for (let attempt = 0; attempt < 100 && service.exitCode === null; attempt++) {
    const response = await fetch(`${base}/health`, {
      signal: AbortSignal.timeout(1000),
    }).catch(() => null);
    if (response?.ok) {
      return (path, { method = "GET", body, token, origin, cookie } = {}) =>
        fetch(`${base}/v1${path}`, {
          method,
          redirect: "manual",
          headers: {
            ...(body !== undefined && { "content-type": "application/json" }),
            ...(token && { authorization: `Bearer ${token}` }),
            ...(origin && { origin }),
            ...(cookie && { cookie }),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(10000),
        });
    }
    await setTimeout(200);
  }
  assert.fail(`Auth API did not start.\n${logs}`);
}

function account(platform = "MOBILE") {
  return {
    email: `test-${randomUUID()}@example.com`,
    password,
    device: { platform },
  };
}

async function json(response, status) {
  const body = await response.json();
  assert.equal(response.status, status, JSON.stringify(body));
  return status >= 400 ? body.error : body.data;
}

test("native identity rotates credentials and scopes revocation to the owner", async (t) => {
  const request = await startApi(t);
  const first = account();
  const second = account("DESKTOP");
  const a = await json(
    await request("/auth/register", { method: "POST", body: first }),
    201,
  );
  const b = await json(
    await request("/auth/register", { method: "POST", body: second }),
    201,
  );
  assert.ok(a.accessToken && a.refreshToken && b.accessToken);
  const profile = await json(
    await request("/me", { token: a.accessToken }),
    200,
  );
  assert.equal(profile.email, first.email);
  assert.equal("passwordHash" in profile, false);

  const wrongPassword = { ...first, password: "invalid login password" };
  const wrongEmail = {
    ...wrongPassword,
    email: `missing-${randomUUID()}@example.com`,
  };
  const errors = await Promise.all(
    [wrongPassword, wrongEmail].map((body) =>
      request("/auth/login", { method: "POST", body }).then((response) =>
        json(response, 401),
      ),
    ),
  );
  assert.equal(errors[0].code, errors[1].code);
  assert.equal(errors[0].message, errors[1].message);

  const sessions = await json(
    await request("/auth/sessions", { token: a.accessToken }),
    200,
  );
  const current = sessions.find((session) => session.current);
  assert.ok(current);
  assert.equal("digest" in current, false);
  const route = `/auth/sessions/${current.id}`;
  const denied = await request(route, {
    method: "DELETE",
    token: b.accessToken,
  });
  assert.equal(denied.status, 404);

  const refresh = (refreshToken) =>
    request("/auth/refresh", {
      method: "POST",
      body: { refreshToken },
    });
  const rotated = await json(await refresh(a.refreshToken), 200);
  assert.notEqual(rotated.refreshToken, a.refreshToken);
  assert.equal((await refresh(a.refreshToken)).status, 401);
  assert.equal(
    (await request("/me", { token: rotated.accessToken })).status,
    401,
  );
  assert.equal((await refresh(rotated.refreshToken)).status, 401);

  const signedIn = await json(
    await request("/auth/login", { method: "POST", body: first }),
    200,
  );
  const newSessions = await json(
    await request("/auth/sessions", { token: signedIn.accessToken }),
    200,
  );
  const next = newSessions.find((session) => session.current);
  assert.ok(next);
  assert.equal(
    (
      await request(`/auth/sessions/${next.id}`, {
        method: "DELETE",
        token: signedIn.accessToken,
      })
    ).status,
    204,
  );
  assert.equal(
    (await request("/me", { token: signedIn.accessToken })).status,
    401,
  );
});

test("browser identity requires the approved origin for cookie-backed writes", async (t) => {
  const request = await startApi(t);
  const input = account("WEB");
  assert.equal(
    (await request("/auth/register", { method: "POST", body: input })).status,
    403,
  );
  const signedIn = await request("/auth/register", {
    method: "POST",
    body: input,
    origin: webOrigin,
  });
  const payload = await json(signedIn, 201);
  assert.equal("refreshToken" in payload, false);
  assert.equal("accessToken" in payload, false);
  const cookies = signedIn.headers.getSetCookie();
  assert.ok(cookies.length >= 1);
  for (const cookie of cookies) assert.match(cookie, /;\s*HttpOnly/i);
  const cookie = cookies.map((part) => part.split(";", 1)[0]).join("; ");
  assert.equal((await request("/me", { cookie })).status, 200);
  const logout = (origin) =>
    request("/auth/logout", { method: "POST", cookie, origin });
  assert.equal((await logout("https://untrusted.example")).status, 403);
  assert.equal((await request("/me", { cookie })).status, 200);
  assert.equal((await logout(webOrigin)).status, 204);
  assert.equal((await request("/me", { cookie })).status, 401);
});

test("concurrent refresh accepts one request and revokes the session on reuse", async (t) => {
  const request = await startApi(t);
  const signedIn = await json(
    await request("/auth/register", {
      method: "POST",
      body: account(),
    }),
    201,
  );
  const refresh = (refreshToken) =>
    request("/auth/refresh", {
      method: "POST",
      body: { refreshToken },
    });
  const responses = await Promise.all([
    refresh(signedIn.refreshToken),
    refresh(signedIn.refreshToken),
  ]);
  assert.deepEqual(
    responses.map((response) => response.status).sort(),
    [200, 401],
  );
  const winner = await json(
    responses.find((response) => response.status === 200),
    200,
  );
  assert.equal((await refresh(winner.refreshToken)).status, 401);
});

test("Google web callback requires the browser binding and consumes valid denied attempts", async (t) => {
  const request = await startApi(t, (port) => ({
    AUTH_GOOGLE_CLIENT_ID: "test-client.example",
    AUTH_GOOGLE_CLIENT_SECRET: "test-only-client-secret",
    AUTH_GOOGLE_WEB_CALLBACK_URL: `http://127.0.0.1:${port}/v1/auth/google/callback`,
    AUTH_GOOGLE_WEB_RETURN_URL: `${webOrigin}/signin`,
  }));
  const begin = (origin) =>
    request("/auth/google/start", { method: "POST", origin });
  assert.equal((await begin("https://untrusted.example")).status, 403);
  const started = await begin(webOrigin);
  const { authorizationUrl } = await json(started, 200);
  const destination = new URL(authorizationUrl);
  assert.equal(destination.origin, "https://accounts.google.com");
  assert.equal(destination.searchParams.get("code_challenge_method"), "S256");
  assert.ok(destination.searchParams.get("nonce"));
  const state = destination.searchParams.get("state");
  assert.ok(state);

  const [binding] = started.headers.getSetCookie();
  assert.match(binding, /;\s*HttpOnly/i);
  assert.match(binding, /;\s*SameSite=Lax/i);
  const cookie = binding.split(";", 1)[0];
  const callback = `/auth/google/callback?${new URLSearchParams({ state, error: "access_denied" })}`;
  const unbound = await request(callback);
  assert.equal(unbound.status, 303);
  assert.equal(
    unbound.headers.get("location"),
    `${webOrigin}/signin?google=failed`,
  );
  assert.equal(unbound.headers.getSetCookie().length, 0);

  const denied = await request(callback, { cookie });
  assert.equal(denied.status, 303);
  assert.equal(
    denied.headers.get("location"),
    `${webOrigin}/signin?google=failed`,
  );
  assert.equal(denied.headers.getSetCookie().length, 1);
  assert.match(denied.headers.getSetCookie()[0], /;\s*Max-Age=0/i);
  const replay = await request(callback, { cookie });
  assert.equal(replay.status, 303);
  assert.equal(replay.headers.getSetCookie().length, 0);
});

test("profile setup persists each step and rejects unauthorized or invalid updates", async (t) => {
  const request = await startApi(t);
  const signedIn = await json(
    await request("/auth/register", { method: "POST", body: account() }),
    201,
  );
  const patch = (body, token = signedIn.accessToken) =>
    request("/me", { method: "PATCH", token, body });

  assert.equal(
    (await patch({ step: "name", displayName: "Test Person" }, "invalid"))
      .status,
    401,
  );
  assert.equal(
    (await patch({ step: "timezone", timezone: "Asia/Kolkata" })).status,
    400,
  );
  assert.equal(
    (
      await patch({
        step: "name",
        displayName: "Test Person",
        userId: signedIn.user.id,
      })
    ).status,
    400,
  );
  await json(await patch({ step: "name", displayName: " Test Person " }), 200);
  const progress = await json(
    await request("/me", { token: signedIn.accessToken }),
    200,
  );
  assert.equal(progress.displayName, "Test Person");
  assert.equal(progress.onboardingCompletedAt, null);
  assert.equal(
    (await patch({ step: "timezone", timezone: "Invalid/Zone" })).status,
    400,
  );
  const completed = await json(
    await patch({ step: "timezone", timezone: "Asia/Kolkata" }),
    200,
  );
  assert.equal(completed.timezone, "Asia/Kolkata");
  assert.ok(completed.onboardingCompletedAt);
  const repeated = await json(
    await patch({ step: "timezone", timezone: "Asia/Kolkata" }),
    200,
  );
  assert.equal(repeated.onboardingCompletedAt, completed.onboardingCompletedAt);
});

test("readiness checks PostgreSQL while liveness remains available", async (t) => {
  let healthyBase;
  await startApi(t, (port) => {
    healthyBase = "http://127.0.0.1:" + port;
    return {};
  });
  const ready = await fetch(healthyBase + "/ready");
  assert.equal(ready.status, 200);
  assert.equal(ready.headers.get("cache-control"), "no-store");
  assert.deepEqual(await ready.json(), { status: "ready" });

  const unavailable = createServer((socket) => socket.destroy());
  unavailable.listen(0, "127.0.0.1");
  await once(unavailable, "listening");
  t.after(() => unavailable.close());
  let unavailableBase;
  await startApi(t, (port) => {
    unavailableBase = "http://127.0.0.1:" + port;
    return {
      DATABASE_URL:
        "postgresql://fixture@127.0.0.1:" +
        unavailable.address().port +
        "/fixture",
    };
  });
  const failure = await fetch(unavailableBase + "/ready");
  assert.equal(failure.status, 503);
  assert.equal(failure.headers.get("cache-control"), "no-store");
  assert.deepEqual(await failure.json(), { status: "unavailable" });
  assert.equal((await fetch(unavailableBase + "/health")).status, 200);
});

test("production browser sessions use secure cookies and retain the origin boundary", async (t) => {
  const origin = "https://staging.example.test";
  const request = await startApi(t, () => ({
    NODE_ENV: "production",
    AUTH_WEB_ORIGIN: origin,
    AUTH_ACCESS_SECRET: randomUUID() + randomUUID(),
  }));
  const signedIn = await request("/auth/register", {
    method: "POST",
    body: account("WEB"),
    origin,
  });
  const payload = await json(signedIn, 201);
  assert.equal("accessToken" in payload, false);
  assert.equal("refreshToken" in payload, false);
  assert.equal(signedIn.headers.get("access-control-allow-origin"), origin);
  const cookies = signedIn.headers.getSetCookie();
  assert.equal(cookies.length, 2);
  for (const value of cookies) {
    assert.match(value, /^__Host-/);
    assert.match(value, /;\s*Secure(?:;|$)/i);
    assert.match(value, /;\s*HttpOnly(?:;|$)/i);
    assert.match(value, /;\s*SameSite=Strict(?:;|$)/i);
    assert.match(value, /;\s*Path=\/(?:;|$)/i);
    assert.doesNotMatch(value, /;\s*Domain=/i);
  }
  const cookie = cookies.map((value) => value.split(";", 1)[0]).join("; ");
  const denied = await request("/auth/logout", {
    method: "POST",
    origin: "http://127.0.0.1:3000",
    cookie,
  });
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get("access-control-allow-origin"), null);
  assert.equal((await request("/me", { cookie })).status, 200);
  assert.equal(
    (await request("/auth/logout", { method: "POST", origin, cookie })).status,
    204,
  );
  assert.equal((await request("/me", { cookie })).status, 401);
});
