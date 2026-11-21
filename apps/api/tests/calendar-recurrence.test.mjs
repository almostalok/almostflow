import assert from "node:assert/strict";
import { test } from "node:test";
import {
  calendarDayWindows,
  recurrenceOccurrence,
  recurrenceOccurrences,
  seriesLocalDay,
} from "../dist/execution/calendar-recurrence.js";

const utc = (instant) => new Date(instant);

test("calendar day windows merge adjacent segments and omit skipped dates", () => {
  const cases = [
    [
      "2024-03-10",
      "America/New_York",
      "2024-03-10T05:00:00Z",
      "2024-03-11T04:00:00Z",
    ],
    [
      "2024-11-03",
      "America/New_York",
      "2024-11-03T04:00:00Z",
      "2024-11-04T05:00:00Z",
    ],
    [
      "2024-11-03",
      "America/Havana",
      "2024-11-03T04:00:00Z",
      "2024-11-04T05:00:00Z",
    ],
    [
      "2024-10-06",
      "Australia/Lord_Howe",
      "2024-10-05T13:30:00Z",
      "2024-10-06T13:00:00Z",
    ],
  ];
  for (const [day, zone, from, to] of cases) {
    assert.deepEqual(
      calendarDayWindows(day, zone),
      [{ fromAt: utc(from), toAt: utc(to) }],
      `${zone} ${day}`,
    );
  }
  assert.deepEqual(calendarDayWindows("2011-12-30", "Pacific/Apia"), []);
});

test("calendar day windows keep dates disjoint when clocks cross backward over midnight", () => {
  const zone = "America/St_Johns";
  assert.deepEqual(calendarDayWindows("2009-11-01", zone), [
    { fromAt: utc("2009-11-01T02:30:00Z"), toAt: utc("2009-11-01T02:31:00Z") },
    { fromAt: utc("2009-11-01T03:30:00Z"), toAt: utc("2009-11-02T03:30:00Z") },
  ]);
  assert.deepEqual(calendarDayWindows("2009-10-31", zone), [
    { fromAt: utc("2009-10-31T02:30:00Z"), toAt: utc("2009-11-01T02:30:00Z") },
    { fromAt: utc("2009-11-01T02:31:00Z"), toAt: utc("2009-11-01T03:30:00Z") },
  ]);
});

test("daily recurrence uses original local dates, with an inclusive end date", () => {
  const series = {
    startsAt: "2026-01-01T23:15:00.123+05:30",
    endsAt: "2026-01-02T00:15:00.789+05:30",
    frequency: "DAILY",
    timezone: "Asia/Kolkata",
    until: "2026-01-03",
  };
  assert.equal(
    seriesLocalDay(utc(series.startsAt), series.timezone),
    "2026-01-01",
  );
  assert.deepEqual(recurrenceOccurrence(series, "2026-01-01"), {
    day: "2026-01-01",
    startsAt: "2026-01-01T17:45:00.123Z",
    endsAt: "2026-01-01T18:45:00.789Z",
  });
  assert.deepEqual(recurrenceOccurrence(series, "2026-01-03"), {
    day: "2026-01-03",
    startsAt: "2026-01-03T17:45:00.123Z",
    endsAt: "2026-01-03T18:45:00.789Z",
  });
  for (const date of ["2025-12-31", "2026-01-04", "2026-02-29"]) {
    assert.equal(recurrenceOccurrence(series, date), null);
  }
});

test("weekly recurrence skips the spring gap and stays on its original wall clock", () => {
  const series = {
    startsAt: "2024-03-03T07:30:00.123Z",
    endsAt: "2024-03-03T08:30:00.765Z",
    frequency: "WEEKLY",
    timezone: "America/New_York",
    until: null,
  };
  assert.equal(recurrenceOccurrence(series, "2024-03-10"), null);
  assert.equal(recurrenceOccurrence(series, "2024-03-11"), null);
  assert.deepEqual(recurrenceOccurrence(series, "2024-03-17"), {
    day: "2024-03-17",
    startsAt: "2024-03-17T06:30:00.123Z",
    endsAt: "2024-03-17T07:30:00.765Z",
  });
  assert.deepEqual(
    recurrenceOccurrences(
      series,
      utc("2024-03-09T00:00:00Z"),
      utc("2024-03-18T00:00:00Z"),
    ).map(({ day }) => day),
    ["2024-03-17"],
  );
});

