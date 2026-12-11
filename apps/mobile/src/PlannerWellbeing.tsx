import { useEffect, useRef, useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { randomUUID } from "expo-crypto";
import type {
  AnalyticsReport,
  ScreenUsage,
  WeeklyReset,
} from "@almostflow/contracts/analytics";
import type {
  ExecutionPage,
  TaskRecord,
} from "@almostflow/contracts/execution";
import type { WaterDayRecord } from "@almostflow/contracts/health";
import { calendarWeek, shiftCalendarDay } from "@almostflow/contracts/planner";
import { clockDots, clockViewBox, palette } from "@almostflow/design-tokens";
import { authenticated } from "./identity";
import { localTime, useMobileRead } from "./PlannerCalendar";
import { CheckButton } from "./PlannerTasks";
import { PlannerButton, PlannerCard, s } from "./PlannerUI";

type FocusRecord = {
  id: string;
  taskId: string | null;
  startedAt: string;
  endedAt: string | null;
  targetMinutes?: number | null;
  pausedAt?: string | null;
  pausedMs?: string;
};
const minutes = (seconds: number) => Math.floor(seconds / 60) + " min";
const liters = (ml: number) => Number((ml / 1000).toFixed(2));

export function MobileFocus({
  owner,
  target,
}: {
  owner: string;
  target: number;
}) {
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [clock, setClock] = useState(Date.now);
  const [notice, setNotice] = useState("");
  const draft = useRef<string | undefined>(undefined);
  const focus = useMobileRead<FocusRecord[]>(owner, "/focus-sessions", attempt);
  const active = focus.data?.find(({ endedAt }) => endedAt === null);
  const task = useMobileRead<TaskRecord>(
    owner,
    active?.taskId ? "/tasks/" + active.taskId : "",
    attempt,
  );
  useEffect(() => {
    if (!active) return;
    setClock(Date.now());
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  async function save(path: string, method: string, body?: object) {
    if (busy) return;
    setBusy(true);
    setNotice("");
    try {
      await authenticated(path, method, body, undefined, owner);
      draft.current = undefined;
      setAttempt((value) => value + 1);
    } catch {
      setNotice("Couldn’t update your focus session.");
    } finally {
      setBusy(false);
    }
  }
  const duration = active?.targetMinutes ?? target;
  const used = active
    ? Math.max(
        0,
        Math.floor(
          ((active.pausedAt ? Date.parse(active.pausedAt) : clock) -
            Date.parse(active.startedAt) -
            Number(active.pausedMs ?? 0)) /
            1000,
        ),
      )
    : 0;
  const remaining = Math.max(0, duration * 60 - used);
  const readout =
    String(Math.floor(remaining / 60)).padStart(2, "0") +
    ":" +
    String(remaining % 60).padStart(2, "0");
  return (
    <PlannerCard title={task.data?.title ?? "Focus mode"}>
      <View
        style={layout.center}
        accessible
        accessibilityLabel={readout + " remaining"}
      >
        <Svg width="85%" height={77} viewBox={clockViewBox}>
          {clockDots(readout).map(({ x, y, radius }) => (
            <Circle
              key={x + ":" + y}
              cx={x}
              cy={y}
              r={radius}
              fill={palette.text}
            />
          ))}
        </Svg>
        <Text style={s.muted}>of {duration} min</Text>
      </View>
      <Progress fraction={remaining / (duration * 60)} />
      {active ? (
        <View style={s.wrap}>
          <PlannerButton
            label={active.pausedAt ? "Resume" : "Pause"}
            primary
            disabled={busy || !remaining}
            onPress={() =>
              void save("/focus-sessions/" + active.id + "/pause", "PUT", {
                paused: !active.pausedAt,
              })
            }
          />
          <PlannerButton
            label="End session"
            disabled={busy}
            onPress={() =>
              void save("/focus-sessions/" + active.id + "/stop", "POST")
            }
          />
        </View>
      ) : (
        <PlannerButton
          label="Start session"
          primary
          disabled={busy || !focus.data}
          onPress={() => {
            draft.current ??= randomUUID();
            void save("/focus-sessions", "POST", {
              id: draft.current,
              targetMinutes: target,
            });
          }}
        />
      )}
      {focus.error && (
        <PlannerButton
          label="Retry"
          onPress={() => setAttempt((value) => value + 1)}
        />
      )}
      {notice && (
        <Text style={s.error} accessibilityLiveRegion="polite">
          {notice}
        </Text>
      )}
    </PlannerCard>
  );
}

export function Progress({ fraction }: { fraction: number }) {
  return (
    <View style={layout.track} aria-hidden>
      <View
        style={[
          layout.fill,
          { width: Math.max(0, Math.min(100, fraction * 100)) + "%" },
        ]}
      />
    </View>
  );
}

export function useMobileWater(owner: string, day: string, revision: number) {
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const operation = useRef<
    { id: string; milliliters: number; loggedAt: string } | undefined
  >(undefined);
  const water = useMobileRead<WaterDayRecord>(
    owner,
    "/health/water?day=" + day,
    revision + attempt,
  );
  async function log(milliliters: number) {
    if (busy) return;
    setBusy(true);
    setNotice("");
    if (operation.current?.milliliters !== milliliters)
      operation.current = {
        id: randomUUID(),
        milliliters,
        loggedAt: new Date().toISOString(),
      };
    try {
      await authenticated(
        "/health/water",
        "POST",
        operation.current,
        undefined,
        owner,
      );
      operation.current = undefined;
      setAttempt((value) => value + 1);
      setNotice("Water logged.");
    } catch {
      setNotice("Couldn’t log water. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return {
    ...water,
    busy,
    notice,
    log,
    refresh: () => setAttempt((value) => value + 1),
  };
}

export function MobileWater({
  water,
  timezone,
  open,
}: {
  water: ReturnType<typeof useMobileWater>;
  timezone: string;
  open?: () => void;
}) {
  const total = water.data?.totalMilliliters ?? 0;
  return (
    <PlannerCard title={open ? "Water" : "Today’s intake"}>
      <Text style={s.heading}>{water.data ? liters(total) : "–"} / 2 L</Text>
      <Progress fraction={total / 2000} />
      {open ? (
        <PlannerButton label="Log water" onPress={open} />
      ) : (
        <>
          <View style={s.wrap}>
            {[250, 500].map((volume) => (
              <PlannerButton
                key={volume}
                label={"+ " + volume + " ml"}
                primary
                disabled={water.busy}
                onPress={() => void water.log(volume)}
              />
            ))}
          </View>
          <Text style={s.title}>Today’s log</Text>
          {water.data?.items.map((item) => (
            <Text style={s.text} key={item.id}>
              {localTime(item.loggedAt, timezone)} · {item.milliliters} ml
            </Text>
          ))}
          {water.data && !water.data.items.length && (
            <Text style={s.muted}>No water logged yet.</Text>
          )}
        </>
      )}
      {water.error && <PlannerButton label="Retry" onPress={water.refresh} />}
      {water.notice && (
        <Text style={s.muted} accessibilityLiveRegion="polite">
          {water.notice}
        </Text>
      )}
    </PlannerCard>
  );
}

export function MobileInsights({
  owner,
  day,
  openTool,
}: {
  owner: string;
  day: string;
  openTool: (
    tool: "Quick capture" | "Tasks and projects" | "Weekly review",
  ) => void;
}) {
  const [reset, setReset] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [priority, setPriority] = useState<string>();
  const [selected, setSelected] = useState<string[]>();
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const dates = calendarWeek(day);
  const week = dates[0];
  const entries = useMobileRead<ScreenUsage[]>(
    owner,
    reset ? "" : "/insights/screen-time?from=" + week + "&to=" + dates.at(-1),
    attempt,
  );
  const stats = useMobileRead<AnalyticsReport>(
    owner,
    reset ? "/analytics/weekly?day=" + week : "",
    attempt,
  );
  const tasks = useMobileRead<ExecutionPage<TaskRecord>>(
    owner,
    reset ? "/tasks?limit=100" : "",
    attempt,
  );
  const saved = useMobileRead<WeeklyReset | null>(
    owner,
    reset ? "/insights/weekly-reset/" + week : "",
    attempt,
  );
  async function save() {
    const name = (priority ?? saved.data?.priority ?? "").trim();
    if (!name) {
      setNotice("Enter next week’s priority.");
      return;
    }
    setSaving(true);
    try {
      await authenticated(
        "/insights/weekly-reset/" + week,
        "PUT",
        { priority: name, taskIds: selected ?? saved.data?.taskIds ?? [] },
        undefined,
        owner,
      );
      setNotice("Next week saved.");
      setAttempt((value) => value + 1);
    } catch {
      setNotice("Couldn’t save next week. Try again.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      <View style={s.wrap}>
        <PlannerButton
          label="Screen time"
          selected={!reset}
          onPress={() => setReset(false)}
        />
        <PlannerButton
          label="Weekly reset"
          selected={reset}
          onPress={() => setReset(true)}
        />
      </View>
      {reset ? (
        <>
          <PlannerCard title="This week">
            {stats.data ? (
              <>
                <Text style={s.text}>
                  Habits · {stats.data.totals.habitCheckIns} check-ins
                </Text>
                <Text style={s.text}>
                  Tasks · {stats.data.totals.tasksCompleted} complete
                </Text>
                <Text style={s.text}>
                  Focus · {minutes(stats.data.totals.focusSeconds)}
                </Text>
                <Text style={s.text}>
                  Goals · {stats.data.totals.milestonesCompleted} milestones
                </Text>
              </>
            ) : (
              <Text style={s.muted}>Loading weekly totals…</Text>
            )}
          </PlannerCard>
          <PlannerCard title="Plan next week">
            <TextInput
              style={s.field}
              accessibilityLabel="Priority"
              placeholder="Priority"
              placeholderTextColor={palette.muted}
              maxLength={200}
              value={priority ?? saved.data?.priority ?? ""}
              onChangeText={setPriority}
            />
            {tasks.data?.items
              .filter(
                (task) =>
                  task.status === "OPEN" &&
                  task.plannedDay &&
                  task.plannedDay < shiftCalendarDay(week, 7),
              )
              .map((task) => {
                const chosen = selected ?? saved.data?.taskIds ?? [];
                return (
                  <View key={task.id} style={s.row}>
                    <CheckButton
                      label={"Carry " + task.title + " forward"}
                      checked={chosen.includes(task.id)}
                      onPress={() =>
                        setSelected(
                          chosen.includes(task.id)
                            ? chosen.filter((id) => id !== task.id)
                            : [...chosen, task.id],
                        )
                      }
                    />
                    <Text style={s.text}>{task.title}</Text>
                  </View>
                );
              })}
            <PlannerButton
              label="Save next week"
              primary
              disabled={saving}
              onPress={() => void save()}
            />
          </PlannerCard>
        </>
      ) : (
        (["LAPTOP", "PHONE"] as const).map((kind) => {
          const rows =
            entries.data?.filter((record) => record.kind === kind) ?? [];
          const apps = new Map<string, number>();
          for (const record of rows)
            for (const app of record.apps)
              apps.set(app.name, (apps.get(app.name) ?? 0) + app.seconds);
          const average =
            [...apps.values()].reduce((sum, value) => sum + value, 0) /
            Math.max(1, new Set(rows.map(({ day }) => day)).size);
          return (
            <PlannerCard
              key={kind}
              title={kind === "LAPTOP" ? "Laptop" : "Phone"}
            >
              {rows.length ? (
                <>
                  <Text style={s.heading}>
                    {minutes(average)} daily average
                  </Text>
                  {[...apps]
                    .sort((a, b) => b[1] - a[1])
                    .map(([name, seconds]) => (
                      <View key={name} style={s.row}>
                        <Text style={[s.text, s.fill]}>{name}</Text>
                        <Text style={s.muted}>{minutes(seconds)}</Text>
                      </View>
                    ))}
                </>
              ) : (
                <Text style={s.muted}>
                  {entries.data
                    ? "No device reports this week."
                    : "Loading usage…"}
                </Text>
              )}
            </PlannerCard>
          );
        })
      )}
      {(entries.error || stats.error || tasks.error) && (
        <PlannerButton
          label="Retry"
          onPress={() => setAttempt((value) => value + 1)}
        />
      )}
      {notice && (
        <Text style={s.muted} accessibilityLiveRegion="polite">
          {notice}
        </Text>
      )}
      <View style={s.wrap}>
        <PlannerButton
          label="Quick capture"
          onPress={() => openTool("Quick capture")}
        />
        <PlannerButton
          label="Tasks and projects"
          onPress={() => openTool("Tasks and projects")}
        />
        <PlannerButton
          label="Agenda history"
          onPress={() => openTool("Weekly review")}
        />
      </View>
    </>
  );
}

const layout = StyleSheet.create({
  center: {
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 24,
  },
  track: {
    height: 8,
    backgroundColor: palette.track,
    borderRadius: 4,
    overflow: "hidden",
  },
  fill: { height: "100%", borderRadius: 4, backgroundColor: palette.coral },
});
