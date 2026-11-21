import assert from "node:assert/strict";
import { test } from "node:test";
import {
  calendarDateTime,
  calendarDay,
  calendarInstant,
} from "../app/calendar/local-time.ts";

test("calendar inputs use the account time zone across UTC midnight", () => {
  const timeZone = "Asia/Kolkata";
  const instant = new Date("2026-11-21T20:00:00.000Z");
  assert.equal(calendarDay(instant, timeZone), "2026-11-22");
  assert.equal(calendarDateTime(instant, timeZone), "2026-11-22T01:30");
  assert.equal(
    calendarInstant("2026-11-22T01:30", timeZone),
    instant.toISOString(),
  );
});

test("calendar inputs reject nonexistent times and choose the first repeated time", () => {
  assert.equal(calendarInstant("2026-03-08T02:30", "America/New_York"), null);
  assert.equal(
    calendarInstant("2026-10-04T02:15", "Australia/Lord_Howe"),
    null,
  );
  assert.equal(
    calendarInstant("2026-11-01T01:30", "America/New_York"),
    "2026-11-01T05:30:00.000Z",
  );
});

test("calendar inputs reject rollover dates and invalid minute precision", () => {
  assert.equal(calendarInstant("2026-02-30T12:00", "UTC"), null);
  assert.equal(calendarInstant("2026-03-02T24:00", "UTC"), null);
  assert.equal(calendarInstant("2026-03-02T14:00:30", "UTC"), null);
});
