import { useEffect, useRef, useState, type ComponentRef } from "react";
import {
  AccessibilityInfo,
  AppState,
  Pressable,
  ScrollView,
  StatusBar,
  Text,
  TextInput,
  View,
} from "react-native";
import Svg, { Circle } from "react-native-svg";
import { randomUUID } from "expo-crypto";
import type {
  AgendaHistory,
  CalendarDayRecord,
  CalendarEventRecord as Block,
  CalendarRangeRecord,
  TaskRecord,
  TodayRecord,
} from "@almostflow/contracts/execution";
import {
  blockKey,
  calendarDateTime,
  calendarDay,
  calendarKinds,
  monthAt,
  shiftCalendarDay,
  todayTasks,
} from "@almostflow/contracts/planner";
import { clockDots, clockViewBox, palette } from "@almostflow/design-tokens";
import {
  apiOrigin,
  authenticated,
  IdentityError,
  type Profile,
} from "./identity";
import { Workspace } from "./Workspace";
import {
  MobileCalendar,
  MobileMonth,
  localTime,
  useMobileRead,
} from "./PlannerCalendar";
import {
  Glyph,
  PlannerButton,
  PlannerCard,
  PlannerModal,
  s,
} from "./PlannerUI";
import {
  CheckButton,
  MobileAddTask,
  MobileTaskPlanner,
  MobileTaskRows,
  MobileTomorrow,
} from "./PlannerTasks";
import { changeWorkspace, readWorkspace, workspaceScope } from "./task-store";
import { MAX_PENDING_TASKS, type TaskChange } from "./task-model";
import { replayNativeTasks } from "./task-queue";

type Panel =
  | "Agenda"
  | "Calendar"
  | "To-do"
  | "Quick capture"
  | "More"
  | "Plan tomorrow"
  | "Weekly review"
  | "Tasks and projects"
  | "Habits"
  | "Focus"
  | "Goals";
