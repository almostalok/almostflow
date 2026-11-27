import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";

const capture = promisify(execFile);
const fixtureOrigin = new URL("http://127.0.0.1:43191");
const account = {
  id: "3d5fd69f-fb21-44db-b299-b7e1cfb26710",
  email: "native-smoke@example.test",
  displayName: "Windows Fixture",
  timezone: "UTC",
  onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
};
const password = "Native-only fixture password";
const grant = {
  user: account,
  accessToken: "windows-smoke-access",
  refreshToken: "windows-smoke-refresh",
};

async function ready(probe, label, timeout = 30_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const result = await probe();
    if (result !== undefined && result !== false) return result;
    await delay(200);
  }
  assert.fail(`Timed out waiting for ${label}`);
}

async function jsonBody(request) {
  let body = "";
  for await (const part of request) body += part;
  return JSON.parse(body);
}

function apiFixture(calls, workspace) {
  return createServer(async (request, response) => {
    const route = `${request.method} ${new URL(request.url, fixtureOrigin).pathname}`;
    function send(status, data) {
      response.writeHead(status, { "Content-Type": "application/json" });
      response.end(data === undefined ? undefined : JSON.stringify({ data }));
    }
    try {
      let status;
      let data;
      switch (route) {
        case "POST /v1/auth/login": {
          const body = await jsonBody(request);
          if (
            body.email !== account.email ||
            body.password !== password ||
            body.device?.platform !== "DESKTOP"
          ) {
            send(401);
            return;
          }
          status = 200;
          data = grant;
          break;
        }
        case "POST /v1/auth/refresh":
          if ((await jsonBody(request)).refreshToken !== grant.refreshToken) {
            send(401);
            return;
          }
          status = 200;
          data = grant;
          break;
        case "GET /v1/me":
        case "POST /v1/auth/logout":
          if (request.headers.authorization !== `Bearer ${grant.accessToken}`) {
            send(401);
            return;
          }
          status = route.startsWith("GET") ? 200 : 204;
          data = status === 200 ? account : undefined;
          break;
        case "GET /v1/tasks":
        case "GET /v1/projects":
        case "POST /v1/tasks": {
          if (request.headers.authorization !== `Bearer ${grant.accessToken}`) {
            send(401);
            return;
          }
          if (route === "POST /v1/tasks") {
            if (!workspace.acceptWrites) {
              send(503);
              return;
            }
            const task = await jsonBody(request);
            const existing = workspace.tasks.get(task.id);
            data = existing ?? { ...task, status: "OPEN" };
            workspace.tasks.set(task.id, data);
            status = existing ? 200 : 201;
          } else {
            status = 200;
            data = {
              items:
                route === "GET /v1/tasks" ? [...workspace.tasks.values()] : [],
              nextCursor: null,
            };
          }
          break;
        }
        default:
          send(404);
          return;
      }
      calls.push(route);
      send(status, data);
    } catch {
      send(400);
    }
  });
}

async function debugPort() {
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const { port } = socket.address();
  await new Promise((done) => socket.close(done));
  return port;
}

async function connectDebugger(url) {
  assert.equal(new URL(url).hostname, "127.0.0.1");
  const socket = new WebSocket(url);
  try {
    await once(socket, "open", { signal: AbortSignal.timeout(3000) });
  } catch (error) {
    socket.close();
    throw error;
  }
  let requestId = 0;
  return {
    close: () => socket.close(),
    evaluate(expression) {
      return new Promise((resolve, reject) => {
        const id = ++requestId;
        function cleanup() {
          clearTimeout(timer);
          socket.removeEventListener("message", receive);
        }
        function receive(event) {
          const reply = JSON.parse(event.data);
          if (reply.id !== id) return;
          cleanup();
          if (reply.error || reply.result?.exceptionDetails)
            reject(new Error("WebView2 evaluation failed"));
          else resolve(reply.result?.result?.value);
        }
        const timer = setTimeout(() => {
          cleanup();
          reject(new Error("WebView2 evaluation timed out"));
        }, 3000);
        socket.addEventListener("message", receive);
        socket.send(
          JSON.stringify({
            id,
            method: "Runtime.evaluate",
            params: { expression, returnByValue: true },
          }),
        );
      });
    },
  };
}

async function stop(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, "exit", { signal: AbortSignal.timeout(5000) });
  child.kill();
  await exited;
}

