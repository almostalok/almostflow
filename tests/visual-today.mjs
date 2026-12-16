import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import axe from "axe-core";
import { chromium, firefox, webkit } from "playwright";

const base = process.env.ALMOSTFLOW_VISUAL_ORIGIN ?? "http://127.0.0.1:3000";
const output = process.env.ALMOSTFLOW_VISUAL_OUTPUT;
const day = "2026-12-11";
const monday = "2026-12-07";
const timezone = "Asia/Kolkata";
const owner = "00000000-0000-4000-8000-000000000001";
const dateAt = (offset) =>
  new Date(Date.parse(monday) + offset * 86400000).toISOString().slice(0, 10);
const instant = (local, onDay = day) =>
  new Date(onDay + "T" + local + ":00+05:30").toISOString();
const tasks = [
  "Draft launch post",
  "Edit the short video",
  "Reply to pilot feedback",
].map((title, index) => ({
  id: String(index + 1),
  title,
  version: "1",
  plannedDay: day,
  estimatedMinutes: [45, 30, 15][index],
  dueAt: null,
  priority: "HIGH",
  status: "OPEN",
}));
const habits = [
  ["06:30", "Water", [0, 1, 3, 4]],
  ["06:40", "Get ready", [0, 2, 3, 4]],
  ["07:00", "Workout + run", [1, 3, 4]],
  ["08:30", "Email + X", [0, 1, 3]],
  ["09:30", "Start work", [0, 1, 2]],
  ["19:00", "Content", [1, 3]],
  ["21:00", "Read", [0, 2]],
].map(([time, name, done], index) => ({
  id: "habit-" + index,
  time,
  name,
  checkedDays: done.map(dateAt),
  weekdays: index === 6 ? [1, 2, 3, 4, 5, 6, 7] : [1, 2, 3, 4, 5],
  createdDay: monday,
}));
const events = [
  {
    title: "Team sync",
    kind: "MEETING",
    source: "WORK",
    startsAt: instant("11:00"),
    endsAt: instant("11:30"),
  },
  {
    title: "Appointment",
    kind: "APPOINTMENT",
    source: "PERSONAL",
    startsAt: instant("15:30"),
    endsAt: instant("16:00"),
  },
].map((event, id) => ({
  ...event,
  id: String(id + 1),
  completed: false,
  version: "1",
  taskId: null,
}));
const agenda = { day, timezone, items: events };
const week = {
  startDay: monday,
  timezone,
  days: Array.from({ length: 7 }, (_, index) =>
    index === 4 ? agenda : { day: dateAt(index), timezone, items: [] },
  ),
};
const goals = [
  "Launch private pilot",
  "Publish four videos",
  "Run consistently",
].map((title, index) => ({
  id: "goal-" + index,
  title,
  category: null,
  horizon: "MONTHLY",
  targetDate: "2026-12-31",
  status: "OPEN",
  milestoneCount: 3,
  completedMilestoneCount: index === 0 ? 2 : 1,
  version: "1",
}));
const milestones = [
  "Invite pilot users",
  "Collect feedback",
  "Review sign-in flow",
].map((title, index) => ({
  id: "milestone-" + index,
  title,
  targetDate: null,
  status: index === 2 ? "OPEN" : "COMPLETED",
  version: "1",
}));
const usage = ["LAPTOP", "PHONE"].flatMap((kind) =>
  Array.from({ length: 5 }, (_, index) => ({
    kind,
    deviceId: kind,
    day: dateAt(index),
    capturedAt: instant("09:00", dateAt(index)),
    apps:
      kind === "LAPTOP"
        ? [
            { name: "Browser", seconds: 5400 + index * 500 },
            { name: "Editor", seconds: 4200 },
            { name: "Mail", seconds: 2700 },
          ]
        : [
            { name: "Social", seconds: 3000 + index * 400 },
            { name: "Messages", seconds: 2100 },
            { name: "Other", seconds: 900 },
          ],
  })),
);
const fixtures = {
  "/insights/studio": [
    {
      id: "sample",
      payload: {
        kind: "idea",
        title: "How I protect my first hour",
        outputs: [
          { platform: "YouTube Short", stage: "Script", deadline: day },
          {
            platform: "LinkedIn",
            stage: "Published",
            published: day,
            views: 1210,
            followers: 14,
            deadline: day,
          },
        ],
      },
    },
  ],
  "/me": {
    id: owner,
    displayName: "Anshu",
    email: "review@example.com",
    timezone,
  },
  "/home/today": {
    day,
    timezone,
    plan: null,
    dueTasks: [],
    plannedTasks: tasks,
    hasMoreDueTasks: false,
  },
  "/tasks": { items: tasks, nextCursor: null },
  "/projects": { items: [], nextCursor: null },
  "/habits/timetable": { today: day, items: habits },
  "/health/water": {
    day,
    totalMilliliters: 1200,
    items: [
      {
        id: "glass-1",
        version: "1",
        milliliters: 700,
        loggedAt: instant("08:00"),
      },
      {
        id: "glass-2",
        version: "1",
        milliliters: 500,
        loggedAt: instant("09:15"),
      },
    ],
  },
  "/goals": {
    items: [
      ...goals.map((goal, index) =>
        index === 0 ? { ...goal, parentGoalId: "goal-year" } : goal,
      ),
      {
        ...goals[0],
        id: "goal-year",
        title: "Ship Almostflow",
        horizon: "YEARLY",
      },
      {
        ...goals[0],
        id: "goal-week",
        title: "Complete pilot setup",
        horizon: "WEEKLY",
        parentGoalId: "goal-0",
      },
    ],
    nextCursor: null,
  },
  "/goals/goal-0/milestones": { items: milestones, nextCursor: null },
  "/goals/goal-0/links": { items: [], nextCursor: null },
  "/insights/screen-time": usage,
  ["/insights/weekly-reset/" + monday]: null,
  "/analytics/weekly": {
    totals: {
      habitCheckIns: 21,
      tasksCompleted: 18,
      focusSeconds: 15600,
      milestonesCompleted: 2,
    },
  },
  "/focus-sessions": [
    {
      id: "focus-1",
      startedAt: instant("09:35"),
      endedAt: null,
      targetMinutes: 25,
      pausedAt: null,
      pausedMs: "0",
      taskId: tasks[0].id,
    },
  ],
};

