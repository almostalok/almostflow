import { androidFontFamily } from "./typography";
import {
  clockDots,
  clockViewBox,
  iconPaths,
  palette,
  type IconName,
} from "@almostflow/design-tokens";
import { randomUUID } from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { authenticated, IdentityError, type Profile } from "./identity";
import Svg, { Circle, Path } from "react-native-svg";
import { Workspace } from "./Workspace";

type Task = { id: string; title: string; status: string; priority: string };
type Item = { taskId: string; title: string; plannedMinutes: number };
type Plan = { version: number; approvedAt: string | null; items: Item[] };
type Today = {
  day: string;
  timezone: string;
  dueTasks: Task[];
  plan: Plan | null;
};
type Block = {
  id: string;
  title: string;
  taskId: string | null;
  startsAt: string;
  endsAt: string;
};
type Habit = { id: string; name: string; today: string; history: string[] };
type Goal = {
  id: string;
  title: string;
  status: string;
  milestoneCount: number;
  completedMilestoneCount: number;
};
type Timer = { id: string; startedAt: string; endedAt: string | null };
const sections = [
  "Today’s tasks",
  "Calendar",
  "Habit tracker",
  "Goals",
  "Quote",
];
const dock = [
  ["Today", "today"],
  ["Calendar", "calendar"],
  ["Quick capture", "add"],
  ["Tasks", "tasks"],
  ["More", "more"],
] as const;

