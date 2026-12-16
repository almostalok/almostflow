import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";
import axe from "axe-core";
const base = process.env.ALMOSTFLOW_VISUAL_ORIGIN ?? "http://127.0.0.1:3000";
const api = process.env.ALMOSTFLOW_PILOT_API_ORIGIN ?? "http://127.0.0.1:3001";
for (const origin of [base, api])
  assert.equal(new URL(origin).hostname, "127.0.0.1");
const browser = await chromium.launch({
  channel: process.env.ALMOSTFLOW_VISUAL_BROWSER ?? "msedge",
});
const output = process.env.ALMOSTFLOW_VISUAL_OUTPUT;
try {
  if (output) await mkdir(output, { recursive: true });
  const page = await browser.newPage({
    viewport: { width: 1366, height: 768 },
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(6000);
  await page.addInitScript({ content: axe.source });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const field = (name) => page.getByLabel(name, { exact: true });
  const click = (name) => button(name).click();
  const go = (path) => page.goto(base + path);
  const audit = async () =>
    assert.deepEqual(
      await page.evaluate(async () =>
        (
          await window.axe.run({
            runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
          })
        ).violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
      ),
      [],
    );
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await go("/signin");
  await click("Create an account");
  await field("Email").fill("creator-qa-" + randomUUID() + "@example.com");
  await field("Password").fill(randomUUID());
  await click("Create account");
  await field("Display name").fill("Web pilot");
  await click("Continue");
  await field("Time zone").fill("Asia/Kolkata");
  await click("Continue");
  await click("Skip for now");
  await page.waitForURL("**/today");
  await go("/studio");
  await click("Set my mission");
  await field("Why it matters").fill("Build a library of useful tutorials.");
  await field("Remind me to plan tomorrow").uncheck();
  await click("Save 90-day mission");
  await button("Edit mission").waitFor();
  await click("+ New idea");
  await field("Core idea").fill("How I protect my first hour");
  await field("Platform or format").fill("YouTube Short");
  await page.getByRole("combobox", { name: "Stage" }).selectOption("Script");
  await click("+ Add another platform");
  await field("Platform or format").last().fill("LinkedIn");
  await page
    .getByRole("combobox", { name: "Stage" })
    .last()
    .selectOption("Published");
  await field("Views").fill("430");
  await field("New followers").fill("8");
  await audit();
  await click("Save content idea");
  await page.getByText("430 views · 8 new followers").waitFor();
  await page.reload();
  await button("Block time").waitFor();
  if (output) await page.screenshot({ path: join(output, "studio.png") });
  await click("Block time");
  assert.match(await field("Title").inputValue(), /YouTube Short/);
  await click("Add time block");
  await page.getByText("Time block saved.", { exact: true }).waitFor();
  const entries = await page.evaluate(
    async (api) =>
      (
        await (
          await fetch(api + "/v1/insights/studio", { credentials: "include" })
        ).json()
      ).data,
    api,
  );
  const idea = entries.find((e) => e.payload.kind === "idea");
  assert.equal(idea.payload.outputs.length, 2);
  await click("Edit idea");
  await field("Outline or script").fill("Start with one small change.");
  await click("Save content idea");
  await button("Edit idea").waitFor();
  async function write(entry) {
    return page.evaluate(
      async ({ api, entry }) =>
        (
          await fetch(api + "/v1/insights/studio", {
            method: "PUT",
            headers: { "content-type": "application/json" },
            credentials: "include",
            body: JSON.stringify(entry),
          })
        ).status,
      { api, entry },
    );
  }
  assert.equal(await write(idea), 409);
  idea.payload.outputs[0].link = "javascript:alert(1)";
  assert.equal(await write(idea), 400);
  await click("Motivation");
  await field("My own motivation").fill("Take the first step.");
  await click("Pin on Today");
  await go("/today");
  await page.getByText("Take the first step.", { exact: true }).waitFor();
  await go("/studio");
  await click("Reflection");
  await click("Reflect on today");
  await field("What went well today?").fill("Wrote a draft");
  await field("One change for tomorrow").fill("Record before lunch");
  await click("Save daily reflection");
  await button("Edit today").waitFor();
  await click("Reminders");
  await click("+ New reminder");
  await field("Remind me to").fill("Check the script");
  await field("Time").fill("00:00");
  await click("Save reminder");
  await button("Dismiss reminder").waitFor();
  await click("Dismiss reminder");
  await page.reload();
  await click("Reminders");
  await page.getByText(/00:00 · Check the script/).waitFor();
  assert.equal(await button("Dismiss reminder").count(), 0);
  console.log(
    "Mission, multi-platform publishing, saved metrics, calendar, conflicts, validation, reflection and reminder passed.",
  );
  await go("/goals");
  await click("New goal");
  await field("Title").fill("Publish a tutorial");
  await click("Add goal");
  const deadline = field("Deadline (required)");
  assert.equal(
    await deadline.evaluate((input) => input.validity.valueMissing),
    true,
  );
  await deadline.fill("2027-03-14");
  await click("Add goal");
  await page
    .getByRole("button", { name: /View Publish a tutorial · 2027-03-14/ })
    .waitFor();
  await go("/plan");
  await field("New task").fill("Write tomorrow’s script");
  await click("Create and add");
  await click("Save draft");
  await click("Approve plan");
  page.once("dialog", (dialog) => dialog.accept());
  await click("Reopen plan");
  await field("Minutes for Write tomorrow’s script").fill("60");
  await click("Save draft");
  await click("Approve plan");
  await button("Reopen plan").waitFor();
  await page.reload();
  await page
    .getByRole("region", { name: "Daily plan" })
    .getByText("60 min", { exact: true })
    .waitFor();
  if (output) await page.screenshot({ path: join(output, "plan.png") });
  await go("/today");
  await click("Quick add");
  const capture = page.getByRole("dialog", { name: "Quick capture" });
  assert.equal(
    await capture
      .getByRole("button", { name: "Today" })
      .getAttribute("aria-pressed"),
    "true",
  );
  await field("What’s on your mind?").fill("Prepare the outline");
  await capture.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("checkbox", { name: "Prepare the outline" }).waitFor();
  for (const name of ["Record the introduction"]) {
    await field("Add a task").fill(name);
    await click("Add");
    await page.getByRole("checkbox", { name }).waitFor();
  }
  await click("Focus on Record the introduction");
  await page.reload();
  await page
    .getByRole("heading", { name: "Record the introduction" })
    .waitFor();
  await field("Focus duration").selectOption("15");
  await click("Start focus");
  await page
    .getByRole("heading", { name: "Record the introduction" })
    .waitFor();
  await click("Complete task and end session");
  await page.waitForURL("**/today");
  await page.getByRole("heading", { name: "Prepare the outline" }).waitFor();
  await click("Done");
  assert.equal(
    await page
      .getByRole("checkbox", { name: "Record the introduction" })
      .isChecked(),
    true,
  );
  console.log("Picked task persisted and focus completion advanced the day.");
  await go("/focus");
  await click("Start session");
  await click("Feeling distracted?");
  await page.getByText(/Take a breath/).waitFor();
  await button("5 min break").click({ timeout: 9000 });
  await page.getByText(/Return in/).waitFor();
  await page.reload();
  await page.getByText(/Return in/).waitFor();
  await click("Resume");
  await click("End session");
  await button("Start session").waitFor();
  assert.deepEqual(errors, []);
  console.log("Revising approved plans and timed focus breaks passed.");
} finally {
  await browser.close();
}
