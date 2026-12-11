import type {
  AnalyticsDay,
  AnalyticsMetrics,
  AnalyticsPeriod,
  AnalyticsReport,
} from "@almostflow/contracts/analytics";
import { Inject, Injectable } from "@nestjs/common";
import type { Pool, PoolClient } from "pg";
import { authError } from "../auth/policy.js";
import { DATABASE_POOL, transaction } from "../database.js";
import { calendarDayWindows } from "../execution/calendar-recurrence.js";

const DAY_MS = 86_400_000;
const LAST_SUPPORTED = Date.parse("9999-12-31T00:00:00Z");

type ReportKey = {
  owner: string;
  timezone: string;
  period: AnalyticsPeriod;
  day: string;
};

type MetricRow = Omit<AnalyticsDay, "focusSeconds"> & {
  focusSeconds: string;
  rebuiltAt: Date | null;
};

function periodDays(day: string, period: AnalyticsPeriod): string[] {
  const anchor = new Date(day + "T00:00:00Z");
  let from = anchor.valueOf();
  let to = from;
  if (period === "weekly") {
    from -= ((anchor.getUTCDay() + 6) % 7) * DAY_MS;
    to = Math.min(from + 6 * DAY_MS, LAST_SUPPORTED);
  } else if (period === "monthly") {
    const first = new Date(anchor);
    first.setUTCDate(1);
    from = first.valueOf();
    const last = new Date(first);
    last.setUTCMonth(first.getUTCMonth() + 1, 0);
    to = last.valueOf();
  }
  return Array.from({ length: (to - from) / DAY_MS + 1 }, (_, index) =>
    new Date(from + index * DAY_MS).toISOString().slice(0, 10),
  );
}

const reportQuery = `WITH days AS (
  SELECT unnest($3::date[]) AS day
), windows AS (
  SELECT * FROM unnest($4::date[], $5::timestamptz[], $6::timestamptz[]) AS w(day, from_at, to_at)
), task_counts AS (
  SELECT w.day, count(*)::int AS amount
  FROM windows w JOIN "Task" t
    ON t."userId" = $1 AND t."completedAt" >= w.from_at AND t."completedAt" < w.to_at
    AND t."deletedAt" IS NULL
  GROUP BY w.day
), habit_counts AS (
  SELECT h."day" AS day, count(*)::int AS amount
  FROM "HabitCheckIn" h JOIN days d ON d.day = h."day"
  WHERE h."userId" = $1 GROUP BY h."day"
), focus_counts AS (
  SELECT w.day, sum(GREATEST(0, floor(EXTRACT(EPOCH FROM (f."endedAt" - f."startedAt")) - f."pausedMs" / 1000.0)))::bigint AS amount
  FROM windows w JOIN "FocusSession" f
    ON f."userId" = $1 AND f."endedAt" >= w.from_at AND f."endedAt" < w.to_at
  GROUP BY w.day
), plan_counts AS (
  SELECT p."day" AS day, 1 AS amount
  FROM "DailyPlan" p JOIN days d ON d.day = p."day"
  WHERE p."userId" = $1 AND p."approvedAt" IS NOT NULL
), goal_counts AS (
  SELECT w.day, count(*)::int AS amount
  FROM windows w JOIN "Goal" g
    ON g."userId" = $1 AND g."completedAt" >= w.from_at AND g."completedAt" < w.to_at
    AND g."deletedAt" IS NULL
  GROUP BY w.day
), milestone_counts AS (
  SELECT w.day, count(*)::int AS amount
  FROM windows w JOIN "GoalMilestone" m
    ON m."userId" = $1 AND m."completedAt" >= w.from_at AND m."completedAt" < w.to_at
    AND m."deletedAt" IS NULL
  JOIN "Goal" g ON g."userId" = m."userId" AND g."id" = m."goalId" AND g."deletedAt" IS NULL
  GROUP BY w.day
)
SELECT to_char(d.day, 'YYYY-MM-DD') AS "day", s."rebuiltAt",
  coalesce(t.amount, 0) AS "tasksCompleted", coalesce(h.amount, 0) AS "habitCheckIns",
  coalesce(f.amount, 0) AS "focusSeconds", coalesce(p.amount, 0) AS "approvedPlans",
  coalesce(g.amount, 0) AS "goalsCompleted", coalesce(m.amount, 0) AS "milestonesCompleted"
FROM days d
LEFT JOIN task_counts t USING (day)
LEFT JOIN habit_counts h USING (day)
LEFT JOIN focus_counts f USING (day)
LEFT JOIN plan_counts p USING (day)
LEFT JOIN goal_counts g USING (day)
LEFT JOIN milestone_counts m USING (day)
LEFT JOIN "ExecutionAnalyticsDay" s ON s."userId" = $1 AND s."timezone" = $2 AND s."day" = d.day
ORDER BY d.day`;