test("generated overlap times choose the earlier instant, while an anchor keeps its selected instant", () => {
  const series = {
    startsAt: "2024-10-27T05:30:00.233Z",
    endsAt: "2024-10-27T07:30:00.933Z",
    frequency: "WEEKLY",
    timezone: "America/New_York",
    until: null,
  };
  assert.deepEqual(recurrenceOccurrence(series, "2024-11-03"), {
    day: "2024-11-03",
    startsAt: "2024-11-03T05:30:00.233Z",
    endsAt: "2024-11-03T07:30:00.933Z",
  });
  const laterAnchor = {
    ...series,
    startsAt: "2024-11-03T06:30:00.233Z",
    endsAt: "2024-11-03T08:30:00.933Z",
  };
  assert.deepEqual(recurrenceOccurrence(laterAnchor, "2024-11-03"), {
    day: "2024-11-03",
    startsAt: laterAnchor.startsAt,
    endsAt: laterAnchor.endsAt,
  });
  assert.equal(
    recurrenceOccurrence(laterAnchor, "2024-11-10").startsAt,
    "2024-11-10T06:30:00.233Z",
  );
});

test("view windows include the previous original date when a block crosses midnight", () => {
  const series = {
    startsAt: "2024-03-04T18:00:00Z",
    endsAt: "2024-03-04T20:00:00Z",
    frequency: "WEEKLY",
    timezone: "Asia/Kolkata",
    until: "2024-03-18",
  };
  const endAtMidnight = recurrenceOccurrences(
    series,
    utc("2024-03-11T17:00:00Z"),
    utc("2024-03-11T18:00:00Z"),
  );
  assert.deepEqual(endAtMidnight, []);
  assert.deepEqual(
    recurrenceOccurrences(
      series,
      utc("2024-03-11T18:30:00Z"),
      utc("2024-03-18T19:00:00Z"),
    ),
    [
      {
        day: "2024-03-11",
        startsAt: "2024-03-11T18:00:00.000Z",
        endsAt: "2024-03-11T20:00:00.000Z",
      },
      {
        day: "2024-03-18",
        startsAt: "2024-03-18T18:00:00.000Z",
        endsAt: "2024-03-18T20:00:00.000Z",
      },
    ],
  );
  assert.deepEqual(
    recurrenceOccurrences(
      series,
      utc("2024-03-11T20:00:00Z"),
      utc("2024-03-12T00:00:00Z"),
    ),
    [],
  );
  const emptyBoundary = utc("2024-03-11T19:00:00Z");
  assert.deepEqual(
    recurrenceOccurrences(series, emptyBoundary, emptyBoundary),
    [],
  );
});

test("recurrence skips a half-hour gap and a skipped local date", () => {
  const lordHowe = {
    startsAt: "2024-09-28T15:45:00Z",
    endsAt: "2024-09-28T16:15:00Z",
    frequency: "WEEKLY",
    timezone: "Australia/Lord_Howe",
    until: null,
  };
  assert.equal(recurrenceOccurrence(lordHowe, "2024-10-06"), null);
  assert.equal(
    recurrenceOccurrence(lordHowe, "2024-10-13").startsAt,
    "2024-10-12T15:15:00.000Z",
  );

  const apia = {
    startsAt: "2011-12-29T22:00:00Z",
    endsAt: "2011-12-29T23:00:00Z",
    frequency: "DAILY",
    timezone: "Pacific/Apia",
    until: "2011-12-31",
  };
  assert.equal(seriesLocalDay(utc(apia.startsAt), apia.timezone), "2011-12-29");
  assert.equal(recurrenceOccurrence(apia, "2011-12-30"), null);
  assert.deepEqual(
    recurrenceOccurrences(
      apia,
      utc("2011-12-29T00:00:00Z"),
      utc("2012-01-01T00:00:00Z"),
    ).map(({ day }) => day),
    ["2011-12-29", "2011-12-31"],
  );
});