function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <Svg
      importantForAccessibility="no"
      width={size}
      height={size}
      viewBox="0 0 24 24"
    >
      <Path
        d={iconPaths[name]}
        fill={name === "play" ? palette.text : "none"}
        stroke={palette.text}
        strokeWidth={name === "more" ? 3.2 : 1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function MatrixAccent() {
  return (
    <View aria-hidden style={s.pattern}>
      {Array.from({ length: 24 }, (_, index) => (
        <View
          key={index}
          style={[s.patternDot, index === 7 && s.patternAccent]}
        />
      ))}
    </View>
  );
}

function Clock({ value }: { value: string }) {
  return (
    <View
      accessible
      accessibilityLabel={"Current time " + value}
      style={s.clock}
    >
      <Svg width="100%" height="100%" viewBox={clockViewBox}>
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

function shift(day: string, offset: number) {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function Label({ children }: { children: ReactNode }) {
  return <Text style={s.text}>{children}</Text>;
}
function Card({
  title,
  children,
  aside,
  actions,
}: {
  title: string;
  children: ReactNode;
  aside?: string;
  actions?: ReactNode;
}) {
  return (
    <View style={s.card}>
      <View style={s.line}>
        <Text accessibilityRole="header" style={s.heading}>
          {title}
        </Text>
        {aside && <Text style={s.dateLabel}>{aside}</Text>}
        {actions}
      </View>
      {children}
    </View>
  );
}
function Button({
  title,
  onPress,
  accent,
  disabled,
  selected,
  icon,
  quiet,
  compact,
  outline,
}: {
  title: string;
  onPress: () => void;
  accent?: boolean;
  disabled?: boolean;
  selected?: boolean;
  icon?: IconName;
  quiet?: boolean;
  compact?: boolean;
  outline?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={onPress}
      style={[
        s.button,
        accent && s.accent,
        selected && s.selected,
        disabled && s.disabled,
        quiet && s.quiet,
        icon && s.iconButton,
        compact && s.compactButton,
        outline && s.outlineButton,
      ]}
    >
      {icon && <Icon name={icon} size={17} />}
      <Text style={[s.text, accent && s.accentText]}>{title}</Text>
    </Pressable>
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
  const key = "almostflow.dashboard." + owner;
  const [tab, setTab] = useState("Today");
  const [today, setToday] = useState<Today | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [agenda, setAgenda] = useState<{ day: string; blocks: Block[] }>();
  const [agendaError, setAgendaError] = useState(false);
  const [habits, setHabits] = useState<Habit[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [timer, setTimer] = useState<Timer | undefined>();
  const [plan, setPlan] = useState<Plan | null>(null);
  const [draft, setDraft] = useState<Item[]>([]);
  const [day, setDay] = useState("");
  const [month, setMonth] = useState("");
  const [clock, setClock] = useState(Date.now);
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [capture, setCapture] = useState<"Task" | "Note" | null>(null);
  const [reduceMotion, setReduceMotion] = useState(true);
  const captureOffset = useRef(new Animated.Value(0)).current;
  const [text, setText] = useState("");
  const [captureId, setCaptureId] = useState("");
  const [customize, setCustomize] = useState(false);
  const [hidden, setHidden] = useState<string[]>([]);
  const [pinned, setPinned] = useState<string[]>([]);
  const captureOpen = capture !== null;

  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (active) setReduceMotion(enabled);
      })
      .catch(() => {});
    const subscription = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      setReduceMotion,
    );
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);
  useEffect(() => {
    if (!captureOpen || reduceMotion) {
      captureOffset.setValue(0);
      return;
    }
    captureOffset.setValue(8);
    const entrance = Animated.timing(captureOffset, {
      toValue: 0,
      duration: 180,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    entrance.start();
    return () => entrance.stop();
  }, [captureOpen, captureOffset, reduceMotion]);

  useEffect(() => {
    const tick = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);
  useEffect(() => {
    let live = true;
    void Promise.all([
      SecureStore.getItemAsync(key),
      SecureStore.getItemAsync(key + ".pinned"),
    ])
      .then(([value, priorities]) => {
        if (live) {
          setHidden(
            (value ?? "").split("|").filter((name) => sections.includes(name)),
          );
          setPinned((priorities ?? "").split("|").filter(Boolean).slice(0, 3));
        }
      })
      .catch(() => {
        if (live) setNotice("Couldn’t load dashboard preferences.");
      });
    return () => {
      live = false;
    };
  }, [key]);

  useEffect(() => {
    if (tab === "Tasks" || tab === "More") return;
    if (tab === "Calendar") setAgendaError(false);
    const controller = new AbortController();
    const { signal } = controller;
    const get = <T,>(path: string) =>
      authenticated<T>(path, "GET", undefined, signal, owner);
    void (async () => {
      try {
        const home = await get<Today>("/home/today");
        if (signal.aborted) return;
        setToday(home);
        if (tab === "Calendar") {
          const selected = day || home.day;
          const calendar = await get<{ items: Block[] }>(
            "/events?day=" + selected,
          );
          if (!signal.aborted)
            setAgenda({ day: selected, blocks: calendar.items });
          return;
        }
        const taskPage = await get<{ items: Task[] }>("/tasks?limit=100");
        if (signal.aborted) return;
        setTasks(taskPage.items);
        if (tab === "Plan tomorrow") {
          const result = await get<Plan>("/daily-plans/" + shift(home.day, 1));
          if (!signal.aborted) {
            setPlan(result);
            setDraft(result.items);
          }
          return;
        }
        const [calendar, habitList, goalList, sessions] = await Promise.all([
          get<{ items: Block[] }>("/events?day=" + home.day),
          get<Omit<Habit, "history">[]>("/habits").then((list) =>
            Promise.all(
              list.slice(0, 4).map(async (habit) => ({
                ...habit,
                history: (
                  await get<{ day: string }[]>(`/habits/${habit.id}/check-ins`)
                ).map(({ day }) => day),
              })),
            ),
          ),
          get<{ items: Goal[] }>("/goals?limit=10"),
          get<Timer[]>("/focus-sessions"),
        ]);
        if (!signal.aborted) {
          setBlocks(calendar.items);
          setHabits(habitList);
          setGoals(goalList.items);
          setTimer(sessions.find(({ endedAt }) => !endedAt));
        }
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof IdentityError && error.status === 401) onExpired();
        else if (tab === "Calendar") setAgendaError(true);
        else
          setNotice(
            "Couldn’t refresh the dashboard. Check your connection and retry.",
          );
      }
    })();
    return () => controller.abort();
  }, [day, onExpired, owner, refresh, tab]);

  async function change(path: string, body?: object, method = "POST") {
    if (busy) return false;
    setBusy(true);
    setNotice("");
    try {
      await authenticated(path, method, body, undefined, owner);
      setRefresh((value) => value + 1);
      setNotice("Saved.");
      return true;
    } catch (error) {
      if (error instanceof IdentityError && error.status === 401) onExpired();
      else setNotice("Couldn’t save. Refresh and try again.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  const open = tasks.filter(({ status }) => status === "OPEN");
  const priority = (
    pinned.length
      ? pinned
      : [
          ...new Set([
            ...(today?.plan?.items.map(({ taskId }) => taskId) ?? []),
            ...open
              .filter(({ priority }) => priority === "HIGH")
              .map(({ id }) => id),
          ]),
        ]
  )
    .flatMap((id) => open.filter((task) => task.id === id))
    .slice(0, 3);
  const next = blocks.find(({ endsAt }) => Date.parse(endsAt) > clock);
  const selectedDay = day || today?.day;
  const selectedBlocks =
    agenda?.day === selectedDay ? agenda?.blocks : undefined;
  const checkInDays = new Set(habits.flatMap(({ history }) => history));
  const date = today?.day;
  const streakStart = date && (checkInDays.has(date) ? date : shift(date, -1));
  let streak = 0;
  while (streakStart && checkInDays.has(shift(streakStart, -streak))) streak++;
  const time = new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: today?.timezone ?? "UTC",
  });
  const clockTime = new Intl.DateTimeFormat("en-GB", {
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: today?.timezone ?? "UTC",
  });
  const visible = (name: string) => !hidden.includes(name);
  function navigate(nextTab: string) {
    setCapture(null);
    if (nextTab === tab) return;
    setNotice("");
    setDay("");
    setAgenda(undefined);
    setAgendaError(false);
    setPlan(null);
    setTab(nextTab);
  }
  function monthView() {
    if (!today) return null;
    const first = month || today.day.slice(0, 7) + "-01";
    const value = new Date(first + "T00:00:00Z");
    const weekAnchor =
      tab === "Today" && today.day.slice(0, 7) === first.slice(0, 7)
        ? today.day
        : first;
    const weekday = new Date(weekAnchor + "T00:00:00Z").getUTCDay();
    const start = shift(weekAnchor, -((weekday + 6) % 7));
    const monthName = new Intl.DateTimeFormat(undefined, {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(value);
    function move(amount: number) {
      const date = new Date(value);
      date.setUTCMonth(date.getUTCMonth() + amount);
      setMonth(date.toISOString().slice(0, 10));
    }
    return (
      <Card
        title={monthName}
        actions={
          <View style={s.monthActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Previous month"
              style={s.arrow}
              onPress={() => move(-1)}
            >
              <Icon name="previous" size={16} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Next month"
              style={s.arrow}
              onPress={() => move(1)}
            >
              <Icon name="next" size={16} />
            </Pressable>
          </View>
        }
      >
        <View style={s.month}>
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((name, i) => (
            <Text key={i} style={s.cell}>
              {name}
            </Text>
          ))}
          {Array.from({ length: tab === "Today" ? 7 : 42 }, (_, i) =>
            shift(start, i),
          )
            .filter((date) => date.slice(0, 7) <= first.slice(0, 7))
            .map((date) =>
              date < first ? (
                <View style={s.cell} key={date} />
              ) : (
                <Pressable
                  key={date}
                  accessibilityRole="button"
                  accessibilityLabel={date}
                  accessibilityState={{ selected: date === (day || today.day) }}
                  style={[s.cell, date === (day || today.day) && s.accent]}
                  onPress={() => {
                    if (tab === "Calendar" && date === (day || today.day))
                      return;
                    setAgendaError(false);
                    setDay(date);
                    setTab("Calendar");
                  }}
                >
                  <Text
                    style={[
                      s.text,
                      date === (day || today.day) && s.accentText,
                    ]}
                  >
                    {Number(date.slice(-2))}
                  </Text>
                </Pressable>
              ),
            )}
        </View>
      </Card>
    );
  }
  function taskRows(items: Task[]) {
    return items.length ? (
      items.map((task) => (
        <Pressable
          key={task.id}
          accessibilityRole="checkbox"
          accessibilityState={{
            checked: task.status === "COMPLETED",
            disabled: busy || task.status === "COMPLETED",
          }}
          style={s.taskRow}
          disabled={busy || task.status === "COMPLETED"}
          onPress={() => void change("/tasks/" + task.id + "/complete")}
        >
          {task.status === "COMPLETED" ? (
            <Icon name="tasks" size={18} />
          ) : (
            <View style={s.emptyCheck} />
          )}
          <Text style={s.taskText}>{task.title}</Text>
        </Pressable>
      ))
    ) : (
      <Label>No tasks here yet.</Label>
    );
  }
  return (
    <View style={s.screen}>
      <StatusBar barStyle="light-content" />
      <View style={s.header}>
        <Text style={s.wordmark}>almostflow.</Text>
        {tab === "Today" && (
          <Button
            title={customize ? "Done" : "Customize"}
            icon="customize"
            quiet
            onPress={() => setCustomize((value) => !value)}
          />
        )}
      </View>
      <ScrollView
        contentContainerStyle={s.content}
        keyboardShouldPersistTaps="handled"
      >
        {!!notice && (
          <View accessibilityLiveRegion="polite">
            <Label>{notice}</Label>
            <Button
              title="Refresh"
              onPress={() => {
                setNotice("");
                setRefresh((value) => value + 1);
              }}
            />
          </View>
        )}
        {tab === "Today" && (
          <>
            <View style={s.line}>
              <Clock value={clockTime.format(clock)} />
              <MatrixAccent />
            </View>
            {!today && <Label>Loading Today…</Label>}
            {customize && (
              <Card title="Customize dashboard">
                {sections.map((name) => (
                  <Button
                    key={name}
                    title={(visible(name) ? "✓ " : "") + name}
                    onPress={() => {
                      const value = visible(name)
                        ? [...hidden, name]
                        : hidden.filter((item) => item !== name);
                      void SecureStore.setItemAsync(key, value.join("|"))
                        .then(() => setHidden(value))
                        .catch(() => setNotice("Couldn’t save preferences."));
                    }}
                  />
                ))}
                <Label>Choose up to three priorities</Label>
                {open.map((task) => (
                  <Button
                    key={task.id}
                    title={task.title}
                    selected={pinned.includes(task.id)}
                    disabled={pinned.length >= 3 && !pinned.includes(task.id)}
                    onPress={() => {
                      const value = pinned.includes(task.id)
                        ? pinned.filter((id) => id !== task.id)
                        : [...pinned, task.id];
                      void SecureStore.setItemAsync(
                        key + ".pinned",
                        value.join("|"),
                      )
                        .then(() => setPinned(value))
                        .catch(() => setNotice("Couldn’t save priorities."));
                    }}
                  />
                ))}
              </Card>
            )}
            <Card title="Top 3 priorities">{taskRows(priority)}</Card>
            <Card title="Next up">
              <View style={s.focusRow}>
                <Icon name="calendar" size={16} />
                <Text style={s.focusTitle}>
                  {next
                    ? time.format(new Date(next.startsAt)) + " · " + next.title
                    : (priority[0]?.title ?? "No upcoming block.")}
                </Text>
                <Button
                  compact
                  accent
                  title={timer ? "Stop focus" : "Start focus"}
                  icon={timer ? undefined : "play"}
                  disabled={busy}
                  onPress={() =>
                    void (timer
                      ? change(`/focus-sessions/${timer.id}/stop`)
                      : change("/focus-sessions", {
                          id: randomUUID(),
                          taskId: next
                            ? next.taskId
                            : (priority[0]?.id ?? null),
                        }))
                  }
                />
              </View>
              {timer && (
                <Label>
                  {Math.max(
                    0,
                    Math.floor((clock - Date.parse(timer.startedAt)) / 60000),
                  )}{" "}
                  min focused
                </Label>
              )}
            </Card>
            {visible("Today’s tasks") && (
              <Card title="Today’s tasks">
                {taskRows(
                  (today?.dueTasks ?? []).filter(
                    ({ id }) => !priority.some((task) => task.id === id),
                  ),
                )}
                <Button
                  title="Plan tomorrow"
                  compact
                  outline
                  icon="calendar"
                  onPress={() => navigate("Plan tomorrow")}
                />
              </Card>
            )}
            {!visible("Today’s tasks") && (
              <Button
                title="Plan tomorrow"
                compact
                outline
                icon="calendar"
                onPress={() => navigate("Plan tomorrow")}
              />
            )}
            {visible("Calendar") && monthView()}
            {visible("Habit tracker") && (
              <Card
                title="Habit tracker"
                aside={
                  habits.length
                    ? `Streak: ${streak} ${streak === 1 ? "day" : "days"}`
                    : undefined
                }
              >
                {habits.length ? (
                  habits.map((habit) => (
                    <View key={habit.id} style={s.line}>
                      <Label>{habit.name}</Label>
                      <View
                        style={s.heat}
                        accessible
                        accessibilityLabel={habit.name + " check-in history"}
                      >
                        {Array.from({ length: 14 }, (_, i) =>
                          shift(habit.today, i - 13),
                        ).map((date) => (
                          <View
                            key={date}
                            style={[
                              s.square,
                              habit.history.includes(date) && s.checked,
                            ]}
                          />
                        ))}
                      </View>
                    </View>
                  ))
                ) : (
                  <Label>No habit history yet.</Label>
                )}
              </Card>
            )}
            {visible("Goals") && (
              <Card title="Goals">
                {goals.length ? (
                  goals.slice(0, 3).map((goal) => {
                    const pct =
                      goal.status === "COMPLETED"
                        ? 100
                        : goal.milestoneCount
                          ? Math.round(
                              (100 * goal.completedMilestoneCount) /
                                goal.milestoneCount,
                            )
                          : 0;
                    return (
                      <View key={goal.id}>
                        <Label>
                          {goal.title} · {pct}%
                        </Label>
                        <View style={s.track}>
                          <View style={[s.bar, { width: `${pct}%` }]} />
                        </View>
                      </View>
                    );
                  })
                ) : (
                  <Label>No goals yet.</Label>
                )}
              </Card>
            )}
            {visible("Quote") && (
              <Text style={s.quote}>Small steps count.</Text>
            )}
          </>
        )}
        {tab === "Calendar" && (
          <>
            {monthView()}
            <Card title={selectedDay || "Calendar"}>
              {agendaError && (
                <View accessibilityLiveRegion="polite">
                  <Label>Couldn’t load this day’s schedule.</Label>
                  <Button
                    title="Retry"
                    onPress={() => setRefresh((value) => value + 1)}
                  />
                </View>
              )}
              {selectedBlocks?.map((block) => (
                <Label key={block.id + block.startsAt}>
                  {time.format(new Date(block.startsAt))} · {block.title}
                </Label>
              ))}
              {selectedBlocks?.length === 0 && (
                <Label>No time blocks on this date.</Label>
              )}
              {!selectedBlocks && !agendaError && (
                <Label>Loading schedule…</Label>
              )}
            </Card>
          </>
        )}
        {tab === "Tasks" && (
          <View style={s.workspace}>
            <Workspace
              owner={owner}
              refreshVersion={refresh}
              onBack={() => navigate("Today")}
              onExpired={onExpired}
            />
          </View>
        )}
        {tab === "More" && (
          <Card title="More">
            <Button title="Account" onPress={onBack} />
            <Button
              title="Plan tomorrow"
              onPress={() => navigate("Plan tomorrow")}
            />
          </Card>
        )}
        {tab === "Plan tomorrow" && (
          <Card title="Plan tomorrow">
            {!plan ? (
              <Label>Loading tomorrow’s plan…</Label>
            ) : (
              <>
                {plan.approvedAt && <Label>Approved</Label>}
                {plan.approvedAt
                  ? draft.map((item) => (
                      <Label key={item.taskId}>
                        {item.title} · {item.plannedMinutes} min
                      </Label>
                    ))
                  : open.map((task) => (
                      <Button
                        key={task.id}
                        title={task.title}
                        selected={draft.some(
                          ({ taskId }) => taskId === task.id,
                        )}
                        onPress={() =>
                          setDraft((items) =>
                            items.some(({ taskId }) => taskId === task.id)
                              ? items.filter(({ taskId }) => taskId !== task.id)
                              : [
                                  ...items,
                                  {
                                    taskId: task.id,
                                    title: task.title,
                                    plannedMinutes: 30,
                                  },
                                ],
                          )
                        }
                      />
                    ))}
                {!plan.approvedAt && today && (
                  <Button
                    title="Save draft"
                    accent
                    disabled={busy}
                    onPress={() =>
                      void change(
                        "/daily-plans/" + shift(today.day, 1),
                        {
                          version: plan.version,
                          items: draft.map(({ taskId, plannedMinutes }) => ({
                            taskId,
                            plannedMinutes,
                          })),
                        },
                        "PUT",
                      )
                    }
                  />
                )}
              </>
            )}
          </Card>
        )}
      </ScrollView>
      {capture && (
        <Animated.View
          style={[s.capture, { transform: [{ translateY: captureOffset }] }]}
        >
          <View style={s.line}>
            {(["Task", "Note"] as const).map((kind) => (
              <Button
                key={kind}
                title={kind}
                selected={capture === kind}
                disabled={busy}
                onPress={() => {
                  setCapture(kind);
                  setCaptureId("");
                }}
              />
            ))}
          </View>
          <TextInput
            autoFocus
            style={s.input}
            placeholder="What’s on your mind?"
            placeholderTextColor={palette.muted}
            accessibilityLabel="Quick capture title"
            maxLength={capture === "Note" ? 160 : 200}
            editable={!busy}
            value={text}
            onChangeText={(value) => {
              setText(value);
              setCaptureId("");
            }}
          />
          <Button
            title="Save"
            accent
            disabled={!text.trim() || busy}
            onPress={() => {
              const id = captureId || randomUUID();
              setCaptureId(id);
              void change(capture === "Note" ? "/notes" : "/tasks", {
                id,
                title: text.trim(),
                ...(capture === "Note" && { body: "" }),
              }).then((ok) => {
                if (ok) {
                  setCapture(null);
                  setText("");
                  setCaptureId("");
                }
              });
            }}
          />
        </Animated.View>
      )}
      <View style={s.dock} accessibilityLabel="Workspace navigation">
        {dock.map(([name, icon]) =>
          name === "Quick capture" ? (
            <Pressable
              key={name}
              style={s.add}
              accessibilityRole="button"
              accessibilityLabel={name}
              accessibilityState={{ expanded: !!capture }}
              onPress={() => setCapture((value) => (value ? null : "Task"))}
            >
              <Icon name={icon} size={24} />
            </Pressable>
          ) : (
            <Pressable
              key={name}
              style={s.tab}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === name }}
              onPress={() => navigate(name)}
            >
              <Icon name={icon} />
              <Text style={s.tabLabel}>{name}</Text>
              {tab === name && <View style={s.activeTab} />}
            </Pressable>
          ),
        )}
      </View>
    </View>
  );
}
const s = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: palette.background,
    paddingTop: 36,
    paddingBottom: 20,
  },
  header: {
    paddingHorizontal: 16,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingBottom: 1,
  },
  content: { paddingHorizontal: 12, paddingTop: 2, paddingBottom: 12, gap: 8 },
  card: {
    backgroundColor: palette.panel,
    borderColor: palette.border,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 6,
    gap: 5,
  },
  text: { fontFamily: androidFontFamily, color: palette.text, fontSize: 14 },
  heading: {
    fontFamily: androidFontFamily,
    color: palette.text,
    fontSize: 17,
    fontWeight: "700",
  },
  wordmark: {
    fontFamily: androidFontFamily,
    color: palette.text,
    fontSize: 21,
    letterSpacing: -0.6,
    fontWeight: "700",
  },
  clock: { width: "66%", maxWidth: 214, aspectRatio: 329 / 92 },
  dateLabel: {
    fontFamily: androidFontFamily,
    fontWeight: "400",
    color: palette.muted,
  },
  pattern: { width: 67, gap: 6, flexDirection: "row", flexWrap: "wrap" },
  patternDot: {
    width: 3,
    height: 3,
    borderRadius: 2,
    backgroundColor: palette.controlBorder,
  },
  patternAccent: { backgroundColor: palette.accent },
  quiet: { borderColor: "transparent" },
  iconButton: { flexDirection: "row", gap: 6 },
  focusRow: { flexDirection: "row", gap: 7, alignItems: "center" },
  focusTitle: {
    fontFamily: androidFontFamily,
    flex: 1,
    color: palette.text,
    fontSize: 14,
  },
  compactButton: { minHeight: 36, paddingVertical: 3 },
  outlineButton: {
    backgroundColor: palette.alert,
    borderColor: palette.accent,
  },
  monthActions: { flexDirection: "row", gap: 2 },
  arrow: {
    minHeight: 40,
    minWidth: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  taskRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 5,
    minHeight: 28,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.border,
  },
  taskText: {
    fontFamily: androidFontFamily,
    color: palette.text,
    fontSize: 14,
    flexShrink: 1,
  },
  emptyCheck: {
    width: 18,
    height: 18,
    borderRadius: 3,
    borderWidth: 1.5,
    borderColor: palette.text,
  },
  add: {
    width: 46,
    height: 46,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 23,
    backgroundColor: palette.accent,
  },
  tab: {
    alignItems: "center",
    justifyContent: "center",
    minWidth: 48,
    minHeight: 51,
    gap: 3,
  },
  tabLabel: {
    fontFamily: androidFontFamily,
    color: palette.text,
    fontSize: 11,
  },
  activeTab: {
    position: "absolute",
    height: 2,
    borderRadius: 2,
    backgroundColor: palette.accent,
    left: 7,
    right: 7,
    bottom: 0,
  },
  button: {
    minHeight: 44,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: palette.border,
  },
  accent: { backgroundColor: palette.accent, borderColor: palette.accent },
  accentText: { color: "#fff" },
  selected: { backgroundColor: palette.alert, borderColor: palette.accentText },
  disabled: { opacity: 0.65 },
  dock: {
    flexDirection: "row",
    justifyContent: "space-around",
    alignItems: "center",
    marginHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.panel,
    borderRadius: 14,
  },
  line: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 6,
  },
  month: { flexDirection: "row", flexWrap: "wrap" },
  cell: {
    fontFamily: androidFontFamily,
    width: "14.28%",
    color: palette.muted,
    textAlign: "center",
    alignItems: "center",
    justifyContent: "center",
    minHeight: 30,
  },
  heat: { flexDirection: "row", gap: 2 },
  square: {
    width: 10,
    height: 10,
    borderRadius: 2,
    backgroundColor: palette.track,
  },
  checked: { backgroundColor: palette.heat },
  track: {
    height: 6,
    borderRadius: 3,
    backgroundColor: palette.track,
    marginBottom: 8,
  },
  bar: { height: 6, borderRadius: 3, backgroundColor: palette.text },
  quote: {
    fontFamily: androidFontFamily,
    fontSize: 30,
    fontWeight: "800",
    color: palette.text,
  },
  capture: {
    margin: 10,
    padding: 10,
    gap: 6,
    borderRadius: 12,
    backgroundColor: palette.field,
  },
  input: {
    fontFamily: androidFontFamily,
    minHeight: 44,
    color: palette.text,
    borderWidth: 1,
    borderColor: palette.controlBorder,
    borderRadius: 8,
    padding: 8,
  },
  workspace: { backgroundColor: palette.panel, borderRadius: 12, padding: 12 },
});
