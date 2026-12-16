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
  "/studio",
  "/habits",
  "/focus",
  "/goals",
  "/analytics",
  "/insights",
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
          values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
        },
      });
      return result.violations.map(({ id, nodes }) => ({
        id,
        targets: nodes.map(
          ({ target, failureSummary }) =>
            target.join(" ") + " " + failureSummary,
        ),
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
        return response.status === 204 ? null : (await response.json()).data;
      },
      { url: apiOrigin + "/v1" + path },
    );

  async function inspectEntry(stage) {
    const original = page.viewportSize();
    await page.setViewportSize({ width: 320, height: 640 });
    await page.evaluate(() => document.fonts.ready.then(() => true));
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      stage + " horizontal overflow",
    );
    assert.deepEqual(await checkAxe(), [], stage + " accessibility");
    if (output)
      await page.screenshot({
        path: join(output, stage + "-phone.png"),
        fullPage: true,
      });
    await page.setViewportSize(original);
  }
  await go("/");
  await heading(/One day.*One clear focus/).waitFor();
  const homeMark = await link("Almostflow home")
    .locator("svg ellipse")
    .first()
    .getAttribute("rx");
  assert.ok(homeMark);
  const preview = page.getByRole("region", { name: "Planner preview" });
  await preview
    .getByRole("img", { name: /Today showing the current task/ })
    .evaluate((image) => image.decode());
  if (output) {
    await mkdir(output, { recursive: true });
    await page.screenshot({
      path: join(output, "landing.png"),
      fullPage: true,
    });
  }
  const calendarPreview = preview.getByRole("button", {
    name: "Calendar",
    exact: true,
  });
  await calendarPreview.click();
  assert.equal(await calendarPreview.getAttribute("aria-pressed"), "true");
  await preview
    .getByRole("img", { name: /expanded weekly calendar/ })
    .evaluate((image) => image.decode());
  await link("Create your workspace").click();
  await heading("Create your account").waitFor();
  await inspectEntry("register");
  if (output) await page.screenshot({ path: join(output, "register.png") });
  await button("Back to sign in").click();
  await heading("Sign in").waitFor();
  assert.equal(new URL(page.url()).searchParams.has("start"), false);
  await page.reload();
  await heading("Sign in").waitFor();
  assert.equal(new URL(page.url()).pathname, "/signin");
  assert.equal(
    await link("Almostflow home")
      .locator("svg ellipse")
      .first()
      .getAttribute("rx"),
    homeMark,
  );
  if (output) await page.screenshot({ path: join(output, "sign-in.png") });
  await inspectEntry("sign-in");
  await button("Show password").click();
  assert.equal(await field("Password").getAttribute("type"), "text");
  await button("Hide password").click();
  await button("Create an account").click();
  const testEmail = "workspace-qa-" + randomUUID() + "@example.com",
    testPassword = randomUUID();
  await field("Email").fill(testEmail);
  await field("Password").fill("short");
  await page.getByText("7 more characters needed").waitFor();
  await field("Password").fill(testPassword);
  await page.getByText(/Minimum length reached/).waitFor();
  await button("Create account").click();
  await inspectEntry("profile");
  await field("Display name").fill("Workspace QA");
  const detectedZone = await field("Time zone").inputValue();
  await field("Time zone").fill("London");
  await page.keyboard.press("Escape");
  assert.equal(await field("Time zone").inputValue(), detectedZone);
  await field("Time zone").fill("Invalid/City");
  await button("Continue").click();
  await page.getByText("Select a time zone from the list.").waitFor();
  await field("Time zone").fill("Kolkata");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  assert.equal(await field("Time zone").inputValue(), "Asia/Kolkata");
  assert.equal(
    await page.getByText("Select a time zone from the list.").count(),
    0,
  );
  if (output) await page.screenshot({ path: join(output, "setup.png") });
  await button("Continue").click();
  await button("Back").click();
  assert.equal(await field("Display name").inputValue(), "Workspace QA");
  await field("Time zone").fill("Asia/Kolkata");
  await button("Continue").click();
  await heading("Start your planner").waitFor();
  await page.reload();
  await heading("Start your planner").waitFor();
  assert.deepEqual(await checkAxe(), [], "Starter onboarding accessibility");
  const firstTask = "Onboarding task for tomorrow";
  await inspectEntry("starter");
  await button("Draft a post").click();
  await button("Back").click();
  await button("Continue").click();
  assert.equal(
    await page
      .getByRole("textbox", { name: "Task name", exact: true })
      .inputValue(),
    "Draft a post",
  );
  if (output) await page.screenshot({ path: join(output, "starter.png") });
  await page
    .getByRole("textbox", { name: "Task name", exact: true })
    .fill(firstTask);
  await page
    .getByRole("combobox", { name: "Planned for", exact: true })
    .selectOption("tomorrow");
  let acceptedStarterId;
  const starterRequest = async (route) => {
    if (route.request().method() !== "POST" || acceptedStarterId)
      return route.continue();
    const saved = await route.fetch();
    if (saved.ok()) {
      acceptedStarterId = route.request().postDataJSON().id;
      await route.fulfill({ response: saved, status: 503 });
    } else await route.fulfill({ response: saved });
  };
  await page.route("**/v1/tasks", starterRequest);
  await button("Add task and continue").click();
  await page
    .getByRole("alert")
    .getByText("Couldn’t save your task. Your draft is still here.")
    .waitFor();
  assert.equal(
    await page
      .getByRole("textbox", { name: "Task name", exact: true })
      .inputValue(),
    firstTask,
  );
  await button("Add task and continue").click();
  const starterTodo = page.getByRole("dialog", { name: "To-do", exact: true });
  await starterTodo
    .getByRole("checkbox", { name: firstTask, exact: true })
    .waitFor();
  assert.equal(
    await starterTodo
      .getByRole("button", { name: "Upcoming" })
      .getAttribute("aria-pressed"),
    "true",
  );
  const created = (await read("/tasks")).items.filter(
    ({ title }) => title === firstTask,
  );
  assert.deepEqual(
    created.map(({ id }) => id),
    [acceptedStarterId],
  );
  await page.unroute("**/v1/tasks", starterRequest);
  await starterTodo
    .getByRole("button", { name: "Collapse", exact: true })
    .click();
  await heading("Quick tasks").waitFor();
  assert.equal(
    await link("Almostflow today")
      .locator("svg ellipse")
      .first()
      .getAttribute("rx"),
    homeMark,
  );
  console.log(
    "Landing, sign-in, editable profile setup, and idempotent first task passed.",
  );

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
  await menu.getByRole("button", { name: "Health", exact: true }).click();
  assert.equal(await menu.getByRole("link").count(), 4);
  await page.setViewportSize({ width: 320, height: 600 });
  await menu.getByRole("button", { name: "All", exact: true }).click();
  for (const name of ["Quick capture", "Customize Today"])
    assert.ok(await menu.getByRole("button", { name }).isVisible());
  if (output) await page.screenshot({ path: join(output, "menu-phone.png") });
  await page.setViewportSize({ width: 1280, height: 900 });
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
  await link("Skip to content").focus();
  await page.keyboard.press("Control+k");
  await finder.fill("not-a-workspace-page");
  await page.getByText("No pages match that search.").waitFor();
  await page.keyboard.press("Escape");
  assert.equal(
    await link("Skip to content").evaluate(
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
  await page.keyboard.press("Control+k");
  await menu.getByRole("button", { name: "Quick capture" }).click();
  await field("What’s on your mind?").fill("A capture draft that follows me");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+k");
  await menu.getByRole("link", { name: "Tasks", exact: true }).click();
  await page.waitForURL("**/tasks");
  await page.keyboard.press("Control+k");
  await menu.getByRole("button", { name: "Quick capture" }).click();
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
  const browse = page.getByTitle("Search workspace");
  await browse.click();
  await menu.waitFor();
  await page.keyboard.press("Escape");
  assert.equal(
    await browse.evaluate((node) => node === document.activeElement),
    true,
  );
  await page
    .getByRole("region", { name: "To-do" })
    .getByText("Scheduled from the task editor")
    .waitFor();
  console.log(
    "Capture recovery, task search, project filtering, deadline edit, account timezone, Today, and offline replay passed.",
  );

  const filter = page.getByRole("combobox", {
    name: "Filter tasks by project",
  });
  await filter.selectOption({ label: projectTitle });
  await page
    .getByRole("region", { name: "To-do" })
    .getByText("Scheduled from the task editor")
    .waitFor();
  await filter.selectOption({ label: "All projects" });
  const homeTodo = page.getByRole("region", { name: "To-do", exact: true });
  await context.setOffline(true);
  await homeTodo.getByLabel("Add a task").fill("Planned from Home offline");
  await homeTodo.getByRole("button", { name: "Add", exact: true }).click();
  await homeTodo
    .getByText("Planned from Home offline", { exact: true })
    .waitFor();
  await context.setOffline(false);
  await page.getByText("Tasks synced.", { exact: true }).waitFor();
  const homeTask = (await read("/tasks?planned=" + day)).items.find(
    ({ title }) => title === "Planned from Home offline",
  );
  assert.equal(homeTask.plannedDay, day);
  assert.equal(homeTask.dueAt, null);
  const habits = page.getByRole("region", { name: "Habits", exact: true });
  const homeCalendar = page.getByRole("region", {
    name: "Calendar",
    exact: true,
  });
  const todoVisibility = async () =>
    homeTodo.getByText("Planned from Home offline", { exact: true }).waitFor();
  const write = (path, method, body) =>
    page.evaluate(
      async ({ url, method, body }) => {
        const response = await fetch(url, {
          credentials: "include",
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        if (!response.ok)
          throw new Error(method + " returned " + response.status);
        return response.status === 204 ? null : (await response.json()).data;
      },
      { url: apiOrigin + "/v1" + path, method, body },
    );
  const appointment = await write("/events", "POST", {
    id: randomUUID(),
    title: "Pilot appointment",
    taskId: homeTask.id,
    kind: "APPOINTMENT",
    source: "PERSONAL",
    startsAt: new Date(day + "T15:30:00+05:30").toISOString(),
    endsAt: new Date(day + "T16:00:00+05:30").toISOString(),
    repeat: { frequency: "DAILY" },
  });
  await page.reload();
  await homeCalendar.getByText("Pilot appointment", { exact: true }).waitFor();
  await homeCalendar.getByText("15:30", { exact: true }).waitFor();
  await write("/events/" + appointment.id + "/completion", "PUT", {
    completed: true,
    occurrenceDay: day,
  });
  assert.equal((await read("/tasks/" + homeTask.id)).status, "OPEN");
  const nextDay = new Date(Date.parse(day + "T00:00:00Z") + 86400000)
    .toISOString()
    .slice(0, 10);
  const nextSchedule = await read("/events?day=" + nextDay);
  assert.equal(
    nextSchedule.items.find(({ id }) => id === appointment.id).completed,
    false,
  );
  for (const period of ["week", "month"]) {
    const report = await read(
      "/events/agenda-history?period=" + period + "&day=" + day,
    );
    assert.equal(
      report.days.reduce((total, entry) => total + entry.completed, 0),
      1,
    );
  }
  await write("/events/" + appointment.id + "/completion", "PUT", {
    completed: false,
    occurrenceDay: day,
  });
  assert.ok(
    (await read("/events/agenda-history?period=week&day=" + day)).days.every(
      ({ completed }) => completed === 0,
    ),
  );
  await homeCalendar.getByRole("button", { name: /Show month/ }).click();
  if (nextDay.slice(0, 7) !== day.slice(0, 7))
    await homeCalendar.getByRole("button", { name: "Next month" }).click();
  await homeCalendar
    .getByRole("button", {
      name: new RegExp("^" + Number(nextDay.slice(-2)) + " "),
    })
    .click();
  await homeCalendar.getByText("Pilot appointment", { exact: true }).waitFor();
  await todoVisibility();
  await homeCalendar
    .getByRole("button", { name: "Today", exact: true })
    .click();
  await button("Expand Habits").click();
  const timetable = page.getByRole("dialog", { name: "Habits", exact: true });
  await timetable
    .getByRole("button", { name: "Add habit", exact: true })
    .click();
  const habitEditor = page.getByRole("dialog", {
    name: "Add habit",
    exact: true,
  });
  await habitEditor.getByLabel("Name").fill("Morning water");
  await habitEditor.getByLabel("Time").fill("06:30");
  const isoWeekday = new Date(day + "T00:00:00Z").getUTCDay() || 7;
  if (isoWeekday > 5)
    await habitEditor.getByLabel(isoWeekday === 6 ? "Sat" : "Sun").check();
  await habitEditor.getByRole("button", { name: "Create habit" }).click();
  await habitEditor.waitFor({ state: "hidden" });
  const when = new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(day + "T00:00:00Z"));
  await timetable
    .getByRole("button", { name: "Add habit", exact: true })
    .click();
  await habitEditor.getByLabel("Name").fill("Evening review");
  await habitEditor.getByLabel("Time").fill("21:00");
  if (isoWeekday > 5)
    await habitEditor.getByLabel(isoWeekday === 6 ? "Sat" : "Sun").check();
  await habitEditor.getByRole("button", { name: "Create habit" }).click();
  await habitEditor.waitFor({ state: "hidden" });
  const overlappingWrites = [];
  const habitWriteUrl = "**/v1/habits/*/completions/*";
  await page.route(habitWriteUrl, async (route) => {
    if (route.request().method() !== "PUT") return route.continue();
    overlappingWrites.push(route);
    if (overlappingWrites.length === 2)
      await Promise.all(overlappingWrites.map((write) => write.continue()));
  });
  const morning = timetable.getByRole("checkbox", {
    name: "Complete Morning water " + when,
    exact: true,
  });
  const evening = timetable.getByRole("checkbox", {
    name: "Complete Evening review " + when,
    exact: true,
  });
  await morning.check();
  const savedSecond = page.waitForResponse(
    (response) =>
      response.request().method() === "PUT" &&
      response.url().includes("/completions/") &&
      response.ok(),
  );
  await evening.check();
  await savedSecond;
  await page.unroute(habitWriteUrl);
  await timetable.getByText("2 of 2 done", { exact: true }).waitFor();
  await timetable
    .getByRole("button", { name: "View habit history", exact: true })
    .click();
  await timetable
    .getByRole("button", { name: "Month", exact: true, pressed: true })
    .waitFor();
  await timetable
    .getByRole("button", { name: "Collapse", exact: true })
    .click();
  await habits.locator("summary").click();
  await habits
    .getByRole("checkbox", { name: "Complete Morning water", exact: true })
    .waitFor();
  assert.equal(
    await habits
      .getByRole("checkbox", { name: "Complete Morning water", exact: true })
      .isChecked(),
    true,
  );
  await button("Log water").click();
  const water = page.getByRole("dialog", { name: "Water", exact: true });
  await context.grantPermissions(["notifications"], { origin: webOrigin });
  const switcher = water.getByRole("switch");
  for (const value of ["true", "false"]) {
    await switcher.click();
    await water.getByRole("switch", { checked: value === "true" }).waitFor();
  }
  await water.getByRole("button", { name: "Edit", exact: true }).click();
  await water.getByLabel("Reminder times").waitFor();
  await water.getByRole("button", { name: "Cancel", exact: true }).click();
  await water.getByRole("button", { name: "+ 250 ml", exact: true }).click();
  await water.getByText(/^\d{2}:\d{2} · 250 ml$/).waitFor();
  assert.equal((await read("/health/water?day=" + day)).totalMilliliters, 250);
  await water.getByRole("button", { name: "Collapse", exact: true }).click();
  await button("Expand Calendar").click();
  const calendar = page.getByRole("dialog", { name: "Calendar", exact: true });
  await calendar.getByRole("button", { name: "Schedule", exact: true }).click();
  await calendar
    .getByRole("button", { name: /Pilot appointment/ })
    .first()
    .waitFor();
  await calendar
    .getByRole("checkbox", { name: "Personal", exact: true })
    .uncheck();
  await calendar
    .getByText("No events for these calendar sources this week.")
    .waitFor();
  await calendar
    .getByRole("button", { name: "Add block", exact: true })
    .click();
  const editor = page.getByRole("dialog", {
    name: "New time block",
    exact: true,
  });
  await editor.getByLabel("Title", { exact: true }).fill("Work meeting");
  await editor.getByLabel("Calendar", { exact: true }).selectOption("WORK");
  await editor
    .getByLabel("Event type", { exact: true })
    .selectOption("MEETING");
  await editor
    .getByRole("button", { name: "Add time block", exact: true })
    .click();
  await calendar.getByRole("button", { name: /Work meeting/ }).waitFor();
  await calendar.getByRole("button", { name: "Week", exact: true }).click();
  await calendar.getByRole("button", { name: /Work meeting/ }).waitFor();
  const outsideWeek = new Date(Date.parse(day + "T00:00:00Z") + 35 * 86400000)
    .toISOString()
    .slice(0, 10);
  await calendar
    .getByRole("button", { name: "Add block", exact: true })
    .click();
  await editor
    .getByLabel("Title", { exact: true })
    .fill("Confirmed calendar overlap");
  await editor.getByLabel("Calendar", { exact: true }).selectOption("WORK");
  await editor
    .getByLabel("Start", { exact: true })
    .fill(outsideWeek + "T15:35");
  await editor.getByLabel("End", { exact: true }).fill(outsideWeek + "T15:55");
  const saveBlock = editor.getByRole("button", {
    name: "Add time block",
    exact: true,
  });
  await saveBlock.click();
  await editor
    .getByText("Overlaps Pilot appointment. Save again to keep both blocks.")
    .waitFor();
  assert.ok(
    !(await read("/events?day=" + outsideWeek)).items.some(
      ({ title }) => title === "Confirmed calendar overlap",
    ),
  );
  await saveBlock.click();
  await editor.waitFor({ state: "hidden" });
  await calendar
    .getByRole("button", { name: /Confirmed calendar overlap/ })
    .waitFor();
  await calendar.getByRole("button", { name: "Collapse", exact: true }).click();
  await button("Expand To-do").click();
  const todo = page.getByRole("dialog", { name: "To-do", exact: true });
  const inboxTask = await write("/tasks", "POST", {
    id: randomUUID(),
    title: "Clear from Home Inbox",
    projectId: null,
    priority: "NORMAL",
  });
  await todo.getByRole("button", { name: "Inbox", exact: true }).click();
  const inboxCheck = todo.getByRole("checkbox", {
    name: inboxTask.title,
    exact: true,
  });
  await inboxCheck.click();
  await inboxCheck.waitFor({ state: "hidden" });
  await page.waitForFunction(
    async ({ apiOrigin, id }) => {
      const response = await fetch(apiOrigin + "/v1/tasks/" + id, {
        credentials: "include",
      });
      return response.ok && (await response.json()).data.status === "COMPLETED";
    },
    { apiOrigin, id: inboxTask.id },
  );
  await todo.getByRole("button", { name: "Today", exact: true }).click();
  await todo
    .getByRole("button", {
      name: "Plan Planned from Home offline",
      exact: true,
    })
    .click();
  await todo.getByRole("button", { name: "Tomorrow", exact: true }).click();
  await todo.getByText("Task scheduled for " + nextDay + ".").waitFor();
  assert.equal((await read("/tasks/" + homeTask.id)).dueAt, null);
  assert.equal((await read("/tasks/" + homeTask.id)).plannedDay, nextDay);
  await todo.getByLabel("Estimate (min)").fill("45");
  await todo.getByRole("button", { name: "Save estimate" }).click();
  await todo.getByText("Estimate saved.").waitFor();
  await todo.getByRole("button", { name: "Find a slot", exact: true }).click();
  await todo
    .getByRole("button", { name: "Reserve a slot", exact: true })
    .click();
  await todo.getByText("Time block reserved.").waitFor();
  const scheduled = (await read("/events?day=" + nextDay)).items.filter(
    ({ taskId }) => taskId === homeTask.id,
  );
  assert.equal(scheduled.length, 2);
  const reserved = scheduled.find(({ id }) => id !== appointment.id);
  assert.equal(
    Date.parse(reserved.endsAt) - Date.parse(reserved.startsAt),
    45 * 60000,
  );
  await todo.getByRole("button", { name: "Collapse", exact: true }).click();
  console.log(
    "Focus dashboard, offline capture, calendar selection, event editing, source filters, independent recurrence completion, history, and task scheduling passed.",
  );

  await go("/focus");
  await button("Start session").click();
  await page.getByRole("timer", { name: "Focus time remaining" }).waitFor();
  await button("Pause").click();
  await button("Resume").waitFor();
  assert.ok((await read("/focus-sessions"))[0].pausedAt);
  await button("Resume").click();
  await button("Pause").waitFor();
  assert.equal((await read("/focus-sessions"))[0].pausedAt, null);
  await button("End session").click();
  await button("Start session").waitFor();
  await go("/insights");
  await write("/insights/screen-time", "PUT", {
    deviceId: randomUUID(),
    kind: "LAPTOP",
    day,
    capturedAt: new Date().toISOString(),
    apps: [{ name: "Browser", seconds: 3600 }],
  });
  await write("/insights/screen-time", "PUT", {
    deviceId: randomUUID(),
    kind: "PHONE",
    day,
    capturedAt: new Date().toISOString(),
    apps: [{ name: "Messages", seconds: 1200 }],
  });
  await page.reload();
  await page
    .getByRole("region", { name: "Laptop usage" })
    .getByText("Browser")
    .waitFor();
  await page
    .getByRole("region", { name: "Phone usage" })
    .getByText("Messages")
    .waitFor();
  const importDay = new Date(Date.parse(day + "T00:00:00Z") - 14 * 86400000)
    .toISOString()
    .slice(0, 10);
  await button("Import device report").click();
  await field("Device report").setInputFiles({
    name: "report.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        deviceId: randomUUID(),
        kind: "PHONE",
        day: importDay,
        capturedAt: new Date().toISOString(),
        apps: [{ name: "Imported mobile app", seconds: 180 }],
      }),
    ),
  });
  await button("Import").click();
  await page
    .getByText("Phone report imported for " + importDay + ".")
    .waitFor();
  await page
    .getByRole("region", { name: "Phone usage" })
    .getByText("Imported mobile app")
    .waitFor();
  await button("Weekly reset").click();
  await button("Next period").click();
  await button("Next period").click();
  await field("Priority").fill("Finish pilot setup");
  await button("Save next week").click();
  await page.getByText("Next week saved.", { exact: true }).waitFor();
  await page.reload();
  await button("Weekly reset").click();
  await heading("Plan next week").waitFor();
  assert.equal(await field("Priority").inputValue(), "Finish pilot setup");
  await go("/goals");
  const yearly = await write("/goals", "POST", {
    id: randomUUID(),
    title: "Ship Almostflow",
    horizon: "YEARLY",
  });
  const monthly = await write("/goals", "POST", {
    id: randomUUID(),
    title: "Launch private pilot",
    horizon: "MONTHLY",
    parentGoalId: yearly.id,
  });
  await write("/goals", "POST", {
    id: randomUUID(),
    title: "Complete pilot setup",
    horizon: "WEEKLY",
    parentGoalId: monthly.id,
  });
  await page.reload();
  await heading("Launch private pilot").waitFor();
  await button("Yearly goal · Ship Almostflow").click();
  await heading("Ship Almostflow").waitFor();
  await button("Launch private pilot").click();
  await button("Complete pilot setup").click();
  await heading("Complete pilot setup").waitFor();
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

  // Use only the isolated account created above. Exercise reversible states in each section.
  await page.setViewportSize({ width: 1280, height: 820 });
  async function press(name) {
    const node = button(name);
    await node.click();
    assert.equal(await node.getAttribute("aria-pressed"), "true", name);
  }
  async function auditState(label) {
    assert.deepEqual(await checkAxe(), [], label);
    const nativeButtons = await page
      .locator("main button:visible,dialog[open] button:visible")
      .evaluateAll((nodes) =>
        nodes
          .filter((n) => getComputedStyle(n).borderStyle === "outset")
          .map((n) => n.innerText),
      );
    assert.deepEqual(nativeButtons, [], label + " native buttons");
    if (output)
      await page.screenshot({ path: join(output, "check-" + label + ".png") });
  }
  await go("/today");
  await button("Open voice capture").click();
  await page.evaluate(() => {
    Object.defineProperty(window, "SpeechRecognition", {
      configurable: true,
      value: class {
        start() {
          this.onresult({ results: [[{ transcript: "Voice draft" }]] });
          this.onend();
        }
        abort() {}
      },
    });
  });
  await button("Start listening").click();
  assert.equal(await field("Review task").inputValue(), "Voice draft");
  await field("Review task").fill("Corrected voice draft");
  await button("Save to today").click();
  await page
    .getByRole("region", { name: "To-do" })
    .getByText("Corrected voice draft", { exact: true })
    .waitFor();
  await button("Quick add").click();
  await press("Note");
  await press("Task");
  for (const name of ["Inbox", "Tomorrow", "Today"]) await press(name);
  await auditState("capture");
  await page.keyboard.press("Escape");
  await button("Browse workspace").click();
  for (const name of ["Plan", "Notes", "Health", "More", "All"]) {
    const tab = menu.getByRole("button", { name, exact: true });
    await tab.click();
    assert.equal(await tab.getAttribute("aria-pressed"), "true");
  }
  await button("Customize Today").click();
  await page
    .getByRole("combobox", { name: "Landscape" })
    .selectOption("Sunset");
  await page.getByRole("combobox", { name: "Accent" }).selectOption("Mint");
  await field("Publishing").uncheck();
  await page.keyboard.press("Escape");
  await page.reload();
  await heading("Quick tasks").waitFor();
  await page.locator("html[data-scene=Sunset][data-accent=Mint]").waitFor();
  await button("Personalize").click();
  await page
    .getByRole("combobox", { name: "Landscape" })
    .selectOption("Meadow");
  await page
    .getByRole("combobox", { name: "Accent" })
    .selectOption("Sunflower");
  await field("Publishing").check();
  const quote = page.getByRole("checkbox", { name: "Show the quote" });
  await quote.click();
  await quote.click();
  await auditState("prompt");
  await page.keyboard.press("Escape");
  await go("/calendar");
  for (const view of ["Schedule", "Day", "Week"]) await press(view);
  await go("/habits");
  for (const view of ["Month", "Week"]) await press(view);
  await go("/goals");
  for (const view of ["Yearly", "Weekly", "Monthly"]) await press(view);
  const openDetail = async (text) =>
    page.locator("details > summary").filter({ hasText: text }).first().click();
  await openDetail("Manage goal");
  await button("Edit goal").click();
  await auditState("edit-goal");
  await button("Cancel edit").click();
  await openDetail("Manage goal");
  await openDetail("Linked progress");
  await button("Add link").click();
  await field("Link type").selectOption("PROJECT");
  await auditState("links");
  await button("Close link form").click();
  await openDetail("Add milestone");
  await auditState("milestone");
  await go("/insights");
  await press("Day");
  await press("Week");
  await button("App targets").click();
  await auditState("targets");
  await press("Weekly reset");
  await press("Screen time");
  await go("/studio");
  for (const section of ["Motivation", "Reflection", "Content", "Reminders"])
    await press(section);
  await button("+ New reminder").click();
  for (const name of ["daily", "sound"]) {
    const toggle = page.locator('input[name="' + name + '"]');
    const before = await toggle.isChecked();
    await toggle.click();
    assert.equal(await toggle.isChecked(), !before);
    await toggle.click();
  }
  await auditState("reminder");
  await go("/signin");
  await button("Edit profile").click();
  await button("Choose time zone").click();
  await auditState("zone");
  await page.keyboard.press("Escape");
  await button("Cancel").click();
  await button("Manage signed-in devices").click();
  await page.getByText(/This device/).waitFor();
  await auditState("account");
  console.log(
    "Passed menu, quick capture, prompt, calendar, habits, goal editors, Insights, Studio, profile controls and device list.",
  );

  await go("/analytics");
  for (const period of ["daily", "monthly", "weekly"]) {
    await field("Report period").selectOption(period);
    await page.waitForFunction(
      (v) => document.querySelector("#analytics-period")?.value === v,
      period,
    );
  }
  await go("/notes/search");
  await field("Title or note text").fill("audit");
  await page
    .locator("main")
    .getByRole("button", { name: "Search", exact: true })
    .click();
  await page
    .getByText("Workspace audit note", { exact: true })
    .first()
    .waitFor();
  await go("/collections");
  await field("Collection name").fill("Ideas");
  await button("Add collection").click();
  await button("Rename collection").click();
  await field("New name").waitFor();
  await button("Rename collection").click();
  await field("Note to add").selectOption({ index: 1 });
  await auditState("collections");
  await go("/health/body");
  await field("Measurement").selectOption({ index: 1 });
  await button("Show measurements").click();
  await go("/nutrition");
  await field("Food name").fill("Breakfast");
  await field("Serving description").fill("1 bowl");
  for (const box of await page
    .locator('input[type="number"][id^="food-"]')
    .all())
    await box.fill("15");
  await button("Add food").click();
  await field("Food").selectOption({ index: 1 });
  await field("Meal").selectOption({ index: 1 });
  await auditState("food");
  await go("/communications/drafts");
  await field("Subject").fill("Draft in progress");
  await field("Message").fill("A local draft.");
  await auditState("draft");
  await go("/signin");
  await button("Sign out").click();
  await field("Email").fill(testEmail);
  await field("Password").fill(testPassword);
  await button("Sign in").click();
  await page.waitForURL("**/today");
  await button("Quick add").waitFor();
  console.log(
    "Passed reporting period, notes search, collection editor, body and food selectors, local draft and return sign-in.",
  );
  const findings = [];
  let hovered = 0;
  let inspected = 0,
    opened = 0;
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
    for (const width of [320, 768, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      if (width === 320 && (route === "/habits" || route === "/calendar")) {
        const habit = route === "/habits";
        await page.waitForFunction(
          (isHabit) => {
            const grid = document.querySelector(
              isHabit
                ? '[aria-label="Weekly habit timetable"]'
                : '[aria-label="Hourly calendar"]',
            );
            const cell = grid?.querySelector(
              isHabit
                ? 'thead [data-selected="true"]'
                : 'section[data-selected="true"]',
            );
            if (!cell || !grid) return false;
            const selected = cell.getBoundingClientRect(),
              bounds = grid.getBoundingClientRect();
            const gutter =
              grid
                .querySelector(isHabit ? "thead th" : "[aria-hidden=true]")
                ?.getBoundingClientRect().width ?? 0;
            return (
              selected.left >= bounds.left + gutter - 2 &&
              selected.right <= bounds.right + 2
            );
          },
          habit,
          { timeout: 4000 },
        );
      }
      const native = await page
        .locator("main button:visible, dialog[open] button:visible")
        .evaluateAll((buttons) =>
          buttons
            .filter((b) => getComputedStyle(b).borderStyle === "outset")
            .map((b) => b.textContent),
        );
      if (native.length) findings.push({ route, width, native });
      if (width === 1280 && ["/tasks", "/today", "/calendar"].includes(route)) {
        const previous = page.viewportSize();
        const targetWidth = route === "/tasks" ? 734 : 1276;
        await page.setViewportSize({ width: targetWidth, height: 947 });
        await page.evaluate(() => document.fonts.ready.then(() => true));
        assert.ok(
          await page
            .locator("[data-workspace-scroll]")
            .evaluate((el) => el.scrollWidth <= el.clientWidth),
          route + " overflows at " + targetWidth,
        );
        if (output)
          await page.screenshot({
            path: join(output, "review-" + route.slice(1) + ".png"),
          });
        await page.setViewportSize(previous);
      }
      if (output && (width === 1280 || width === 320))
        await page.screenshot({
          path: join(
            output,
            "route-" +
              width +
              "-" +
              (route.slice(1).replaceAll("/", "-") || "home") +
              ".png",
          ),
        });
      const overflow = await page.evaluate(() => {
        const scrollArea =
          document.querySelector("[data-workspace-scroll]") ??
          document.documentElement;
        return scrollArea.scrollWidth > scrollArea.clientWidth
          ? Array.from(scrollArea.querySelectorAll("*"))
              .filter(
                (element) =>
                  element.getBoundingClientRect().right >
                  scrollArea.getBoundingClientRect().left +
                    scrollArea.clientWidth,
              )
              .slice(0, 5)
              .map(
                (element) =>
                  element.tagName +
                  " " +
                  (element.id || element.getAttribute("class") || ""),
              )
          : null;
      });
      if (overflow) findings.push({ route, width, overflow });
      const violations = await checkAxe();
      if (violations.length) findings.push({ route, width, violations });
      if (width === 1280) {
        for (const control of await page
          .locator(
            "button:visible:enabled, select:visible:enabled, summary:visible, a[href]:visible",
          )
          .all()) {
          if (!(await control.isVisible())) continue;
          await control.focus();
          const result = await control.evaluate((n) => ({
            focused: n === document.activeElement,
            tag: n.tagName,
            name: n.getAttribute("aria-label") || n.textContent.slice(0, 40),
            tab: n.tabIndex,
            clips:
              n.scrollWidth > n.clientWidth + 3 &&
              getComputedStyle(n).overflowX === "hidden" &&
              getComputedStyle(n).textOverflow !== "ellipsis",
          }));
          if ((!result.focused && result.tab >= 0) || result.clips)
            findings.push({ route, control: result });
          if (
            result.tag === "BUTTON" &&
            !result.name.startsWith("Scroll ") &&
            !result.name.startsWith("Add block ")
          ) {
            await control.hover({ timeout: 2500 });
            hovered++;
            const invisible = await control.evaluate((n) => {
              const style = getComputedStyle(n);
              return (
                n.textContent.trim() !== "" &&
                style.color === style.backgroundColor
              );
            });
            if (invisible) findings.push({ route, invisible: result.name });
          }
          if (result.tag === "SELECT") {
            const before = await control.inputValue();
            await control.press("Alt+ArrowDown");
            await page.keyboard.press("Escape");
            assert.equal(
              await control.inputValue(),
              before,
              route + " dropdown cancelled",
            );
            opened++;
          }
          inspected++;
        }
      }
    }
  }
  if (findings.length) console.log(JSON.stringify(findings, null, 2));
  console.log(
    "Buttons hovered",
    hovered,
    "Keyboard controls inspected",
    inspected,
    "dropdowns exercised",
    opened,
  );
  assert.deepEqual(findings, []);
  assert.deepEqual(errors, []);
  console.log(
    "Passed navigation, overflow and axe checks at 320px, 768px and 1280px across " +
      routes.length +
      " routes.",
  );
  for (const choice of ["habit", "skip"]) {
    await go("/signin");
    await button("Sign out").click();
    await button("Create an account").click();
    await field("Email").fill("onboarding-" + randomUUID() + "@example.com");
    await field("Password").fill(randomUUID());
    await button("Create account").click();
    await field("Display name").fill("Starter QA");
    await field("Time zone").fill("Asia/Kolkata");
    await button("Continue").click();
    await heading("Start your planner").waitFor();
    if (choice === "habit") {
      await page.setViewportSize({ width: 320, height: 640 });
      await page.getByRole("radio", { name: /Schedule a habit/ }).check();
      await button("Drink water").click();
      assert.equal(await field("Daily time").inputValue(), "07:00");
      await field("Habit name").fill("Hydrate before work");
      await field("Daily time").fill("06:30");
      assert.deepEqual(await checkAxe(), [], "Phone onboarding accessibility");
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
      if (output)
        await page.screenshot({
          path: join(output, "onboarding-habit-phone.png"),
          fullPage: true,
        });
      await button("Add habit and continue").click();
      await page
        .getByRole("region", { name: "Habits", exact: true })
        .getByRole("checkbox", { name: "Complete Hydrate before work" })
        .waitFor();
      await page.setViewportSize({ width: 1280, height: 800 });
    } else {
      await button("Skip for now").click();
      await page.waitForURL("**/today");
      assert.equal((await read("/tasks")).items.length, 0);
      const { day } = await read("/home/today");
      assert.equal(
        (await read("/habits/timetable?from=" + day + "&to=" + day)).items
          .length,
        0,
      );
    }
  }
  console.log("First habit, responsive onboarding, and skipping setup passed.");
} finally {
  await browser.close();
}
