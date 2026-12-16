import assert from "node:assert/strict";
import { join } from "node:path";
import { mkdir } from "node:fs/promises";
import { chromium, firefox, webkit } from "playwright";
import axe from "axe-core";
const base = process.env.ALMOSTFLOW_VISUAL_ORIGIN ?? "http://127.0.0.1:3000";
assert.equal(new URL(base).hostname, "127.0.0.1");
const engine = process.env.ALMOSTFLOW_VISUAL_ENGINE ?? "chromium";
const browser = await { chromium, firefox, webkit }[engine].launch(
  engine === "chromium"
    ? { channel: process.env.ALMOSTFLOW_VISUAL_BROWSER ?? "msedge" }
    : {},
);
const output = process.env.ALMOSTFLOW_VISUAL_OUTPUT;
if (output) await mkdir(output, { recursive: true });
try {
  for (const quiet of [false, true]) {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      reducedMotion: quiet ? "reduce" : "no-preference",
    });
    page.setDefaultTimeout(7000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const button = (name) => page.getByRole("button", { name, exact: true });
    const link = (name) => page.getByRole("link", { name, exact: true });
    const shot = async (name) => {
      if (output && !quiet)
        await page.screenshot({
          path: join(output, "landing-" + name + ".png"),
        });
    };
    await page.goto(base + "/?preview=1");
    await page
      .getByRole("heading", { level: 1, name: /One day.*One clear focus/ })
      .waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(
      () =>
        getComputedStyle(document.querySelector("h1 span:last-child"))
          .opacity === "1",
    );
    await page.evaluate(async () => {
      const image = new Image();
      image.src = "/horizon.webp";
      await image.decode();
    });
    await page.waitForTimeout(930);
    await shot("desktop");
    await link("Product tour").click();
    await page.waitForFunction(
      () =>
        Math.abs(
          document.getElementById("planner-preview").getBoundingClientRect()
            .top - 83,
        ) < 6,
    );
    for (const name of ["Calendar", "Studio", "Habits", "Home"]) {
      await button(name).click();
      assert.equal(await button(name).getAttribute("aria-pressed"), "true");
      await page.waitForFunction(
        () =>
          document.querySelectorAll(
            "#planner-preview button[aria-pressed=true]",
          ).length === 1 &&
          document.querySelectorAll("#planner-preview img").length === 2,
      );
    }
    await button("Enlarge preview").click();
    await page.getByRole("dialog").waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await link("How it works").click();
    await page.getByRole("button", { name: /Edit a short video/ }).click();
    await button("Preview focus").click();
    await page.getByText("30:00", { exact: true }).waitFor();
    await button("Review tasks").click();
    await page.getByText("0 of 3 tasks done").waitFor();
    await page.getByRole("button", { name: /Edit a short video/ }).click();
    await page.getByText("1 of 3 tasks done").waitFor();
    await button("Back to planning").click();
    await page.getByText("Pick tomorrow’s priority").waitFor();
    await shot("workflow");
    await link("FAQ").click();
    const faq = page.locator("#questions button");
    for (const q of await faq.all()) {
      await q.click();
      assert.equal(await q.getAttribute("aria-expanded"), "true");
    }
    await faq.last().click();
    await link("Back to top").click();
    await page.waitForFunction(() => window.scrollY <= 1);
    for (const width of [1280, 1024, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() =>
              requestAnimationFrame(() => resolve(true)),
            ),
          ),
      );
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth),
        width,
        "Horizontal overflow at " + width,
      );
      if (width === 390) await shot("phone");
    }
    await button("Open navigation").click();
    await link("FAQ").waitFor();
    await page.keyboard.press("Escape");
    await link("FAQ").waitFor({ state: "hidden" });
    await button("Open navigation").click();
    await link("Product tour").click();
    await button("Enlarge preview").click();
    await button("Close preview").click();
    if (engine === "chromium" && quiet) {
      await page.addScriptTag({ content: axe.source });
      for (const width of [320, 1366]) {
        await page.setViewportSize({ width, height: 800 });
        const issues = await page.evaluate(async () =>
          (
            await window.axe.run({
              runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
            })
          ).violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
        );
        assert.deepEqual(issues, []);
      }
    }
    assert.deepEqual(errors, []);
    await page.close();
    console.log(
      engine,
      quiet ? "reduced" : "motion",
      "navigation, preview, sample planning, FAQ and responsive layout passed",
    );
  }
} finally {
  await browser.close();
}