async function readReport(
  db: Pool | PoolClient,
  key: ReportKey,
): Promise<AnalyticsReport> {
  const { owner, timezone, period, day } = key;
  const dates = periodDays(day, period);
  const windows = dates.flatMap((day) =>
    calendarDayWindows(day, timezone).map((window) => ({ day, ...window })),
  );
  const result = await db.query<MetricRow>(reportQuery, [
    owner,
    timezone,
    dates,
    windows.map((window) => window.day),
    windows.map((window) => window.fromAt),
    windows.map((window) => window.toAt),
  ]);
  const totals: AnalyticsMetrics = {
    tasksCompleted: 0,
    habitCheckIns: 0,
    focusSeconds: 0,
    approvedPlans: 0,
    goalsCompleted: 0,
    milestonesCompleted: 0,
  };
  const rebuildTimes: number[] = [];
  const days = result.rows.map(({ focusSeconds, rebuiltAt, ...row }) => {
    if (rebuiltAt) rebuildTimes.push(rebuiltAt.valueOf());
    const seconds = Number(focusSeconds);
    totals.tasksCompleted += row.tasksCompleted;
    totals.habitCheckIns += row.habitCheckIns;
    totals.focusSeconds += seconds;
    totals.approvedPlans += row.approvedPlans;
    totals.goalsCompleted += row.goalsCompleted;
    totals.milestonesCompleted += row.milestonesCompleted;
    return { ...row, focusSeconds: seconds };
  });
  return {
    period,
    timezone,
    fromDay: dates[0],
    toDay: dates[dates.length - 1],
    days,
    totals,
    rebuiltAt:
      rebuildTimes.length === days.length
        ? new Date(Math.min(...rebuildTimes)).toISOString()
        : null,
  };
}

const saveSnapshots = `INSERT INTO "ExecutionAnalyticsDay" (
  "userId", "timezone", "day", "tasksCompleted", "habitCheckIns", "focusSeconds",
  "approvedPlans", "goalsCompleted", "milestonesCompleted", "rebuiltAt"
)
SELECT $1, $2, r.*, statement_timestamp()
FROM jsonb_to_recordset($3::jsonb) AS r(
  "day" date, "tasksCompleted" int, "habitCheckIns" int, "focusSeconds" bigint,
  "approvedPlans" int, "goalsCompleted" int, "milestonesCompleted" int
)
ON CONFLICT ("userId", "timezone", "day") DO UPDATE SET
  "tasksCompleted" = EXCLUDED."tasksCompleted",
  "habitCheckIns" = EXCLUDED."habitCheckIns",
  "focusSeconds" = EXCLUDED."focusSeconds",
  "approvedPlans" = EXCLUDED."approvedPlans",
  "goalsCompleted" = EXCLUDED."goalsCompleted",
  "milestonesCompleted" = EXCLUDED."milestonesCompleted",
  "rebuiltAt" = EXCLUDED."rebuiltAt"
RETURNING "rebuiltAt"`;

@Injectable()
export class AnalyticsStore {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  report(key: ReportKey) {
    return readReport(this.pool, key);
  }

  rebuild(key: ReportKey) {
    return transaction(this.pool, async (client) => {
      const owner = await client.query(
        'SELECT 1 FROM "User" WHERE "id" = $1 FOR NO KEY UPDATE',
        [key.owner],
      );
      if (!owner.rowCount)
        throw authError(404, "NOT_FOUND", "Account not found.");
      const report = await readReport(client, key);
      const saved = await client.query<{ rebuiltAt: Date }>(saveSnapshots, [
        key.owner,
        key.timezone,
        JSON.stringify(report.days),
      ]);
      return { ...report, rebuiltAt: saved.rows[0].rebuiltAt.toISOString() };
    });
  }
}
