import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";

const base = process.env.ALMOSTFLOW_VISUAL_ORIGIN ?? "http://127.0.0.1:3000";
const output = process.env.ALMOSTFLOW_VISUAL_OUTPUT;
const day = "2026-12-07";
const timezone = "Asia/Kolkata";
const owner = "00000000-0000-4000-8000-000000000001";
const tasks = [
  "Test pilot sign-in",
  "Draft launch post",
  "Outline next video",
  "Book equipment",
].map((title, index) => ({
  id: String(index + 1),
  title,
  version: "1",
  plannedDay: day,
  estimatedMinutes: null,
  dueAt: null,
  priority: index < 2 ? "HIGH" : "NORMAL",
  status: "OPEN",
}));
const blocks = [
  ["06:30", "07:30", "Morning routine"],
  ["08:30", "09:00", "Email + X"],
  ["09:30", "10:45", "Office"],
  ["11:00", "11:45", "Pilot check-in", "MEETING"],
  ["15:30", "16:15", "Equipment pickup", "APPOINTMENT"],
  ["19:00", "20:00", "Content"],
  ["21:00", "21:30", "Plan tomorrow"],
].map(([start, end, title, kind], index) => ({
  id: String(index + 1),
  title,
  startsAt: new Date(day + "T" + start + "+05:30").toISOString(),
  endsAt: new Date(day + "T" + end + "+05:30").toISOString(),
  kind: kind ?? "BLOCK",
  source: index === 3 ? "WORK" : "PERSONAL",
  completed: index < 2,
  version: "1",
  taskId: null,
}));
function dateAt(offset) {
  return new Date(Date.parse(day) + offset * 86400000)
    .toISOString()
    .slice(0, 10);
}
const agenda = { day, timezone, items: blocks };
const week = {
  startDay: day,
  timezone,
  days: Array.from({ length: 7 }, (_, index) =>
    index ? { day: dateAt(index), timezone, items: [] } : agenda,
  ),
};
const fixtures = {
  "/me": { id: owner, email: "review@example.com", timezone },
  "/home/today": {
    day,
    timezone,
    plan: null,
    dueTasks: [],
    plannedTasks: tasks,
    hasMoreDueTasks: false,
  },
  "/tasks": { items: tasks, nextCursor: null },
};

const browser = await chromium.launch({
  channel: process.env.ALMOSTFLOW_VISUAL_BROWSER ?? "msedge",
  args: ["--disable-lcd-text"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1672, height: 941 },
    locale: "en-GB",
    deviceScaleFactor: 1,
    reducedMotion: "reduce",
  });
  const pageErrors = [];
  const unhandled = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.clock.setFixedTime(new Date(day + "T10:15:00+05:30"));
  await page.route("**/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.slice(3);
    const headers = {
      "Access-Control-Allow-Origin": base,
      "Access-Control-Allow-Credentials": "true",
      "Access-Control-Allow-Headers": "x-almostflow-account, content-type",
    };
    const method = route.request().method();
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
    const data =
      path === "/events"
        ? url.searchParams.has("monthOf")
          ? { startDay: "2026-12-01", timezone, days: [agenda] }
          : url.searchParams.has("weekOf")
            ? week
            : agenda
        : fixtures[path];
    if (data === undefined || method !== "GET") {
      unhandled.push(path);
      return route.fulfill({ status: 404, headers, json: {} });
    }
    return route.fulfill({ headers, json: { data } });
  });
  await page.goto(base + "/today");
  await page.evaluate(() => document.fonts.ready);
  const panels = ["Agenda", "Calendar", "To-do"].map((name) =>
    page.getByRole("region", { name, exact: true }),
  );
  const [agendaCard, calendarCard, todoCard] = panels;
  await agendaCard.getByText(/2 of 7 done/).waitFor();
  await calendarCard
    .getByRole("button", { name: "7 December 2026, meeting, appointment" })
    .waitFor();
  await calendarCard.getByText("Equipment pickup", { exact: true }).waitFor();
  await todoCard.getByText("Test pilot sign-in", { exact: true }).waitFor();
  const quote = page.getByText("Make time for what matters.", { exact: true });
  const clock = page.getByRole("img", { name: "Local time 10:15" });
  const dock = page.getByRole("navigation", { name: "Workspace", exact: true });
  const desktop = await Promise.all(panels.map((panel) => panel.boundingBox()));
  assert.ok(desktop.every(Boolean));
  assert.ok(desktop.every((rect) => rect.y === desktop[0].y));
  assert.ok(desktop[0].x + desktop[0].width < desktop[1].x);
  assert.ok(desktop[1].x + desktop[1].width < desktop[2].x);
  assert.ok((await quote.boundingBox()).x < (await clock.boundingBox()).x);
  assert.ok(await dock.isVisible());
  if (output) {
    await mkdir(output, { recursive: true });
    await page.screenshot({ path: join(output, "planner-home-desktop.png") });
  }

  for (const name of ["Agenda", "Calendar", "To-do"]) {
    const opener = page.getByRole("button", { name: "Expand " + name });
    await opener.click();
    const dialog = page.getByRole("dialog", { name, exact: true });
    if (name === "Calendar") {
      await dialog.getByRole("button", { name: /Pilot check-in/ }).waitFor();
      assert.equal(
        await dialog
          .getByRole("button", { name: "Week", exact: true })
          .getAttribute("aria-pressed"),
        "true",
      );
    }
    if (output)
      await page.screenshot({
        path: join(output, "planner-" + name.toLowerCase() + "-expanded.png"),
      });
    await dialog.getByRole("button", { name: "Collapse", exact: true }).click();
    assert.equal(
      await opener.evaluate((element) => element === document.activeElement),
      true,
    );
    await opener.blur();
  }

  for (const width of [320, 390, 620, 760, 900, 1024, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      "Home overflow at " + width + "px",
    );
    assert.ok(await dock.isVisible());
    if (width <= 620) {
      const [agenda, calendar, todo] = await Promise.all(
        panels.map((panel) => panel.boundingBox()),
      );
      assert.ok(
        agenda.y + agenda.height < calendar.y &&
          calendar.y + calendar.height < todo.y,
      );
    }
    if (output && width === 390) {
      await page.screenshot({
        path: join(output, "planner-home-mobile-web.png"),
        fullPage: true,
      });
    }
  }
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(unhandled, []);
  console.log(
    "Three-card Home, responsive layout, expanded views, and focus restoration passed.",
  );
} finally {
  await browser.close();
}
