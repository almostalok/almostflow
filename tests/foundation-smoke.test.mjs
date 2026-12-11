import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const webDirectory = fileURLToPath(new URL("../apps/web/", import.meta.url));
const apiMain = fileURLToPath(
  new URL("../apps/api/dist/main.js", import.meta.url),
);
const webRequire = createRequire(
  new URL("../apps/web/package.json", import.meta.url),
);

async function smoke(t, options) {
  const service = spawn(process.execPath, options.args, {
    cwd: options.cwd,
    env: options.env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(() => service.kill());
  let logs = "";
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline && service.exitCode === null) {
    const response = await fetch(options.url, {
      signal: AbortSignal.timeout(1000),
    }).catch(() => null);
    if (response) {
      assert.equal(response.status, 200);
      await options.check(response);
      return;
    }
    await setTimeout(250);
  }
  assert.fail(`Service did not respond at ${options.url}\n${logs}`);
}

test("NestJS health endpoint", (t) =>
  smoke(t, {
    args: [apiMain],
    env: { ...process.env, HOST: "127.0.0.1", PORT: "3101" },
    url: "http://127.0.0.1:3101/health",
    async check(response) {
      assert.deepEqual(await response.json(), { status: "ok" });
    },
  }));

test("Next.js home page", (t) =>
  smoke(t, {
    args: [
      webRequire.resolve("next/dist/bin/next"),
      "start",
      "--hostname",
      "127.0.0.1",
      "--port",
      "3100",
    ],
    cwd: webDirectory,
    url: "http://127.0.0.1:3100/",
    async check(response) {
      const landing = await response.text();
      assert.match(landing, /Make time for what matters\./);
      assert.match(landing, /href="\/signin"/);
      const signin = await fetch(new URL("/signin", response.url));
      assert.equal(signin.status, 200);
      assert.match(await signin.text(), /name="password"/);
    },
  }));
