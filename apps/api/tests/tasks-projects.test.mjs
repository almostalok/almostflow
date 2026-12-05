import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:net";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import { analyticsReportSchema } from "@almostflow/contracts/analytics";
import {
  calendarDayRecordSchema,
  calendarEventRecordSchema,
  projectRecordSchema,
  taskRecordSchema,
  todayRecordSchema,
} from "@almostflow/contracts/execution";
import {
  goalLinkProgressRecordSchema,
  goalLinkRecordSchema,
  goalRecordSchema,
  milestoneRecordSchema,
} from "@almostflow/contracts/goals";

import {
  bodyMeasurementHistorySchema,
  bodyMeasurementRecordSchema,
  foodHistorySchema,
  foodRecordSchema,
  healthProviderCapabilitiesSchema,
  healthProviderCapabilitySchema,
  mealRecordSchema,
  nutritionDayRecordSchema,
  sleepDayRecordSchema,
  sleepRecordSchema,
  waterDayRecordSchema,
  waterRecordSchema,
  workoutHistorySchema,
  workoutSessionSchema,
  workoutSetSchema,
} from "@almostflow/contracts/health";

import {
  noteHistorySchema,
  noteRecordSchema,
  notesPageSchema,
} from "@almostflow/contracts/knowledge";

const main = fileURLToPath(new URL("../dist/main.js", import.meta.url));
const origin = "http://127.0.0.1:3000";
const databaseUrl = process.env.IDENTITY_TEST_DATABASE_URL;