const weekDay = new Intl.DateTimeFormat(undefined, {
  weekday: "long",
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const dateLabel = (day: string) => weekDay.format(new Date(day + "T00:00:00Z"));
const tabs = [
  ["Today", "today"],
  ["Calendar", "calendar"],
  ["Quick capture", "add"],
  ["Tasks", "tasks"],
  ["More", "more"],
] as const;

function Clock({ value }: { value: string }) {
  return (
    <View accessible accessibilityLabel={"Local time " + value}>
      <Svg width={90} height={25} viewBox={clockViewBox}>
        {clockDots(value).map(({ x, y, radius }) => (
          <Circle
            key={x + ":" + y}
            cx={x}
            cy={y}
            r={radius}
            fill={palette.clock}
          />
        ))}
      </Svg>
    </View>
  );
}

function withQueue(today: TodayRecord, queue: TaskChange[]) {
  const tasks = [...(today.plannedTasks ?? [])];
  const done = new Set(
    queue
      .filter((entry) => !entry.blocked && entry.kind === "complete")
      .map(({ id }) => id),
  );
  for (const entry of queue) {
    if (
      entry.kind !== "create" ||
      entry.blocked ||
      entry.plannedDay !== today.day ||
      tasks.some(({ id }) => id === entry.id)
    )
      continue;
    const stamp = new Date().toISOString();
    tasks.push({
      id: entry.id,
      title: entry.title,
      priority: "NORMAL",
      status: "OPEN",
      projectId: null,
      description: null,
      plannedDay: today.day,
      dueAt: null,
      completedAt: null,
      estimatedMinutes: null,
      version: "1",
      createdAt: stamp,
      updatedAt: stamp,
    });
  }
  const mark = (task: TaskRecord): TaskRecord =>
    done.has(task.id) ? { ...task, status: "COMPLETED" } : task;
  return {
    ...today,
    plannedTasks: tasks.map(mark),
    dueTasks: today.dueTasks.map(mark),
  };
}

function History({ owner, today }: { owner: string; today: string }) {
  const [period, setPeriod] = useState<"week" | "month">("week");
  const [day, setDay] = useState(today);
  const [attempt, setAttempt] = useState(0);
  const { data, error } = useMobileRead<AgendaHistory>(
    owner,
    "/events/agenda-history?" + new URLSearchParams({ period, day }),
    attempt,
  );
  const max = Math.max(
    1,
    ...(data?.days ?? []).map(({ completed }) => completed),
  );
  const move = (direction: number) =>
    setDay(
      period === "month"
        ? monthAt(day, direction)
        : shiftCalendarDay(day, direction * 7),
    );
  return (
    <PlannerCard title="Agenda completion">
      <View style={s.wrap}>
        <PlannerButton
          label="Week"
          selected={period === "week"}
          onPress={() => setPeriod("week")}
        />
        <PlannerButton
          label="Month"
          selected={period === "month"}
          onPress={() => setPeriod("month")}
        />
      </View>
      <View style={s.between}>
        <PlannerButton label="Previous" onPress={() => move(-1)} />
        <Text style={s.muted}>
          {data ? data.startDay + " to " + data.endDay : day}
        </Text>
        <PlannerButton label="Next" onPress={() => move(1)} />
      </View>
      {error ? (
        <PlannerButton
          label="Retry report"
          onPress={() => setAttempt(attempt + 1)}
        />
      ) : !data ? (
        <Text style={s.muted}>Loading completions…</Text>
      ) : (
        <>
          <Text style={s.text}>
            {data.days.reduce((sum, item) => sum + item.completed, 0)} agenda
            items completed
          </Text>
          <ScrollView
            horizontal
            contentContainerStyle={{
              gap: 9,
              alignItems: "flex-end",
              paddingVertical: 8,
            }}
          >
            {data.days.map(({ day: label, completed }) => (
              <View
                key={label}
                accessible
                accessibilityLabel={
                  dateLabel(label) + ", " + completed + " completed"
                }
                style={{ minWidth: 35, alignItems: "center", gap: 4 }}
              >
                <Text style={s.muted}>{completed}</Text>
                <View
                  style={{
                    width: 25,
                    borderRadius: 4,
                    height: Math.max(2, (completed / max) * 95),
                    backgroundColor: palette.accent,
                  }}
                />
                <Text style={s.muted}>{Number(label.slice(-2))}</Text>
              </View>
            ))}
          </ScrollView>
        </>
      )}
    </PlannerCard>
  );
}

function SupportingTool({
  owner,
  panel,
}: {
  owner: string;
  panel: "Habits" | "Focus" | "Goals";
}) {
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const habits = useMobileRead<
    { id: string; name: string; today: string; checkedToday: boolean }[]
  >(owner, panel === "Habits" ? "/habits" : "", attempt);
  const focus = useMobileRead<
    { id: string; startedAt: string; endedAt: string | null }[]
  >(owner, panel === "Focus" ? "/focus-sessions" : "", attempt);
  const goals = useMobileRead<{
    items: {
      id: string;
      title: string;
      milestoneCount: number;
      completedMilestoneCount: number;
    }[];
  }>(owner, panel === "Goals" ? "/goals?limit=50" : "", attempt);
  async function save(path: string, method: string, body?: object) {
    if (busy) return;
    setBusy(true);
    setNotice("");
    try {
      await authenticated(path, method, body, undefined, owner);
      setAttempt(attempt + 1);
    } catch {
      setNotice("Couldn’t save. Try again.");
    } finally {
      setBusy(false);
    }
  }
  const active = focus.data?.find((entry) => !entry.endedAt);
  return (
    <PlannerCard title={panel}>
      {panel === "Habits" &&
        (habits.data?.length ? (
          habits.data.map((item) => (
            <View style={s.row} key={item.id}>
              <CheckButton
                label={"Check in " + item.name}
                checked={item.checkedToday}
                disabled={busy || item.checkedToday}
                onPress={() =>
                  void save("/habits/" + item.id + "/check-in", "PUT", {
                    day: item.today,
                  })
                }
              />
              <Text style={s.text}>{item.name}</Text>
            </View>
          ))
        ) : (
          <Text style={s.muted}>
            {habits.data ? "No habits yet." : "Loading habits…"}
          </Text>
        ))}
      {panel === "Focus" &&
        (focus.data ? (
          <PlannerButton
            label={active ? "Stop focus" : "Start focus"}
            primary
            disabled={busy}
            onPress={() =>
              void save(
                active
                  ? "/focus-sessions/" + active.id + "/stop"
                  : "/focus-sessions",
                "POST",
                active ? undefined : { id: randomUUID() },
              )
            }
          />
        ) : (
          <Text style={s.muted}>Loading focus…</Text>
        ))}
      {panel === "Goals" &&
        (goals.data?.items.length ? (
          goals.data.items.map((goal) => (
            <View key={goal.id} style={s.row}>
              <Text style={[s.text, s.fill]}>{goal.title}</Text>
              <Text style={s.muted}>
                {goal.completedMilestoneCount} of {goal.milestoneCount}
              </Text>
            </View>
          ))
        ) : (
          <Text style={s.muted}>
            {goals.data ? "No goals yet." : "Loading goals…"}
          </Text>
        ))}
      {(habits.error || focus.error || goals.error) && (
        <PlannerButton label="Retry" onPress={() => setAttempt(attempt + 1)} />
      )}
      {notice && <Text style={s.error}>{notice}</Text>}
    </PlannerCard>
  );
}

export function Dashboard({
  profile,
  onBack,
  onExpired,
}: {
  profile: Profile;
  onBack: () => void;
  onExpired: () => void;
}) {
  const owner = profile.id;
  const zone = profile.timezone ?? "UTC";
  const [today, setToday] = useState<TodayRecord>();
  const [panel, setPanel] = useState<Panel>();
  const [selected, setSelected] = useState("");
  const [monthChoice, setMonthChoice] = useState("");
  const [queue, setQueue] = useState<TaskChange[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState("");
  const [clock, setClock] = useState(Date.now);
  const [selectedBlock, setSelectedBlock] = useState<Block>();
  const [saving, setSaving] = useState<string>();
  const [captureText, setCaptureText] = useState("");
  const [captureKind, setCaptureKind] = useState<"Task" | "Note">("Task");
  const [captureBusy, setCaptureBusy] = useState(false);
  const noteId = useRef<string | undefined>(undefined);
  const agendaTrigger = useRef<ComponentRef<typeof View>>(null);
  const calendarTrigger = useRef<ComponentRef<typeof View>>(null);
  const todoTrigger = useRef<ComponentRef<typeof View>>(null);
  const returnFocus = useRef<ComponentRef<typeof View>>(null);
  function collapse() {
    setPanel(undefined);
    const trigger = returnFocus.current;
    returnFocus.current = null;
    if (trigger)
      requestAnimationFrame(() => {
        requestAnimationFrame(() =>
          AccessibilityInfo.sendAccessibilityEvent(trigger, "focus"),
        );
      });
  }
  const day = selected || today?.day || calendarDay(new Date(clock), zone);
  const month = monthChoice || monthAt(day);
  const refresh = () => setAttempt((value) => value + 1);
  const agenda = useMobileRead<CalendarDayRecord>(
    owner,
    "/events?day=" + day,
    attempt,
  );
  const markers = useMobileRead<CalendarRangeRecord>(
    owner,
    "/events?monthOf=" + month,
    attempt,
  );
  const timezone = today?.timezone ?? zone;
  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), 15_000);
    const sync = setInterval(() => {
      if (AppState.currentState === "active") refresh();
    }, 30_000);
    const app = AppState.addEventListener("change", (state) => {
      if (state === "active") refresh();
    });
    return () => {
      clearInterval(timer);
      clearInterval(sync);
      app.remove();
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      const scope = await workspaceScope(apiOrigin(), owner);
      const cached = await readWorkspace(scope);
      if (signal.aborted) return;
      setQueue(cached.queue);
      if (cached.home) {
        const local = calendarDay(new Date(), cached.home.timezone);
        setToday(
          cached.home.day === local
            ? cached.home
            : {
                ...cached.home,
                day: local,
                plan: null,
                dueTasks: [],
                plannedTasks: [],
              },
        );
      }
      try {
        await replayNativeTasks(owner, scope, signal);
        if (signal.aborted) return;
        const result = await authenticated<TodayRecord>(
          "/home/today",
          "GET",
          undefined,
          signal,
          owner,
        );
        if (signal.aborted) return;
        const updated = await changeWorkspace(scope, (current) => ({
          ...current,
          home: result,
        }));
        if (!signal.aborted) {
          setToday(result);
          setQueue(updated.queue);
        }
      } catch (error) {
        if (signal.aborted) return;
        if (
          error instanceof IdentityError &&
          (error.status === 401 || error.code === "ACCOUNT_CHANGED")
        )
          onExpired();
        else
          setNotice(
            "Couldn’t refresh Today. Saved task changes will retry when you reconnect.",
          );
      }
    })().catch(() => {
      if (!signal.aborted) setNotice("Couldn’t open the offline workspace.");
    });
    return () => controller.abort();
  }, [owner, onExpired, attempt]);
  useEffect(() => {
    if (agenda.error === "expired" || markers.error === "expired") onExpired();
  }, [agenda.error, markers.error, onExpired]);

  async function enqueue(change: TaskChange) {
    try {
      const scope = await workspaceScope(apiOrigin(), owner);
      let full = false;
      const updated = await changeWorkspace(scope, (current) => {
        if (
          current.queue.some(
            (entry) => entry.kind === change.kind && entry.id === change.id,
          )
        )
          return current;
        if (current.queue.length >= MAX_PENDING_TASKS) {
          full = true;
          return current;
        }
        return { ...current, queue: [...current.queue, change] };
      });
      if (full) {
        setNotice(
          "The offline task queue is full. Sync it before adding a task.",
        );
        return false;
      }
      setQueue(updated.queue);
      refresh();
      return true;
    } catch {
      setNotice("Couldn’t save the task on this device.");
      return false;
    }
  }
  const add = (title: string) =>
    enqueue({
      kind: "create",
      id: randomUUID(),
      title,
      plannedDay: calendarDay(new Date(), timezone),
    });
  function complete(task: TaskRecord) {
    void enqueue({
      kind: "complete",
      id: task.id,
      title: task.title,
      projectId: task.projectId,
    });
  }
  async function check(block: Block) {
    if (saving) return;
    setSaving(blockKey(block));
    try {
      await authenticated(
        "/events/" + block.id + "/completion",
        "PUT",
        { completed: !block.completed, occurrenceDay: block.recurrence?.day },
        undefined,
        owner,
      );
      refresh();
    } catch {
      setNotice("Couldn’t update the agenda. Check your connection and retry.");
    } finally {
      setSaving(undefined);
    }
  }
  async function capture() {
    const title = captureText.trim();
    if (!title || captureBusy) return;
    setCaptureBusy(true);
    try {
      if (captureKind === "Task") {
        if (!(await enqueue({ kind: "create", id: randomUUID(), title })))
          return;
      } else {
        noteId.current ??= randomUUID();
        await authenticated(
          "/notes",
          "POST",
          { id: noteId.current, title, body: "" },
          undefined,
          owner,
        );
      }
      noteId.current = undefined;
      setCaptureText("");
      setPanel(undefined);
    } catch {
      setNotice("Couldn’t save the note. Your draft is still here.");
    } finally {
      setCaptureBusy(false);
    }
  }
  const displayed = today && withQueue(today, queue);
  const lists = displayed && todayTasks(displayed);
  const items = agenda.data?.items ?? [];
  const sessionTime = calendarDateTime(new Date(clock), timezone).slice(11);
  const agendaView = (expanded = false) => (
    <>
      <Text style={s.muted}>
        {dateLabel(day)} · {items.filter(({ completed }) => completed).length}{" "}
        of {items.length} done
      </Text>
      {agenda.error ? (
        <PlannerButton label="Retry agenda" onPress={refresh} />
      ) : !agenda.data ? (
        <Text style={s.muted}>Loading agenda…</Text>
      ) : (
        !items.length && (
          <Text style={s.muted}>No time blocks for this day.</Text>
        )
      )}
      {items.map((block) => (
        <View
          key={blockKey(block)}
          style={[
            s.row,
            block.kind === "MEETING" && s.meeting,
            block.kind === "APPOINTMENT" && s.appointment,
          ]}
        >
          <Text style={s.muted}>{localTime(block.startsAt, timezone)}</Text>
          <CheckButton
            label={"Complete " + block.title}
            checked={block.completed}
            disabled={saving === blockKey(block)}
            onPress={() => void check(block)}
          />
          <View style={s.fill}>
            {expanded ? (
              <Pressable
                accessibilityRole="button"
                style={{ minHeight: 44, justifyContent: "center" }}
                onPress={() => setSelectedBlock(block)}
              >
                <Text style={s.text}>{block.title}</Text>
              </Pressable>
            ) : (
              <Text style={[s.text, block.completed && s.strike]}>
                {block.title}
              </Text>
            )}
            {block.kind !== "BLOCK" && (
              <Text style={s.muted}>{calendarKinds[block.kind]}</Text>
            )}
          </View>
        </View>
      ))}
    </>
  );
  const message = queue[0]?.blocked
    ? "A task change needs attention in Tasks and projects."
    : queue.length
      ? queue.length + " task changes waiting to sync."
      : notice;
  function selectDate(value: string) {
    setSelected(value);
    setMonthChoice(monthAt(value));
  }
  return (
    <View style={s.screen}>
      <StatusBar barStyle="light-content" />
      <ScrollView
        style={s.fill}
        contentContainerStyle={s.content}
        keyboardShouldPersistTaps="handled"
      >
        <View style={s.between}>
          <View style={s.wrap}>
            <Glyph name="brand" />
            <Text accessibilityRole="header" style={s.heading}>
              almostflow.
            </Text>
          </View>
          <PlannerButton label="Account" onPress={onBack} />
        </View>
        <View style={s.between}>
          <Text style={[s.heading, s.fill]}>Make time for what matters.</Text>
          <View>
            <Text style={s.muted}>
              {dateLabel(today?.day ?? calendarDay(new Date(clock), zone))}
            </Text>
            <Clock value={sessionTime} />
          </View>
        </View>
        {message && (
          <Text style={s.muted} accessibilityLiveRegion="polite">
            {message}
          </Text>
        )}
        <PlannerCard
          title="Agenda"
          expandRef={agendaTrigger}
          onExpand={() => {
            returnFocus.current = agendaTrigger.current;
            setSelectedBlock(undefined);
            setPanel("Agenda");
          }}
        >
          {agendaView()}
        </PlannerCard>
        <PlannerCard
          title="Calendar"
          expandRef={calendarTrigger}
          onExpand={() => {
            returnFocus.current = calendarTrigger.current;
            setPanel("Calendar");
          }}
        >
          <MobileMonth
            month={month}
            day={day}
            days={markers.data?.days ?? []}
            onSelect={selectDate}
            onMonth={setMonthChoice}
          />
          {markers.error && (
            <PlannerButton label="Retry month markers" onPress={refresh} />
          )}
          <Text style={s.title}>{dateLabel(day)}</Text>
          {items
            .filter(({ kind }) => kind !== "BLOCK")
            .map((block) => (
              <View
                key={blockKey(block)}
                style={[
                  block.kind === "MEETING" ? s.meeting : s.appointment,
                  { padding: 8, borderRadius: 8 },
                ]}
              >
                <Text style={s.text}>{block.title}</Text>
                <Text style={s.muted}>
                  {localTime(block.startsAt, timezone)}–
                  {localTime(block.endsAt, timezone)} ·{" "}
                  {calendarKinds[block.kind]}
                </Text>
              </View>
            ))}
          {agenda.data && !items.some(({ kind }) => kind !== "BLOCK") && (
            <Text style={s.muted}>No meetings or appointments.</Text>
          )}
        </PlannerCard>
        <PlannerCard
          title="To-do"
          expandRef={todoTrigger}
          onExpand={() => {
            returnFocus.current = todoTrigger.current;
            setPanel("To-do");
          }}
        >
          <Text style={s.title}>Priorities</Text>
          <MobileTaskRows tasks={lists?.priorities ?? []} onCheck={complete} />
          {!lists?.priorities.length && (
            <Text style={s.muted}>No priorities for today.</Text>
          )}
          <Text style={s.title}>Anytime today</Text>
          <MobileTaskRows tasks={lists?.anytime ?? []} onCheck={complete} />
          {!lists?.anytime.length && (
            <Text style={s.muted}>Add a task to plan it for today.</Text>
          )}
          <MobileAddTask onAdd={add} />
        </PlannerCard>
        <View style={s.wrap}>
          <PlannerButton
            label="Plan tomorrow"
            icon="calendar"
            onPress={() => setPanel("Plan tomorrow")}
          />
          <PlannerButton
            label="Weekly review"
            icon="chart"
            onPress={() => setPanel("Weekly review")}
          />
        </View>
      </ScrollView>
      <View style={s.dock} accessibilityLabel="Workspace navigation">
        {tabs.map(([label, icon]) => {
          const target =
            label === "Today" ? undefined : label === "Tasks" ? "To-do" : label;
          return (
            <Pressable
              key={label}
              accessibilityRole={label === "Quick capture" ? "button" : "tab"}
              accessibilityLabel={label}
              accessibilityState={{ selected: panel === target }}
              style={
                label === "Quick capture"
                  ? s.dockCapture
                  : [s.dockTab, panel === target && s.selected]
              }
              onPress={() => setPanel(target)}
            >
              <Glyph name={icon} size={label === "Quick capture" ? 24 : 18} />
              {label !== "Quick capture" && (
                <Text style={s.muted}>{label}</Text>
              )}
            </Pressable>
          );
        })}
      </View>
      {panel && (
        <PlannerModal title={panel} onClose={collapse}>
          {panel === "Agenda" && (
            <>
              <PlannerCard title="Time blocks">{agendaView(true)}</PlannerCard>
              {selectedBlock && (
                <PlannerCard title={selectedBlock.title}>
                  <Text style={s.text}>
                    {localTime(selectedBlock.startsAt, timezone)}–
                    {localTime(selectedBlock.endsAt, timezone)}
                  </Text>
                  <Text style={s.muted}>
                    {calendarKinds[selectedBlock.kind]}
                  </Text>
                </PlannerCard>
              )}
              <PlannerButton
                label="Open Calendar"
                onPress={() => setPanel("Calendar")}
              />
            </>
          )}
          {panel === "Calendar" && (
            <MobileCalendar
              owner={owner}
              timezone={timezone}
              initialDay={day}
              onChanged={refresh}
            />
          )}
          {panel === "To-do" &&
            (displayed ? (
              <MobileTaskPlanner
                owner={owner}
                today={displayed}
                onChange={refresh}
                onCheck={complete}
                onAdd={add}
                manage={() => setPanel("Tasks and projects")}
              />
            ) : (
              <MobileAddTask onAdd={add} />
            ))}
          {panel === "Quick capture" && (
            <>
              <View style={s.wrap}>
                {(["Task", "Note"] as const).map((value) => (
                  <PlannerButton
                    key={value}
                    label={value}
                    selected={captureKind === value}
                    onPress={() => {
                      setCaptureKind(value);
                      noteId.current = undefined;
                    }}
                  />
                ))}
              </View>
              <TextInput
                style={s.field}
                autoFocus
                value={captureText}
                accessibilityLabel="Quick capture title"
                placeholder="What’s on your mind?"
                placeholderTextColor={palette.muted}
                maxLength={captureKind === "Task" ? 200 : 160}
                onChangeText={(value) => {
                  setCaptureText(value);
                  noteId.current = undefined;
                }}
                onSubmitEditing={() => void capture()}
              />
              <PlannerButton
                label="Save"
                primary
                disabled={captureBusy || !captureText.trim()}
                onPress={() => void capture()}
              />
            </>
          )}
          {panel === "More" &&
            (
              [
                "Plan tomorrow",
                "Weekly review",
                "Habits",
                "Focus",
                "Goals",
                "Tasks and projects",
              ] as const
            ).map((value) => (
              <PlannerButton
                key={value}
                label={value}
                onPress={() => setPanel(value)}
              />
            ))}
          {panel === "Plan tomorrow" && (
            <MobileTomorrow
              owner={owner}
              today={displayed?.day ?? calendarDay(new Date(clock), zone)}
              onChanged={refresh}
            />
          )}
          {panel === "Weekly review" && (
            <History owner={owner} today={displayed?.day ?? day} />
          )}
          {panel === "Tasks and projects" && (
            <Workspace
              owner={owner}
              refreshVersion={0}
              onBack={() => setPanel("To-do")}
              onExpired={onExpired}
            />
          )}
          {(panel === "Habits" || panel === "Focus" || panel === "Goals") && (
            <SupportingTool panel={panel} owner={owner} />
          )}
          {message && (
            <Text style={s.muted} accessibilityLiveRegion="polite">
              {message}
            </Text>
          )}
        </PlannerModal>
      )}
    </View>
  );
}