const engine = process.env.ALMOSTFLOW_VISUAL_ENGINE ?? "chromium";
const executablePath = process.env.ALMOSTFLOW_VISUAL_EXECUTABLE;
const browser = await { chromium, firefox, webkit }[engine].launch(
  engine === "chromium"
    ? {
        ...(executablePath
          ? { executablePath }
          : { channel: process.env.ALMOSTFLOW_VISUAL_BROWSER ?? "msedge" }),
        args: ["--disable-lcd-text"],
      }
    : {},
);
try {
  const page = await browser.newPage({
    viewport: { width: 1586, height: 992 },
    locale: "en-GB",
    deviceScaleFactor: 1,
    reducedMotion: "reduce",
  });
  const pageErrors = [],
    unhandled = [];
  const accessibility = [];
  const runAxe = process.env.ALMOSTFLOW_VISUAL_SKIP_AXE !== "1";
  let failWater = false;
  let timedSession = false;
  if (runAxe) await page.addInitScript({ content: axe.source });
  async function audit(label) {
    if (!runAxe) return;
    const violations = await page.evaluate(async () => {
      const result = await window.axe.run({
        runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
      });
      return result.violations.map(({ id, nodes }) => ({
        id,
        targets: nodes.map(({ target, failureSummary }) => ({
          target,
          failureSummary,
        })),
      }));
    });
    if (violations.length) accessibility.push({ label, violations });
  }
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.clock.setFixedTime(new Date(instant("09:41")));
  await page.addInitScript(
    ({ owner }) => {
      window.Notification = class {
        static permission = "granted";
        constructor(title) {
          window.deliveredWaterReminders = [
            ...(window.deliveredWaterReminders ?? []),
            title,
          ];
        }
      };
      localStorage.setItem(
        "almostflow.water." + owner,
        JSON.stringify({
          enabled: true,
          times: ["08:00", "11:00", "15:00"],
          quietFrom: "22:00",
          quietTo: "07:00",
          target: 2000,
        }),
      );
    },
    { owner },
  );
  await page.route("**/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.slice(3);
    const headers = {
      "Access-Control-Allow-Origin": base,
      "Access-Control-Allow-Credentials": "true",
      "Access-Control-Allow-Headers": "x-almostflow-account, content-type",
    };
    if (route.request().method() === "OPTIONS")
      return route.fulfill({ status: 204, headers });
    if (path === "/sync/tasks")
      return route.fulfill({
        headers,
        json: {
          data: {
            changes: tasks.map((task) => ({
              taskId: task.id,
              version: task.version,
              record: { ...task, createdAt: instant("09:00") },
            })),
            cursor: owner + ".1",
            hasMore: false,
          },
        },
      });
    if (path === "/events" && route.request().method() === "POST") {
      const body = route.request().postDataJSON();
      agenda.items.push({ ...body, version: "1", completed: false });
      return route.fulfill({ status: 201, headers, json: { data: body } });
    }
    if (failWater && path === "/health/water")
      return route.fulfill({ status: 503, headers, json: {} });
    const data = path.startsWith("/daily-plans/")
      ? {
          day: path.split("/").pop(),
          timezone,
          items: tasks.map((task) => ({
            taskId: task.id,
            title: task.title,
            plannedMinutes: task.estimatedMinutes,
          })),
          approvedAt: null,
        }
      : path === "/events"
        ? url.searchParams.has("monthOf")
          ? { startDay: "2026-12-01", timezone, days: [agenda] }
          : url.searchParams.has("weekOf")
            ? week
            : agenda
        : path === "/focus-sessions" && !timedSession
          ? []
          : fixtures[path];
    if (data === undefined || route.request().method() !== "GET") {
      unhandled.push(path);
      return route.fulfill({ status: 404, headers, json: {} });
    }
    return route.fulfill({ headers, json: { data } });
  });
  if (output) await mkdir(output, { recursive: true });
  const snapshot = (name, fullPage = false) =>
    output && page.screenshot({ path: join(output, name + ".png"), fullPage });
  await page.goto(base + "/today");
  await page.evaluate(() => document.fonts.ready);
  const panels = ["Habits", "To-do", "Calendar"].map((name) =>
    page.getByRole("region", { name, exact: true }),
  );
  await panels[0].getByText(/3 of 7 routines complete/).waitFor();
  await panels[1].getByText("Draft launch post", { exact: true }).waitFor();
  await panels[2].getByText("Appointment", { exact: true }).first().waitFor();
  await page.getByText("1.2 / 2 L", { exact: true }).waitFor();
  await page.getByRole("img", { name: "Local time 09:41" }).waitFor();
  const dock = page.getByRole("navigation", { name: "Workspace", exact: true });
  const [habits, tasksBox, schedule, focusBox, rail] = await Promise.all(
    [...panels, page.getByRole("region", { name: "Focus mode" }), dock].map(
      (el) => el.boundingBox(),
    ),
  );
  assert.deepEqual(await dock.getByRole("link").allTextContents(), [
    "Today",
    "Tasks",
    "Calendar",
    "Habits",
    "Goals",
    "Studio",
  ]);
  assert.ok(rail.y > focusBox.y && schedule.x + schedule.width < tasksBox.x);
  assert.equal(habits.x, schedule.x);
  await page.waitForFunction(() => document.fonts.status === "loaded");
  await page.getByRole("button", { name: "Start focus" }).waitFor();
  console.log("Focus and timeline bounds", focusBox, schedule);
  await page
    .getByRole("button", { name: "Scroll schedule cards up" })
    .waitFor();
  await page.waitForFunction(
    () => document.querySelector('[aria-label="schedule cards"]').scrollTop > 0,
  );
  await snapshot("planner-home-desktop");
  await page.getByText("0 of 3 planned tasks done").waitFor();
  await page.getByRole("button", { name: "Open voice capture" }).click();
  await page.getByLabel("Review task").fill("Typed fallback");
  await page.getByRole("button", { name: "Close voice capture" }).click();
  await page.getByRole("button", { name: "Reserve time" }).waitFor();

  await audit("Desktop Home");
  const duration = page.getByRole("combobox", { name: "Focus duration" });
  if (
    await duration.evaluate(
      (el) => getComputedStyle(el).appearance === "base-select",
    )
  ) {
    await duration.click();
    await page.waitForFunction(
      () =>
        document
          .querySelector("select[aria-label='Focus duration']")
          .matches(":open"),
      undefined,
      { timeout: 2500 },
    );
    await snapshot("duration-picker");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    assert.equal(await duration.inputValue(), "60");
    await duration.click();
    await page.keyboard.press("Escape");
    assert.equal(await duration.inputValue(), "60");
    await duration.selectOption("45");
    console.log("Focus duration popup, keyboard choice and escape passed.");
  }
  await page.getByRole("button", { name: "Switch task" }).click();
  await page.getByRole("heading", { name: "Edit the short video" }).waitFor();
  await page
    .getByRole("button", { name: "Focus on Draft launch post" })
    .click();
  await page.getByRole("heading", { name: "Draft launch post" }).waitFor();

  const workspace = page.locator("[data-workspace-scroll]");
  const switchHome = async (name) => {
    const group = page.getByRole("group", { name: "Today panels" });
    if (await group.isVisible()) {
      const control = group.getByRole("button", { name, exact: true });
      await control.click();
      assert.equal(await control.getAttribute("aria-pressed"), "true");
    }
    assert.ok(
      await workspace.evaluate((el) => el.scrollHeight <= el.clientHeight + 1),
      "Home page overflows at " + JSON.stringify(page.viewportSize()),
    );
  };
  const focusStrip = page.getByRole("region", { name: "Focus mode" });
  const waterStrip = page.getByRole("region", { name: "Water", exact: true });
  for (const [width, height] of [
    [1476, 786],
    [1280, 720],
  ]) {
    await page.setViewportSize({ width, height });
    await workspace.evaluate((el) => {
      el.scrollTop = 0;
    });
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => resolve(true)),
          ),
        ),
    );
    const [focus, water, navigation] = await Promise.all(
      [focusStrip, waterStrip, dock].map((element) => element.boundingBox()),
    );
    assert.ok(
      focus.y < navigation.y && water.y + water.height <= navigation.y,
      `Home utilities must sit above navigation at ${width} × ${height}`,
    );
    assert.ok(navigation.y + navigation.height <= height);
    await switchHome("Schedule");
    await page.waitForFunction(
      () => {
        const button = document
          .querySelector(".focusPaper button")
          ?.getBoundingClientRect();
        const schedule = document
          .querySelector('[aria-label="schedule cards"]')
          ?.getBoundingClientRect();
        return (
          button &&
          schedule &&
          button.top >= schedule.top &&
          button.bottom <= schedule.bottom
        );
      },
      undefined,
      { timeout: 3500 },
    );
    if (width === 1476) await snapshot("planner-home-short-desktop");
  }
  for (const [width, height] of [
    [1024, 600],
    [900, 460],
    [768, 800],
    [390, 720],
    [320, 360],
  ]) {
    await page.setViewportSize({ width, height });
    await switchHome("Progress");
    const lastAction = waterStrip.getByRole("button", { name: "Log water" });
    await lastAction.scrollIntoViewIfNeeded();
    const [button, navigation, scrollArea] = await Promise.all(
      [lastAction, dock, workspace].map((element) => element.boundingBox()),
    );
    assert.ok(button.y >= 0 && button.y + button.height <= height);
    assert.ok(navigation.y + navigation.height <= height);
    assert.ok(
      scrollArea.y + scrollArea.height <= navigation.y &&
        button.y + button.height <= navigation.y,
    );
    assert.ok(
      await workspace.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    );
    await workspace.evaluate((element) => {
      element.scrollTop = 0;
    });
  }
  await page.setViewportSize({ width: 390, height: 720 });
  await page.getByRole("link", { name: "Skip to content" }).focus();
  await page.keyboard.press("Enter");
  assert.ok(
    await page
      .locator("#today-content")
      .evaluate((el) => el === document.activeElement),
  );
  await switchHome("Schedule");
  await page.setViewportSize({ width: 1586, height: 992 });

  for (const name of ["Habits", "To-do", "Calendar", "Water"]) {
    await switchHome(
      name === "To-do" ? "Tasks" : name === "Water" ? "Progress" : "Schedule",
    );
    const opener = page.getByRole("button", {
      name: name === "Water" ? "Log water" : "Expand " + name,
    });
    await opener.click();
    const dialog = page.getByRole("dialog", { name, exact: true });
    if (name === "Habits") {
      await dialog.getByRole("table").waitFor();
      assert.equal(await dialog.getByRole("columnheader").count(), 8);
      await dialog
        .getByRole("heading", { name: "Habit completions" })
        .waitFor();
    }
    if (name === "To-do")
      await dialog
        .getByRole("button", { name: "Plan Draft launch post" })
        .click();
    if (name === "Calendar")
      await dialog.getByRole("button", { name: /Team sync/ }).waitFor();
    if (name === "Water")
      await dialog.getByText("700 ml", { exact: false }).waitFor();
    await snapshot("planner-" + name.toLowerCase() + "-expanded");
    await audit("Desktop " + name);
    await dialog.getByRole("button", { name: "Collapse", exact: true }).click();
    assert.equal(
      await opener.evaluate((element) => element === document.activeElement),
      true,
    );
    await opener.blur();
  }
  await page.setViewportSize({ width: 390, height: 720 });
  for (const name of ["Habits", "To-do", "Calendar", "Water"]) {
    await switchHome(
      name === "To-do" ? "Tasks" : name === "Water" ? "Progress" : "Schedule",
    );
    const opener = page.getByRole("button", {
      name: name === "Water" ? "Log water" : "Expand " + name,
    });
    await opener.click();
    const dialog = page.getByRole("dialog", { name, exact: true });
    if (name === "Habits") {
      await dialog.getByRole("table").waitFor();
      const viewport = dialog.getByRole("region", {
        name: "Weekly habit timetable",
      });
      await viewport
        .getByRole("button", { name: "Fri 11", exact: true })
        .waitFor();
      assert.ok(await viewport.evaluate((element) => element.scrollLeft > 0));
    }
    if (name === "To-do") {
      await dialog
        .getByRole("button", { name: "Plan Draft launch post" })
        .click();
      const details = dialog.getByRole("heading", {
        name: "Draft launch post",
      });
      await page.waitForFunction(
        () => document.activeElement?.textContent === "Draft launch post",
      );
      const box = await details.boundingBox();
      assert.ok(box.y >= 0 && box.y + box.height < 650);
      const collapse = await dialog
        .getByRole("button", { name: "Collapse" })
        .boundingBox();
      assert.ok(collapse.y >= 0 && collapse.y + collapse.height < 145);
    }
    if (name === "Calendar") {
      const event = dialog.getByRole("button", { name: /Team sync/ });
      await event.waitFor();
      assert.ok(
        await event.evaluate(
          (button) =>
            button.querySelector("strong").getBoundingClientRect().bottom <=
            button.getBoundingClientRect().bottom,
        ),
        "Short calendar blocks must show the event title",
      );
    }
    assert.equal(
      await page.evaluate(
        () => getComputedStyle(document.documentElement).overflow,
      ),
      "hidden",
    );
    await audit("Phone " + name);
    await snapshot("planner-" + name.toLowerCase() + "-phone");
    await page.keyboard.press("Escape");
    assert.equal(await dialog.count(), 0);
    assert.equal(
      await opener.evaluate((element) => element === document.activeElement),
      true,
    );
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
    assert.ok(
      await workspace.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    );
    if (width <= 980) {
      await switchHome("Tasks");
      assert.ok(await panels[1].isVisible());
      await switchHome("Schedule");
      assert.ok((await panels[0].isVisible()) && (await panels[2].isVisible()));
    }
    if (width === 390) {
      await workspace.evaluate((el) => {
        el.scrollTop = 0;
      });
      await page.reload();
      await page
        .getByRole("button", { name: "Scroll schedule cards up" })
        .waitFor();
      await page.evaluate(() => document.fonts.ready);
      await snapshot("planner-home-mobile-web", true);
    }
  }
  await page.setViewportSize({ width: 1586, height: 992 });
  await page.goto(base + "/goals");
  await page
    .getByRole("heading", { name: "Launch private pilot", exact: true })
    .waitFor();
  await snapshot("planner-goals");
  await audit("Desktop Goals");
  await page.clock.setFixedTime(new Date(instant("11:00")));
  await page.reload();
  await page.waitForFunction(
    () => window.deliveredWaterReminders?.length === 1,
  );
  assert.deepEqual(await page.evaluate(() => window.deliveredWaterReminders), [
    "Time for water",
  ]);
  await page.clock.setFixedTime(new Date(instant("09:41")));
  failWater = true;
  await page.goto(base + "/today");
  await page.getByRole("button", { name: "Log water" }).click();
  const water = page.getByRole("dialog", { name: "Water", exact: true });
  await water
    .getByText("Couldn’t load today’s log.", { exact: false })
    .waitFor();
  assert.equal(await water.getByText("Loading today’s log…").count(), 0);
  failWater = false;
  await water.getByRole("button", { name: "Try again", exact: true }).click();
  await water.getByText("700 ml", { exact: false }).waitFor();
  await page.goto(base + "/insights");
  await page
    .getByRole("region", { name: "Laptop usage" })
    .getByText("Browser")
    .waitFor();
  await snapshot("planner-screen-time");
  await audit("Desktop Insights");
  await page.getByRole("button", { name: "Weekly reset" }).click();
  await page.getByRole("heading", { name: "Plan next week" }).waitFor();
  await snapshot("planner-weekly-reset");
  await audit("Desktop Weekly reset");
  timedSession = true;
  await page.goto(base + "/focus");
  await page.getByRole("timer", { name: "Focus time remaining" }).waitFor();
  await snapshot("planner-focus");
  await audit("Desktop active Focus");
  await page.goto(base + "/studio");
  await page
    .getByRole("heading", { name: "How I protect my first hour" })
    .waitFor();
  assert.doesNotMatch(await page.locator("main").innerText(), /NaN|undefined/);
  await snapshot("studio");
  await audit("Creator studio");
  await page.goto(base + "/plan");
  await page.getByRole("heading", { name: "Priorities" }).waitFor();
  await snapshot("plan");
  await audit("Plan tomorrow");
  await page.goto(base + "/today");
  await page.getByRole("button", { name: "Reserve time" }).click();
  await page.getByRole("button", { name: /^Focus on task/ }).waitFor();
  const added = agenda.items.at(-1);
  assert.equal(added.kind, "BLOCK");
  assert.equal(added.taskId, tasks[0].id);
  assert.ok(
    events
      .slice(0, -1)
      .every((e) => added.endsAt <= e.startsAt || added.startsAt >= e.endsAt),
  );
  const many = Array.from({ length: 18 }, (_, i) => ({
    ...tasks[0],
    id: "many-" + i,
    title: "Prepare episode " + (i + 1),
  }));
  tasks.push(...many);
  await page.reload();
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 780 });
    for (const name of ["quick tasks", "schedule cards"]) {
      await switchHome(name === "quick tasks" ? "Tasks" : "Schedule");
      const viewport = page.getByRole("region", { name, exact: true });
      await page
        .getByRole("button", { name: "Scroll " + name + " down", exact: true })
        .waitFor();
      await viewport.focus();
      await page.keyboard.press("End");
      await page.waitForFunction((label) => {
        const v = document.querySelector('[aria-label="' + label + '"]');
        return (
          !!v &&
          v.scrollTop > 0 &&
          v.scrollTop + v.clientHeight >= v.scrollHeight - 1
        );
      }, name);
      await page
        .getByRole("button", { name: "Scroll " + name + " up", exact: true })
        .click();
      await page.waitForFunction((label) => {
        const v = document.querySelector('[aria-label="' + label + '"]');
        return v.scrollTop + v.clientHeight < v.scrollHeight - 1;
      }, name);
      await viewport.focus();
      await page.keyboard.press("Home");
      await page.waitForFunction(
        (label) =>
          document.querySelector('[aria-label="' + label + '"]').scrollTop <= 1,
        name,
      );
    }
    await switchHome("Tasks");
    await page
      .getByRole("checkbox", { name: "Prepare episode 18", exact: true })
      .scrollIntoViewIfNeeded();
    await audit("Scrolling task cards " + width);
    await page.getByRole("button", { name: "Expand To-do" }).click();
    const expandedTasks = page
      .getByRole("dialog", { name: "To-do" })
      .getByRole("region", { name: "planner tasks" })
      .filter({ hasText: "Prepare episode 18" });
    await expandedTasks.and(page.locator('[tabindex="0"]')).focus();
    await page.keyboard.press("End");
    await expandedTasks
      .getByText("Prepare episode 18", { exact: true })
      .waitFor();
    await page.waitForFunction(() =>
      Array.from(
        document.querySelectorAll('dialog [aria-label="planner tasks"]'),
      ).some(
        (v) => v.textContent.includes("Prepare episode 18") && v.scrollTop > 0,
      ),
    );
    await page.keyboard.press("Escape");
  }
  await page.goto(base + "/tasks");
  const results = page.getByRole("region", { name: "task results" });
  await results.getByText("Prepare episode 18", { exact: true }).waitFor();

  await results.and(page.locator('[tabindex="0"]')).focus();
  await page.keyboard.press("End");
  await page.waitForFunction(
    () => document.querySelector('[aria-label="task results"]').scrollTop > 0,
  );

  assert.match(await results.ariaSnapshot(), /Prepare episode 18/);
  // Playwright Firefox crashes during axe traversal of /tasks on Windows, even with a single result.
  const scanTasks = engine !== "firefox" || process.platform !== "win32";
  if (scanTasks) await audit("Task results at 320");
  await page
    .getByRole("searchbox", { name: "Search tasks" })
    .fill("episode 18");
  await results
    .getByText("Prepare episode 17", { exact: true })
    .waitFor({ state: "detached" });
  await page.getByText("Prepare episode 18", { exact: true }).waitFor();
  if (scanTasks) await audit("Filtered task results at 320");
  else
    console.log(
      "Windows Firefox /tasks: accessibility tree and keyboard checks only. Axe skipped on this route.",
    );
  assert.deepEqual(accessibility, [], JSON.stringify(accessibility));
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(unhandled, []);
  console.log(
    engine +
      " planner screens, task scrolling, responsive navigation and focus restoration passed." +
      (runAxe ? " Automated accessibility checks passed." : ""),
  );
} finally {
  await browser.close();
}
