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
  MobileBrand,
  PlannerButton,
  PlannerCard,
  PlannerModal,
  s,
} from "./PlannerUI";
import {
  MobileAddTask,
  MobileTaskPlanner,
  MobileTaskRows,
  MobileTomorrow,
} from "./PlannerTasks";
import { changeWorkspace, readWorkspace, workspaceScope } from "./task-store";
import { MAX_PENDING_TASKS, type TaskChange } from "./task-model";
import { replayNativeTasks } from "./task-queue";
import { MobileGoals } from "./PlannerGoals";
import { MobileHabitPlanner, MobileHabitsToday } from "./PlannerHabits";
import {
  MobileFocus,
  MobileInsights,
  MobileWater,
  useMobileWater,
} from "./PlannerWellbeing";

type Panel =
  | "Insights"
  | "Water"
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
  ["Goals", "target"],
  ["Insights", "chart"],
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

export function Dashboard({
  profile,
  onBack,
  onExpired,
  openUpcoming = false,
}: {
  profile: Profile;
  onBack: () => void;
  onExpired: () => void;
  openUpcoming?: boolean;
}) {
  const owner = profile.id;
  const zone = profile.timezone ?? "UTC";
  const [today, setToday] = useState<TodayRecord>();
  const [panel, setPanel] = useState<Panel | undefined>(
    openUpcoming ? "To-do" : undefined,
  );
  const [startInAllTasks, setStartInAllTasks] = useState(openUpcoming);
  const [selected, setSelected] = useState("");
  const [monthChoice, setMonthChoice] = useState("");
  const [queue, setQueue] = useState<TaskChange[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState("");
  const [clock, setClock] = useState(Date.now);
  const [captureText, setCaptureText] = useState("");
  const [captureKind, setCaptureKind] = useState<"Task" | "Note">("Task");
  const [captureBusy, setCaptureBusy] = useState(false);
  const noteId = useRef<string | undefined>(undefined);
  const habitTrigger = useRef<ComponentRef<typeof View>>(null);
  const calendarTrigger = useRef<ComponentRef<typeof View>>(null);
  const todoTrigger = useRef<ComponentRef<typeof View>>(null);
  const returnFocus = useRef<ComponentRef<typeof View>>(null);
  function collapse() {
    setPanel(undefined);
    setStartInAllTasks(false);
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
  const todayDay = today?.day ?? calendarDay(new Date(clock), timezone);
  const water = useMobileWater(owner, todayDay, attempt);
  const [focusDuration, setFocusDuration] = useState(25);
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
  function selectDate(value: string) {
    setSelected(value);
    setMonthChoice(monthAt(value));
  }
  const message = queue[0]?.blocked
    ? "A task change needs attention in Tasks and projects."
    : queue.length
      ? queue.length + " task changes waiting to sync."
      : notice;
  return (
    <View style={s.screen}>
      <StatusBar barStyle="light-content" />
      <ScrollView
        style={s.fill}
        contentContainerStyle={s.content}
        keyboardShouldPersistTaps="handled"
      >
        <View style={s.between}>
          <MobileBrand />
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
          title="Habits"
          expandRef={habitTrigger}
          onExpand={() => {
            returnFocus.current = habitTrigger.current;
            setPanel("Habits");
          }}
        >
          <MobileHabitsToday day={todayDay} revision={attempt} owner={owner} />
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
          <PlannerButton
            label="Plan tomorrow"
            onPress={() => setPanel("Plan tomorrow")}
          />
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
        <PlannerCard title="Focus mode">
          <View style={s.wrap}>
            <PlannerButton
              label={focusDuration + " min"}
              onPress={() =>
                setFocusDuration((value) =>
                  value === 25 ? 45 : value === 45 ? 60 : 25,
                )
              }
            />
            <PlannerButton
              label="Start"
              primary
              onPress={() => setPanel("Focus")}
            />
          </View>
        </PlannerCard>
        <MobileWater
          water={water}
          timezone={timezone}
          open={() => setPanel("Water")}
        />
      </ScrollView>
      <View style={s.dock} accessibilityLabel="Workspace navigation">
        {tabs.map(([label, icon]) => {
          const target = label === "Today" ? undefined : label;
          return (
            <Pressable
              key={label}
              accessibilityRole="tab"
              accessibilityLabel={label}
              accessibilityState={{ selected: panel === target }}
              style={[s.dockTab, panel === target && s.selected]}
              onPress={() => setPanel(target)}
            >
              <Glyph name={icon} size={22} />
              <Text style={s.muted}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
      {panel && (
        <PlannerModal title={panel} onClose={collapse}>
          {panel === "Habits" && (
            <MobileHabitPlanner
              owner={owner}
              day={todayDay}
              changed={refresh}
            />
          )}
          {panel === "Focus" && (
            <MobileFocus owner={owner} target={focusDuration} />
          )}
          {panel === "Water" && (
            <MobileWater water={water} timezone={timezone} />
          )}
          {panel === "Insights" && (
            <MobileInsights owner={owner} day={todayDay} openTool={setPanel} />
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
                startInAllTasks={startInAllTasks}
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
          {panel === "Goals" && <MobileGoals owner={owner} />}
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
