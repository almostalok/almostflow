import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";

const base = URL.parse(process.env.ALMOSTFLOW_SMOKE_ORIGIN ?? "");
const token = process.env.ALMOSTFLOW_SMOKE_TOKEN;
const loopback = base?.hostname === "127.0.0.1" || base?.hostname === "[::1]";
if (
  !base ||
  (base.protocol !== "https:" && !(loopback && base.protocol === "http:")) ||
  base.href !== base.origin + "/"
) {
  throw new Error(
    "Set ALMOSTFLOW_SMOKE_ORIGIN to an HTTPS origin or a local loopback HTTP origin.",
  );
}
if (!token || /\s/.test(token)) {
  throw new Error(
    "Set ALMOSTFLOW_SMOKE_TOKEN to a short-lived fixture account access token.",
  );
}

const samples = 30;
const checks = [
  { path: "/health", verify: (body) => body?.status === "ok" },
  { path: "/ready", verify: (body) => body?.status === "ready" },
  {
    path: "/v1/me",
    private: true,
    verify: (body) => typeof body?.data?.id === "string",
  },
  {
    path: "/v1/tasks?limit=25",
    private: true,
    verify: (body) => Array.isArray(body?.data?.items),
  },
  {
    path: "/v1/home/today",
    private: true,
    verify: (body) => typeof body?.data?.day === "string",
  },
];

async function probe(check, warmups) {
  const elapsed = [];
  for (let index = 0; index < samples + warmups; index++) {
    const start = performance.now();
    const response = await fetch(new URL(check.path, base), {
      redirect: "error",
      signal: AbortSignal.timeout(5000),
      headers: check.private ? { Authorization: "Bearer " + token } : {},
    }).catch(() => {
      throw new Error(check.path + " did not return a direct response.");
    });
    assert.equal(
      response.status,
      200,
      check.path + " returned an unexpected status.",
    );
    const body = await response.json().catch(() => null);
    assert.ok(
      check.verify(body),
      check.path + " returned an unexpected response shape.",
    );
    if (index >= warmups) elapsed.push(performance.now() - start);
  }
  elapsed.sort((a, b) => a - b);
  return {
    path: check.path,
    samples,
    p95Ms: Number(elapsed[Math.ceil(samples * 0.95) - 1].toFixed(1)),
  };
}

const results = [];
for (const check of checks) results.push(await probe(check, 5));
console.log(JSON.stringify({ results }, null, 2));
