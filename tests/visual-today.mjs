import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";

const base = process.env.ALMOSTFLOW_VISUAL_ORIGIN ?? "http://127.0.0.1:3000";
const output = process.env.ALMOSTFLOW_VISUAL_OUTPUT;
const reportOnly = process.argv.includes("--report-only");
const referenceTolerance = 2;
const day = "2026-12-04";
const timezone = "Asia/Kolkata";
const owner = "00000000-0000-4000-8000-000000000001";

const tasks = [
  "Finish draft outline",
  "Review project notes",
  "Plan next week",
  "Reply to team email",
  "Tidy up workspace",
  "Plan meeting agenda",
].map((title, index) => ({
  id: String(index + 1),
  title,
  priority: index < 3 ? "HIGH" : "NORMAL",
  status: index === 3 || index === 4 ? "COMPLETED" : "OPEN",
}));

const habits = ["Move", "Read", "Focus", "Plan"].map((name, index) => ({
  id: String(index + 1),
  name,
  today: day,
}));

const histories = [
  "01011010101010",
  "00100111010010",
  "00011101101100",
  "00101011011010",
];

function dayAt(offset) {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

const fixtures = {
  "/me": { id: owner, email: "review@example.com", timezone },
  "/home/today": {
    day,
    timezone,
    plan: null,
    dueTasks: tasks,
    hasMoreDueTasks: false,
  },
  "/tasks": { items: tasks, nextCursor: null },
  "/goals": {
    nextCursor: null,
    items: [
      {
        id: "1",
        title: "Ship project",
        status: "OPEN",
        milestoneCount: 25,
        completedMilestoneCount: 18,
      },
      {
        id: "2",
        title: "Read 6 books",
        status: "OPEN",
        milestoneCount: 3,
        completedMilestoneCount: 1,
      },
    ],
  },
  "/events": {
    day,
    timezone,
    items: [
      {
        id: "block",
        taskId: "1",
        title: "Draft outline",
        startsAt: "2026-12-04T05:00:00.000Z",
        endsAt: "2026-12-04T05:30:00.000Z",
      },
    ],
  },
  "/habits": habits,
  "/focus-sessions": [],
  ...Object.fromEntries(
    habits.map(({ id }, row) => [
      `/habits/${id}/check-ins`,
      Array.from(histories[row], (value, index) =>
        value === "1" ? { day: dayAt(index - 13) } : null,
      ).filter(Boolean),
    ]),
  ),
};

const header = (page, name) => page.getByRole("heading", { name, exact: true });
const widget = (page, name) => page.getByRole("region", { name, exact: true });
const nav = (page) =>
  page.getByRole("navigation", { name: "Workspace", exact: true });

// Coordinates from the desktop portion of docs/design/reference/approved-today.png.
// The 1120 × 1024 viewport uses the same origin and scale as that portion.
const desktop = {
  frame: [23, 36, 1076, 944],
  header: [59, 37, 1007, 62],
  priorities: [45, 245, 505, 196],
  nextUp: [571, 245, 505, 196],
  month: [45, 456, 361, 218],
  habits: [422, 456, 445, 218],
  quote: [883, 456, 194, 218],
  tasks: [45, 689, 265, 154],
  goals: [323, 689, 254, 154],
  plan: [592, 689, 485, 154],
  dock: [271, 874, 602, 84],
  capture: [555, 704, 279, 159],
};

const errors = [];
async function bounds(checks, reference, tolerance) {
  for (const [name, element] of Object.entries(checks)) {
    const rect = await element.boundingBox();
    assert.ok(rect, name + " is visible");
    const actual = [rect.x, rect.y, rect.width, rect.height];
    const expected = reference[name];
    const delta = Math.max(
      ...actual.map((value, i) => Math.abs(value - expected[i])),
    );
    console.log(
      name.padEnd(11),
      actual.map(Math.round).join(", "),
      "deviation",
      delta.toFixed(1) + " px",
    );
    if (delta > tolerance)
      errors.push(`${name}: ${delta.toFixed(1)} px > ${tolerance} px`);
  }
}

const browser = await chromium.launch({
  channel: process.env.ALMOSTFLOW_VISUAL_BROWSER ?? "msedge",
  args: ["--disable-lcd-text"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1120, height: 1024 },
    locale: "en-US",
    deviceScaleFactor: 1,
    reducedMotion: "reduce",
  });
  const pageErrors = [];
  const unhandled = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.clock.setFixedTime(new Date("2026-12-04T04:11:00.000Z"));
  await page.route("**/v1/**", async (route) => {
    const { pathname } = new URL(route.request().url());
    const path = pathname.slice("/v1".length);
    const headers = {
      "Access-Control-Allow-Origin": base,
      "Access-Control-Allow-Credentials": "true",
      "Access-Control-Allow-Headers": "x-almostflow-account, content-type",
    };
    if (route.request().method() === "OPTIONS")
      return route.fulfill({ status: 204, headers });
    if (!Object.hasOwn(fixtures, path) || route.request().method() !== "GET") {
      unhandled.push(path);
      return route.fulfill({ status: 404, headers, json: {} });
    }
    return route.fulfill({ headers, json: { data: fixtures[path] } });
  });
  await page.goto(base + "/today");
  await page.getByText("Finish draft outline", { exact: true }).waitFor();
  await page.evaluate(() => document.fonts.ready);
  assert.equal(
    await page.evaluate(() =>
      Array.from(document.fonts).some(
        (font) => font.family === "Inter" && font.status === "loaded",
      ),
    ),
    true,
  );
  await page.getByRole("img", { name: "Local time 09:41" }).waitFor();
  await page.getByRole("button", { name: "Quick capture" }).click();
  const captureForm = page.getByRole("form", { name: "Quick capture" });
  await captureForm.getByRole("button", { name: "Save" }).click();
  assert.equal(
    await captureForm.evaluate((form) => form.checkValidity()),
    false,
  );
  await page.getByRole("textbox", { name: "What’s on your mind?" }).blur();
  await bounds(
    {
      frame: page.locator("header").locator(".."),
      header: page.locator("header"),
      priorities: header(page, "Top 3 priorities").locator(".."),
      nextUp: header(page, "Next up").locator(".."),
      month: widget(page, "Calendar"),
      habits: widget(page, "Habit tracker"),
      quote: widget(page, "Quote"),
      tasks: widget(page, "Today’s other tasks"),
      goals: widget(page, "Goals"),
      plan: page
        .getByRole("link", { name: "Plan tomorrow", exact: true })
        .locator(".."),
      dock: nav(page),
      capture: page.getByRole("form", { name: "Quick capture" }),
    },
    desktop,
    referenceTolerance,
  );
  if (output) {
    await mkdir(output, { recursive: true });
    await page.screenshot({ path: join(output, "desktop.png") });
  }

  await page.keyboard.press("Escape");
  assert.equal(
    await page
      .getByRole("button", { name: "Quick capture" })
      .evaluate((button) => document.activeElement === button),
    true,
  );
  await page.setViewportSize({ width: 390, height: 844 });
  const priorities = await header(page, "Top 3 priorities").boundingBox();
  const nextUp = await header(page, "Next up").boundingBox();
  const tasksCard = await widget(page, "Today’s other tasks").boundingBox();
  const month = await widget(page, "Calendar").boundingBox();
  assert.ok(
    priorities.y < nextUp.y && nextUp.y < tasksCard.y && tasksCard.y < month.y,
  );
  const phoneCards = [
    [header(page, "Top 3 priorities").locator(".."), 118],
    [header(page, "Next up").locator(".."), 70],
    [widget(page, "Today’s other tasks"), 156],
    [widget(page, "Calendar"), 83],
  ];
  for (const [card, expectedHeight] of phoneCards) {
    const { height } = await card.boundingBox();
    const delta = Math.abs(height - expectedHeight);
    console.log(
      "Narrow card",
      height.toFixed(1),
      "px",
      "deviation",
      delta.toFixed(1) + " px",
    );
    if (delta > referenceTolerance)
      errors.push(
        `Narrow card: ${delta.toFixed(1)} px > ${referenceTolerance} px`,
      );
  }
  await page.getByRole("button", { name: "Quick capture" }).blur();
  if (output) await page.screenshot({ path: join(output, "narrow-web.png") });
  for (const width of [320, 390, 760, 900, 960, 1024, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
      `Overflow at ${width}px`,
    );
    assert.ok(await nav(page).isVisible());
  }
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(unhandled, []);
  if (errors.length && !reportOnly) assert.fail(errors.join("\n"));
  console.log(
    errors.length
      ? errors.join("\n")
      : `Reference geometry passed within ${referenceTolerance} px.`,
  );
} finally {
  await browser.close();
}