async function startApi(t, environment = {}) {
  assert.equal(
    new URL(databaseUrl).hostname,
    "127.0.0.1",
    "Use an isolated local database",
  );
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  const service = spawn(process.execPath, [main], {
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
      PORT: String(port),
      HOST: "127.0.0.1",
      NODE_ENV: "test",
      AUTH_WEB_ORIGIN: origin,
      ...environment,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(() => service.kill());
  let logs = "";
  for (const stream of [service.stdout, service.stderr])
    stream.on("data", (chunk) => {
      logs += chunk;
    });
  const base = "http://127.0.0.1:" + port;
  for (let i = 0; i < 100 && service.exitCode === null; i++) {
    const response = await fetch(base + "/health", {
      signal: AbortSignal.timeout(1000),
    }).catch(() => null);
    if (response?.ok) {
      return (
        path,
        {
          method = "GET",
          body,
          token,
          version,
          cookie,
          requestOrigin,
          expectedOwner,
          rawBody,
          headers,
        } = {},
      ) =>
        fetch(base + "/v1" + path, {
          method,
          headers: {
            ...headers,
            ...(body !== undefined && { "content-type": "application/json" }),
            ...(token && { authorization: "Bearer " + token }),
            ...(cookie && { cookie }),
            ...(requestOrigin && { origin: requestOrigin }),
            ...(expectedOwner && { "x-almostflow-account": expectedOwner }),
            ...(version && { "if-match": `"${version}"` }),
          },
          body: body === undefined ? rawBody : JSON.stringify(body),
          signal: AbortSignal.timeout(10000),
        });
    }
    await delay(150);
  }
  assert.fail("The API failed to start.\n" + logs);
}

async function data(response, expected) {
  const payload = await response.json();
  assert.equal(response.status, expected, JSON.stringify(payload));
  return expected >= 400 ? payload.error : payload.data;
}

async function fixture(t, environment) {
  const request = await startApi(t, environment);
  const pool = new Pool({ connectionString: databaseUrl });
  const emails = [];
  t.after(async () => {
    try {
      await pool.query('DELETE FROM "User" WHERE "email" = ANY($1::text[])', [
        emails,
      ]);
    } finally {
      await pool.end();
    }
  });
  async function account(platform = "MOBILE") {
    const email = "execution-" + randomUUID() + "@example.com";
    emails.push(email);
    const requestOrigin = platform === "WEB" ? origin : undefined;
    const response = await request("/auth/register", {
      method: "POST",
      requestOrigin,
      body: {
        email,
        password: "almostflow execution password",
        device: { platform },
      },
    });
    const payload = await data(response, 201);
    const cookie = response.headers
      .getSetCookie()
      .map((part) => part.split(";", 1)[0])
      .join("; ");
    return { userId: payload.user.id, token: payload.accessToken, cookie };
  }
  return { request, pool, account };
}

test(
  "project and task CRUD prevents foreign ownership and handles retry-safe creates",
  { skip: !databaseUrl },
  async (t) => {
    const { request, pool, account } = await fixture(t);
    const a = await account(),
      b = await account();
    const aRequest = (path, options) =>
      request(path, { ...options, token: a.token });
    const bRequest = (path, options) =>
      request(path, { ...options, token: b.token });

    const projectBody = {
      id: randomUUID(),
      title: "  Studio  ",
      targetAt: "2030-04-01T10:00:00+02:00",
    };
    const createProject = () =>
      aRequest("/projects", { method: "POST", body: projectBody });
    const projectPath = "/projects/" + projectBody.id;
    const responses = await Promise.all([createProject(), createProject()]);
    assert.deepEqual(
      responses.map((response) => response.status).sort(),
      [200, 201],
    );
    const project = projectRecordSchema.parse(
      await data(
        responses.find(({ status }) => status === 201),
        201,
      ),
    );
    const replay = await data(
      responses.find(({ status }) => status === 200),
      200,
    );
    assert.deepEqual(replay, project);
    assert.equal(project.title, "Studio");
    assert.equal(project.targetAt, "2030-04-01T08:00:00.000Z");
    assert.equal(project.version, "1");

    assert.equal((await bRequest(projectPath)).status, 404);
    assert.deepEqual(await data(await bRequest("/projects"), 200), {
      items: [],
      nextCursor: null,
    });
    assert.equal(
      (
        await bRequest(projectPath, {
          method: "PATCH",
          version: "1",
          body: { title: "foreign" },
        })
      ).status,
      404,
    );
    assert.equal(
      (await bRequest(projectPath, { method: "DELETE", version: "1" })).status,
      404,
    );
    assert.equal(
      (
        await bRequest("/tasks", {
          method: "POST",
          body: { id: randomUUID(), title: "foreign", projectId: project.id },
        })
      ).status,
      404,
    );
    await assert.rejects(
      pool.query(
        'INSERT INTO "Task" ("userId", "id", "projectId", "title", "creationFingerprint") VALUES ($1, $2, $3, $4, $5)',
        [b.userId, randomUUID(), project.id, "foreign", "fixture"],
      ),
      { code: "23503" },
    );

    const taskBody = {
      id: randomUUID(),
      title: "Draft cuts",
      projectId: project.id,
    };
    const taskPath = "/tasks/" + taskBody.id;
    const task = taskRecordSchema.parse(
      await data(
        await aRequest("/tasks", { method: "POST", body: taskBody }),
        201,
      ),
    );
    assert.equal(task.priority, "NORMAL");
    assert.deepEqual(
      await data(
        await aRequest("/tasks", {
          method: "POST",
          body: { ...taskBody, description: null, priority: "NORMAL" },
        }),
        200,
      ),
      task,
    );
    const changedCreate = await data(
      await aRequest("/tasks", {
        method: "POST",
        body: { ...taskBody, title: "Different task" },
      }),
      409,
    );
    assert.equal(changedCreate.code, "CREATION_CONFLICT");
    assert.equal((await bRequest(taskPath)).status, 404);
    assert.equal(
      (await bRequest(taskPath + "/complete", { method: "POST" })).status,
      404,
    );
    const assigned = await data(
      await aRequest(projectPath, { method: "DELETE", version: "1" }),
      409,
    );
    assert.equal(assigned.code, "PROJECT_HAS_TASKS");

    const conflict = await data(
      await aRequest(taskPath, {
        method: "PATCH",
        version: "2",
        body: { title: "new" },
      }),
      409,
    );
    assert.deepEqual(conflict.details, { currentVersion: "1" });
    assert.equal(
      (await aRequest(taskPath, { method: "PATCH", body: { title: "new" } }))
        .status,
      428,
    );
    assert.equal(
      (
        await aRequest(taskPath, {
          method: "PATCH",
          version: "1",
          body: { status: "COMPLETED" },
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await aRequest(taskPath, {
          method: "PATCH",
          version: "1",
          body: { userId: b.userId },
        })
      ).status,
      400,
    );

    const patched = await Promise.all(
      ["a", "b"].map((description) =>
        aRequest(taskPath, {
          method: "PATCH",
          version: "1",
          body: { description, priority: "HIGH" },
        }),
      ),
    );
    assert.deepEqual(patched.map(({ status }) => status).sort(), [200, 409]);
    const winner = await data(
      patched.find(({ status }) => status === 200),
      200,
    );
    assert.equal(winner.version, "2");
    assert.equal(winner.priority, "HIGH");

    const completed = await Promise.all(
      [0, 1].map(async () =>
        data(await aRequest(taskPath + "/complete", { method: "POST" }), 200),
      ),
    );
    assert.deepEqual(completed[0], completed[1]);
    assert.equal(completed[0].status, "COMPLETED");
    assert.equal(completed[0].version, "3");
    assert.ok(completed[0].completedAt);

    assert.equal(
      (await aRequest(taskPath, { method: "DELETE", version: "2" })).status,
      409,
    );
    assert.equal(
      (await aRequest(taskPath, { method: "DELETE", version: "3" })).status,
      204,
    );
    assert.equal((await aRequest(taskPath)).status, 404);
    assert.equal(
      (await aRequest("/tasks", { method: "POST", body: taskBody })).status,
      404,
    );
    assert.equal(
      (await aRequest(projectPath, { method: "DELETE", version: "1" })).status,
      204,
    );
    const tombstones = await pool.query(
      'SELECT "version", "deletedAt" FROM "Task" WHERE "userId" = $1 AND "id" = $2',
      [a.userId, task.id],
    );
    assert.equal(tombstones.rows[0].version, "4");
    assert.ok(tombstones.rows[0].deletedAt);
  },
);

test(
  "browser writes enforce origin and authorized lists paginate without gaps",
  { skip: !databaseUrl },
  async (t) => {
    const { request, account } = await fixture(t);
    const { cookie } = await account("WEB");
    const created = [];
    const id = randomUUID();
    const create = (requestOrigin) =>
      request("/projects", {
        method: "POST",
        body: { id, title: "Workspace" },
        cookie,
        requestOrigin,
      });
    assert.equal((await create()).status, 403);
    assert.equal((await create("https://untrusted.example")).status, 403);
    created.push((await data(await create(origin), 201)).id);
    for (let i = 0; i < 2; i++) {
      const response = await request("/projects", {
        method: "POST",
        body: { id: randomUUID(), title: "Workspace " + i },
        cookie,
        requestOrigin: origin,
      });
      created.push((await data(response, 201)).id);
    }
    assert.equal(
      (
        await request("/projects", {
          requestOrigin: "https://untrusted.example",
          cookie,
        })
      ).status,
      403,
    );
    const received = [];
    let cursor;
    do {
      const page = await data(
        await request(
          "/projects?limit=1" + (cursor ? "&cursor=" + cursor : ""),
          { cookie },
        ),
        200,
      );
      assert.equal(page.items.length, 1);
      received.push(page.items[0].id);
      cursor = page.nextCursor;
    } while (cursor);
    assert.deepEqual(received.sort(), created.sort());
    assert.equal(
      (await request("/projects?limit=101", { cookie })).status,
      400,
    );
    assert.equal(
      (await request("/projects?cursor=not-a-cursor", { cookie })).status,
      400,
    );
  },
);

test(
  "project deletion and task assignment never both succeed",
  { skip: !databaseUrl },
  async (t) => {
    const { request, account } = await fixture(t);
    const { token } = await account();
    for (let attempt = 0; attempt < 5; attempt++) {
      const project = { id: randomUUID(), title: "Raced project " + attempt };
      await data(
        await request("/projects", { method: "POST", token, body: project }),
        201,
      );
      const [assignment, deletion] = await Promise.all([
        request("/tasks", {
          method: "POST",
          token,
          body: {
            id: randomUUID(),
            title: "Raced task",
            projectId: project.id,
          },
        }),
        request("/projects/" + project.id, {
          method: "DELETE",
          token,
          version: "1",
        }),
      ]);
      assert.ok(
        (assignment.status === 201 && deletion.status === 409) ||
          (assignment.status === 404 && deletion.status === 204),
        `Assignment ${assignment.status}; deletion ${deletion.status}`,
      );
    }
  },
);

test(
  "daily habit check-ins use the saved time zone and remain retry-safe",
  { skip: !databaseUrl },
  async (t) => {
    const { request, account } = await fixture(t);
    const a = await account();
    const b = await account();
    const owner = (path, options) =>
      request(path, { ...options, token: a.token });
    await data(
      await owner("/me", {
        method: "PATCH",
        body: { step: "name", displayName: "Habit Owner" },
      }),
      200,
    );
    await data(
      await owner("/me", {
        method: "PATCH",
        body: { step: "timezone", timezone: "Pacific/Kiritimati" },
      }),
      200,
    );
    const id = randomUUID();
    const body = { id, name: "Read ten pages" };
    const created = await data(
      await owner("/habits", { method: "POST", body }),
      201,
    );
    assert.equal(created.timezone, "Pacific/Kiritimati");
    assert.deepEqual(
      await data(await owner("/habits", { method: "POST", body }), 201),
      created,
    );
    const path = `/habits/${id}`;
    const { today: day } = (await data(await owner("/habits"), 200))[0];
    assert.deepEqual(
      await data(await request("/habits", { token: b.token }), 200),
      [],
    );
    assert.equal(
      (
        await request(path + "/check-in", {
          token: b.token,
          method: "PUT",
          body: { day },
        })
      ).status,
      404,
    );
    const log = async () =>
      data(
        await owner(path + "/check-in", { method: "PUT", body: { day } }),
        200,
      );
    const stale = await owner(path + "/check-in", {
      method: "PUT",
      body: { day: "2000-01-01" },
    });
    assert.equal((await data(stale, 409)).code, "HABIT_DAY_CHANGED");
    const [first, replay] = await Promise.all([log(), log()]);
    assert.deepEqual(first, replay);
    const parts = new Intl.DateTimeFormat("en", {
      timeZone: created.timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date(first.checkedAt));
    const part = (key) => parts.find(({ type }) => type === key).value;
    assert.equal(first.day, `${part("year")}-${part("month")}-${part("day")}`);
    assert.deepEqual(await data(await owner(path + "/check-ins"), 200), [
      first,
    ]);
    assert.equal(
      (await data(await owner("/habits"), 200))[0].checkedToday,
      true,
    );
    assert.equal((await owner(path, { method: "DELETE" })).status, 204);
    assert.deepEqual(await data(await owner("/habits"), 200), []);
    assert.equal(
      (await owner(path + "/check-in", { method: "PUT", body: { day } }))
        .status,
      404,
    );
    assert.deepEqual(await data(await owner(path + "/check-ins"), 200), [
      first,
    ]);
  },
);

test(
  "focus sessions enforce ownership, one active timer and retry-safe stops",
  { skip: !databaseUrl },
  async (t) => {
    const { request, account } = await fixture(t);
    const a = await account();
    const b = await account();
    const owner = (path, options) =>
      request(path, { ...options, token: a.token });
    const task = await data(
      await request("/tasks", {
        token: b.token,
        method: "POST",
        body: { id: randomUUID(), title: "Not owned" },
      }),
      201,
    );
    const start = (body) => owner("/focus-sessions", { method: "POST", body });
    assert.equal(
      (await start({ id: randomUUID(), taskId: task.id })).status,
      404,
    );
    const id = randomUUID();
    const first = await data(await start({ id }), 201);
    assert.equal(first.endedAt, null);
    assert.deepEqual(await data(await start({ id }), 201), first);
    assert.equal((await start({ id: randomUUID() })).status, 409);
    assert.deepEqual(await data(await owner("/focus-sessions"), 200), [first]);
    const stopPath = `/focus-sessions/${id}/stop`;
    assert.equal(
      (await request(stopPath, { token: b.token, method: "POST" })).status,
      404,
    );
    const [left, right] = await Promise.all([
      owner(stopPath, { method: "POST" }),
      owner(stopPath, { method: "POST" }),
    ]);
    const stopped = await data(left, 200);
    assert.deepEqual(await data(right, 200), stopped);
    assert.ok(stopped.endedAt);
    assert.ok(stopped.durationSeconds >= 0);
    const next = await data(await start({ id: randomUUID() }), 201);
    assert.equal(next.endedAt, null);
  },
);

test(
  "daily plans persist order, reject foreign tasks and lock approved drafts",
  { skip: !databaseUrl },
  async (t) => {
    const { request, account } = await fixture(t);
    const a = await account();
    const b = await account();
    const owner = (path, options) =>
      request(path, { ...options, token: a.token });
    const path = "/daily-plans/2031-04-18";
    const createTask = (token, title) =>
      request("/tasks", {
        token,
        method: "POST",
        body: { id: randomUUID(), title },
      }).then((r) => data(r, 201));
    const [first, second, foreign] = await Promise.all([
      createTask(a.token, "First"),
      createTask(a.token, "Second"),
      createTask(b.token, "Foreign"),
    ]);
    assert.equal((await data(await owner(path), 200)).version, 0);
    const draft = (version, items) =>
      owner(path, { method: "PUT", body: { version, items } });
    assert.equal(
      (await draft(0, [{ taskId: foreign.id, plannedMinutes: 10 }])).status,
      404,
    );
    const items = [
      { taskId: second.id, plannedMinutes: 25 },
      { taskId: first.id, plannedMinutes: 10 },
    ];
    const saved = await data(await draft(0, items), 200);
    assert.deepEqual(
      saved.items.map(({ taskId }) => taskId),
      [second.id, first.id],
    );
    assert.deepEqual(await data(await owner(path), 200), saved);
    assert.equal(
      (await data(await request(path, { token: b.token }), 200)).version,
      0,
    );
    assert.equal((await draft(0, items)).status, 409);
    const approve = () =>
      owner(path + "/approve", {
        method: "POST",
        body: { version: saved.version },
      });
    const approved = await data(await approve(), 200);
    assert.ok(approved.approvedAt);
    assert.deepEqual(await data(await approve(), 200), approved);
    assert.equal(
      (await draft(approved.version, [...items].reverse())).status,
      409,
    );
  },
);

test(
  "queued task requests cannot be replayed with another account's credentials",
  { skip: !databaseUrl },
  async (t) => {
    const { request, account } = await fixture(t);
    const original = await account();
    const other = await account();
    const body = { id: randomUUID(), title: "Offline task" };
    const headers = { expectedOwner: original.userId };
    const replay = (token) =>
      request("/tasks", { ...headers, method: "POST", body, token });
    assert.equal(
      (await data(await replay(other.token), 409)).code,
      "ACCOUNT_CHANGED",
    );
    assert.deepEqual(
      (await data(await request("/tasks", { token: other.token }), 200)).items,
      [],
    );
    for (const resource of ["/tasks", "/projects"]) {
      const response = await request(resource, {
        ...headers,
        token: other.token,
      });
      assert.equal((await data(response, 409)).code, "ACCOUNT_CHANGED");
    }
    const project = {
      id: randomUUID(),
      title: "Do not move to another account",
    };
    const createProject = (token) =>
      request("/projects", {
        ...headers,
        method: "POST",
        body: project,
        token,
      });
    assert.equal(
      (await data(await createProject(other.token), 409)).code,
      "ACCOUNT_CHANGED",
    );
    await data(await createProject(original.token), 201);
    const created = await data(await replay(original.token), 201);
    assert.equal(
      (await data(await replay(original.token), 200)).id,
      created.id,
    );
    const complete = (token) =>
      request(`/tasks/${created.id}/complete`, {
        ...headers,
        method: "POST",
        token,
      });
    assert.equal(
      (await data(await complete(other.token), 409)).code,
      "ACCOUNT_CHANGED",
    );
    const first = await data(await complete(original.token), 200);
    const second = await data(await complete(original.token), 200);
    assert.equal(first.status, "COMPLETED");
    assert.equal(first.version, second.version);
  },
);

test(
  "task feed pages ordered versions, preserves tombstones, and rejects foreign cursors",
  { skip: !databaseUrl },
  async (t) => {
    const { request, account } = await fixture(t);
    const a = await account();
    const b = await account();
    const owner = (path, options) =>
      request(path, { ...options, token: a.token });
    const id = randomUUID();
    const create = (token) =>
      request("/tasks", {
        token,
        method: "POST",
        body: { id, title: "Feed task" },
      });
    await data(await create(a.token), 201);
    await data(await create(a.token), 200);
    const updated = await data(
      await owner(`/tasks/${id}`, {
        method: "PATCH",
        version: "1",
        body: { title: "Updated task" },
      }),
      200,
    );
    assert.equal(
      (
        await owner(`/tasks/${id}`, {
          method: "DELETE",
          version: updated.version,
        })
      ).status,
      204,
    );
    await data(await create(b.token), 201);

    const feed = (cursor) =>
      owner(
        "/sync/tasks?limit=1" +
          (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""),
      ).then((r) => data(r, 200));
    const first = await feed();
    assert.equal(first.hasMore, true);
    assert.equal(first.changes[0].version, "1");
    assert.equal(
      taskRecordSchema.parse(first.changes[0].record).title,
      "Feed task",
    );
    const second = await feed(first.cursor);
    assert.equal(
      taskRecordSchema.parse(second.changes[0].record).title,
      "Updated task",
    );
    assert.equal(second.changes[0].version, "2");
    const third = await feed(second.cursor);
    assert.deepEqual(third.changes, [
      { taskId: id, version: "3", record: null },
    ]);
    assert.equal(third.hasMore, false);
    assert.deepEqual(await feed(third.cursor), {
      changes: [],
      cursor: third.cursor,
      hasMore: false,
    });
    assert.equal(
      (await request("/sync/tasks?cursor=" + first.cursor, { token: b.token }))
        .status,
      400,
    );
    assert.equal(
      (await data(await request("/sync/tasks", { token: b.token }), 200))
        .changes.length,
      1,
    );
  },
);

test(
  "task feed does not expose a later cursor ahead of an uncommitted change",
  { skip: !databaseUrl },
  async (t) => {
    const { request, account, pool } = await fixture(t);
    const a = await account();
    const first = await pool.connect(),
      second = await pool.connect();
    const path = "/sync/tasks?limit=1";
    const read = (cursor) =>
      request(path + (cursor ? "&cursor=" + cursor : ""), {
        token: a.token,
      }).then((r) => data(r, 200));
    const firstId = randomUUID(),
      secondId = randomUUID();
    const write = (client, id) =>
      client.query(
        'INSERT INTO "Task" ("userId", "id", "title", "creationFingerprint") VALUES ($1, $2, $3, $3)',
        [a.userId, id, "Feed fixture"],
      );
    let later;
    try {
      await first.query("BEGIN");
      await write(first, firstId);
      await second.query("BEGIN");
      later = write(second, secondId);
      const unseen = await read();
      assert.deepEqual(unseen.changes, []);
      assert.match(unseen.cursor, /\.0$/);
      await first.query("COMMIT");
      await later;
      await second.query("COMMIT");
      const visible = await read(unseen.cursor);
      assert.equal(visible.changes[0].taskId, firstId);
      assert.equal((await read(visible.cursor)).changes[0].taskId, secondId);
    } finally {
      await first.query("ROLLBACK").catch(() => {});
      await later?.catch(() => {});
      await second.query("ROLLBACK").catch(() => {});
      first.release();
      second.release();
    }
  },
);

test(
  "Today uses the saved calendar day, orders the plan, bounds due tasks, and checks ownership",
  { skip: !databaseUrl },
  async (t) => {
    const { request, pool, account } = await fixture(t);
    const a = await account();
    const b = await account();
    const owner = { token: a.token };
    const timezone = "Pacific/Kiritimati";
    await data(
      await request("/me", {
        ...owner,
        method: "PATCH",
        body: { step: "name", displayName: "Today Fixture" },
      }),
      200,
    );
    await data(
      await request("/me", {
        ...owner,
        method: "PATCH",
        body: { step: "timezone", timezone },
      }),
      200,
    );
    const parts = new Intl.DateTimeFormat("en", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const day = ["year", "month", "day"]
      .map((part) => parts.find(({ type }) => type === part).value)
      .join("-");
    const start = Date.parse(day + "T00:00:00Z") - 14 * 3_600_000;
    const end = start + 24 * 3_600_000;
    const instant = (value) => new Date(value).toISOString();
    const add = async (title, dueAt) =>
      data(
        await request("/tasks", {
          ...owner,
          method: "POST",
          body: { id: randomUUID(), title, dueAt: instant(dueAt) },
        }),
        201,
      );

    const previous = await add("Prior local day", start - 1);
    const first = await add("First instant", start);
    const deleted = await add("Deleted", start + 500);
    const last = await add("Last instant", end - 1);
    const tomorrow = await add("Tomorrow", end);
    const foreign = await data(
      await request("/tasks", {
        token: b.token,
        method: "POST",
        body: {
          id: randomUUID(),
          title: "Other account",
          dueAt: instant(start + 3_600_000),
        },
      }),
      201,
    );
    await data(
      await request("/daily-plans/" + day, {
        ...owner,
        method: "PUT",
        body: {
          version: 0,
          items: [
            { taskId: last.id, plannedMinutes: 30 },
            { taskId: deleted.id, plannedMinutes: 25 },
            { taskId: previous.id, plannedMinutes: 10 },
          ],
        },
      }),
      200,
    );
    assert.equal(
      (
        await request("/tasks/" + deleted.id, {
          ...owner,
          method: "DELETE",
          version: deleted.version,
        })
      ).status,
      204,
    );
    const initialResponse = await request("/home/today", owner);
    assert.equal(initialResponse.headers.get("cache-control"), "no-store");
    const initial = todayRecordSchema.parse(await data(initialResponse, 200));
    assert.equal(initial.day, day);
    assert.equal(initial.timezone, timezone);
    assert.deepEqual(
      initial.plan.items.map((item) => item.taskId),
      [last.id, previous.id],
    );
    assert.deepEqual(
      initial.dueTasks.map((task) => task.id),
      [first.id, last.id],
    );
    assert.equal(initial.hasMoreDueTasks, false);
    const standalone = await data(
      await request("/daily-plans/" + day, owner),
      200,
    );
    assert.deepEqual(
      standalone.items.map((item) => item.taskId),
      [last.id, deleted.id, previous.id],
    );

    const extraIds = Array.from({ length: 52 }, () => randomUUID());
    await pool.query(
      `INSERT INTO "Task" ("userId", "id", "title", "dueAt", "creationFingerprint")
     SELECT $1, generated_id, 'Overflow fixture', $3, 'fixture'
     FROM unnest($2::uuid[]) AS generated_id`,
      [a.userId, extraIds, instant(start + 3_600_000)],
    );
    const bounded = todayRecordSchema.parse(
      await data(await request("/home/today", owner), 200),
    );
    assert.equal(bounded.hasMoreDueTasks, true);
    assert.deepEqual(
      bounded.dueTasks.map((task) => task.id),
      [first.id, ...extraIds.sort().slice(0, 49)],
    );
    assert.ok(
      bounded.dueTasks.every(
        ({ id }) => id !== tomorrow.id && id !== foreign.id,
      ),
    );

    const utc = todayRecordSchema.parse(
      await data(await request("/home/today", { token: b.token }), 200),
    );
    assert.equal(utc.timezone, "UTC");
    assert.equal(utc.day, new Date().toISOString().slice(0, 10));
    assert.equal(utc.plan, null);
    assert.ok(utc.dueTasks.every((task) => task.id === foreign.id));
    assert.equal((await request("/home/today")).status, 401);
    const mismatch = await data(
      await request("/home/today", { ...owner, expectedOwner: b.userId }),
      409,
    );
    assert.equal(mismatch.code, "ACCOUNT_CHANGED");
  },
);

test(
  "Today due-task filtering handles short and long local days",
  { skip: !databaseUrl },
  async (t) => {
    const { account, pool } = await fixture(t);
    const { readDueTasks } = await import("../dist/execution/store.js");
    const owner = await account();
    const client = await pool.connect();
    try {
      const cases = [
        {
          day: "2026-03-08",
          before: "2026-03-08T04:59:59.999Z",
          included: ["2026-03-08T05:00:00.000Z", "2026-03-09T03:59:59.999Z"],
          after: "2026-03-09T04:00:00.000Z",
        },
        {
          day: "2026-11-01",
          before: "2026-11-01T03:59:59.999Z",
          included: [
            "2026-11-01T04:00:00.000Z",
            "2026-11-01T05:30:00.000Z",
            "2026-11-01T06:30:00.000Z",
            "2026-11-02T04:59:59.999Z",
          ],
          after: "2026-11-02T05:00:00.000Z",
        },
      ];
      for (const { day, before, included, after } of cases) {
        const instants = [before, ...included, after];
        await client.query(
          `INSERT INTO "Task" ("userId", "id", "title", "dueAt", "creationFingerprint")
           SELECT $1, gen_random_uuid(), 'DST fixture', due_at, 'fixture'
           FROM unnest($2::timestamptz[]) AS due_at`,
          [owner.userId, instants],
        );
        const { dueTasks } = await readDueTasks(
          client,
          owner.userId,
          day,
          "America/New_York",
        );
        assert.deepEqual(
          dueTasks.map(({ dueAt }) => dueAt),
          included,
        );
      }
    } finally {
      client.release();
    }
  },
);

test(
  "time blocks are owner scoped, retry-safe and independent of linked task state",
  { skip: !databaseUrl },
  async (t) => {
    const { request, account } = await fixture(t);
    const a = await account();
    const b = await account();
    const authA = { token: a.token };
    const authB = { token: b.token };
    const task = await data(
      await request("/tasks", {
        ...authA,
        method: "POST",
        body: { id: randomUUID(), title: "Linked task" },
      }),
      201,
    );
    const taskPath = "/tasks/" + task.id;
    const completed = await data(
      await request(taskPath + "/complete", {
        ...authA,
        method: "POST",
      }),
      200,
    );
    const body = {
      id: randomUUID(),
      taskId: task.id,
      title: "  Work block  ",
      startsAt: "2026-11-21T08:00:00+05:30",
      endsAt: "2026-11-21T09:00:00+05:30",
    };
    const path = "/events/" + body.id;
    const requestA = (path, options) => request(path, { ...authA, ...options });
    const create = (options) =>
      request("/events", { method: "POST", body, ...options });
    assert.equal((await create(authB)).status, 404);
    assert.equal(
      (await create({ ...authA, body: { ...body, endsAt: body.startsAt } }))
        .status,
      400,
    );
    const responses = await Promise.all([create(authA), create(authA)]);
    assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 201]);
    const block = calendarEventRecordSchema.parse(
      await data(
        responses.find(({ status }) => status === 201),
        201,
      ),
    );
    assert.deepEqual(
      await data(
        responses.find(({ status }) => status === 200),
        200,
      ),
      block,
    );
    assert.equal(block.title, "Work block");
    assert.equal(block.startsAt, "2026-11-21T02:30:00.000Z");
    assert.equal(block.version, "1");
    assert.equal(
      (
        await data(
          await create({
            ...authA,
            body: { ...body, title: "Another intent" },
          }),
          409,
        )
      ).code,
      "CREATION_CONFLICT",
    );
    assert.equal((await request(path, authB)).status, 404);
    assert.equal(
      (
        await request(path, {
          ...authB,
          method: "PATCH",
          body: { title: "Foreign edit" },
          version: "1",
        })
      ).status,
      404,
    );
    assert.equal(
      (await request(path, { ...authB, method: "DELETE", version: "1" }))
        .status,
      404,
    );

    const first = calendarDayRecordSchema.parse(
      await data(await requestA("/events?day=2026-11-21"), 200),
    );
    assert.deepEqual(first, {
      day: "2026-11-21",
      timezone: "UTC",
      items: [block],
    });
    assert.deepEqual(
      (await data(await request("/events?day=2026-11-21", authB), 200)).items,
      [],
    );
    assert.equal(
      (await requestA("/events?day=2026-11-21", { expectedOwner: b.userId }))
        .status,
      409,
    );
    assert.equal(
      (await requestA("/events?day=2026-11-21&day=2026-11-22")).status,
      400,
    );
    assert.equal((await requestA("/events?day=2026-02-30")).status, 400);
    assert.equal((await requestA("/events")).status, 400);
    assert.equal((await request("/events?day=2026-11-21")).status, 401);

    const update = (body, version) =>
      requestA(path, { method: "PATCH", body, version });
    assert.equal((await update({ title: "Updated" })).status, 428);
    assert.equal((await update({ startsAt: block.endsAt }, "1")).status, 400);
    const foreignTask = await data(
      await request("/tasks", {
        ...authB,
        method: "POST",
        body: { id: randomUUID(), title: "Foreign task" },
      }),
      201,
    );
    assert.equal((await update({ taskId: foreignTask.id }, "1")).status, 404);
    const moved = await data(
      await update(
        {
          startsAt: "2026-11-22T02:30:00Z",
          endsAt: "2026-11-22T03:30:00Z",
        },
        "1",
      ),
      200,
    );
    assert.equal(moved.version, "2");
    assert.deepEqual(
      await data(await update({ title: moved.title }, "2"), 200),
      moved,
    );
    assert.equal(
      (await data(await update({ title: "Stale" }, "1"), 409)).code,
      "VERSION_CONFLICT",
    );
    assert.deepEqual(
      (await data(await requestA("/events?day=2026-11-21"), 200)).items,
      [],
    );
    assert.deepEqual(await data(await requestA(taskPath), 200), completed);
    assert.deepEqual(await data(await create(authA), 200), moved);
    assert.equal(
      (await requestA(path, { method: "DELETE", version: "1" })).status,
      409,
    );
    assert.equal(
      (await requestA(path, { method: "DELETE", version: "2" })).status,
      204,
    );
    assert.equal(
      (await requestA(path, { method: "DELETE", version: "2" })).status,
      204,
    );
    assert.equal((await requestA(path)).status, 404);
    assert.equal((await create(authA)).status, 404);
    assert.deepEqual(await data(await requestA(taskPath), 200), completed);
  },
);

test(
  "calendar overlap handles DST, repeated midnight, skipped dates and exact endpoints",
  { skip: !databaseUrl },
  async (t) => {
    const { request, pool, account } = await fixture(t);
    const a = await account();
    const cases = [
      {
        timezone: "America/New_York",
        day: "2026-03-08",
        start: "2026-03-08T05:00:00Z",
        end: "2026-03-09T04:00:00Z",
      },
      {
        timezone: "America/New_York",
        day: "2026-11-01",
        start: "2026-11-01T04:00:00Z",
        end: "2026-11-02T05:00:00Z",
      },
      {
        timezone: "America/Havana",
        day: "2024-11-03",
        start: "2024-11-03T04:00:00Z",
        end: "2024-11-04T05:00:00Z",
      },
      {
        timezone: "America/Havana",
        day: "2026-03-08",
        start: "2026-03-08T05:00:00Z",
        end: "2026-03-09T04:00:00Z",
      },
    ];
    for (const { timezone, day, start, end } of cases) {
      await pool.query('UPDATE "User" SET "timezone" = $1 WHERE "id" = $2', [
        timezone,
        a.userId,
      ]);
      await pool.query('DELETE FROM "TimeBlock" WHERE "userId" = $1', [
        a.userId,
      ]);
      const startMs = Date.parse(start);
      const endMs = Date.parse(end);
      const add = async (title, from, to) =>
        data(
          await request("/events", {
            token: a.token,
            method: "POST",
            body: {
              id: randomUUID(),
              title,
              startsAt: new Date(from).toISOString(),
              endsAt: new Date(to).toISOString(),
            },
          }),
          201,
        );
      await add("Ended at start", startMs - 60_000, startMs);
      const crossing = await add(
        "Crosses start",
        startMs - 1000,
        startMs + 1000,
      );
      const first = await add("First minute", startMs, startMs + 60_000);
      const last = await add("Crosses end", endMs - 1000, endMs + 1000);
      await add("Starts at end", endMs, endMs + 1000);
      const listing = calendarDayRecordSchema.parse(
        await data(
          await request("/events?day=" + day, { token: a.token }),
          200,
        ),
      );
      assert.equal(listing.timezone, timezone);
      assert.deepEqual(
        listing.items.map(({ id }) => id),
        [crossing.id, first.id, last.id],
        `${timezone} ${day}`,
      );
    }
    await pool.query('UPDATE "User" SET "timezone" = $1 WHERE "id" = $2', [
      "America/St_Johns",
      a.userId,
    ]);
    const rolledBack = await data(
      await request("/events", {
        token: a.token,
        method: "POST",
        body: {
          id: randomUUID(),
          title: "Rollback into the prior date",
          startsAt: "2009-11-01T02:45:00Z",
          endsAt: "2009-11-01T03:00:00Z",
        },
      }),
      201,
    );
    const getDay = (day) =>
      request("/events?day=" + day, { token: a.token }).then((r) =>
        data(r, 200),
      );
    assert.deepEqual((await getDay("2009-11-01")).items, []);
    assert.deepEqual((await getDay("2009-10-31")).items, [rolledBack]);

    await pool.query('UPDATE "User" SET "timezone" = $1 WHERE "id" = $2', [
      "Pacific/Apia",
      a.userId,
    ]);
    await data(
      await request("/events", {
        token: a.token,
        method: "POST",
        body: {
          id: randomUUID(),
          title: "Crosses skipped day",
          startsAt: "2011-12-30T09:00:00Z",
          endsAt: "2011-12-30T11:00:00Z",
        },
      }),
      201,
    );
    assert.deepEqual(
      await data(
        await request("/events?day=2011-12-30", { token: a.token }),
        200,
      ),
      {
        day: "2011-12-30",
        timezone: "Pacific/Apia",
        items: [],
      },
    );
  },
);

test(
  "recurring calendar blocks retain original dates after moves and support isolated cancellation",
  { skip: !databaseUrl },
  async (t) => {
    const { request, account, pool } = await fixture(t);
    const a = await account();
    const b = await account();
    const owner = { token: a.token };
    const timezone = (zone) =>
      pool.query('UPDATE "User" SET "timezone" = $1 WHERE "id" = $2', [
        zone,
        a.userId,
      ]);
    await timezone("America/New_York");

    const id = randomUUID();
    const input = {
      id,
      title: "Daily review",
      startsAt: "2026-03-07T09:00:00-05:00",
      endsAt: "2026-03-07T10:00:00-05:00",
      repeat: { frequency: "DAILY", until: "2026-03-10" },
    };
    const create = (body) =>
      request("/events", { ...owner, method: "POST", body });
    assert.equal(
      (
        await create({
          ...input,
          repeat: { ...input.repeat, until: "2026-03-06" },
        })
      ).status,
      400,
    );
    assert.equal(
      (await create({ ...input, endsAt: "2026-03-08T12:00:00-04:00" })).status,
      400,
    );
    const series = calendarEventRecordSchema.parse(
      await data(await create(input), 201),
    );
    assert.deepEqual(await data(await create(input), 200), series);
    assert.deepEqual(series.recurrence, {
      day: "2026-03-07",
      frequency: "DAILY",
      timezone: "America/New_York",
      until: "2026-03-10",
      seriesVersion: "1",
    });

    const list = (day, auth = owner) =>
      request("/events?day=" + day, auth)
        .then((response) => data(response, 200))
        .then((result) => calendarDayRecordSchema.parse(result).items);
    const [next] = await list("2026-03-08");
    assert.equal(next.startsAt, "2026-03-08T13:00:00.000Z");
    assert.equal(next.recurrence.day, "2026-03-08");
    assert.deepEqual(await list("2026-03-08", { token: b.token }), []);
    const occurrence = (day) => "/events/" + id + "/occurrences/" + day;
    const move = (auth) =>
      request(occurrence("2026-03-08"), {
        ...auth,
        version: next.version,
        method: "PATCH",
        body: {
          title: "Moved review",
          startsAt: "2026-03-12T13:00:00Z",
          endsAt: "2026-03-12T14:00:00Z",
        },
      });
    assert.equal((await move({ token: b.token })).status, 404);
    const moved = calendarEventRecordSchema.parse(
      await data(await move(owner), 200),
    );
    assert.equal(moved.recurrence.day, next.recurrence.day);
    assert.equal(moved.version, "2");
    assert.equal((await move(owner)).status, 409);
    assert.deepEqual(await list("2026-03-08"), []);
    assert.deepEqual(await list("2026-03-12"), [moved]);

    const cancel = () =>
      request(occurrence("2026-03-09"), {
        ...owner,
        method: "DELETE",
        version: "1",
      });
    assert.equal((await cancel()).status, 204);
    assert.equal((await cancel()).status, 204);
    assert.deepEqual(await list("2026-03-09"), []);
    const [last] = await list("2026-03-10");
    assert.equal(last.title, series.title);
    assert.deepEqual(await list("2026-03-11"), []);

    await timezone("Pacific/Kiritimati");
    const [sameOccurrence] = await list("2026-03-11");
    assert.deepEqual(sameOccurrence, last);
    assert.equal(
      (
        await request("/events/" + id, {
          ...owner,
          method: "DELETE",
          version: last.recurrence.seriesVersion,
        })
      ).status,
      204,
    );
    assert.deepEqual(await list("2026-03-11"), []);
    assert.deepEqual(await list("2026-03-13"), []);
  },
);

test(
  "Google Calendar consent and sync are isolated, encrypted, and recover atomically with fixture data",
  { skip: !databaseUrl },
  async (t) => {
    const { request, account, pool } = await fixture(t);
    const { createHash, randomBytes } = await import("node:crypto");
    const { GoogleCalendarError } =
      await import("../dist/integrations/google-calendar.js");
    const { GoogleCalendarStore } =
      await import("../dist/integrations/google-calendar-store.js");
    const { GoogleCalendarService } =
      await import("../dist/integrations/google-calendar-service.js");
    const a = await account();
    const b = await account();
    const expectedDisabled = {
      enabled: false,
      connected: false,
      syncedAt: null,
    };
    const resource = "/integrations/google-calendar";
    assert.deepEqual(
      await data(await request(resource, { token: a.token }), 200),
      expectedDisabled,
    );
    assert.equal(
      (await request(resource + "/events", { token: a.token })).status,
      404,
    );
    assert.equal(
      (await request(resource + "/start", { method: "POST", token: a.token }))
        .status,
      404,
    );
    assert.equal(
      (await request(resource, { token: a.token, expectedOwner: b.userId }))
        .status,
      409,
    );

    const sessionId = async ({ userId }) => {
      const { rows } = await pool.query(
        'SELECT "id" FROM "Session" WHERE "userId" = $1',
        [userId],
      );
      return rows[0].id;
    };
    const aSession = await sessionId(a);
    const bSession = await sessionId(b);
    const token = "fixture refresh secret";
    const scope = "https://www.googleapis.com/auth/calendar.events.readonly";
    let challenge;
    let refreshRevoked = false;
    let revokeFails = false;
    let exchangeCount = 0;
    const revoked = [];
    const called = [];
    const event = (id, status = "confirmed") => ({
      id,
      status,
      summary: id,
      start: { date: "2026-11-21" },
      end: { date: "2026-11-22" },
      originalStartTime: null,
      recurringEventId: null,
      recurrence: [],
    });
    const page = (items, nextPageToken = null, nextSyncToken = null) => ({
      items,
      nextPageToken,
      nextSyncToken,
    });
    let pull = async () => page([], null, "empty");
    const provider = {
      authorizationUrl: ({ state, codeChallenge }) => {
        challenge = codeChallenge;
        return "https://accounts.google.com/o/oauth2/v2/auth?state=" + state;
      },
      exchangeCode: async ({ code, codeVerifier }) => {
        exchangeCount++;
        assert.equal(code, "fixture code");
        assert.equal(
          createHash("sha256").update(codeVerifier).digest("base64url"),
          challenge,
        );
        return {
          accessToken: "fixture-access",
          refreshToken: token,
          expiresIn: 3600,
          scopes: [scope],
        };
      },
      refresh: async (credential) => {
        assert.equal(credential, token);
        if (refreshRevoked) throw new GoogleCalendarError("GRANT_REVOKED");
        return {
          accessToken: "fixture-access",
          refreshToken: null,
          expiresIn: 3600,
          scopes: [scope],
        };
      },
      listPage: async (input) => {
        assert.equal(input.accessToken, "fixture-access");
        called.push([input.syncToken, input.pageToken]);
        return pull(input);
      },
      revoke: async (credential) => {
        revoked.push(credential);
        if (revokeFails) throw new GoogleCalendarError("TEMPORARY");
      },
    };
    const store = new GoogleCalendarStore(pool);
    const service = new GoogleCalendarService(store, provider, randomBytes(32));
    const callback = (started, changes = {}) => ({
      state: new URL(started.authorizationUrl).searchParams.get("state"),
      binding: started.binding,
      code: "fixture code",
      ...changes,
    });

    const denied = await service.begin(a.userId, aSession);
    assert.equal(
      await service.complete(callback(denied, { error: "access_denied" })),
      "denied",
    );
    assert.equal(await service.complete(callback(denied)), "invalid");
    assert.equal(exchangeCount, 0);
    const attempt = await service.begin(a.userId, aSession);
    assert.equal(
      await service.complete(callback(attempt, { binding: denied.binding })),
      "invalid",
    );
    assert.equal(await service.complete(callback(attempt)), "connected");
    assert.equal(await service.complete(callback(attempt)), "invalid");
    assert.equal(await service.begin(a.userId, aSession), null);
    const initial = await store.grant(a.userId);
    assert.equal(initial.cursor, null);
    assert.notEqual(initial.refreshToken, token);
    assert.equal(await store.grant(b.userId), undefined);

    const abandoned = await service.begin(b.userId, bSession);
    await pool.query(
      'UPDATE "Session" SET "revokedAt" = CURRENT_TIMESTAMP WHERE "id" = $1',
      [bSession],
    );
    assert.equal(await service.complete(callback(abandoned)), "invalid");
    assert.equal(exchangeCount, 1);

    pull = async ({ pageToken }) =>
      pageToken
        ? page([event("alpha"), event("beta")], null, "cursor-1")
        : page([event("alpha")], "page-2");
    assert.equal(await service.sync(a.userId), "applied");
    assert.deepEqual(called.splice(0), [
      [undefined, undefined],
      [undefined, "page-2"],
    ]);
    assert.equal((await store.grant(a.userId)).cursor, "cursor-1");
    assert.deepEqual(
      (await store.events(a.userId)).map(({ id }) => id),
      ["alpha", "beta"],
    );
    assert.deepEqual(await store.events(b.userId), []);

    pull = async ({ pageToken }) => {
      if (pageToken) throw new GoogleCalendarError("TEMPORARY");
      return page([event("partial")], "unfinished");
    };
    await assert.rejects(service.sync(a.userId), { code: "TEMPORARY" });
    assert.equal((await store.grant(a.userId)).cursor, "cursor-1");
    assert.deepEqual(
      (await store.events(a.userId)).map(({ id }) => id),
      ["alpha", "beta"],
    );

    pull = async ({ syncToken }) => {
      if (syncToken) throw new GoogleCalendarError("CURSOR_EXPIRED");
      return page(
        [event("gamma"), event("gone", "cancelled")],
        null,
        "cursor-2",
      );
    };
    assert.equal(await service.sync(a.userId), "applied");
    assert.deepEqual(
      (await store.events(a.userId)).map(({ id }) => id),
      ["gamma"],
    );
    assert.equal((await store.grant(a.userId)).cursor, "cursor-2");

    refreshRevoked = true;
    assert.equal(await service.sync(a.userId), "revoked");
    assert.deepEqual(await store.events(a.userId), []);
    assert.equal(await store.grant(a.userId), undefined);
    refreshRevoked = false;

    const reconnect = await service.begin(a.userId, aSession);
    assert.equal(await service.complete(callback(reconnect)), "connected");
    let entered;
    let release;
    const pending = new Promise((resolve) => {
      entered = resolve;
    });
    const canComplete = new Promise((resolve) => {
      release = resolve;
    });
    pull = async () => {
      entered();
      await canComplete;
      return page([event("late")], null, "late-cursor");
    };
    const inFlight = service.sync(a.userId);
    await pending;
    revokeFails = true;
    assert.equal(await service.disconnect(a.userId), false);
    release();
    assert.equal(await inFlight, "stale");
    assert.deepEqual(revoked, [token]);
    assert.deepEqual(await store.events(a.userId), []);
  },
);

test(
  "goals and milestones are owner scoped, ordered, and retry-safe",
  { skip: !databaseUrl },
  async (t) => {
    const { request, account } = await fixture(t);
    const own = await account();
    const foreign = await account();
    const owner = (path, options) =>
      request(path, { ...options, token: own.token });
    const other = (path, options) =>
      request(path, { ...options, token: foreign.token });
    const body = {
      id: randomUUID(),
      title: "  Finish the portfolio  ",
      category: "  Career  ",
      targetDate: "2026-12-15",
    };
    const create = () => owner("/goals", { method: "POST", body });
    const concurrent = await Promise.all([create(), create()]);
    assert.deepEqual(concurrent.map(({ status }) => status).sort(), [200, 201]);
    const created = goalRecordSchema.parse(
      await data(
        concurrent.find(({ status }) => status === 201),
        201,
      ),
    );
    assert.deepEqual(
      await data(
        concurrent.find(({ status }) => status === 200),
        200,
      ),
      created,
    );
    assert.deepEqual(created, {
      id: body.id,
      title: "Finish the portfolio",
      category: "Career",
      targetDate: "2026-12-15",
      status: "OPEN",
      completedAt: null,
      version: "1",
      milestoneCount: 0,
      completedMilestoneCount: 0,
    });
    assert.equal(
      (
        await owner("/goals", {
          method: "POST",
          body: { ...body, title: "Different intent" },
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await owner("/goals", {
          method: "POST",
          body: {
            id: randomUUID(),
            title: "Invalid",
            targetDate: "2026-02-30",
          },
        })
      ).status,
      400,
    );
    assert.equal((await request("/goals")).status, 401);
    assert.deepEqual(await data(await other("/goals"), 200), {
      items: [],
      nextCursor: null,
    });
    const mismatch = await data(
      await owner("/goals", { expectedOwner: foreign.userId }),
      409,
    );
    assert.equal(mismatch.code, "ACCOUNT_CHANGED");
    const goalPath = "/goals/" + body.id;
    const milestones = goalPath + "/milestones";
    assert.equal((await other(goalPath)).status, 404);
    assert.equal((await other(milestones)).status, 404);
    assert.equal(
      (
        await other(milestones, {
          method: "POST",
          body: { id: randomUUID(), title: "Foreign" },
        })
      ).status,
      404,
    );

    const updates = { title: "Portfolio deadline", category: null };
    assert.equal(
      (await owner(goalPath, { method: "PATCH", body: updates })).status,
      428,
    );
    const goal = await data(
      await owner(goalPath, { method: "PATCH", version: "1", body: updates }),
      200,
    );
    assert.equal(goal.title, updates.title);
    assert.equal(goal.category, null);
    assert.equal(goal.version, "2");
    const stale = await data(
      await owner(goalPath, { method: "PATCH", version: "1", body: updates }),
      409,
    );
    assert.equal(stale.code, "VERSION_CONFLICT");
    const secondGoal = await data(
      await owner("/goals", {
        method: "POST",
        body: { id: randomUUID(), title: "Another goal" },
      }),
      201,
    );
    const page1 = await data(await owner("/goals?limit=1"), 200);
    const page2 = await data(
      await owner("/goals?limit=1&cursor=" + page1.nextCursor),
      200,
    );
    assert.deepEqual(
      [...page1.items, ...page2.items].map(({ id }) => id),
      [goal.id, secondGoal.id],
    );
    assert.equal(page2.nextCursor, null);

    const firstBody = {
      id: randomUUID(),
      title: "Sketch the layout",
      targetDate: "2026-12-01",
    };
    const addFirst = () =>
      owner(milestones, { method: "POST", body: firstBody });
    const added = await Promise.all([addFirst(), addFirst()]);
    assert.deepEqual(added.map(({ status }) => status).sort(), [200, 201]);
    const first = milestoneRecordSchema.parse(
      await data(
        added.find(({ status }) => status === 201),
        201,
      ),
    );
    assert.deepEqual(
      await data(
        added.find(({ status }) => status === 200),
        200,
      ),
      first,
    );
    assert.equal(first.position, 1);
    assert.equal(first.goalId, goal.id);
    assert.equal(first.targetDate, firstBody.targetDate);
    const [second, third] = await Promise.all(
      ["Write copy", "Publish"].map(async (title) =>
        milestoneRecordSchema.parse(
          await data(
            await owner(milestones, {
              method: "POST",
              body: { id: randomUUID(), title },
            }),
            201,
          ),
        ),
      ),
    );
    assert.deepEqual([second.position, third.position].sort(), [2, 3]);
    const firstPage = await data(await owner(milestones + "?limit=1"), 200);
    const nextPage = await data(
      await owner(milestones + "?cursor=" + firstPage.nextCursor),
      200,
    );
    assert.deepEqual(
      [...firstPage.items, ...nextPage.items].map(({ position }) => position),
      [1, 2, 3],
    );

    const firstPath = milestones + "/" + first.id;
    assert.equal((await other(firstPath)).status, 404);
    assert.equal(
      (await other(firstPath + "/complete", { method: "POST", version: "1" }))
        .status,
      404,
    );
    assert.equal(
      (await owner("/goals/" + secondGoal.id + "/milestones/" + first.id))
        .status,
      404,
    );
    const revision = await data(
      await owner(firstPath, {
        method: "PATCH",
        version: "1",
        body: { title: "Sketch layout", targetDate: null },
      }),
      200,
    );
    assert.equal(revision.version, "2");
    assert.equal(revision.targetDate, null);
    const complete = (version) =>
      owner(firstPath + "/complete", { method: "POST", version });
    assert.equal((await complete("1")).status, 409);
    const completions = await Promise.all([complete("2"), complete("2")]);
    const [done, repeat] = await Promise.all(
      completions.map((response) => data(response, 200)),
    );
    assert.equal(done.status, "COMPLETED");
    assert.equal(done.version, "3");
    assert.ok(done.completedAt);
    assert.deepEqual(done, repeat);
    const renamed = await data(
      await owner(firstPath, {
        method: "PATCH",
        version: "3",
        body: { title: "Layout approved" },
      }),
      200,
    );
    assert.equal(renamed.version, "4");
    assert.equal(renamed.completedAt, done.completedAt);
    assert.deepEqual(await data(await complete("2"), 200), renamed);
    assert.equal((await complete("1")).status, 409);

    const progress = await data(await owner(goalPath), 200);
    assert.equal(progress.status, "OPEN");
    assert.equal(progress.milestoneCount, 3);
    assert.equal(progress.completedMilestoneCount, 1);
    const completedGoal = await data(
      await owner(goalPath + "/complete", {
        method: "POST",
        version: "2",
      }),
      200,
    );
    assert.equal(completedGoal.status, "COMPLETED");
    assert.deepEqual(
      await data(
        await owner(goalPath + "/complete", {
          method: "POST",
          version: "2",
        }),
        200,
      ),
      completedGoal,
    );

    assert.equal(
      (await owner(firstPath, { method: "DELETE", version: "4" })).status,
      204,
    );
    assert.equal(
      (await owner(firstPath, { method: "DELETE", version: "4" })).status,
      204,
    );
    const remaining = goalRecordSchema.parse(
      await data(await owner(goalPath), 200),
    );
    assert.equal(remaining.completedAt, completedGoal.completedAt);
    assert.equal(remaining.milestoneCount, 2);
    assert.equal(remaining.completedMilestoneCount, 0);
    assert.deepEqual(
      (await data(await owner(milestones), 200)).items.map(
        ({ position }) => position,
      ),
      [2, 3],
    );
    assert.equal(
      (
        await owner(goalPath, {
          method: "DELETE",
          version: completedGoal.version,
        })
      ).status,
      204,
    );
    assert.equal((await owner(milestones)).status, 404);
    assert.equal((await create()).status, 404);
  },
);

test(
  "goal links enforce typed ownership and derive deduplicated current task progress",
  { skip: !databaseUrl },
  async (t) => {
    const { request, account, pool } = await fixture(t);
    const a = await account();
    const b = await account();
    const owner = (path, options) =>
      request(path, { ...options, token: a.token });
    const other = (path, options) =>
      request(path, { ...options, token: b.token });
    const endpoint = (path, body, via = owner) =>
      via(path, { method: "POST", body });
    const make = async (path, title, fields = {}, via = owner) =>
      data(
        await endpoint(path, { id: randomUUID(), title, ...fields }, via),
        201,
      );
    const goal = await make("/goals", "Ship the launch");
    const goalPath = "/goals/" + goal.id;
    const links = goalPath + "/links";
    const linkedProject = await make("/projects", "Launch");
    const emptyProject = await make("/projects", "Empty");
    const projectTask = await make("/tasks", "Publish", {
      projectId: linkedProject.id,
    });
    const openTask = await make("/tasks", "Check release", {
      projectId: linkedProject.id,
    });
    const directTask = await make("/tasks", "Notify");
    const foreignTask = await make("/tasks", "Private task", {}, other);
    const foreignProject = await make(
      "/projects",
      "Private project",
      {},
      other,
    );
    const progress = async () =>
      goalLinkProgressRecordSchema.parse(await data(await owner(links), 200));

    assert.deepEqual(await progress(), {
      items: [],
      taskCount: 0,
      completedTaskCount: 0,
    });
    assert.equal((await other(links)).status, 404);
    assert.equal((await owner(links, { expectedOwner: b.userId })).status, 409);
    for (const [kind, recordId] of [
      ["TASK", foreignTask.id],
      ["PROJECT", foreignProject.id],
      ["TASK", linkedProject.id],
    ]) {
      assert.equal(
        (await endpoint(links, { id: randomUUID(), kind, recordId })).status,
        404,
      );
    }
    assert.equal(
      (
        await endpoint(links, {
          id: randomUUID(),
          kind: "MILESTONE",
          recordId: randomUUID(),
        })
      ).status,
      400,
    );

    await assert.rejects(
      () =>
        pool.query(
          'INSERT INTO "GoalLink" ("userId", "goalId", "id", "taskId") VALUES ($1, $2, $3, $4)',
          [a.userId, goal.id, randomUUID(), foreignTask.id],
        ),
      { code: "23503" },
    );
    await assert.rejects(
      () =>
        pool.query(
          'INSERT INTO "GoalLink" ("userId", "goalId", "id", "taskId", "projectId") VALUES ($1, $2, $3, $4, $5)',
          [a.userId, goal.id, randomUUID(), projectTask.id, linkedProject.id],
        ),
      { code: "23514" },
    );

    const body = { id: randomUUID(), kind: "TASK", recordId: projectTask.id };
    const post = () => endpoint(links, body);
    assert.equal((await endpoint(links, body, other)).status, 404);
    const [one, two] = await Promise.all([post(), post()]);
    assert.deepEqual([one.status, two.status].sort(), [200, 201]);
    const taskLink = goalLinkRecordSchema.parse(await data(one, one.status));
    assert.deepEqual(await data(two, two.status), taskLink);
    assert.deepEqual(taskLink, { ...body, title: "Publish", version: "1" });
    const repeatedTarget = await data(
      await endpoint(links, { ...body, id: randomUUID() }),
      409,
    );
    assert.equal(repeatedTarget.code, "LINK_EXISTS");
    const changedIntent = await data(
      await endpoint(links, { ...body, recordId: directTask.id }),
      409,
    );
    assert.equal(changedIntent.code, "CREATION_CONFLICT");

    const addLink = async (kind, recordId) =>
      goalLinkRecordSchema.parse(
        await data(
          await endpoint(links, { id: randomUUID(), kind, recordId }),
          201,
        ),
      );
    const projectLink = await addLink("PROJECT", linkedProject.id);
    assert.equal(projectLink.title, linkedProject.title);
    const emptyLink = await addLink("PROJECT", emptyProject.id);
    const directLink = await addLink("TASK", directTask.id);
    const before = await progress();
    assert.equal(before.items.length, 4);
    assert.equal(before.taskCount, 3);
    assert.equal(before.completedTaskCount, 0);

    const complete = (id) =>
      owner("/tasks/" + id + "/complete", { method: "POST" });
    const published = await data(await complete(projectTask.id), 200);
    const notified = await data(await complete(directTask.id), 200);
    const completed = await progress();
    assert.equal(completed.taskCount, 3);
    assert.equal(completed.completedTaskCount, 2);
    const unchangedGoal = await data(await owner(goalPath), 200);
    assert.deepEqual(unchangedGoal, goal);

    const moved = await data(
      await owner("/tasks/" + openTask.id, {
        method: "PATCH",
        version: openTask.version,
        body: { projectId: null },
      }),
      200,
    );
    assert.equal(moved.projectId, null);
    assert.equal((await progress()).taskCount, 2);
    assert.equal(
      (
        await owner("/projects/" + emptyProject.id, {
          method: "DELETE",
          version: emptyProject.version,
        })
      ).status,
      204,
    );
    assert.equal(
      (
        await owner("/tasks/" + projectTask.id, {
          method: "DELETE",
          version: published.version,
        })
      ).status,
      204,
    );
    const unavailable = await progress();
    assert.equal(
      unavailable.items.find(({ id }) => id === emptyLink.id).title,
      null,
    );
    assert.equal(
      unavailable.items.find(({ id }) => id === taskLink.id).title,
      null,
    );
    assert.equal(unavailable.taskCount, 1);
    assert.equal(unavailable.completedTaskCount, 1);
    assert.equal((await data(await post(), 200)).title, null);
    assert.equal(
      (await endpoint(links, { ...body, id: randomUUID() })).status,
      404,
    );

    const path = links + "/" + directLink.id;
    assert.equal(
      (await other(path, { method: "DELETE", version: "1" })).status,
      404,
    );
    assert.equal((await owner(path, { method: "DELETE" })).status, 428);
    assert.equal(
      (await owner(path, { method: "DELETE", version: "2" })).status,
      409,
    );
    assert.equal(
      (await owner(path, { method: "DELETE", version: "1" })).status,
      204,
    );
    assert.equal(
      (await owner(path, { method: "DELETE", version: "1" })).status,
      204,
    );
    const after = await progress();
    assert.equal(after.taskCount, 0);
    assert.equal(after.completedTaskCount, 0);
    assert.equal(after.items.length, 3);
    assert.deepEqual(
      await data(await owner("/tasks/" + directTask.id), 200),
      notified,
    );
    assert.equal(
      (await addLink("TASK", directTask.id)).title,
      directTask.title,
    );
    assert.equal((await progress()).taskCount, 1);

    assert.equal(
      (await owner(goalPath, { method: "DELETE", version: goal.version }))
        .status,
      204,
    );
    assert.equal((await owner(links)).status, 404);
  },
);

test(
  "execution analytics derives owned local periods and atomically rebuilds daily snapshots",
  { skip: !databaseUrl },
  async (t) => {
    const { request, account, pool } = await fixture(t);
    const a = await account();
    const b = await account();
    const owner = (path, options) =>
      request(path, { ...options, token: a.token });
    const other = (path, options) =>
      request(path, { ...options, token: b.token });
    const day = "2024-11-03";
    const timezone = "America/New_York";
    await pool.query('UPDATE "User" SET "timezone" = $2 WHERE "id" = $1', [
      a.userId,
      timezone,
    ]);
    const task = async (accountId, completedAt, deletedAt = null) => {
      const id = randomUUID();
      await pool.query(
        `INSERT INTO "Task" ("userId", "id", "title", "status", "completedAt", "deletedAt", "creationFingerprint")
         VALUES ($1, $2, 'Analytics task', 'COMPLETED', $3, $4, 'fixture')`,
        [accountId, id, completedAt, deletedAt],
      );
      return id;
    };
    const boundary = await task(a.userId, "2024-11-03T04:00:00Z");
    await task(a.userId, "2024-11-03T03:59:59.999Z");
    await task(a.userId, "2024-11-03T05:30:00Z");
    await task(a.userId, "2024-11-03T06:30:00Z");
    await task(a.userId, "2024-11-04T05:00:00Z");
    await task(a.userId, "2024-11-03T09:00:00Z", "2024-11-03T10:00:00Z");
    await task(b.userId, "2024-11-03T13:00:00Z");

    const habit = randomUUID();
    await pool.query(
      `INSERT INTO "DailyHabit" ("userId", "id", "name", "timezone", "archivedAt")
       VALUES ($1, $2, 'Archived habit', 'Pacific/Auckland', '2024-11-04T04:00:00Z')`,
      [a.userId, habit],
    );
    await pool.query(
      `INSERT INTO "HabitCheckIn" ("userId", "habitId", "day", "checkedAt")
       VALUES ($1, $2, $3, '2024-11-02T11:00:00Z')`,
      [a.userId, habit, day],
    );
    await pool.query(
      `INSERT INTO "DailyPlan" ("userId", "day", "timezone", "approvedAt")
       VALUES ($1, $2, 'Pacific/Auckland', '2024-11-01T22:00:00Z'),
              ($1, '2024-11-02', 'UTC', NULL)`,
      [a.userId, day],
    );
    await pool.query(
      `INSERT INTO "FocusSession" ("userId", "id", "startedAt", "endedAt") VALUES
       ($1, gen_random_uuid(), '2024-11-03T03:59:00.100Z', '2024-11-03T04:01:00.999Z'),
       ($1, gen_random_uuid(), '2024-11-03T05:00:00.100Z', '2024-11-03T05:00:02.899Z'),
       ($1, gen_random_uuid(), '2024-11-03T06:00:00.000Z', '2024-11-03T06:00:01.999Z'),
       ($1, gen_random_uuid(), '2024-11-03T08:00:00Z', NULL),
       ($2, gen_random_uuid(), '2024-11-03T08:00:00Z', '2024-11-03T09:00:00Z')`,
      [a.userId, b.userId],
    );
    const activeGoal = randomUUID();
    const deletedGoal = randomUUID();
    await pool.query(
      `INSERT INTO "Goal" ("userId", "id", "title", "completedAt", "completedFromVersion", "version", "creationFingerprint", "deletedAt")
       VALUES ($1, $2, 'Active goal', '2024-11-03T06:30:00Z', 1, 2, 'fixture', NULL),
              ($1, $3, 'Deleted goal', '2024-11-03T06:30:00Z', 1, 3, 'fixture', '2024-11-03T08:00:00Z')`,
      [a.userId, activeGoal, deletedGoal],
    );
    await pool.query(
      `INSERT INTO "GoalMilestone" ("userId", "id", "goalId", "title", "position", "completedAt", "completedFromVersion", "version", "creationFingerprint")
       VALUES ($1, gen_random_uuid(), $2, 'Active milestone', 1, '2024-11-03T06:30:00Z', 1, 2, 'fixture'),
              ($1, gen_random_uuid(), $3, 'Hidden milestone', 1, '2024-11-03T06:30:00Z', 1, 2, 'fixture')`,
      [a.userId, activeGoal, deletedGoal],
    );

    async function report(period, date = day, via = owner) {
      return analyticsReportSchema.parse(
        await data(await via(`/analytics/${period}?day=${date}`), 200),
      );
    }
    async function rebuild(period, date = day) {
      return analyticsReportSchema.parse(
        await data(
          await owner("/analytics/rebuild", {
            method: "POST",
            body: { period, day: date },
          }),
          200,
        ),
      );
    }

    const daily = await report("daily");
    const totals = {
      tasksCompleted: 3,
      habitCheckIns: 1,
      focusSeconds: 123,
      approvedPlans: 1,
      goalsCompleted: 1,
      milestonesCompleted: 1,
    };
    assert.deepEqual(daily, {
      period: "daily",
      timezone,
      fromDay: day,
      toDay: day,
      days: [{ day, ...totals }],
      totals,
      rebuiltAt: null,
    });
    const weekly = await report("weekly");
    assert.equal(weekly.fromDay, "2024-10-28");
    assert.equal(weekly.toDay, day);
    assert.equal(weekly.days.length, 7);
    assert.deepEqual(weekly.totals, { ...totals, tasksCompleted: 4 });
    const monthly = await report("monthly");
    assert.equal(monthly.fromDay, "2024-11-01");
    assert.equal(monthly.toDay, "2024-11-30");
    assert.equal(monthly.days.length, 30);
    assert.deepEqual(monthly.totals, { ...totals, tasksCompleted: 5 });
    const foreign = await report("daily", day, other);
    assert.equal(foreign.timezone, "UTC");
    assert.deepEqual(foreign.totals, {
      tasksCompleted: 1,
      habitCheckIns: 0,
      focusSeconds: 3600,
      approvedPlans: 0,
      goalsCompleted: 0,
      milestonesCompleted: 0,
    });
    assert.equal((await request("/analytics/daily?day=" + day)).status, 401);
    assert.equal((await owner("/analytics/daily?day=2024-02-30")).status, 400);
    assert.equal(
      (await owner("/analytics/daily?day=" + day + "&day=" + day)).status,
      400,
    );
    assert.equal(
      (
        await owner("/analytics/rebuild", {
          method: "POST",
          expectedOwner: b.userId,
          body: { period: "daily", day },
        })
      ).status,
      409,
    );

    const source = async () =>
      (
        await pool.query(
          'SELECT to_jsonb(t) AS value FROM "Task" t WHERE "userId" = $1 AND "id" = $2',
          [a.userId, boundary],
        )
      ).rows[0].value;
    const prior = await source();
    const rebuiltDay = await rebuild("daily");
    assert.ok(rebuiltDay.rebuiltAt);
    assert.equal((await report("weekly")).rebuiltAt, null);
    const attempts = await Promise.all([rebuild("weekly"), rebuild("weekly")]);
    for (const result of attempts) {
      assert.deepEqual(result.totals, weekly.totals);
      assert.ok(result.rebuiltAt);
    }
    assert.ok((await report("weekly")).rebuiltAt);
    assert.equal((await report("daily", day, other)).rebuiltAt, null);
    assert.deepEqual(await source(), prior);
    const snapshots = async () =>
      (
        await pool.query(
          `SELECT "tasksCompleted" FROM "ExecutionAnalyticsDay" WHERE "userId" = $1 AND "timezone" = $2
       ORDER BY "day"`,
          [a.userId, timezone],
        )
      ).rows.map(({ tasksCompleted }) => tasksCompleted);
    assert.deepEqual(await snapshots(), [0, 0, 0, 0, 0, 1, 3]);

    assert.equal(
      (await owner("/tasks/" + boundary, { method: "DELETE", version: "1" }))
        .status,
      204,
    );
    assert.equal((await report("daily")).totals.tasksCompleted, 2);
    assert.equal((await snapshots()).at(-1), 3);
    assert.equal((await rebuild("daily")).totals.tasksCompleted, 2);
    assert.equal((await snapshots()).at(-1), 2);
    assert.ok((await source()).deletedAt);

    await pool.query('UPDATE "User" SET "timezone" = $2 WHERE "id" = $1', [
      a.userId,
      "America/St_Johns",
    ]);
    await task(a.userId, "2009-11-01T02:30:00Z");
    await task(a.userId, "2009-11-01T02:31:00Z");
    await task(a.userId, "2009-11-01T03:30:00Z");
    assert.equal(
      (await report("daily", "2009-10-31")).totals.tasksCompleted,
      1,
    );
    assert.equal(
      (await report("daily", "2009-11-01")).totals.tasksCompleted,
      2,
    );
    assert.equal((await report("daily")).rebuiltAt, null);
  },
);

test(
  "manual workouts enforce ownership, metrics, replay, finish chronology, and ordered history",
  { skip: !databaseUrl },
  async (t) => {
    const { request, pool, account } = await fixture(t);
    const a = await account();
    const b = await account();
    const owner = { token: a.token };
    const root = "/workouts/sessions";
    const input = {
      id: randomUUID(),
      title: "Morning work",
      startedAt: "2026-03-13T10:30:00.000+05:30",
    };
    const path = root + "/" + input.id;
    const create = (body = input, options = owner) =>
      request(root, { ...options, method: "POST", body });
    const concurrent = await Promise.all([create(), create()]);
    assert.deepEqual(concurrent.map((r) => r.status).sort(), [200, 201]);
    const session = workoutSessionSchema.parse(
      await data(
        concurrent.find((r) => r.status === 201),
        201,
      ),
    );
    assert.equal(session.startedAt, "2026-03-13T05:00:00.000Z");
    assert.equal(session.status, "IN_PROGRESS");
    assert.equal((await create({ ...input, title: "Different" })).status, 409);
    assert.equal(
      (
        await create({
          ...input,
          id: randomUUID(),
          startedAt: "2026-02-30T05:00:00Z",
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await create({
          ...input,
          id: randomUUID(),
          startedAt: "0000-02-02T05:00:00Z",
        })
      ).status,
      400,
    );

    const push = (body, options = owner) =>
      request(path + "/sets", { ...options, method: "POST", body });
    const finish = (endedAt, options = owner) =>
      request(path + "/finish", {
        ...options,
        method: "POST",
        body: { endedAt },
      });
    const lift = {
      id: randomUUID(),
      exerciseName: "Press",
      reps: 12,
      loadKg: 22.125,
    };
    const timer = {
      id: randomUUID(),
      exerciseName: "Plank",
      durationSeconds: 60,
    };
    assert.equal((await push(lift, { token: b.token })).status, 404);
    assert.equal(
      (await finish("2026-03-13T05:15:00Z", { token: b.token })).status,
      404,
    );
    assert.deepEqual(
      (await data(await request(root, { token: b.token }), 200)).items,
      [],
    );
    await assert.rejects(
      pool.query(
        `INSERT INTO "WorkoutSet" ("userId","sessionId","id","exerciseName","position","reps")
     VALUES ($1,$2,$3,'Foreign',1,10)`,
        [b.userId, input.id, randomUUID()],
      ),
      { code: "23503" },
    );
    assert.equal(
      (await push({ id: randomUUID(), exerciseName: "No metrics" })).status,
      400,
    );
    assert.equal((await push({ ...lift, loadKg: 22.1234 })).status, 400);
    assert.equal((await push({ ...lift, reps: 1001 })).status, 400);
    assert.equal(
      (await push({ ...lift, exerciseName: "Press\0" })).status,
      400,
    );
    assert.equal((await create({ ...input, title: "Session\0" })).status, 400);
    assert.equal(
      (await push({ ...timer, durationSeconds: 86401 })).status,
      400,
    );

    const setOne = workoutSetSchema.parse(await data(await push(lift), 201));
    assert.equal(setOne.loadKg, 22.125);
    assert.equal(setOne.position, 1);
    assert.equal((await push({ ...lift, reps: 10 })).status, 409);
    const repeat = await Promise.all([push(timer), push(timer)]);
    assert.deepEqual(repeat.map((r) => r.status).sort(), [200, 201]);
    const setTwo = workoutSetSchema.parse(
      await data(
        repeat.find((r) => r.status === 201),
        201,
      ),
    );
    assert.equal(setTwo.position, 2);
    assert.equal((await finish("2026-03-13T05:00:00Z")).status, 400);

    const laterInput = {
      id: randomUUID(),
      title: "Second session",
      startedAt: "2026-03-13T07:00:00Z",
    };
    await data(await create(laterInput), 201);
    const lived = await Promise.all([
      finish("2026-03-13T05:15:00Z"),
      finish("2026-03-13T05:15:00+00:00"),
    ]);
    const done = workoutSessionSchema.parse(await data(lived[0], 200));
    assert.deepEqual(await data(lived[1], 200), done);
    assert.equal(done.status, "COMPLETED");
    assert.deepEqual(done.sets, [setOne, setTwo]);
    assert.equal((await finish("2026-03-13T05:20:00Z")).status, 409);
    assert.equal((await push({ ...lift, id: randomUUID() })).status, 409);
    assert.deepEqual(await data(await push(lift), 200), setOne);

    const page = workoutHistorySchema.parse(
      await data(await request(root + "?limit=1", owner), 200),
    );
    assert.deepEqual(
      page.items.map((item) => item.id),
      [laterInput.id],
    );
    assert.ok(page.nextCursor);
    const history = workoutHistorySchema.parse(
      await data(
        await request(root + "?limit=1&cursor=" + page.nextCursor, owner),
        200,
      ),
    );
    assert.deepEqual(history.items, [done]);
    assert.equal(history.nextCursor, null);
    assert.equal((await request(root + "?limit=51", owner)).status, 400);
    assert.equal(
      (await request(root, { ...owner, expectedOwner: b.userId })).status,
      409,
    );
  },
);

test(
  "nutrition snapshots preserve decimal history, versions, account ownership and retries",
  { skip: !databaseUrl },
  async (t) => {
    const { request, pool, account } = await fixture(t);
    const a = await account(),
      b = await account();
    const owner = { token: a.token };
    const foreign = { token: b.token };
    const foods = "/nutrition/foods";
    const meals = "/nutrition/meals";
    const day = "2026-03-13";
    const dayPath = meals + "?day=" + day;
    const recipe = {
      id: randomUUID(),
      title: "Yogurt",
      servingDescription: "One bowl",
      nutrients: {
        energyKcal: 100.125,
        proteinGrams: 3.375,
        carbsGrams: 4.25,
        fatGrams: 1.125,
        fiberGrams: 0.333,
      },
    };
    const foodPath = foods + "/" + recipe.id;
    const createFood = (body = recipe, options = owner) =>
      request(foods, { ...options, method: "POST", body });
    const editFood = (body, options = owner, version = "1") =>
      request(foodPath, { ...options, method: "PATCH", body, version });
    const initial = await Promise.all([createFood(), createFood()]);
    assert.deepEqual(initial.map((r) => r.status).sort(), [200, 201]);
    const food = foodRecordSchema.parse(
      await data(
        initial.find((response) => response.status === 201),
        201,
      ),
    );
    assert.deepEqual(food, { ...recipe, version: "1" });
    assert.equal(
      (await createFood({ ...recipe, title: "different" })).status,
      409,
    );
    assert.equal(
      (
        await createFood({
          ...recipe,
          id: randomUUID(),
          servingDescription: "invalid\0",
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await createFood({
          ...recipe,
          id: randomUUID(),
          nutrients: { ...recipe.nutrients, energyKcal: 0.0001 },
        })
      ).status,
      400,
    );
    assert.equal((await editFood({ title: "Forbidden" }, foreign)).status, 404);
    assert.deepEqual(
      foodHistorySchema.parse(await data(await request(foods, foreign), 200))
        .items,
      [],
    );
    assert.equal(
      (await request(foods, { ...owner, expectedOwner: b.userId })).status,
      409,
    );

    const input = {
      id: randomUUID(),
      foodId: recipe.id,
      day,
      mealType: "LUNCH",
      servings: 1.125,
    };
    const post = (body = input, options = owner) =>
      request(meals, { ...options, method: "POST", body });
    assert.equal((await post(input, foreign)).status, 404);
    await assert.rejects(
      pool.query(
        `INSERT INTO "NutritionMeal" ("userId","id","foodId","day","mealType","servings","title","servingDescription",
          "energyKcal","proteinGrams","carbsGrams","fatGrams","fiberGrams")
      VALUES ($1,$2,$3,$4,'LUNCH',1,'foreign','bowl',1,1,1,1,1)`,
        [b.userId, randomUUID(), recipe.id, day],
      ),
      { code: "23503" },
    );
    assert.equal((await post({ ...input, day: "2026-02-30" })).status, 400);
    assert.equal((await post({ ...input, servings: 0.0001 })).status, 400);
    assert.equal((await post({ ...input, mealType: "UNKNOWN" })).status, 400);
    const duplicate = await Promise.all([post(), post()]);
    assert.deepEqual(duplicate.map((r) => r.status).sort(), [200, 201]);
    const original = mealRecordSchema.parse(
      await data(
        duplicate.find((response) => response.status === 201),
        201,
      ),
    );
    assert.deepEqual(original.totals, {
      energyKcal: 112.640625,
      proteinGrams: 3.796875,
      carbsGrams: 4.78125,
      fatGrams: 1.265625,
      fiberGrams: 0.374625,
    });
    assert.equal((await post({ ...input, servings: 1.5 })).status, 409);
    const empty = nutritionDayRecordSchema.parse(
      await data(await request(dayPath, foreign), 200),
    );
    assert.deepEqual(empty.items, []);
    assert.deepEqual(Object.values(empty.totals), [0, 0, 0, 0, 0]);

    const changes = {
      title: "New yogurt",
      servingDescription: "Large bowl",
      nutrients: { ...recipe.nutrients, energyKcal: 200.5, fiberGrams: 1.5 },
    };
    const edited = foodRecordSchema.parse(
      await data(await editFood(changes), 200),
    );
    assert.equal(edited.version, "2");
    const stale = await data(await editFood({ title: "stale" }), 409);
    assert.deepEqual(stale.details, { currentVersion: "2" });
    assert.deepEqual(await data(await createFood(), 200), edited);
    assert.deepEqual(await data(await post(), 200), original);
    const current = mealRecordSchema.parse(
      await data(
        await post({
          ...input,
          id: randomUUID(),
          mealType: "BREAKFAST",
          servings: 0.25,
        }),
        201,
      ),
    );
    assert.equal(current.snapshot.title, changes.title);
    assert.equal(
      current.snapshot.servingDescription,
      changes.servingDescription,
    );
    const record = nutritionDayRecordSchema.parse(
      await data(await request(dayPath, owner), 200),
    );
    assert.deepEqual(record.items, [current, original]);
    assert.equal(record.totals.energyKcal, 162.765625);
    assert.equal(record.totals.fiberGrams, 0.749625);

    const remove = (options = owner, version = "1") =>
      request(meals + "/" + original.id, {
        ...options,
        method: "DELETE",
        version,
      });
    assert.equal((await remove(foreign)).status, 404);
    assert.equal((await remove(owner, "2")).status, 409);
    assert.equal((await remove()).status, 204);
    assert.equal((await remove()).status, 204);
    assert.equal((await post()).status, 404);
    const remaining = nutritionDayRecordSchema.parse(
      await data(await request(dayPath, owner), 200),
    );
    assert.deepEqual(remaining.items, [current]);
    assert.deepEqual(remaining.totals, current.totals);
  },
);

test(
  "water and sleep logs preserve source instants, local days, elapsed DST duration and private retries",
  { skip: !databaseUrl },
  async (t) => {
    const { request, account } = await fixture(t);
    const a = await account(),
      b = await account();
    const owner = { token: a.token };
    const foreign = { token: b.token };
    await data(
      await request("/me", {
        ...owner,
        method: "PATCH",
        body: { step: "name", displayName: "Health owner" },
      }),
      200,
    );
    await data(
      await request("/me", {
        ...owner,
        method: "PATCH",
        body: { step: "timezone", timezone: "America/New_York" },
      }),
      200,
    );
    const water = "/health/water",
      sleep = "/health/sleep";
    const day = "2026-03-08",
      prior = "2026-03-07",
      next = "2026-03-09";
    const post = (root, body, options = owner) =>
      request(root, { ...options, method: "POST", body });
    const list = (root, date, options = owner) =>
      request(root + "?day=" + date, options);
    const remove = (root, id, version = "1", options = owner) =>
      request(root + "/" + id, { ...options, method: "DELETE", version });
    const waterInput = {
      id: randomUUID(),
      milliliters: 250,
      loggedAt: "2026-03-08T00:00:00-05:00",
    };
    const duplicate = await Promise.all([
      post(water, waterInput),
      post(water, waterInput),
    ]);
    assert.deepEqual(
      duplicate.map((response) => response.status).sort(),
      [200, 201],
    );
    const first = waterRecordSchema.parse(
      await data(
        duplicate.find((response) => response.status === 201),
        201,
      ),
    );
    assert.equal(first.loggedAt, "2026-03-08T05:00:00.000Z");
    assert.deepEqual(
      await data(
        await post(water, { ...waterInput, loggedAt: first.loggedAt }),
        200,
      ),
      first,
    );
    assert.equal(
      (await post(water, { ...waterInput, milliliters: 251 })).status,
      409,
    );
    assert.equal(
      (await post(water, { ...waterInput, id: randomUUID(), milliliters: 0 }))
        .status,
      400,
    );
    assert.equal(
      (
        await post(water, {
          ...waterInput,
          id: randomUUID(),
          milliliters: 150.5,
        })
      ).status,
      400,
    );

    const justBefore = waterRecordSchema.parse(
      await data(
        await post(water, {
          id: randomUUID(),
          milliliters: 125,
          loggedAt: "2026-03-08T04:59:59.999Z",
        }),
        201,
      ),
    );
    const last = waterRecordSchema.parse(
      await data(
        await post(water, {
          id: randomUUID(),
          milliliters: 200,
          loggedAt: "2026-03-09T03:59:59.999Z",
        }),
        201,
      ),
    );
    const following = waterRecordSchema.parse(
      await data(
        await post(water, {
          id: randomUUID(),
          milliliters: 300,
          loggedAt: "2026-03-09T04:00:00.000Z",
        }),
        201,
      ),
    );
    assert.deepEqual(
      waterDayRecordSchema.parse(await data(await list(water, prior), 200)),
      { day: prior, items: [justBefore], totalMilliliters: 125 },
    );
    assert.deepEqual(
      waterDayRecordSchema.parse(await data(await list(water, day), 200)),
      { day, items: [last, first], totalMilliliters: 450 },
    );
    assert.deepEqual(
      waterDayRecordSchema.parse(await data(await list(water, next), 200)),
      { day: next, items: [following], totalMilliliters: 300 },
    );
    const utc = waterRecordSchema.parse(
      await data(
        await post(
          water,
          {
            id: randomUUID(),
            milliliters: 500,
            loggedAt: justBefore.loggedAt,
          },
          foreign,
        ),
        201,
      ),
    );
    assert.deepEqual(await data(await list(water, day, foreign), 200), {
      day,
      items: [utc],
      totalMilliliters: 500,
    });
    assert.deepEqual(await data(await list(water, prior, foreign), 200), {
      day: prior,
      items: [],
      totalMilliliters: 0,
    });
    assert.equal((await list(water, "2026-02-30")).status, 400);
    assert.equal(
      (await list(water, day, { ...owner, expectedOwner: b.userId })).status,
      409,
    );

    const night = {
      id: randomUUID(),
      startedAt: "2026-03-07T23:30:00-05:00",
      endedAt: "2026-03-08T07:30:00-04:00",
    };
    const nightRecord = sleepRecordSchema.parse(
      await data(await post(sleep, night), 201),
    );
    assert.equal(nightRecord.durationSeconds, 7 * 3600);
    assert.deepEqual(await data(await post(sleep, night), 200), nightRecord);
    assert.equal(
      (await post(sleep, { ...night, endedAt: "2026-03-08T08:00:00-04:00" }))
        .status,
      409,
    );
    assert.equal(
      (
        await post(sleep, {
          ...night,
          id: randomUUID(),
          endedAt: night.startedAt,
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await post(sleep, {
          id: randomUUID(),
          startedAt: "2026-03-08T00:00:00.000Z",
          endedAt: "2026-03-08T00:00:00.999Z",
        })
      ).status,
      400,
    );
    const morning = sleepRecordSchema.parse(
      await data(
        await post(sleep, {
          id: randomUUID(),
          startedAt: "2026-03-09T03:00:00Z",
          endedAt: "2026-03-09T04:00:00Z",
        }),
        201,
      ),
    );
    assert.deepEqual(
      sleepDayRecordSchema.parse(await data(await list(sleep, prior), 200)),
      { day: prior, items: [], totalSeconds: 0 },
    );
    assert.deepEqual(
      sleepDayRecordSchema.parse(await data(await list(sleep, day), 200)),
      { day, items: [nightRecord], totalSeconds: 7 * 3600 },
    );
    assert.deepEqual(
      sleepDayRecordSchema.parse(await data(await list(sleep, next), 200)),
      { day: next, items: [morning], totalSeconds: 3600 },
    );
    assert.deepEqual(
      sleepDayRecordSchema.parse(
        await data(await list(sleep, day, foreign), 200),
      ),
      { day, items: [], totalSeconds: 0 },
    );
    assert.equal((await remove(sleep, night.id, "1", foreign)).status, 404);
    assert.equal((await remove(water, first.id, "1", foreign)).status, 404);
    assert.equal((await remove(water, first.id, "2")).status, 409);
    assert.equal((await remove(water, first.id)).status, 204);
    assert.equal((await remove(water, first.id)).status, 204);
    assert.equal((await post(water, waterInput)).status, 404);
    assert.equal((await remove(sleep, night.id)).status, 204);
    assert.equal((await remove(sleep, night.id)).status, 204);
    assert.deepEqual(await data(await list(water, day), 200), {
      day,
      items: [last],
      totalMilliliters: 200,
    });
    assert.deepEqual(await data(await list(sleep, day), 200), {
      day,
      items: [],
      totalSeconds: 0,
    });
  },
);

test(
  "body measurements maintain canonical units, local range ordering, exact delta and private retries",
  { skip: !databaseUrl },
  async (t) => {
    const { request, account } = await fixture(t);
    const a = await account(),
      b = await account();
    const owner = { token: a.token },
      foreign = { token: b.token };
    await data(
      await request("/me", {
        ...owner,
        method: "PATCH",
        body: { step: "name", displayName: "Measurement fixture" },
      }),
      200,
    );
    await data(
      await request("/me", {
        ...owner,
        method: "PATCH",
        body: { step: "timezone", timezone: "America/St_Johns" },
      }),
      200,
    );
    const route = "/health/body-measurements";
    const post = (body, options = owner) =>
      request(route, { ...options, method: "POST", body });
    const result = (options, kind, from, to) =>
      request(route + "?" + new URLSearchParams({ kind, from, to }), options);
    const add = async (value, measuredAt, kind = "WEIGHT", options = owner) =>
      bodyMeasurementRecordSchema.parse(
        await data(
          await post({ id: randomUUID(), kind, value, measuredAt }, options),
          201,
        ),
      );

    const prior = await add(72.455, "2009-11-01T02:29:59.999Z");
    const input = {
      id: randomUUID(),
      kind: "WEIGHT",
      value: 72.315,
      measuredAt: "2009-11-01T00:00:30-02:30",
    };
    const retry = await Promise.all([post(input), post(input)]);
    assert.deepEqual(retry.map((r) => r.status).sort(), [200, 201]);
    const first = bodyMeasurementRecordSchema.parse(
      await data(
        retry.find((r) => r.status === 201),
        201,
      ),
    );
    assert.equal(first.unit, "kg");
    assert.equal(first.measuredAt, "2009-11-01T02:30:30.000Z");
    assert.deepEqual(
      await data(await post({ ...input, measuredAt: first.measuredAt }), 200),
      first,
    );
    assert.equal((await post({ ...input, value: 72.316 })).status, 409);

    const interleaved = await add(72.25, "2009-11-01T03:00:00Z");
    const latest = await add(71.999, "2009-11-01T03:30:00Z");
    await add(70.25, "2009-11-02T03:30:00Z");
    const waist = await add(84.25, "2009-11-01T04:30:00Z", "WAIST");
    const fat = await add(100, "2009-11-01T04:30:00Z", "BODY_FAT");
    const other = await add(73.1, "2009-11-01T03:30:00Z", "WEIGHT", foreign);
    assert.equal(waist.unit, "cm");
    assert.equal(fat.unit, "%");
    for (const criteria of [
      { value: 0 },
      { value: 1000.001 },
      { value: 1.0001 },
      { kind: "BODY_FAT", value: 100.001 },
      { kind: "OTHER" },
      { measuredAt: "2009-11-01" },
    ]) {
      assert.equal(
        (await post({ ...input, id: randomUUID(), ...criteria })).status,
        400,
      );
    }

    const from = "2009-10-31",
      to = "2009-11-01";
    const day = bodyMeasurementHistorySchema.parse(
      await data(await result(owner, "WEIGHT", to, to), 200),
    );
    assert.deepEqual(day, {
      kind: "WEIGHT",
      unit: "kg",
      from: to,
      to,
      items: [first, latest],
      change: -0.316,
    });
    const history = bodyMeasurementHistorySchema.parse(
      await data(await result(owner, "WEIGHT", from, to), 200),
    );
    assert.deepEqual(history.items, [prior, first, interleaved, latest]);
    assert.equal(history.change, -0.456);

    for (const [kind, single] of [
      ["WAIST", waist],
      ["BODY_FAT", fat],
    ]) {
      const reading = bodyMeasurementHistorySchema.parse(
        await data(await result(owner, kind, from, to), 200),
      );
      assert.deepEqual(reading.items, [single]);
      assert.equal(reading.change, null);
    }
    const otherHistory = bodyMeasurementHistorySchema.parse(
      await data(await result(foreign, "WEIGHT", from, to), 200),
    );
    assert.deepEqual(otherHistory.items, [other]);
    assert.equal(otherHistory.change, null);
    assert.equal(
      (await result({ ...owner, expectedOwner: b.userId }, "WEIGHT", from, to))
        .status,
      409,
    );
    assert.equal((await result(owner, "WEIGHT", to, from)).status, 400);
    assert.equal(
      (await result(owner, "WEIGHT", "2026-01-01", "2026-04-03")).status,
      200,
    );
    assert.equal(
      (await result(owner, "WEIGHT", "2026-01-01", "2026-04-04")).status,
      400,
    );
    assert.equal(
      (await result(owner, "WEIGHT", "2026-02-30", "2026-03-04")).status,
      400,
    );

    const remove = (options = owner, version = "1") =>
      request(route + "/" + first.id, {
        ...options,
        method: "DELETE",
        version,
      });
    assert.equal((await remove(foreign)).status, 404);
    assert.equal((await remove(owner, "2")).status, 409);
    assert.equal((await remove()).status, 204);
    assert.equal((await remove()).status, 204);
    assert.equal((await post(input)).status, 404);
    const remaining = bodyMeasurementHistorySchema.parse(
      await data(await result(owner, "WEIGHT", to, to), 200),
    );
    assert.deepEqual(remaining.items, [latest]);
    assert.equal(remaining.change, null);
  },
);

test("health provider fixtures fail closed in production and reject impossible Apple read-denial fixtures", async () => {
  const { readHealthProviderFixtures } =
    await import("../dist/health/providers.js");
  const env = {
    HEALTH_APPLE_HEALTHKIT_FIXTURE: "true",
    HEALTH_ANDROID_HEALTH_CONNECT_FIXTURE: "true",
    HEALTH_ANDROID_HEALTH_CONNECT_FIXTURE_STATE: "DENIED",
  };
  assert.deepEqual(
    readHealthProviderFixtures({ ...env, NODE_ENV: "production" }),
    {},
  );
  assert.deepEqual(readHealthProviderFixtures({}), {});
  assert.deepEqual(readHealthProviderFixtures(env), {
    APPLE_HEALTHKIT: "AVAILABLE",
    ANDROID_HEALTH_CONNECT: "DENIED",
  });
  assert.throws(() =>
    readHealthProviderFixtures({
      ...env,
      HEALTH_APPLE_HEALTHKIT_FIXTURE_STATE: "DENIED",
    }),
  );
});

test(
  "unconfigured or explicitly unavailable health providers do not accept app consent",
  { skip: !databaseUrl },
  async (t) => {
    const { request, pool, account } = await fixture(t, {
      HEALTH_APPLE_HEALTHKIT_FIXTURE: "",
      HEALTH_ANDROID_HEALTH_CONNECT_FIXTURE: "true",
      HEALTH_ANDROID_HEALTH_CONNECT_FIXTURE_STATE: "UNAVAILABLE",
    });
    const { token, userId } = await account();
    const owner = { token };
    await pool.query(
      'UPDATE "Device" SET "healthPlatform" = \'ANDROID\' WHERE "userId" = $1',
      [userId],
    );
    const root = "/health/providers";
    const dataFor = (provider) => root + "/" + provider + "/consent";
    const result = await request(root, owner);
    assert.equal(result.headers.get("cache-control"), "no-store");
    const { providers } = healthProviderCapabilitiesSchema.parse(
      await data(result, 200),
    );
    assert.deepEqual(
      providers.map((provider) => [
        provider.availability,
        provider.osReadPermission,
        provider.importEnabled,
      ]),
      [
        ["DISABLED", "NOT_OBSERVABLE", false],
        ["FIXTURE_UNAVAILABLE", "NOT_CHECKED", false],
      ],
    );
    for (const { provider } of providers) {
      assert.equal(
        (
          await request(dataFor(provider), {
            ...owner,
            method: "PUT",
            body: { version: "0", scopes: ["SLEEP"] },
          })
        ).status,
        409,
      );
    }
    assert.equal((await request(root)).status, 401);
  },
);

test(
  "health provider consent distinguishes OS permissions and enforces revisions, platform and ownership",
  { skip: !databaseUrl },
  async (t) => {
    const { request, pool, account } = await fixture(t, {
      HEALTH_APPLE_HEALTHKIT_FIXTURE: "true",
      HEALTH_APPLE_HEALTHKIT_FIXTURE_STATE: "AVAILABLE",
      HEALTH_ANDROID_HEALTH_CONNECT_FIXTURE: "true",
      HEALTH_ANDROID_HEALTH_CONNECT_FIXTURE_STATE: "DENIED",
    });
    const a = await account(),
      b = await account(),
      web = await account("WEB"),
      desktop = await account("DESKTOP");
    const owner = { token: a.token },
      android = { token: b.token };
    const root = "/health/providers";
    const apple = "APPLE_HEALTHKIT",
      google = "ANDROID_HEALTH_CONNECT";
    const update = (options, provider, version, scopes) =>
      request(root + "/" + provider + "/consent", {
        ...options,
        method: "PUT",
        body: { version, scopes },
      });
    const reads = async (options) =>
      healthProviderCapabilitiesSchema.parse(
        await data(await request(root, options), 200),
      ).providers;
    const unbound = await reads(owner);
    assert.ok(
      unbound.every((item) => item.availability === "PLATFORM_UNSUPPORTED"),
    );
    assert.equal((await update(owner, apple, "0", ["WEIGHT"])).status, 409);
    for (const [userId, platform] of [
      [a.userId, "IOS"],
      [b.userId, "ANDROID"],
    ]) {
      await pool.query(
        'UPDATE "Device" SET "healthPlatform"=$2 WHERE "userId"=$1',
        [userId, platform],
      );
    }
    await assert.rejects(
      pool.query(
        'UPDATE "Device" SET "healthPlatform"=\'IOS\' WHERE "userId"=$1',
        [web.userId],
      ),
      { code: "23514" },
    );
    assert.equal(
      (
        await update(
          { cookie: web.cookie, requestOrigin: origin },
          apple,
          "0",
          ["SLEEP"],
        )
      ).status,
      409,
    );
    assert.equal(
      (await update({ token: desktop.token }, apple, "0", ["SLEEP"])).status,
      409,
    );
    assert.equal((await update(owner, google, "0", ["SLEEP"])).status, 409);
    assert.equal((await update(android, apple, "0", ["SLEEP"])).status, 409);
    assert.equal((await update(owner, apple, "0", ["HEART_RATE"])).status, 400);
    assert.equal(
      (await update(owner, apple, "0", ["SLEEP", "SLEEP"])).status,
      400,
    );
    assert.equal((await update(owner, apple, "092", ["SLEEP"])).status, 400);
    assert.equal(
      (await update(owner, apple, "9223372036854775808", ["SLEEP"])).status,
      400,
    );
    assert.equal(
      (
        await update({ ...owner, expectedOwner: b.userId }, apple, "0", [
          "SLEEP",
        ])
      ).status,
      409,
    );
    assert.equal(
      (
        await request(root + "/" + apple + "/consent", {
          ...owner,
          method: "PUT",
          body: { version: "0", scopes: ["SLEEP"], deviceId: randomUUID() },
        })
      ).status,
      400,
    );

    const androidConsent = healthProviderCapabilitySchema.parse(
      await data(
        await update(android, google, "0", ["BODY_FAT", "SLEEP"]),
        200,
      ),
    );
    assert.equal(androidConsent.availability, "FIXTURE_AVAILABLE");
    assert.equal(androidConsent.osReadPermission, "FIXTURE_DENIED");
    assert.equal(androidConsent.importEnabled, false);
    assert.deepEqual(androidConsent.consent, {
      version: "1",
      scopes: ["SLEEP", "BODY_FAT"],
    });

    const grant = healthProviderCapabilitySchema.parse(
      await data(await update(owner, apple, "0", ["WEIGHT"]), 200),
    );
    assert.equal(grant.osReadPermission, "NOT_OBSERVABLE");
    assert.equal(grant.importEnabled, false);
    assert.deepEqual(grant.consent, { version: "1", scopes: ["WEIGHT"] });
    assert.deepEqual(
      (await reads(android)).find((item) => item.provider === apple).consent,
      { version: "0", scopes: [] },
    );

    const accountEmail = await pool.query(
      'SELECT "email" FROM "User" WHERE "id"=$1',
      [a.userId],
    );
    const otherDevice = await data(
      await request("/auth/login", {
        method: "POST",
        body: {
          email: accountEmail.rows[0].email,
          password: "almostflow execution password",
          device: { platform: "MOBILE" },
        },
      }),
      200,
    );
    const otherSession = { token: otherDevice.accessToken };
    assert.ok(
      (await reads(otherSession)).every((item) => item.consent.version === "0"),
    );
    assert.equal((await update(otherSession, apple, "1", [])).status, 409);
    const device = await pool.query(
      'SELECT "id" FROM "Device" WHERE "userId"=$1 AND "healthPlatform"=\'IOS\'',
      [a.userId],
    );
    await assert.rejects(
      pool.query(
        `INSERT INTO "HealthProviderConsent" ("userId","deviceId","provider")
     VALUES ($1,$2,'APPLE_HEALTHKIT')`,
        [b.userId, device.rows[0].id],
      ),
      { code: "23503" },
    );

    const raced = await Promise.all([
      update(owner, apple, "1", []),
      update(owner, apple, "1", ["SLEEP", "WEIGHT"]),
    ]);
    assert.deepEqual(
      raced.map((response) => response.status).sort(),
      [200, 409],
    );
    const anticipated = await reads(owner);
    const accepted = anticipated.find(
      (item) => item.provider === apple,
    ).consent;
    assert.equal(accepted.version, "2");
    const cleared = accepted.scopes.length
      ? (await data(await update(owner, apple, accepted.version, []), 200))
          .consent
      : accepted;
    assert.deepEqual(cleared.scopes, []);
    const stale = await data(await update(owner, apple, "1", ["WEIGHT"]), 409);
    assert.equal(stale.code, "VERSION_CONFLICT");
    assert.equal(stale.details.currentVersion, cleared.version);
    assert.equal((await update(owner, apple, "1", [])).status, 409);

    const renewed = await data(
      await update(owner, apple, cleared.version, ["SLEEP"]),
      200,
    );
    await pool.query(
      'UPDATE "Device" SET "healthPlatform"=NULL WHERE "id"=$1',
      [device.rows[0].id],
    );
    assert.equal(
      (await update(owner, apple, renewed.consent.version, ["WEIGHT"])).status,
      409,
    );
    const revoked = await data(
      await update(owner, apple, renewed.consent.version, []),
      200,
    );
    assert.deepEqual(revoked.consent.scopes, []);
    assert.equal(revoked.availability, "PLATFORM_UNSUPPORTED");
    assert.equal(revoked.importEnabled, false);
  },
);

test(
  "notes are private, revisions immutable, and restoration appends to history",
  { skip: !databaseUrl },
  async (t) => {
    const { request, pool, account } = await fixture(t);
    const a = await account(),
      b = await account();
    const owner = { token: a.token },
      foreign = { token: b.token };
    const input = {
      id: randomUUID(),
      title: "  Field notes  ",
      body: "<b>Literal text</b>\nSecond line.",
    };
    const note = "/notes/" + input.id;
    const make = (body = input, options = owner) =>
      request("/notes", { ...options, method: "POST", body });
    const patch = (body, version = "1", options = owner) =>
      request(note, { ...options, method: "PATCH", body, version });
    const restore = (source, version, options = owner) =>
      request(note + "/versions/" + source + "/restore", {
        ...options,
        method: "POST",
        version,
      });
    const remove = (version, options = owner) =>
      request(note, { ...options, method: "DELETE", version });

    const writes = await Promise.all([make(), make()]);
    assert.deepEqual(
      writes.map((response) => response.status).sort(),
      [200, 201],
    );
    const first = noteRecordSchema.parse(
      await data(
        writes.find((response) => response.status === 201),
        201,
      ),
    );
    assert.equal(first.title, "Field notes");
    assert.equal(first.body, input.body);
    assert.equal(first.version, "1");
    assert.deepEqual(
      await data(
        writes.find((response) => response.status === 200),
        200,
      ),
      first,
    );
    assert.equal((await make({ ...input, body: "Different" })).status, 409);
    for (const body of ["x".repeat(16001), "x\0", "\ud800"]) {
      assert.equal(
        (await make({ ...input, id: randomUUID(), body })).status,
        400,
      );
    }
    const detail = await request(note, owner);
    assert.equal(detail.headers.get("cache-control"), "no-store");
    assert.deepEqual(await data(detail, 200), first);
    assert.deepEqual(
      notesPageSchema.parse(await data(await request("/notes", foreign), 200)),
      { items: [], nextCursor: null },
    );
    assert.equal((await request(note, foreign)).status, 404);
    assert.equal((await request(note + "/versions", foreign)).status, 404);
    assert.equal(
      (await request(note, { ...owner, expectedOwner: b.userId })).status,
      409,
    );
    assert.equal((await patch({ body: "Other" }, "1", foreign)).status, 404);
    assert.equal((await remove("1", foreign)).status, 404);
    assert.equal((await restore("1", "1", foreign)).status, 404);
    await assert.rejects(
      pool.query(
        `INSERT INTO "NoteRevision" ("userId","noteId","version","title","body","savedAt")
      VALUES ($1,$2,1,'Foreign','foreign',CURRENT_TIMESTAMP)`,
        [b.userId, input.id],
      ),
      { code: "23503" },
    );
    await assert.rejects(
      pool.query(
        'UPDATE "NoteRevision" SET "body"=\'external edit\' WHERE "userId"=$1 AND "noteId"=$2 AND "version"=1',
        [a.userId, input.id],
      ),
      { code: "23514" },
    );

    assert.equal(
      (await patch({ title: "No expected version" }, null)).status,
      428,
    );
    const races = await Promise.all([
      patch({ body: "Changed content" }),
      patch({ title: "Renamed" }),
    ]);
    assert.deepEqual(
      races.map((response) => response.status).sort(),
      [200, 409],
    );
    const changed = noteRecordSchema.parse(
      await data(
        races.find((response) => response.status === 200),
        200,
      ),
    );
    const stale = await data(
      races.find((response) => response.status === 409),
      409,
    );
    assert.deepEqual(stale.details, { currentVersion: "2" });
    assert.deepEqual(await data(await make(), 200), changed);
    assert.equal((await restore("2", "2")).status, 409);
    assert.equal((await restore("99", "2")).status, 404);
    assert.equal((await restore("1", "1")).status, 409);
    const restored = noteRecordSchema.parse(
      await data(await restore("1", "2"), 200),
    );
    assert.equal(restored.version, "3");
    assert.equal(restored.title, first.title);
    assert.equal(restored.body, first.body);

    const page = noteHistorySchema.parse(
      await data(await request(note + "/versions?limit=1", owner), 200),
    );
    assert.deepEqual(
      page.items.map(({ version, restoredFromVersion }) => [
        version,
        restoredFromVersion,
      ]),
      [["3", "1"]],
    );
    assert.ok(page.nextCursor);
    const past = noteHistorySchema.parse(
      await data(
        await request(note + "/versions?cursor=" + page.nextCursor, owner),
        200,
      ),
    );
    assert.deepEqual(
      past.items.map(({ version, title, body, restoredFromVersion }) => [
        version,
        title,
        body,
        restoredFromVersion,
      ]),
      [
        ["2", changed.title, changed.body, null],
        ["1", first.title, first.body, null],
      ],
    );
    assert.equal(
      (await request(note + "/versions?limit=21", owner)).status,
      400,
    );
    assert.equal(
      (await request(note + "/versions?cursor=bogus", owner)).status,
      400,
    );

    await delay(5);
    const separate = await data(
      await make({ ...input, id: randomUUID(), title: "Newest", body: "" }),
      201,
    );
    const listed = notesPageSchema.parse(
      await data(await request("/notes?limit=1", owner), 200),
    );
    assert.deepEqual(
      listed.items.map(({ id }) => id),
      [separate.id],
    );
    assert.equal("body" in listed.items[0], false);
    const listRest = notesPageSchema.parse(
      await data(
        await request("/notes?cursor=" + listed.nextCursor, owner),
        200,
      ),
    );
    assert.deepEqual(
      listRest.items.map(({ id }) => id),
      [input.id],
    );
    assert.equal((await remove("2")).status, 409);
    assert.equal((await remove("3")).status, 204);
    assert.equal((await remove("3")).status, 204);
    assert.equal((await request(note, owner)).status, 404);
    assert.equal((await request(note + "/versions", owner)).status, 404);
    assert.equal((await make()).status, 404);
    const retained = await pool.query(
      'SELECT "version" FROM "NoteRevision" WHERE "userId"=$1 AND "noteId"=$2 ORDER BY "version"',
      [a.userId, input.id],
    );
    assert.deepEqual(
      retained.rows.map(({ version }) => version),
      ["1", "2", "3"],
    );
  },
);

test(
  "collections isolate membership and retain notes and revisions on deletion",
  { skip: !databaseUrl },
  async (t) => {
    const { request, account } = await fixture(t);
    const owner = { token: (await account()).token };
    const foreign = { token: (await account()).token };
    const noteId = randomUUID();
    const foreignId = randomUUID();
    for (const [id, credentials] of [
      [noteId, owner],
      [foreignId, foreign],
    ]) {
      await data(
        await request("/notes", {
          ...credentials,
          method: "POST",
          body: { id, title: "Note", body: "Keep this." },
        }),
        201,
      );
    }
    const input = { id: randomUUID(), title: "Reference" };
    const collection = "/collections/" + input.id;
    const members = collection + "/notes";
    const create = () =>
      request("/collections", { ...owner, method: "POST", body: input });
    const first = await data(await create(), 201);
    assert.deepEqual(await data(await create(), 200), first);
    assert.equal(first.noteCount, 0);
    assert.equal((await request(members, foreign)).status, 404);
    assert.equal(
      (await request(members + "/" + foreignId, { ...owner, method: "PUT" }))
        .status,
      404,
    );
    for (const method of ["PUT", "PUT", "DELETE", "PUT"]) {
      assert.equal(
        (await request(members + "/" + noteId, { ...owner, method })).status,
        204,
      );
    }
    const linked = await data(await request(members, owner), 200);
    assert.deepEqual(
      linked.items.map((note) => note.id),
      [noteId],
    );
    const rename = () =>
      request(collection, {
        ...owner,
        method: "PATCH",
        version: "1",
        body: { title: "Research" },
      });
    assert.equal((await data(await rename(), 200)).noteCount, 1);
    assert.equal((await rename()).status, 409);
    const remove = () =>
      request(collection, { ...owner, method: "DELETE", version: "2" });
    assert.equal((await remove()).status, 204);
    assert.equal((await remove()).status, 204);
    assert.equal((await request(members, owner)).status, 404);
    assert.equal(
      (await data(await request("/notes/" + noteId, owner), 200)).body,
      "Keep this.",
    );
    assert.equal(
      (await data(await request("/notes/" + noteId + "/versions", owner), 200))
        .items.length,
      1,
    );
  },
);

test(
  "private attachments bound bytes, replay writes, isolate downloads and remove objects",
  { skip: !databaseUrl },
  async (t) => {
    const { request, account, pool } = await fixture(t);
    const a = await account();
    const b = await account();
    const owner = { token: a.token, expectedOwner: a.userId };
    const foreign = { token: b.token, expectedOwner: b.userId };
    const noteId = randomUUID();
    const note = "/notes/" + noteId;
    const attachments = note + "/attachments";
    const id = randomUUID();
    const item = attachments + "/" + id;
    const bytes = Buffer.alloc(130_000);
    Buffer.from("%PDF-1.7").copy(bytes);
    const fileName = "Notes (résumé).pdf";
    const header = {
      "content-type": "application/pdf",
      "x-file-name": encodeURIComponent(fileName),
    };
    const put = (path, rawBody = bytes, headers = header, auth = owner) =>
      request(path, { ...auth, rawBody, headers, method: "PUT" });

    await data(
      await request("/notes", {
        ...owner,
        method: "POST",
        body: { id: noteId, title: "Attachments", body: "" },
      }),
      201,
    );
    const preflight = await request(item, {
      method: "OPTIONS",
      headers: {
        origin,
        "access-control-request-method": "PUT",
        "access-control-request-headers":
          "content-type,x-file-name,x-almostflow-account",
      },
    });
    assert.equal(preflight.status, 204);
    assert.match(
      preflight.headers.get("access-control-allow-methods"),
      /\bPUT\b/,
    );
    assert.match(
      preflight.headers.get("access-control-allow-headers"),
      /\bx-file-name\b/,
    );
    assert.deepEqual(await data(await request(attachments, owner), 200), {
      items: [],
    });
    assert.equal((await put(item, Buffer.from("unknown"))).status, 415);
    assert.equal(
      (await put(item, Buffer.alloc(5 * 1024 * 1024 + 1))).status,
      413,
    );
    assert.equal(
      (await put(item, bytes, { ...header, "x-file-name": "%0D%0Afile.pdf" }))
        .status,
      400,
    );
    assert.equal((await put(item, bytes, header, foreign)).status, 404);

    const uploads = await Promise.all([put(item), put(item)]);
    assert.deepEqual(uploads.map(({ status }) => status).sort(), [200, 201]);
    const first = await data(
      uploads.find(({ status }) => status === 201),
      201,
    );
    assert.deepEqual(
      await data(
        uploads.find(({ status }) => status === 200),
        200,
      ),
      first,
    );
    assert.equal(first.fileName, fileName);
    assert.equal(first.sizeBytes, bytes.length);
    assert.equal((await put(item, Buffer.from("%PDF-2.0"))).status, 409);
    assert.deepEqual(await data(await request(attachments, owner), 200), {
      items: [first],
    });
    for (const path of [attachments, item]) {
      assert.equal((await request(path, foreign)).status, 404);
    }
    assert.equal(
      (await request(item, { ...foreign, method: "DELETE" })).status,
      404,
    );
    const file = await request(item, owner);
    assert.equal(file.status, 200);
    assert.equal(file.headers.get("content-type"), "application/pdf");
    assert.equal(file.headers.get("cache-control"), "private, no-store");
    assert.equal(file.headers.get("x-content-type-options"), "nosniff");
    assert.match(
      file.headers.get("content-disposition"),
      /^attachment;.*filename\*=UTF-8''Notes/,
    );
    assert.deepEqual(Buffer.from(await file.arrayBuffer()), bytes);

    const objectCount = async () =>
      (
        await pool.query(
          'SELECT COUNT(*)::int AS count FROM "NoteAttachmentFixtureObject" WHERE "userId"=$1 AND "noteId"=$2',
          [a.userId, noteId],
        )
      ).rows[0].count;
    assert.equal(await objectCount(), 1);
    for (let attempt = 0; attempt < 2; attempt++) {
      assert.equal(
        (await request(item, { ...owner, method: "DELETE" })).status,
        204,
      );
    }
    assert.equal((await request(item, owner)).status, 404);
    assert.equal((await put(item)).status, 404);
    assert.equal(await objectCount(), 0);

    const blockedId = randomUUID();
    const blocked = attachments + "/" + blockedId;
    await pool.query(
      `ALTER TABLE "NoteAttachmentFixtureObject" ADD CONSTRAINT "reject_fixture_payload"
       CHECK ("attachmentId" <> '${blockedId}'::uuid)`,
    );
    try {
      assert.equal((await put(blocked)).status, 500);
      assert.deepEqual(await data(await request(attachments, owner), 200), {
        items: [],
      });
      assert.equal(await objectCount(), 0);
    } finally {
      await pool.query(
        'ALTER TABLE "NoteAttachmentFixtureObject" DROP CONSTRAINT "reject_fixture_payload"',
      );
    }
    assert.equal((await put(blocked)).status, 201);

    const sample = Buffer.from("%PDF-2.0");
    for (let count = 1; count < 20; count++) {
      assert.equal(
        (await put(attachments + "/" + randomUUID(), sample)).status,
        201,
      );
    }
    assert.equal(await objectCount(), 20);
    assert.equal((await put(blocked)).status, 200);
    const excess = await put(attachments + "/" + randomUUID(), sample);
    assert.equal((await data(excess, 409)).code, "ATTACHMENT_LIMIT");
    assert.equal(await objectCount(), 20);
    assert.equal(
      (await request(note, { ...owner, method: "DELETE", version: "1" }))
        .status,
      204,
    );
    assert.equal((await request(attachments, owner)).status, 404);
    assert.equal((await request(blocked, owner)).status, 404);
    assert.equal(await objectCount(), 0);
  },
);

test(
  "the attachment store is available only for local fixtures and fails closed in production",
  { skip: !databaseUrl },
  async (t) => {
    const { request, account } = await fixture(t, {
      NODE_ENV: "production",
      AUTH_ACCESS_SECRET: "attachment-production-test-secret-32-bytes",
      AUTH_WEB_ORIGIN: "https://example.test",
    });
    const a = await account();
    const check = await request("/notes/" + randomUUID() + "/attachments", {
      token: a.token,
    });
    assert.equal((await data(check, 503)).code, "ATTACHMENTS_UNAVAILABLE");
  },
);

test(
  "note search ranks current owner-scoped text and returns a stable bounded result",
  { skip: !databaseUrl },
  async (t) => {
    const { request, account, pool } = await fixture(t);
    const a = await account();
    const b = await account();
    const owner = { token: a.token, expectedOwner: a.userId };
    const foreign = { token: b.token, expectedOwner: b.userId };
    const create = async (title, body, credentials = owner) => {
      const id = randomUUID();
      await data(
        await request("/notes", {
          ...credentials,
          method: "POST",
          body: { id, title, body },
        }),
        201,
      );
      return id;
    };
    const search = (q, options = "", credentials = owner) =>
      request(
        "/notes/search?q=" + encodeURIComponent(q) + options,
        credentials,
      );
    const result = async (q, options, credentials) => {
      const page = await data(await search(q, options, credentials), 200);
      return { ids: page.items.map(({ id }) => id), hasMore: page.hasMore };
    };
    const firstTitle = await create("Orchid Field", "");
    const secondTitle = await create("Orchid Field", "");
    const bodyOnly = await create("Reference", "orchid field orchid field");
    const split = await create("Orchid Notebook", "field");
    const foreignTitle = await create("Orchid Field", "", foreign);
    await create("Orchids in the field", "", owner);

    await pool.query(
      'UPDATE "Note" SET "updatedAt"=$3 WHERE "userId"=$1 AND "id"=ANY($2::uuid[])',
      [a.userId, [firstTitle, secondTitle], "2025-04-01T10:00:00Z"],
    );
    const titleOrder = [firstTitle, secondTitle].sort().reverse();
    assert.deepEqual(await result(" ORCHID field ", "&limit=2"), {
      ids: titleOrder,
      hasMore: true,
    });
    const all = await result("orchid field");
    assert.deepEqual(all.ids.slice(0, 2), titleOrder);
    assert.deepEqual(all.ids.slice(2), [split, bodyOnly]);
    assert.equal(all.hasMore, false);
    assert.deepEqual(await result("orchid field", "", foreign), {
      ids: [foreignTitle],
      hasMore: false,
    });
    assert.deepEqual(await result("unmatched term"), {
      ids: [],
      hasMore: false,
    });
    for (const [query, options] of [
      ["", ""],
      [" ", ""],
      ["!", ""],
      ["x".repeat(121), ""],
      ["bad\0text", ""],
      ["valid", "&q=another"],
      ["valid", "&limit=0"],
      ["valid", "&limit=51"],
      ["valid", "&unsupported=1"],
    ]) {
      assert.equal((await search(query, options)).status, 400);
    }
    assert.equal(
      (await search("orchid", "", { ...owner, expectedOwner: b.userId }))
        .status,
      409,
    );
    assert.equal((await search("orchid", "", {})).status, 401);

    const notePath = "/notes/" + bodyOnly;
    await data(
      await request(notePath, {
        ...owner,
        method: "PATCH",
        version: "1",
        body: { body: "Iris meadow" },
      }),
      200,
    );
    assert.ok(!(await result("orchid field")).ids.includes(bodyOnly));
    assert.deepEqual((await result("iris meadow")).ids, [bodyOnly]);
    await data(
      await request(notePath + "/versions/1/restore", {
        ...owner,
        method: "POST",
        version: "2",
      }),
      200,
    );
    assert.ok((await result("orchid field")).ids.includes(bodyOnly));
    assert.deepEqual((await result("iris meadow")).ids, []);
    assert.equal(
      (await request(notePath, { ...owner, method: "DELETE", version: "3" }))
        .status,
      204,
    );
    assert.ok(!(await result("orchid field")).ids.includes(bodyOnly));
  },
);

test(
  "Copilot conversations and ordered turns are private and retry-safe",
  { skip: !databaseUrl },
  async (t) => {
    const { request, account, pool } = await fixture(t);
    const a = await account();
    const b = await account();
    const owner = { token: a.token, expectedOwner: a.userId };
    const foreign = { token: b.token, expectedOwner: b.userId };
    const home = "/copilot/conversations";
    const conversationId = randomUUID();
    const conversation = home + "/" + conversationId;
    const payload = { id: conversationId, title: "  Friday planning  " };
    const create = (body = payload, credentials = owner) =>
      request(home, { ...credentials, method: "POST", body });
    const send = (body, credentials = owner) =>
      request(conversation + "/turns", {
        ...credentials,
        method: "POST",
        body,
      });

    const attempts = await Promise.all([create(), create()]);
    assert.deepEqual(attempts.map(({ status }) => status).sort(), [200, 201]);
    const created = await data(
      attempts.find(({ status }) => status === 201),
      201,
    );
    assert.equal(created.title, "Friday planning");
    assert.deepEqual(
      await data(
        attempts.find(({ status }) => status === 200),
        200,
      ),
      created,
    );
    assert.equal(
      (await create({ ...payload, title: "Different" })).status,
      409,
    );
    assert.equal(
      (await create({ ...payload, id: randomUUID(), title: " " })).status,
      400,
    );
    assert.equal((await request(conversation, foreign)).status, 404);
    assert.deepEqual(await data(await request(home, foreign), 200), {
      items: [],
      nextCursor: null,
    });
    assert.equal(
      (await request(conversation, { ...owner, expectedOwner: b.userId }))
        .status,
      409,
    );
    assert.equal((await request(conversation)).status, 401);
    assert.equal(
      (await request(conversation, owner)).headers.get("cache-control"),
      "no-store",
    );

    const first = { id: randomUUID(), prompt: "  Help me plan today.  " };
    const second = { id: randomUUID(), prompt: "How should I prioritize?" };
    assert.equal((await send(first, foreign)).status, 404);
    for (const prompt of [" ", "x".repeat(2001), "invalid\0text"]) {
      assert.equal((await send({ id: randomUUID(), prompt })).status, 400);
    }
    const sent = await Promise.all([send(first), send(first), send(second)]);
    assert.deepEqual(sent.map(({ status }) => status).sort(), [200, 201, 201]);
    const createdFirst = await data(sent[0], sent[0].status);
    assert.deepEqual(await data(sent[1], sent[1].status), createdFirst);
    const createdSecond = await data(sent[2], 201);
    assert.equal(createdFirst.prompt, "Help me plan today.");
    assert.match(createdFirst.reply, /short block/);
    assert.match(createdSecond.reply, /time-sensitive/);
    assert.equal(
      (await send({ ...first, prompt: "Different prompt" })).status,
      409,
    );
    const detail = await data(await request(conversation, owner), 200);
    assert.equal(detail.providerAvailable, true);
    assert.deepEqual(
      detail.turns,
      [createdFirst, createdSecond].sort((a, b) => a.position - b.position),
    );
    assert.deepEqual(
      detail.turns.map(({ position }) => position),
      [1, 2],
    );

    await assert.rejects(
      pool.query(
        'INSERT INTO "CopilotTurn" ("userId","conversationId","id","position","prompt","reply") VALUES ($1,$2,$3,1,$4,$5)',
        [b.userId, conversationId, randomUUID(), "Foreign", "Fixture"],
      ),
      { code: "23503" },
    );
    const other = await data(
      await create({ id: randomUUID(), title: "Another conversation" }),
      201,
    );
    const firstPage = await data(await request(home + "?limit=1", owner), 200);
    assert.deepEqual(firstPage.items, [other]);
    assert.ok(firstPage.nextCursor);
    const secondPage = await data(
      await request(home + "?limit=1&cursor=" + firstPage.nextCursor, owner),
      200,
    );
    assert.deepEqual(
      secondPage.items.map(({ id }) => id),
      [conversationId],
    );
    assert.equal(secondPage.nextCursor, null);
    assert.equal((await request(home + "?cursor=invalid", owner)).status, 400);

    await pool.query(
      `INSERT INTO "CopilotTurn" ("userId","conversationId","id","position","prompt","reply")
     SELECT $1,$2,gen_random_uuid(),n,'Prompt','Reply' FROM generate_series(3,100) AS n`,
      [a.userId, conversationId],
    );
    assert.equal(
      (await data(await send({ id: randomUUID(), prompt: "One more" }), 409))
        .code,
      "TURN_LIMIT",
    );
    assert.deepEqual(await data(await send(first), 200), createdFirst);
  },
);

test(
  "Copilot provider failures preserve history and allow the same submission to recover",
  { skip: !databaseUrl },
  async (t) => {
    const { request, account } = await fixture(t, {
      COPILOT_FIXTURE: "FAIL",
      AUTH_ACCESS_SECRET: "shared-copilot-fixture-failure-secret",
    });
    const a = await account();
    const owner = { token: a.token, expectedOwner: a.userId };
    const id = randomUUID();
    const home = "/copilot/conversations";
    const conversation = home + "/" + id;
    const created = await data(
      await request(home, {
        ...owner,
        method: "POST",
        body: { id, title: "Provider recovery" },
      }),
      201,
    );
    const submission = {
      ...owner,
      method: "POST",
      body: { id: randomUUID(), prompt: "Plan my week" },
    };
    const path = conversation + "/turns";
    for (let attempt = 0; attempt < 2; attempt++) {
      const failed = await data(await request(path, submission), 503);
      assert.equal(failed.code, "COPILOT_PROVIDER_UNAVAILABLE");
    }
    assert.deepEqual(await data(await request(conversation, owner), 200), {
      ...created,
      turns: [],
      providerAvailable: true,
    });

    const recovered = await startApi(t, {
      COPILOT_FIXTURE: "ON",
      AUTH_ACCESS_SECRET: "shared-copilot-fixture-failure-secret",
    });
    const saved = await data(await recovered(path, submission), 201);
    assert.equal(saved.position, 1);
    assert.deepEqual(await data(await recovered(path, submission), 200), saved);

    const disabled = await startApi(t, {
      NODE_ENV: "production",
      COPILOT_FIXTURE: "ON",
      AUTH_ACCESS_SECRET: "shared-copilot-fixture-failure-secret",
      AUTH_WEB_ORIGIN: "https://example.test",
    });
    const unavailable = await data(await disabled(conversation, owner), 200);
    assert.equal(unavailable.providerAvailable, false);
    assert.deepEqual(unavailable.turns, [saved]);
    assert.deepEqual(await data(await disabled(path, submission), 200), saved);
    const unsaved = {
      ...submission,
      body: { id: randomUUID(), prompt: "New message" },
    };
    assert.equal(
      (await data(await disabled(path, unsaved), 503)).code,
      "COPILOT_PROVIDER_UNAVAILABLE",
    );
  },
);

test(
  "daily plan proposals use private task snapshots without changing tasks or plans",
  { skip: !databaseUrl },
  async (t) => {
    const { request, account, pool } = await fixture(t);
    const a = await account();
    const b = await account();
    const owner = { token: a.token, expectedOwner: a.userId };
    const foreign = { token: b.token, expectedOwner: b.userId };
    const proposals = "/copilot/proposals";
    const make = (body, credentials = owner) =>
      request(proposals, { ...credentials, method: "POST", body });
    const day = "2031-10-04";
    const planPath = "/daily-plans/" + day;
    await pool.query('UPDATE "User" SET "timezone"=$2 WHERE "id"=$1', [
      a.userId,
      "Asia/Kolkata",
    ]);
    const createTask = async (title, priority, dueAt, credentials = owner) =>
      data(
        await request("/tasks", {
          ...credentials,
          method: "POST",
          body: { id: randomUUID(), title, priority, dueAt },
        }),
        201,
      );

    const overdue = await createTask(
      "Overdue normal",
      "NORMAL",
      "2031-10-03T12:00:00.000Z",
    );
    const dueLow = await createTask(
      "Due low",
      "LOW",
      "2031-10-04T18:29:00.000Z",
    );
    const dueHigh = await createTask(
      "Due high",
      "HIGH",
      "2031-10-04T12:00:00.000Z",
    );
    const futureHigh = await createTask(
      "Future high",
      "HIGH",
      "2031-10-04T18:30:00.000Z",
    );
    const undated = await createTask("Undated", "NORMAL", null);
    const completed = await createTask(
      "Completed high",
      "HIGH",
      "2031-10-01T12:00:00.000Z",
    );
    const deleted = await createTask(
      "Deleted high",
      "HIGH",
      "2031-10-01T12:00:00.000Z",
    );
    const foreignTask = await createTask(
      "Foreign high",
      "HIGH",
      "2031-10-01T12:00:00.000Z",
      foreign,
    );
    assert.equal(
      (
        await request("/tasks/" + completed.id + "/complete", {
          ...owner,
          method: "POST",
          version: completed.version,
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await request("/tasks/" + deleted.id, {
          ...owner,
          method: "DELETE",
          version: deleted.version,
        })
      ).status,
      204,
    );
    const revised = await data(
      await request("/tasks/" + dueHigh.id, {
        ...owner,
        method: "PATCH",
        version: dueHigh.version,
        body: { title: "Revised high priority" },
      }),
      200,
    );

    const drafted = await data(
      await request(planPath, {
        ...owner,
        method: "PUT",
        body: {
          version: 0,
          items: [{ taskId: futureHigh.id, plannedMinutes: 43 }],
        },
      }),
      200,
    );
    const savedPlan = await data(
      await request(planPath + "/approve", {
        ...owner,
        method: "POST",
        body: { version: drafted.version },
      }),
      200,
    );
    const plannedFuture = await data(
      await request("/tasks/" + futureHigh.id, owner),
      200,
    );
    assert.equal(plannedFuture.plannedDay, day);
    assert.equal(plannedFuture.estimatedMinutes, 43);
    assert.equal(plannedFuture.dueAt, futureHigh.dueAt);
    const taskStates = async () =>
      (
        await pool.query(
          'SELECT "id","version","title","status","updatedAt","deletedAt" FROM "Task" WHERE "userId"=$1 ORDER BY "id"',
          [a.userId],
        )
      ).rows;
    const before = await taskStates();

    for (const bad of [
      { id: "not-a-uuid", day, budgetMinutes: 100 },
      { id: randomUUID(), day: "2031-02-30", budgetMinutes: 100 },
      ...[14, 721, 20.5, "30"].map((budgetMinutes) => ({
        id: randomUUID(),
        day,
        budgetMinutes,
      })),
      { id: randomUUID(), day, budgetMinutes: 100, taskIds: [foreignTask.id] },
    ])
      assert.equal((await make(bad)).status, 400);

    const input = { id: randomUUID(), day, budgetMinutes: 125 };
    const attempts = await Promise.all([make(input), make(input)]);
    assert.deepEqual(attempts.map(({ status }) => status).sort(), [200, 201]);
    const created = await data(
      attempts.find(({ status }) => status === 201),
      201,
    );
    assert.deepEqual(
      await data(
        attempts.find(({ status }) => status === 200),
        200,
      ),
      created,
    );
    assert.equal(created.timezone, "Asia/Kolkata");
    assert.equal(created.basePlanVersion, savedPlan.version);
    assert.equal(created.basePlanApprovedAt, savedPlan.approvedAt);
    assert.equal(
      Date.parse(created.expiresAt) - Date.parse(created.createdAt),
      24 * 60 * 60 * 1000,
    );
    assert.deepEqual(
      created.items,
      [revised, overdue, dueLow, undated, plannedFuture].map((task, i) => ({
        taskId: task.id,
        title: task.title,
        taskVersion: task.version,
        plannedMinutes: i === 4 ? 5 : 30,
      })),
    );
    assert.deepEqual(
      await data(await request(planPath, owner), 200),
      savedPlan,
    );
    assert.deepEqual(await taskStates(), before);

    const path = proposals + "/" + input.id;
    assert.deepEqual(await data(await request(path, owner), 200), created);
    assert.equal((await request(path, foreign)).status, 404);
    assert.equal(
      (await request(path, { ...owner, expectedOwner: b.userId })).status,
      409,
    );
    assert.equal((await request(path)).status, 401);
    assert.equal((await make({ ...input, budgetMinutes: 30 })).status, 409);
    assert.deepEqual(await data(await request(proposals, foreign), 200), {
      items: [],
      nextCursor: null,
    });
    await assert.rejects(
      pool.query(
        'INSERT INTO "DailyPlanProposalItem" ("userId","proposalId","taskId","title","taskVersion","plannedMinutes","position") VALUES ($1,$2,$3,$4,1,15,24)',
        [a.userId, input.id, foreignTask.id, "Foreign"],
      ),
      { code: "23503" },
    );

    const updated = await data(
      await request("/tasks/" + revised.id, {
        ...owner,
        method: "PATCH",
        version: revised.version,
        body: { title: "Later edit" },
      }),
      200,
    );
    assert.deepEqual(await data(await make(input), 200), created);
    const repeat = await data(await make({ ...input, id: randomUUID() }), 201);
    assert.deepEqual(
      repeat.items.map(({ taskId }) => taskId),
      created.items.map(({ taskId }) => taskId),
    );
    assert.equal(repeat.items[0].taskVersion, updated.version);
    const firstPage = await data(
      await request(proposals + "?limit=1", owner),
      200,
    );
    assert.deepEqual(firstPage.items, [repeat]);
    assert.ok(firstPage.nextCursor);
    assert.deepEqual(
      await data(
        await request(
          proposals + "?limit=1&cursor=" + firstPage.nextCursor,
          owner,
        ),
        200,
      ),
      { items: [created], nextCursor: null },
    );

    assert.equal(
      (
        await request("/tasks/" + foreignTask.id, {
          ...foreign,
          method: "DELETE",
          version: foreignTask.version,
        })
      ).status,
      204,
    );
    const empty = await data(
      await make({ id: randomUUID(), day, budgetMinutes: 720 }, foreign),
      201,
    );
    assert.equal(empty.basePlanVersion, 0);
    assert.equal(empty.basePlanApprovedAt, null);
    assert.deepEqual(empty.items, []);
    assert.equal(
      (await data(await request(planPath, foreign), 200)).version,
      0,
    );

    await pool.query(
      `INSERT INTO "Task" ("userId","id","title","creationFingerprint")
     SELECT $1,gen_random_uuid(),'Extra task','fixture' FROM generate_series(1,30)`,
      [a.userId],
    );
    const bounded = await data(
      await make({ id: randomUUID(), day, budgetMinutes: 720 }),
      201,
    );
    assert.equal(bounded.items.length, 24);
    assert.equal(
      bounded.items.reduce((minutes, item) => minutes + item.plannedMinutes, 0),
      720,
    );
  },
);

test(
  "proposal approval is owner-bound and concurrent application records one immutable draft receipt",
  { skip: !databaseUrl },
  async (t) => {
    const { request, account, pool } = await fixture(t);
    const a = await account();
    const b = await account();
    const owner = { token: a.token, expectedOwner: a.userId };
    const foreign = { token: b.token, expectedOwner: b.userId };
    const home = "/copilot/proposals";
    const day = "2036-02-25";
    const plan = "/daily-plans/" + day;
    const createTask = async (title) =>
      data(
        await request("/tasks", {
          ...owner,
          method: "POST",
          body: { id: randomUUID(), title },
        }),
        201,
      );
    const task = await createTask("Draft deliverable");
    const create = async (budgetMinutes = 15) =>
      data(
        await request(home, {
          ...owner,
          method: "POST",
          body: { id: randomUUID(), day, budgetMinutes },
        }),
        201,
      );
    const proposal = await create();
    const other = await create(45);
    const path = home + "/" + proposal.id;
    const post = (action, auth = owner, base = path) =>
      request(base + "/" + action, { ...auth, method: "POST" });
    const readPlan = async () => data(await request(plan, owner), 200);
    for (const verb of ["approve", "apply"]) {
      assert.equal((await post(verb, foreign)).status, 404);
      assert.equal(
        (await post(verb, owner, home + "/" + randomUUID())).status,
        404,
      );
      assert.equal((await post(verb, {})).status, 403);
      assert.equal((await post(verb, { requestOrigin: origin })).status, 401);
      assert.equal(
        (await post(verb, { ...owner, expectedOwner: b.userId })).status,
        409,
      );
    }
    assert.equal(
      (await data(await post("apply"), 409)).code,
      "PROPOSAL_APPROVAL_REQUIRED",
    );
    assert.equal((await readPlan()).version, 0);

    const approvals = await Promise.all([post("approve"), post("approve")]);
    const approved = await data(approvals[0], 200);
    assert.deepEqual(await data(approvals[1], 200), approved);
    assert.ok(approved.approvedAt);
    assert.equal(approved.receipt, null);
    assert.equal((await readPlan()).version, 0);
    assert.equal(
      (await data(await post("apply", owner, home + "/" + other.id), 409)).code,
      "PROPOSAL_APPROVAL_REQUIRED",
    );

    const results = await Promise.all([post("apply"), post("apply")]);
    const receipt = await data(results[0], 200);
    assert.deepEqual(await data(results[1], 200), receipt);
    assert.ok(Date.parse(receipt.appliedAt) >= Date.parse(approved.approvedAt));
    assert.deepEqual(receipt.plan, {
      day,
      timezone: "UTC",
      version: 1,
      approvedAt: null,
      items: [{ taskId: task.id, title: task.title, plannedMinutes: 15 }],
    });
    assert.deepEqual(await readPlan(), receipt.plan);
    assert.deepEqual((await data(await request(path, owner), 200)).approval, {
      ...approved,
      receipt,
    });
    assert.deepEqual(
      (await data(await request(home, owner), 200)).items.find(
        (item) => item.id === proposal.id,
      ).approval,
      { ...approved, receipt },
    );

    const changed = await data(
      await request(plan, {
        ...owner,
        method: "PUT",
        body: { version: 1, items: [{ taskId: task.id, plannedMinutes: 45 }] },
      }),
      200,
    );
    const reviewed = await data(
      await request(plan + "/approve", {
        ...owner,
        method: "POST",
        body: { version: changed.version },
      }),
      200,
    );
    assert.ok(reviewed.approvedAt);
    await pool.query(
      'UPDATE "DailyPlanProposal" SET "createdAt"=clock_timestamp()-interval \'2 days\',"expiresAt"=clock_timestamp()-interval \'1 day\' WHERE "userId"=$1 AND "id"=$2',
      [a.userId, proposal.id],
    );
    assert.deepEqual(await data(await post("apply"), 200), receipt);
    assert.deepEqual(await data(await post("approve"), 200), {
      ...approved,
      receipt,
    });
    assert.deepEqual(await readPlan(), reviewed);
  },
);

test(
  "proposal approval rejects empty, expired and stale state and application rolls back on failure",
  { skip: !databaseUrl },
  async (t) => {
    const { request, account, pool } = await fixture(t);
    const a = await account();
    const owner = { token: a.token, expectedOwner: a.userId };
    const home = "/copilot/proposals";
    const create = async (day) =>
      data(
        await request(home, {
          ...owner,
          method: "POST",
          body: { id: randomUUID(), day, budgetMinutes: 720 },
        }),
        201,
      );
    const approvalAction = (p, action) =>
      request(home + "/" + p.id + "/" + action, { ...owner, method: "POST" });
    const refresh = (p) => request(home + "/" + p.id, owner);
    const approve = async (p) => data(await approvalAction(p, "approve"), 200);
    const apply = (p) => approvalAction(p, "apply");
    const getPlan = async (day) =>
      data(await request("/daily-plans/" + day, owner), 200);
    const savePlan = async (day, version, items) =>
      data(
        await request("/daily-plans/" + day, {
          ...owner,
          method: "PUT",
          body: { version, items },
        }),
        200,
      );
    const newTask = async () =>
      data(
        await request("/tasks", {
          ...owner,
          method: "POST",
          body: { id: randomUUID(), title: "Run review" },
        }),
        201,
      );
    const expire = (p) =>
      pool.query(
        'UPDATE "DailyPlanProposal" SET "createdAt"=clock_timestamp()-interval \'2 days\',"expiresAt"=clock_timestamp()-interval \'1 day\' WHERE "userId"=$1 AND "id"=$2',
        [a.userId, p.id],
      );
    const empty = await create("2036-04-01");
    assert.equal(
      (await data(await approvalAction(empty, "approve"), 409)).code,
      "PROPOSAL_EMPTY",
    );
    assert.equal((await data(await refresh(empty), 200)).approval, null);

    const original = await newTask();
    const alreadyExpired = await create("2036-04-02");
    await expire(alreadyExpired);
    assert.equal(
      (await data(await approvalAction(alreadyExpired, "approve"), 409)).code,
      "PROPOSAL_EXPIRED",
    );
    const expiringApproval = await create("2036-04-03");
    await approve(expiringApproval);
    await expire(expiringApproval);
    assert.equal(
      (await data(await apply(expiringApproval), 409)).code,
      "PROPOSAL_EXPIRED",
    );
    assert.equal(
      (await data(await approvalAction(expiringApproval, "approve"), 409)).code,
      "PROPOSAL_EXPIRED",
    );
    assert.equal((await getPlan(expiringApproval.day)).version, 0);

    const revised = await create("2036-04-04");
    await approve(revised);
    const edited = await data(
      await request("/tasks/" + original.id, {
        ...owner,
        method: "PATCH",
        version: original.version,
        body: { title: "Edited title" },
      }),
      200,
    );
    assert.equal(
      (await data(await apply(revised), 409)).code,
      "PROPOSAL_TASKS_STALE",
    );
    assert.equal((await getPlan(revised.day)).version, 0);

    const finished = await create("2036-04-05");
    await approve(finished);
    await data(
      await request("/tasks/" + edited.id + "/complete", {
        ...owner,
        method: "POST",
        version: edited.version,
      }),
      200,
    );
    assert.equal(
      (await data(await apply(finished), 409)).code,
      "PROPOSAL_TASKS_STALE",
    );
    assert.equal((await getPlan(finished.day)).version, 0);

    const removed = await newTask();
    const deletion = await create("2036-04-06");
    await approve(deletion);
    assert.equal(
      (
        await request("/tasks/" + removed.id, {
          ...owner,
          method: "DELETE",
          version: removed.version,
        })
      ).status,
      204,
    );
    assert.equal(
      (await data(await apply(deletion), 409)).code,
      "PROPOSAL_TASKS_STALE",
    );
    assert.equal((await getPlan(deletion.day)).version, 0);

    const finalTask = await newTask();
    const planDay = "2036-04-07";
    const initial = await savePlan(planDay, 0, [
      { taskId: finalTask.id, plannedMinutes: 20 },
    ]);
    const stale = await create(planDay);
    await approve(stale);
    const manual = await savePlan(planDay, initial.version, [
      { taskId: finalTask.id, plannedMinutes: 50 },
    ]);
    assert.equal(
      (await data(await apply(stale), 409)).code,
      "PROPOSAL_PLAN_STALE",
    );
    assert.deepEqual(await getPlan(planDay), manual);
    const beforeApproval = await create(planDay);
    await approve(beforeApproval);
    const reviewed = await data(
      await request("/daily-plans/" + planDay + "/approve", {
        ...owner,
        method: "POST",
        body: { version: manual.version },
      }),
      200,
    );
    assert.equal(
      (await data(await apply(beforeApproval), 409)).code,
      "PROPOSAL_PLAN_STALE",
    );
    const alreadyReviewed = await create(planDay);
    assert.equal(
      (await data(await approvalAction(alreadyReviewed, "approve"), 409)).code,
      "PROPOSAL_PLAN_STALE",
    );
    assert.deepEqual(await getPlan(planDay), reviewed);

    const recover = await create("2036-04-08");
    const granted = await approve(recover);
    await pool.query(
      'ALTER TABLE "DailyPlanItem" ADD CONSTRAINT "reject_fixture_proposal_apply" CHECK ("day" <> DATE \'2036-04-08\')',
    );
    try {
      assert.equal((await apply(recover)).status, 500);
      assert.equal((await getPlan(recover.day)).version, 0);
      assert.deepEqual(
        (await data(await refresh(recover), 200)).approval,
        granted,
      );
    } finally {
      await pool.query(
        'ALTER TABLE "DailyPlanItem" DROP CONSTRAINT "reject_fixture_proposal_apply"',
      );
    }
    const recovered = await data(await apply(recover), 200);
    assert.equal(recovered.plan.version, 1);
    assert.deepEqual(await getPlan(recover.day), recovered.plan);
  },
);

test(
  "proposal audit records private outcomes, survives rollback and paginates without replay duplicates",
  { skip: !databaseUrl },
  async (t) => {
    const { request, account, pool } = await fixture(t);
    const a = await account();
    const b = await account();
    const owner = { token: a.token, expectedOwner: a.userId };
    const foreign = { token: b.token, expectedOwner: b.userId };
    const home = "/copilot/proposals";
    const id = randomUUID();
    const day = "2036-05-09";
    const path = home + "/" + id;
    const auditPath = path + "/audit";
    const action = (verb, auth = owner) =>
      request(path + "/" + verb, { ...auth, method: "POST" });
    const plan = async () =>
      data(await request("/daily-plans/" + day, owner), 200);
    const audit = async (query = "") =>
      data(await request(auditPath + query, owner), 200);
    const privateTitle = "Private work text " + randomUUID();
    await data(
      await request("/tasks", {
        ...owner,
        method: "POST",
        body: { id: randomUUID(), title: privateTitle },
      }),
      201,
    );
    await data(
      await request(home, {
        ...owner,
        method: "POST",
        body: { id, day, budgetMinutes: 30 },
      }),
      201,
    );
    assert.equal((await request(auditPath, foreign)).status, 404);
    assert.equal(
      (await request(auditPath, { ...owner, expectedOwner: b.userId })).status,
      409,
    );
    assert.equal(
      (await request(home + "/" + randomUUID() + "/audit", owner)).status,
      404,
    );
    assert.equal(
      (await request(auditPath, owner)).headers.get("cache-control"),
      "no-store",
    );
    assert.equal((await action("apply", foreign)).status, 404);
    assert.deepEqual(await audit(), { items: [], nextCursor: null });

    assert.equal(
      (await data(await action("apply"), 409)).code,
      "PROPOSAL_APPROVAL_REQUIRED",
    );
    const first = (await audit()).items[0];
    assert.equal(first.reason, "PROPOSAL_APPROVAL_REQUIRED");
    assert.equal(
      (await data(await action("apply"), 409)).code,
      "PROPOSAL_APPROVAL_REQUIRED",
    );
    assert.deepEqual((await audit()).items, [first]);

    const approvals = await Promise.all([action("approve"), action("approve")]);
    const approval = await data(approvals[0], 200);
    assert.deepEqual(await data(approvals[1], 200), approval);
    await pool.query(
      `ALTER TABLE "DailyPlanProposalAudit" ADD CONSTRAINT "reject_successful_fixture_audit"
     CHECK ("proposalId" <> '${id}'::uuid OR "action" <> 'APPLY' OR "outcome" <> 'SUCCEEDED')`,
    );
    try {
      assert.equal((await action("apply")).status, 500);
      assert.equal((await action("apply")).status, 500);
      assert.equal((await plan()).version, 0);
      assert.deepEqual(
        (await data(await request(path, owner), 200)).approval,
        approval,
      );
      const history = await audit();
      assert.equal(
        history.items.filter(
          ({ reason }) => reason === "PROPOSAL_OPERATION_FAILED",
        ).length,
        1,
      );
      assert.ok(
        !history.items.some(
          ({ action, outcome }) =>
            action === "APPLY" && outcome === "SUCCEEDED",
        ),
      );
    } finally {
      await pool.query(
        'ALTER TABLE "DailyPlanProposalAudit" DROP CONSTRAINT "reject_successful_fixture_audit"',
      );
    }
    const applies = await Promise.all([action("apply"), action("apply")]);
    const receipt = await data(applies[0], 200);
    assert.deepEqual(await data(applies[1], 200), receipt);
    assert.deepEqual(await plan(), receipt.plan);
    const history = await audit();
    assert.deepEqual(
      history.items
        .filter(({ outcome }) => outcome === "SUCCEEDED")
        .map(({ action }) => action)
        .sort(),
      ["APPLY", "APPROVE"],
    );
    assert.equal(
      history.items.find(
        ({ action, outcome }) =>
          action === "APPROVE" && outcome === "SUCCEEDED",
      ).createdAt,
      approval.approvedAt,
    );
    assert.equal(
      history.items.find(
        ({ action, outcome }) => action === "APPLY" && outcome === "SUCCEEDED",
      ).createdAt,
      receipt.appliedAt,
    );
    assert.equal(history.items.length, 4);
    for (const entry of history.items) {
      assert.deepEqual(Object.keys(entry).sort(), [
        "action",
        "createdAt",
        "id",
        "outcome",
        "reason",
      ]);
    }
    assert.ok(!JSON.stringify(history).includes(privateTitle));

    await pool.query(
      'UPDATE "DailyPlanProposalAudit" SET "createdAt"=$3 WHERE "userId"=$1 AND "proposalId"=$2',
      [a.userId, id, "2030-01-01T00:00:00Z"],
    );
    const firstPage = await audit("?limit=2");
    assert.ok(firstPage.nextCursor);
    const secondPage = await audit("?limit=2&cursor=" + firstPage.nextCursor);
    assert.equal(secondPage.nextCursor, null);
    const ids = [...firstPage.items, ...secondPage.items].map(
      (entry) => entry.id,
    );
    assert.deepEqual(
      ids,
      history.items
        .map((entry) => entry.id)
        .sort()
        .reverse(),
    );
    assert.equal(
      (await request(auditPath + "?cursor=invalid", owner)).status,
      400,
    );
  },
);

test(
  "Gmail metadata is consent-scoped, isolated, refreshed atomically and erased on revocation",
  { skip: !databaseUrl },
  async (t) => {
    const { request, account, pool } = await fixture(t, {
      GMAIL_METADATA_FIXTURE: "ON",
      AUTH_ACCESS_SECRET: "gmail-metadata-consent-fixture-secret",
    });
    const a = await account();
    const b = await account();
    const owner = { token: a.token, expectedOwner: a.userId };
    const other = { token: b.token, expectedOwner: b.userId };
    const mailbox = "/communications/gmail";
    const view = (credentials, api = request) => api(mailbox, credentials);
    const consent = (credentials, version, scope, api = request) =>
      api(mailbox + "/consent", {
        ...credentials,
        method: "PUT",
        body: { version, scope },
      });
    const refresh = (credentials, api = request) =>
      api(mailbox + "/refresh", { ...credentials, method: "POST" });
    const state = (available, version = "0") => ({
      available,
      version,
      consent: null,
      lastRefreshedAt: null,
      threads: [],
    });

    assert.deepEqual(await data(await view(owner), 200), state(true));
    assert.deepEqual(await data(await view(other), 200), state(true));
    assert.equal((await view(owner)).headers.get("cache-control"), "no-store");
    assert.equal((await view({})).status, 401);
    assert.equal(
      (await view({ ...owner, expectedOwner: b.userId })).status,
      409,
    );
    assert.equal(
      (await data(await refresh(owner), 409)).code,
      "GMAIL_CONSENT_REQUIRED",
    );
    assert.equal((await consent(owner, "0", "GMAIL_SEND")).status, 400);
    assert.equal((await consent(owner, 0, "THREAD_METADATA")).status, 400);
    assert.equal((await consent(owner, "01", "THREAD_METADATA")).status, 400);

    const grants = await Promise.all([
      consent(owner, "0", "THREAD_METADATA"),
      consent(owner, "0", "THREAD_METADATA"),
    ]);
    const granted = await data(grants[0], 200);
    assert.deepEqual(await data(grants[1], 200), granted);
    assert.equal(granted.version, "1");
    assert.deepEqual(granted.consent.scope, "THREAD_METADATA");
    assert.ok(granted.consent.grantedAt);
    assert.deepEqual(granted.threads, []);
    assert.equal(granted.lastRefreshedAt, null);
    assert.equal(
      (await data(await consent(owner, "0", null), 409)).code,
      "GMAIL_CONSENT_CONFLICT",
    );

    const refreshed = await Promise.all([refresh(owner), refresh(owner)]);
    const first = await data(refreshed[0], 200);
    const repeated = await data(refreshed[1], 200);
    assert.ok(first.lastRefreshedAt);
    assert.equal(first.version, granted.version);
    assert.deepEqual(first.consent, granted.consent);
    assert.equal(first.threads.length, 3);
    assert.deepEqual(first.threads, repeated.threads);
    assert.equal(
      new Set(first.threads.map(({ threadId }) => threadId)).size,
      3,
    );
    assert.deepEqual(
      first.threads.map(({ receivedAt }) => receivedAt),
      first.threads
        .map(({ receivedAt }) => receivedAt)
        .sort()
        .reverse(),
    );
    for (const thread of first.threads) {
      assert.deepEqual(Object.keys(thread).sort(), [
        "messageCount",
        "receivedAt",
        "sender",
        "subject",
        "threadId",
        "unread",
      ]);
      assert.match(thread.sender, /@example\.test$/);
    }
    assert.deepEqual(await data(await view(other), 200), state(true));
    assert.equal(
      (await data(await refresh(other), 409)).code,
      "GMAIL_CONSENT_REQUIRED",
    );

    const firstThread = first.threads[0];
    await pool.query(
      'UPDATE "GmailMetadataThread" SET "subject"=$3 WHERE "userId"=$1 AND "threadId"=$2',
      [a.userId, firstThread.threadId, "Saved test snapshot"],
    );
    const beforeFailed = await data(await view(owner), 200);
    await pool.query(
      `ALTER TABLE "GmailMetadataThread" ADD CONSTRAINT "reject_fixture_gmail_snapshot"
     CHECK ("userId" <> '${a.userId}'::uuid OR "threadId" <> 'fixture-weekly-review' OR "subject" = 'Saved test snapshot')`,
    );
    try {
      assert.equal((await refresh(owner)).status, 500);
      assert.deepEqual(await data(await view(owner), 200), beforeFailed);
    } finally {
      await pool.query(
        'ALTER TABLE "GmailMetadataThread" DROP CONSTRAINT "reject_fixture_gmail_snapshot"',
      );
    }
    assert.deepEqual(
      (await data(await refresh(owner), 200)).threads,
      first.threads,
    );

    await data(await consent(other, "0", "THREAD_METADATA"), 200);
    assert.deepEqual(
      (await data(await refresh(other), 200)).threads,
      first.threads,
    );
    const disabled = await startApi(t, {
      GMAIL_METADATA_FIXTURE: undefined,
      AUTH_ACCESS_SECRET: "gmail-metadata-consent-fixture-secret",
    });
    const hidden = await data(await view(owner, disabled), 200);
    assert.equal(hidden.available, false);
    assert.equal(hidden.version, "1");
    assert.deepEqual(hidden.threads, []);
    assert.equal(hidden.lastRefreshedAt, null);
    assert.equal(
      (await data(await refresh(owner, disabled), 503)).code,
      "GMAIL_UNAVAILABLE",
    );
    assert.equal(
      (await data(await consent(owner, "1", "THREAD_METADATA", disabled), 503))
        .code,
      "GMAIL_UNAVAILABLE",
    );
    assert.deepEqual(
      await data(await consent(owner, "1", null, disabled), 200),
      state(false, "2"),
    );
    assert.deepEqual(
      await data(await consent(owner, "1", null), 200),
      state(true, "2"),
    );
    assert.deepEqual(await data(await view(owner), 200), state(true, "2"));
    assert.equal(
      (await data(await consent(owner, "0", "THREAD_METADATA"), 409)).code,
      "GMAIL_CONSENT_CONFLICT",
    );
    assert.equal(
      (await data(await refresh(owner), 409)).code,
      "GMAIL_CONSENT_REQUIRED",
    );
    assert.deepEqual(
      (await data(await view(other), 200)).threads,
      first.threads,
    );
    const { rows } = await pool.query(
      'SELECT "userId", COUNT(*)::int AS count FROM "GmailMetadataThread" WHERE "userId"=ANY($1::uuid[]) GROUP BY "userId"',
      [[a.userId, b.userId]],
    );
    assert.deepEqual(rows, [{ userId: b.userId, count: 3 }]);

    const production = await startApi(t, {
      NODE_ENV: "production",
      GMAIL_METADATA_FIXTURE: "ON",
      AUTH_ACCESS_SECRET: "gmail-metadata-consent-fixture-secret",
      AUTH_WEB_ORIGIN: "https://example.test",
    });
    const disabledProduction = await data(await view(other, production), 200);
    assert.equal(disabledProduction.available, false);
    assert.deepEqual(disabledProduction.threads, []);
    assert.equal(
      (
        await data(
          await consent(owner, "2", "THREAD_METADATA", production),
          503,
        )
      ).code,
      "GMAIL_UNAVAILABLE",
    );
    assert.equal(
      (await data(await refresh(other, production), 503)).code,
      "GMAIL_UNAVAILABLE",
    );
  },
);

test(
  "email drafts are private, bounded, versioned and independent of Gmail",
  { skip: !databaseUrl },
  async (t) => {
    const { request, account, pool } = await fixture(t, {
      GMAIL_METADATA_FIXTURE: undefined,
    });
    const a = await account();
    const b = await account();
    const owner = { token: a.token, expectedOwner: a.userId };
    const foreign = { token: b.token, expectedOwner: b.userId };
    const home = "/communications/drafts";
    const draft = {
      id: randomUUID(),
      recipients: ["CaseSensitive@Example.Test", "second@example.test"],
      subject: "  Follow-up  ",
      body: "<b>Plain text</b>\nSecond line.",
    };
    const path = home + "/" + draft.id;
    const create = (body = draft, credentials = owner) =>
      request(home, { ...credentials, method: "POST", body });
    const patch = (body, version, credentials = owner) =>
      request(path, { ...credentials, method: "PATCH", body, version });
    const remove = (version, credentials = owner) =>
      request(path, { ...credentials, method: "DELETE", version });

    assert.equal(
      (await data(await request("/communications/gmail", owner), 200))
        .available,
      false,
    );
    assert.deepEqual(await data(await request(home, owner), 200), {
      items: [],
      nextCursor: null,
    });
    const creations = await Promise.all([create(), create()]);
    assert.deepEqual(creations.map(({ status }) => status).sort(), [200, 201]);
    const first = await data(
      creations.find(({ status }) => status === 201),
      201,
    );
    assert.deepEqual(
      await data(
        creations.find(({ status }) => status === 200),
        200,
      ),
      first,
    );
    assert.equal(first.version, "1");
    assert.equal(first.subject, draft.subject);
    assert.equal(first.body, draft.body);
    assert.deepEqual(first.recipients, [
      "CaseSensitive@example.test",
      "second@example.test",
    ]);
    assert.equal(
      (await create({ ...draft, subject: "Changed initial value" })).status,
      409,
    );

    const detail = await request(path, owner);
    assert.equal(detail.headers.get("cache-control"), "no-store");
    assert.deepEqual(await data(detail, 200), first);
    assert.equal((await request(path)).status, 401);
    assert.equal(
      (await request(path, { ...owner, expectedOwner: b.userId })).status,
      409,
    );
    assert.equal((await request(path, foreign)).status, 404);
    assert.equal(
      (await patch({ body: "Foreign overwrite" }, "1", foreign)).status,
      404,
    );
    assert.equal((await remove("1", foreign)).status, 404);
    assert.deepEqual(await data(await request(home, foreign), 200), {
      items: [],
      nextCursor: null,
    });

    const allRecipients = Array.from(
      { length: 20 },
      (_, index) => "contact" + index + "@example.test",
    );
    const blank = await data(
      await create({ id: randomUUID(), recipients: [], subject: "", body: "" }),
      201,
    );
    const atLimit = await data(
      await create({
        id: randomUUID(),
        recipients: allRecipients,
        subject: "x".repeat(200),
        body: "x".repeat(16000),
      }),
      201,
    );
    assert.equal(blank.body, "");
    assert.equal(atLimit.body.length, 16000);
    assert.equal(atLimit.recipients.length, 20);
    for (const invalid of [
      { recipients: [...allRecipients, "extra@example.test"] },
      { recipients: ["invalid address"] },
      { recipients: ["a@example.test", "a@EXAMPLE.TEST"] },
      { recipients: ["a@example.test\r\nBcc:b@example.test"] },
      { subject: "line\r\nbreak" },
      { subject: "x".repeat(201) },
      { body: "x".repeat(16001) },
      { body: "binary\0text" },
      { body: "\ud800" },
      { sender: "other@example.test" },
    ]) {
      assert.equal(
        (await create({ ...draft, id: randomUUID(), ...invalid })).status,
        400,
      );
      assert.equal((await patch(invalid, "1")).status, 400);
    }
    assert.equal((await patch({}, "1")).status, 400);
    assert.equal((await patch({ subject: "Edited" })).status, 428);

    const changes = await Promise.all([
      patch({ body: "Edit one" }, "1"),
      patch({ body: "Edit two" }, "1"),
    ]);
    assert.deepEqual(changes.map(({ status }) => status).sort(), [200, 409]);
    const changed = await data(
      changes.find(({ status }) => status === 200),
      200,
    );
    const conflict = await data(
      changes.find(({ status }) => status === 409),
      409,
    );
    assert.equal(conflict.code, "VERSION_CONFLICT");
    assert.deepEqual(conflict.details, { currentVersion: "2" });
    assert.equal(changed.subject, first.subject);
    assert.deepEqual(changed.recipients, first.recipients);
    assert.deepEqual(await data(await create(), 200), changed);

    await pool.query(
      'UPDATE "EmailDraft" SET "updatedAt"=$2 WHERE "userId"=$1',
      [a.userId, "2030-01-01T00:00:00Z"],
    );
    const listed = await data(await request(home + "?limit=2", owner), 200);
    assert.ok(listed.nextCursor);
    const next = await data(
      await request(home + "?limit=2&cursor=" + listed.nextCursor, owner),
      200,
    );
    const pages = [...listed.items, ...next.items];
    assert.deepEqual(
      pages.map(({ id }) => id),
      [draft.id, blank.id, atLimit.id].sort().reverse(),
    );
    assert.ok(pages.every((item) => !("body" in item)));
    assert.equal(next.nextCursor, null);

    const separate = await data(
      await create({ ...draft, subject: "Other account" }, foreign),
      201,
    );
    assert.equal(separate.id, draft.id);
    assert.equal((await remove("1")).status, 409);
    assert.equal((await remove("2")).status, 204);
    assert.equal((await remove("2")).status, 204);
    assert.equal((await remove("1")).status, 404);
    assert.equal((await create()).status, 404);
    assert.equal((await request(path, owner)).status, 404);
    assert.equal((await patch({ body: "No resurrection" }, "3")).status, 404);
    assert.ok(
      !(await data(await request(home, owner), 200)).items.some(
        ({ id }) => id === draft.id,
      ),
    );
    assert.deepEqual(await data(await request(path, foreign), 200), separate);
    const {
      rows: [deleted],
    } = await pool.query(
      'SELECT "recipients","subject","body","creationFingerprint","version" FROM "EmailDraft" WHERE "userId"=$1 AND "id"=$2',
      [a.userId, draft.id],
    );
    assert.deepEqual(deleted, {
      recipients: [],
      subject: "",
      body: "",
      creationFingerprint: null,
      version: "3",
    });
  },
);

test(
  "follow-up reminders preserve due instants, transitions and owned draft links",
  { skip: !databaseUrl },
  async (t) => {
    const { request, account, pool } = await fixture(t);
    const a = await account();
    const b = await account();
    const owner = { token: a.token, expectedOwner: a.userId };
    const other = { token: b.token, expectedOwner: b.userId };
    const home = "/communications/follow-ups";
    const drafts = "/communications/drafts";
    const createDraft = async (credentials = owner) =>
      data(
        await request(drafts, {
          ...credentials,
          method: "POST",
          body: { id: randomUUID(), recipients: [], subject: "", body: "" },
        }),
        201,
      );
    const draft = await createDraft();
    const foreignDraft = await createDraft(other);
    const form = {
      id: randomUUID(),
      draftId: draft.id,
      dueAt: "2032-10-01T08:15:00+05:30",
    };
    const reminder = home + "/" + form.id;
    const create = (body = form, credentials = owner) =>
      request(home, { ...credentials, method: "POST", body });
    const update = (body, version, credentials = owner) =>
      request(reminder, { ...credentials, method: "PATCH", body, version });
    const erase = (version, credentials = owner) =>
      request(reminder, { ...credentials, method: "DELETE", version });

    assert.equal(
      (await create({ ...form, draftId: foreignDraft.id })).status,
      404,
    );
    assert.equal((await create(form, other)).status, 404);
    for (const dueAt of [
      "2032-02-30T12:00:00Z",
      "2032-10-01T08:15:00",
      "0000-01-01T12:00:00Z",
      "9999-12-31T23:59:59-05:30",
    ]) {
      assert.equal((await create({ ...form, dueAt })).status, 400);
    }
    const writes = await Promise.all([
      create(),
      create({ ...form, dueAt: "2032-10-01T02:45:00Z" }),
    ]);
    assert.deepEqual(writes.map(({ status }) => status).sort(), [200, 201]);
    const first = await data(
      writes.find(({ status }) => status === 201),
      201,
    );
    assert.deepEqual(
      await data(
        writes.find(({ status }) => status === 200),
        200,
      ),
      first,
    );
    assert.equal(first.dueAt, "2032-10-01T02:45:00.000Z");
    assert.equal(first.status, "PENDING");
    assert.equal(first.completedAt, null);
    assert.equal(first.version, "1");
    assert.equal(
      (await create({ ...form, dueAt: "2032-10-01T02:45:01Z" })).status,
      409,
    );
    assert.equal((await request(reminder, other)).status, 404);
    assert.equal(
      (await request(reminder, { ...owner, expectedOwner: b.userId })).status,
      409,
    );
    assert.equal(
      (await request(reminder, owner)).headers.get("cache-control"),
      "no-store",
    );
    assert.equal((await update({ status: "DONE" }, "1", other)).status, 404);
    assert.equal((await erase("1", other)).status, 404);
    assert.deepEqual(await data(await request(home, other), 200), {
      items: [],
      nextCursor: null,
    });
    await assert.rejects(
      pool.query(
        'INSERT INTO "FollowUpReminder" ("userId","id","draftId","dueAt","originalDueAt") VALUES ($1,$2,$3,now(),now())',
        [a.userId, randomUUID(), foreignDraft.id],
      ),
      { code: "23503" },
    );

    assert.equal((await update({ status: "SENT" }, "1")).status, 400);
    assert.equal((await update({ draftId: foreignDraft.id }, "1")).status, 400);
    assert.equal((await update({ status: "DONE" })).status, 428);
    const done = await data(await update({ status: "DONE" }, "1"), 200);
    assert.equal(done.status, "DONE");
    assert.equal(done.version, "2");
    assert.ok(done.completedAt);
    const stale = await data(await update({ status: "PENDING" }, "1"), 409);
    assert.equal(stale.code, "VERSION_CONFLICT");
    assert.equal(stale.details.currentVersion, "2");
    const moved = await data(
      await update({ dueAt: "2032-10-02T12:00:00Z" }, "2"),
      200,
    );
    assert.equal(moved.completedAt, done.completedAt);
    const reopened = await data(await update({ status: "PENDING" }, "3"), 200);
    assert.equal(reopened.status, "PENDING");
    assert.equal(reopened.completedAt, null);
    assert.equal(reopened.version, "4");
    assert.deepEqual(await data(await create(), 200), reopened);
    assert.deepEqual(await data(await request(reminder, owner), 200), reopened);

    const early = await data(await create({ ...form, id: randomUUID() }), 201);
    const page = await data(await request(home + "?limit=1", owner), 200);
    assert.deepEqual(page.items, [early]);
    assert.deepEqual(
      await data(
        await request(home + "?limit=1&cursor=" + page.nextCursor, owner),
        200,
      ),
      { items: [reopened], nextCursor: null },
    );
    assert.equal((await erase("3")).status, 409);
    assert.equal((await erase("4")).status, 204);
    assert.equal((await erase("4")).status, 204);
    assert.equal((await request(reminder, owner)).status, 404);

    const racing = { ...form, id: randomUUID() };
    const [raced, deleted] = await Promise.all([
      create(racing),
      request(drafts + "/" + draft.id, {
        ...owner,
        method: "DELETE",
        version: draft.version,
      }),
    ]);
    assert.ok([201, 404].includes(raced.status));
    assert.equal(deleted.status, 204);
    assert.equal((await request(home + "/" + racing.id, owner)).status, 404);
    assert.equal((await request(home + "/" + early.id, owner)).status, 404);
    assert.deepEqual(await data(await request(home, owner), 200), {
      items: [],
      nextCursor: null,
    });
    assert.equal((await create({ ...form, id: randomUUID() })).status, 404);
    assert.equal(
      (await request(drafts + "/" + foreignDraft.id, other)).status,
      200,
    );
  },
);

test(
  "simulated delivery requires separate consent and exact approval and preserves a single receipt",
  { skip: !databaseUrl },
  async (t) => {
    const { request, account, pool } = await fixture(t, {
      GMAIL_METADATA_FIXTURE: "ON",
      GMAIL_SEND_FIXTURE: "ON",
    });
    const a = await account();
    const b = await account();
    const owner = { token: a.token, expectedOwner: a.userId };
    const foreign = { token: b.token, expectedOwner: b.userId };
    const drafts = "/communications/drafts";
    const sendConsent = "/communications/send/consent";
    const putConsent = (version, scope, credentials = owner) =>
      request(sendConsent, {
        ...credentials,
        method: "PUT",
        body: { version, scope },
      });
    const complete = {
      recipients: ["teammate@example.test"],
      subject: "Review",
      body: "An exact message.",
    };
    const create = async (body = complete) =>
      data(
        await request(drafts, {
          ...owner,
          method: "POST",
          body: { id: randomUUID(), ...body },
        }),
        201,
      );
    const draft = await create();
    const path = drafts + "/" + draft.id + "/delivery";
    const act = (
      verb,
      version = draft.version,
      credentials = owner,
      target = path,
    ) =>
      request(target + "/" + verb, { ...credentials, method: "POST", version });
    const read = async () => data(await request(path, owner), 200);
    const edit = async (version, body) =>
      data(
        await request(drafts + "/" + draft.id, {
          ...owner,
          method: "PATCH",
          version,
          body,
        }),
        200,
      );

    assert.deepEqual(await data(await request(sendConsent, owner), 200), {
      available: true,
      version: "0",
      consent: null,
    });
    await data(
      await request("/communications/gmail/consent", {
        ...owner,
        method: "PUT",
        body: { version: "0", scope: "THREAD_METADATA" },
      }),
      200,
    );
    assert.equal(
      (await data(await act("approve"), 409)).code,
      "SEND_CONSENT_REQUIRED",
    );
    assert.equal(
      (await data(await act("send"), 409)).code,
      "SEND_CONSENT_REQUIRED",
    );
    assert.equal((await putConsent("0", "THREAD_METADATA")).status, 400);
    assert.equal((await act("approve", draft.version, foreign)).status, 404);
    assert.equal((await act("send", draft.version, foreign)).status, 404);
    assert.equal((await request(path, foreign)).status, 404);
    assert.equal(
      (await request(path, { ...owner, expectedOwner: b.userId })).status,
      409,
    );
    assert.equal(
      (await request(path, owner)).headers.get("cache-control"),
      "no-store",
    );
    assert.equal((await request(path)).status, 401);

    const grants = await Promise.all([
      putConsent("0", "SIMULATED_SEND"),
      putConsent("0", "SIMULATED_SEND"),
    ]);
    const granted = await data(grants[0], 200);
    assert.deepEqual(await data(grants[1], 200), granted);
    assert.equal(granted.version, "1");
    assert.equal(granted.consent.scope, "SIMULATED_SEND");
    assert.equal(
      (await data(await request(sendConsent, foreign), 200)).consent,
      null,
    );
    assert.equal(
      (await data(await act("send"), 409)).code,
      "SEND_APPROVAL_REQUIRED",
    );
    for (const partial of [
      { recipients: [] },
      { subject: " " },
      { body: "\n " },
    ]) {
      const incomplete = await create({ ...complete, ...partial });
      const target = drafts + "/" + incomplete.id + "/delivery";
      assert.equal(
        (
          await data(
            await act("approve", incomplete.version, owner, target),
            409,
          )
        ).code,
        "DRAFT_INCOMPLETE",
      );
    }

    const approvals = await Promise.all([act("approve"), act("approve")]);
    const oldApproval = await data(approvals[0], 200);
    assert.deepEqual(await data(approvals[1], 200), oldApproval);
    assert.deepEqual((await read()).approval, oldApproval);
    assert.equal(
      Date.parse(oldApproval.expiresAt) - Date.parse(oldApproval.approvedAt),
      15 * 60 * 1000,
    );
    const updated = await edit("1", { body: "Edited text." });
    assert.equal(
      (await data(await act("send", "1"), 409)).code,
      "VERSION_CONFLICT",
    );
    assert.equal(
      (await data(await act("approve", "1"), 409)).code,
      "VERSION_CONFLICT",
    );
    assert.equal((await read()).approval, null);
    await data(await act("approve", updated.version), 200);

    assert.equal((await data(await putConsent("1", null), 200)).version, "2");
    assert.equal((await read()).approval, null);
    assert.equal(
      (await data(await act("send", updated.version), 409)).code,
      "SEND_CONSENT_REQUIRED",
    );
    assert.equal(
      (await data(await putConsent("0", "SIMULATED_SEND"), 409)).code,
      "SEND_CONSENT_CONFLICT",
    );
    assert.equal(
      (await data(await putConsent("2", "SIMULATED_SEND"), 200)).version,
      "3",
    );
    assert.equal((await read()).approval, null);
    assert.equal(
      (await data(await act("send", updated.version), 409)).code,
      "SEND_APPROVAL_REQUIRED",
    );
    await data(await act("approve", updated.version), 200);
    await pool.query(
      `UPDATE "EmailDraftSendApproval" SET "approvedAt"=clock_timestamp()-interval '20 minutes',
     "expiresAt"=clock_timestamp()-interval '5 minutes' WHERE "userId"=$1 AND "draftId"=$2 AND "draftVersion"=$3`,
      [a.userId, draft.id, updated.version],
    );
    assert.equal((await read()).approval, null);
    assert.equal(
      (await data(await act("send", updated.version), 409)).code,
      "SEND_APPROVAL_EXPIRED",
    );
    const renewed = await data(await act("approve", updated.version), 200);
    assert.deepEqual((await read()).approval, renewed);

    const delivery = await Promise.all([
      act("send", updated.version),
      act("send", updated.version),
    ]);
    const receipt = await data(delivery[0], 200);
    assert.deepEqual(await data(delivery[1], 200), receipt);
    assert.equal(receipt.mode, "SIMULATED");
    assert.equal(receipt.draftVersion, updated.version);
    assert.deepEqual((await read()).receipt, receipt);
    assert.equal((await read()).approval, null);
    assert.equal((await data(await putConsent("3", null), 200)).consent, null);
    assert.deepEqual((await read()).receipt, receipt);
    await edit(updated.version, { subject: "A later draft" });
    assert.equal((await read()).receipt, null);
    assert.deepEqual(
      await data(await act("send", updated.version), 200),
      receipt,
    );
    const {
      rows: [stored],
    } = await pool.query(
      'SELECT COUNT(*)::int AS count FROM "EmailDraftSendApproval" WHERE "userId"=$1 AND "draftId"=$2 AND "receiptId" IS NOT NULL',
      [a.userId, draft.id],
    );
    assert.equal(stored.count, 1);
  },
);

test(
  "simulated delivery rejection is retryable and fixture gating fails closed",
  { skip: !databaseUrl },
  async (t) => {
    const secret = "simulated-delivery-recovery-test-secret";
    const { request, account, pool } = await fixture(t, {
      GMAIL_SEND_FIXTURE: "FAIL",
      AUTH_ACCESS_SECRET: secret,
    });
    const a = await account();
    const owner = { token: a.token, expectedOwner: a.userId };
    const drafts = "/communications/drafts";
    const sendConsent = "/communications/send/consent";
    const draft = await data(
      await request(drafts, {
        ...owner,
        method: "POST",
        body: {
          id: randomUUID(),
          recipients: ["one@example.test"],
          subject: "Receipt",
          body: "Message body",
        },
      }),
      201,
    );
    const path = drafts + "/" + draft.id + "/delivery";
    const consentChange = (api, version, scope) =>
      api(sendConsent, { ...owner, method: "PUT", body: { version, scope } });
    const action = (api, verb) =>
      api(path + "/" + verb, {
        ...owner,
        method: "POST",
        version: draft.version,
      });
    const status = async (api) => data(await api(path, owner), 200);

    const disabled = await startApi(t, {
      GMAIL_SEND_FIXTURE: undefined,
      AUTH_ACCESS_SECRET: secret,
    });
    assert.equal((await status(disabled)).available, false);
    assert.equal(
      (await data(await consentChange(disabled, "0", "SIMULATED_SEND"), 503))
        .code,
      "SEND_UNAVAILABLE",
    );
    assert.equal(
      (await data(await action(disabled, "approve"), 503)).code,
      "SEND_UNAVAILABLE",
    );

    await data(await consentChange(request, "0", "SIMULATED_SEND"), 200);
    const approval = await data(await action(request, "approve"), 200);
    assert.equal(
      (await data(await action(request, "send"), 502)).code,
      "SIMULATED_SEND_FAILED",
    );
    assert.equal(
      (await data(await action(request, "send"), 502)).code,
      "SIMULATED_SEND_FAILED",
    );
    const failed = await status(request);
    assert.deepEqual(failed.approval, approval);
    assert.equal(failed.receipt, null);

    const recovered = await startApi(t, {
      GMAIL_SEND_FIXTURE: "ON",
      AUTH_ACCESS_SECRET: secret,
    });
    await pool.query(
      `ALTER TABLE "EmailDraftSendApproval" ADD CONSTRAINT "reject_fixture_delivery_receipt"
     CHECK ("draftId" <> '${draft.id}'::uuid OR "receiptId" IS NULL)`,
    );
    try {
      assert.equal((await action(recovered, "send")).status, 500);
      assert.deepEqual((await status(recovered)).approval, approval);
      assert.equal((await status(recovered)).receipt, null);
    } finally {
      await pool.query(
        'ALTER TABLE "EmailDraftSendApproval" DROP CONSTRAINT "reject_fixture_delivery_receipt"',
      );
    }

    const production = await startApi(t, {
      NODE_ENV: "production",
      GMAIL_SEND_FIXTURE: "ON",
      AUTH_ACCESS_SECRET: secret,
      AUTH_WEB_ORIGIN: "https://example.test",
    });
    assert.equal((await status(production)).available, false);
    assert.equal(
      (await data(await action(production, "send"), 503)).code,
      "SEND_UNAVAILABLE",
    );
    assert.equal((await status(production)).receipt, null);
    const receipt = await data(await action(recovered, "send"), 200);
    assert.deepEqual(await data(await action(recovered, "send"), 200), receipt);
    assert.deepEqual(
      await data(await action(production, "send"), 200),
      receipt,
    );
    assert.deepEqual((await status(production)).receipt, receipt);
  },
);