async function launch(executable) {
  const port = await debugPort();
  const child = spawn(executable, [], {
    env: {
      ...process.env,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-address=127.0.0.1 --remote-debugging-port=${port}`,
    },
    windowsHide: true,
    stdio: "ignore",
  });
  await once(child, "spawn");
  let debuggerClient;
  try {
    const target = await ready(async () => {
      assert.equal(child.exitCode, null, "The native application exited");
      const response = await fetch(`http://127.0.0.1:${port}/json/list`, {
        signal: AbortSignal.timeout(1000),
      }).catch(() => null);
      if (!response?.ok) return undefined;
      const targets = await response.json();
      return targets.find(
        (entry) =>
          entry.type === "page" &&
          /^https?:\/\/tauri\.localhost\//.test(entry.url),
      );
    }, "embedded WebView2 page");
    debuggerClient = await connectDebugger(target.webSocketDebuggerUrl);
    const window = await ready(async () => {
      const { stdout } = await capture(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          "$p = Get-Process -Id ([int]$env:ALMOSTFLOW_SMOKE_PID); @{title=$p.MainWindowTitle; handle=$p.MainWindowHandle.ToInt64()} | ConvertTo-Json -Compress",
        ],
        {
          env: { ...process.env, ALMOSTFLOW_SMOKE_PID: String(child.pid) },
          windowsHide: true,
        },
      );
      const native = JSON.parse(stdout);
      return native.handle && native.title === "almostflow. Smoke"
        ? native
        : undefined;
    }, "visible native window");
    assert.ok(window.handle);
    return {
      evaluate: debuggerClient.evaluate,
      close: async () => {
        debuggerClient.close();
        await stop(child);
      },
    };
  } catch (error) {
    debuggerClient?.close();
    await stop(child);
    throw error;
  }
}

function heading(app, expected) {
  return ready(
    async () =>
      (await app.evaluate("document.querySelector('h1')?.textContent")) ===
      expected,
    expected,
  );
}

async function main() {
  assert.equal(process.platform, "win32", "Run this smoke on Windows");
  assert.ok(process.argv[2], "Pass the Win64 debug fixture executable");
  const executable = resolve(process.argv[2]);
  const calls = [];
  const workspace = { acceptWrites: false, tasks: new Map() };
  const fixture = apiFixture(calls, workspace);
  fixture.listen(Number(fixtureOrigin.port), fixtureOrigin.hostname);
  await once(fixture, "listening");
  let app;
  try {
    app = await launch(executable);
    await heading(app, "Welcome back");
    await app.evaluate(`(() => {
      document.querySelector('#email').value = ${JSON.stringify(account.email)};
      document.querySelector('#password').value = ${JSON.stringify(password)};
      document.querySelector('form').requestSubmit();
    })()`);
    await heading(app, "Welcome, Windows Fixture.");
    assert.ok(calls.includes("POST /v1/auth/login"));

    const click = (text) =>
      app.evaluate(`Array.from(document.querySelectorAll('button')).find(
      (button) => button.textContent.trim() === ${JSON.stringify(text)}
    ).click()`);
    await click("Open workspace");
    await heading(app, "Tasks and projects");
    await ready(
      () => app.evaluate("Boolean(document.querySelector('#taskTitle'))"),
      "task editor",
    );
    await app.evaluate(`(() => {
      const title = document.querySelector('#taskTitle');
      title.value = 'Windows queued task';
      title.form.requestSubmit();
    })()`);
    await ready(
      () =>
        app.evaluate(
          "document.body.textContent.includes('1 change waiting to sync.')",
        ),
      "queued task while writes are unavailable",
    );
    assert.equal(workspace.tasks.size, 0);
    await app.close();
    app = await launch(executable);
    await heading(app, "Welcome, Windows Fixture.");
    assert.ok(
      calls.includes("POST /v1/auth/refresh"),
      "Session should restore from the Windows vault",
    );

    await click("Open workspace");
    await heading(app, "Tasks and projects");
    await ready(
      () =>
        app.evaluate(
          "document.body.textContent.includes('1 change waiting to sync.')",
        ),
      "saved queue after restart",
    );
    workspace.acceptWrites = true;
    await ready(
      () =>
        app.evaluate(
          "!Array.from(document.querySelectorAll('button')).find(button => button.textContent.trim() === 'Refresh and sync')?.disabled",
        ),
      "refresh control",
    );
    await click("Refresh and sync");
    await ready(
      () =>
        app.evaluate(
          "Boolean(document.querySelector('[aria-label=\"Complete Windows queued task\"]'))",
        ),
      "acknowledged task after reconnect",
    );
    assert.equal(workspace.tasks.size, 1);
    assert.equal(calls.filter((route) => route === "POST /v1/tasks").length, 1);
    await click("Account");
    await click("Sign out");
    await heading(app, "Welcome back");
    assert.ok(calls.includes("POST /v1/auth/logout"));
    console.log(
      "Windows native window and WebView2 verified. Fixture sign-in, process restart, vault-backed session restore, persisted task replay and sign-out passed.",
    );
  } finally {
    try {
      await app?.close();
    } finally {
      await new Promise((done) => fixture.close(done));
    }
  }
}

await main();
