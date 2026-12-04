import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import axe from "axe-core";
import { chromium } from "playwright";

const webOrigin =
  process.env.ALMOSTFLOW_VISUAL_ORIGIN ?? "http://127.0.0.1:3000";
const apiOrigin =
  process.env.ALMOSTFLOW_PILOT_API_ORIGIN ?? "http://127.0.0.1:3001";
const output = process.env.ALMOSTFLOW_VISUAL_OUTPUT;
for (const origin of [webOrigin, apiOrigin]) {
  assert.equal(
    new URL(origin).hostname,
    "127.0.0.1",
    "Use an isolated loopback pilot",
  );
}
const routes = [
  "/today",
  "/tasks",
  "/calendar",
  "/plan",
  "/habits",
  "/focus",
  "/goals",
  "/analytics",
  "/notes",
  "/notes/search",
  "/collections",
  "/workouts",
  "/nutrition",
  "/health",
  "/health/body",
  "/copilot",
  "/copilot/proposals",
  "/communications",
  "/communications/drafts",
  "/communications/follow-ups",
  "/",
  "/signin",
];

const browser = await chromium.launch({
  channel: process.env.ALMOSTFLOW_VISUAL_BROWSER ?? "msedge",
});
try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript({ content: axe.source });

  const button = (name) => page.getByRole("button", { name, exact: true });
  const link = (name) => page.getByRole("link", { name, exact: true });
  const heading = (name) => page.getByRole("heading", { name, exact: true });
  const field = (name) => page.getByLabel(name, { exact: true });
  const dock = () =>
    page.getByRole("navigation", { name: "Workspace", exact: true });
  const go = (path) => page.goto(webOrigin + path);
  const checkAxe = () =>
    page.evaluate(async () => {
      const result = await window.axe.run({
        runOnly: {
          type: "tag",
          values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
        },
      });
      return result.violations.map(({ id, nodes }) => ({
        id,
        targets: nodes.map(({ target }) => target.join(" ")),
      }));
    });
  const read = (path) =>
    page.evaluate(
      async ({ url }) => {
        const response = await fetch(url, { credentials: "include" });
        if (!response.ok)
          throw new Error(
            "Pilot data request failed with HTTP " + response.status,
          );
        return (await response.json()).data;
      },
      { url: apiOrigin + "/v1" + path },
    );

  await go("/signin");
  await button("Create an account").click();
  await field("Email").fill("workspace-qa-" + randomUUID() + "@example.com");
  await field("Password").fill(randomUUID());
  await button("Create account").click();
  await field("Display name").fill("Workspace QA");
  await button("Continue").click();
  await field("Time zone").fill("Asia/Kolkata");
  await button("Finish setup").click();
  await link("Open workspace").click();
  await heading("Top 3 priorities").waitFor();

  await page.keyboard.press("Control+k");
  const menu = page.getByRole("dialog", { name: "Go to page" });
  await menu.waitFor();
  const finder = page.getByRole("searchbox", { name: "Find a workspace page" });
  assert.equal(
    await finder.evaluate((input) => input === document.activeElement),
    true,
  );
  assert.equal(
    await menu.evaluate(
      (element) => getComputedStyle(element).animationDuration,
    ),
    "0s",
  );
  assert.deepEqual(await checkAxe(), [], "Workspace menu accessibility");
  if (output) {
    await mkdir(output, { recursive: true });
    await page.screenshot({ path: join(output, "workspace-menu.png") });
  }
  await finder.fill("hydration");
  await page.keyboard.press("ArrowDown");
  assert.equal(
    await link("Health logs").evaluate(
      (element) => element === document.activeElement,
    ),
    true,
  );
  await page.keyboard.press("Enter");
  await page.waitForURL("**/health");
  await heading("Health logs").waitFor();
  await button("More").click();
  await finder.fill("not-a-workspace-page");
  await page.getByText("No pages match that search.").waitFor();
  await page.keyboard.press("Escape");
  assert.equal(
    await button("More").evaluate(
      (element) => element === document.activeElement,
    ),
    true,
  );
  await link("Skip to content").focus();
  await page.keyboard.press("Enter");
  assert.equal(
    await page
      .locator("#workspace-content")
      .evaluate((element) => element === document.activeElement),
    true,
  );
  console.log(
    "Workspace menu filtering, keyboard navigation, motion preference, focus return, and skip link passed.",
  );

  await page.route("**/v1/me", (route) => route.abort(), { times: 1 });
  await button("Quick capture").click();
  await field("What’s on your mind?").fill("A capture draft that follows me");
  await page.keyboard.press("Escape");
  await dock().getByRole("link", { name: "Tasks", exact: true }).click();
  await page.waitForURL("**/tasks");
  await button("Quick capture").click();
  assert.equal(
    await field("What’s on your mind?").inputValue(),
    "A capture draft that follows me",
  );
  await button("Save").click();
  await page
    .getByText("A capture draft that follows me", { exact: true })
    .waitFor();

  const { day } = await read("/home/today");
  const projectTitle = "Reference project";
  await field("New project").fill(projectTitle);
  await button("Add project").click();
  await page.locator("#task-name").waitFor();
  await field("Project").selectOption({ label: projectTitle });
  await field("New task").fill("Scheduled from the task editor");
  await page.locator("#task-due").fill(day + "T18:15");
  await button("Add task").click();
  await page
    .getByText("Scheduled from the task editor", { exact: true })
    .waitFor();
  let planned = (await read("/tasks?limit=50")).items.find(
    ({ title }) => title === "Scheduled from the task editor",
  );
  assert.equal(planned.dueAt, new Date(day + "T18:15:00+05:30").toISOString());
  await page
    .getByRole("searchbox", { name: "Search tasks" })
    .fill("scheduled from");
  assert.equal(
    await page
      .getByText("A capture draft that follows me", { exact: true })
      .count(),
    0,
  );
  await field("Filter by project").selectOption({ label: projectTitle });
  const row = page
    .getByRole("listitem")
    .filter({ hasText: "Scheduled from the task editor" });
  await row.getByRole("button", { name: "Edit", exact: true }).click();
  assert.equal(
    await page
      .locator("#task-name")
      .evaluate((element) => element === document.activeElement),
    true,
  );
  await page.locator("#task-due").fill(day + "T18:30");
  await button("Save task").click();
  await field("New task").waitFor();
  planned = (await read("/tasks?limit=50")).items.find(
    ({ id }) => id === planned.id,
  );
  assert.equal(planned.dueAt, new Date(day + "T18:30:00+05:30").toISOString());

  await context.setOffline(true);
  await field("New task").fill("Offline deadline");
  await page.locator("#task-due").fill(day + "T20:00");
  await button("Add task").click();
  await page
    .getByText("1 task change waiting to sync.", { exact: false })
    .waitFor();
  await context.setOffline(false);
  await page.getByText("Offline deadline", { exact: true }).waitFor();
  const replayed = (await read("/tasks?limit=50")).items.filter(
    ({ title }) => title === "Offline deadline",
  );
  assert.equal(replayed.length, 1);
  assert.equal(
    replayed[0].dueAt,
    new Date(day + "T20:00:00+05:30").toISOString(),
  );
  await dock().getByRole("link", { name: "Today", exact: true }).click();
  await page
    .getByRole("region", { name: "Today’s other tasks" })
    .getByText("Scheduled from the task editor")
    .waitFor();
  console.log(
    "Capture recovery, task search, project filtering, deadline edit, account timezone, Today, and offline replay passed.",
  );

  await button("Start focus").click();
  await page.waitForURL("**/focus");
  await page.getByRole("timer", { name: "Elapsed focus time" }).waitFor();
  await button("Stop session").click();
  await button("Start session").waitFor();
  await go("/notes");
  await field("Title").fill("Workspace audit note");
  await field("Note").fill("A note saved from the keyboard.");
  await page.keyboard.press("Control+s");
  await page.getByText("Note created.", { exact: true }).waitFor();
  await page.getByText("Saved", { exact: true }).waitFor();
  await field("Filter notes").fill("workspace audit");
  await page
    .getByRole("button", { name: "Workspace audit note", exact: true })
    .waitFor();
  await page.reload();
  assert.equal(
    await field("Note").inputValue(),
    "A note saved from the keyboard.",
  );
  console.log(
    "Focus start and stop, note keyboard save, filtering, and reload passed.",
  );

  await go("/workouts");
  await field("Workout title").fill("Strength session");
  await button("Start workout").click();
  await page.getByRole("timer", { name: "Elapsed workout time" }).waitFor();
  await field("Exercise").fill("Squat");
  await field("Reps").fill("5");
  await field("Load (kg)").fill("40");
  await button("Add set").click();
  await page.getByText("1. Squat", { exact: true }).waitFor();
  assert.equal(await field("Exercise").inputValue(), "Squat");
  assert.equal(await field("Reps").inputValue(), "5");
  await button("Add set").click();
  await page.getByText("2. Squat", { exact: true }).waitFor();
  if (output) {
    await page.screenshot({ path: join(output, "workout-logger.png") });
  }
  await page.setViewportSize({ width: 320, height: 800 });
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    320,
    "Active workout fits a narrow viewport",
  );
  assert.deepEqual(await checkAxe(), [], "Active workout accessibility");
  await button("Finish workout").click();
  await page.getByText("Workout finished.", { exact: true }).waitFor();
  await page.reload();
  await page.locator("summary").filter({ hasText: "Strength session" }).click();
  await page.getByText("1. Squat", { exact: true }).waitFor();
  await page.getByText("2. Squat", { exact: true }).waitFor();
  console.log("Workout timer, consecutive sets, and saved history passed.");

  const findings = [];
  for (const route of routes) {
    const response = await go(route);
    assert.equal(response.status(), 200, route);
    await page.getByRole("heading", { level: 1 }).waitFor();
    await page.waitForFunction(
      () =>
        ![...document.querySelectorAll('[role="status"]')].some((node) =>
          /^(Loading|Checking)\b/.test(node.textContent.trim()),
        ),
    );
    await page.setViewportSize({ width: 320, height: 800 });
    const overflow = await page.evaluate(() =>
      document.documentElement.scrollWidth > window.innerWidth
        ? Array.from(document.body.querySelectorAll("*"))
            .filter(
              (element) =>
                element.getBoundingClientRect().right > window.innerWidth,
            )
            .slice(0, 5)
            .map(
              (element) =>
                element.tagName +
                " " +
                (element.id || element.getAttribute("class") || ""),
            )
        : null,
    );
    if (overflow) findings.push({ route, overflow });
    const violations = await checkAxe();
    if (violations.length) findings.push({ route, violations });
  }
  if (findings.length) console.log(JSON.stringify(findings, null, 2));
  assert.deepEqual(findings, []);
  assert.deepEqual(errors, []);
  console.log(
    "Passed signed-in navigation, 320px overflow and axe checks across " +
      routes.length +
      " routes.",
  );
} finally {
  await browser.close();
}
