import { randomUUID } from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { useEffect, useState, type ReactNode } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { authenticated, IdentityError, type Profile } from "./identity";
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
const dotDigits = [
  [14, 17, 17, 17, 17, 17, 14],
  [4, 12, 4, 4, 4, 4, 14],
  [14, 17, 1, 6, 8, 16, 31],
  [30, 1, 1, 14, 1, 1, 30],
  [2, 6, 10, 18, 31, 2, 2],
  [31, 16, 16, 30, 1, 1, 30],
  [14, 16, 16, 30, 17, 17, 14],
  [31, 1, 2, 4, 8, 8, 8],
  [14, 17, 17, 14, 17, 17, 14],
  [14, 17, 17, 15, 1, 1, 14],
];

function Clock({ value }: { value: string }) {
  return (
    <View
      style={s.clock}
      accessible
      accessibilityLabel={"Current time " + value}
    >
      {Array.from(value, (digit, index) => {
        const rows = dotDigits[Number(digit)] ?? [0, 0, 1, 0, 1, 0, 0];
        return (
          <View key={index} style={s.dotColumn}>
            {rows.map((row, y) => (
              <View key={y} style={s.dotRow}>
                {(digit === ":" ? [1] : [16, 8, 4, 2, 1]).map((bit) => (
                  <View key={bit} style={[s.dot, !!(row & bit) && s.lit]} />
                ))}
              </View>
            ))}
          </View>
        );
      })}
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
function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={s.card}>
      <Text accessibilityRole="header" style={s.heading}>
        {title}
      </Text>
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
}: {
  title: string;
  onPress: () => void;
  accent?: boolean;
  disabled?: boolean;
  selected?: boolean;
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
      ]}
    >
      <Label>{title}</Label>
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
  const [text, setText] = useState("");
  const [captureId, setCaptureId] = useState("");
  const [customize, setCustomize] = useState(false);
  const [hidden, setHidden] = useState<string[]>([]);
  const [pinned, setPinned] = useState<string[]>([]);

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
          const calendar = await get<{ items: Block[] }>(
            "/events?day=" + (day || home.day),
          );
          if (!signal.aborted) setBlocks(calendar.items);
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
  const time = new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: today?.timezone ?? "UTC",
  });
  const visible = (name: string) => !hidden.includes(name);
  function navigate(nextTab: string) {
    setCapture(null);
    if (nextTab === tab) return;
    setNotice("");
    setDay("");
    setBlocks([]);
    setPlan(null);
    setTab(nextTab);
  }
  function monthView() {
    if (!today) return null;
    const first = month || today.day.slice(0, 7) + "-01";
    const value = new Date(first + "T00:00:00Z");
    const offset = (value.getUTCDay() + 6) % 7;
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
      <Card title={monthName}>
        <View style={s.line}>
          <Button title="‹ Month" onPress={() => move(-1)} />
          <Button title="Month ›" onPress={() => move(1)} />
        </View>
        <View style={s.month}>
          {["M", "T", "W", "T", "F", "S", "S"].map((name, i) => (
            <Text key={i} style={s.cell}>
              {name}
            </Text>
          ))}
          {Array.from({ length: 42 }, (_, i) => shift(first, i - offset))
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
                  style={[s.cell, date === (day || today.day) && s.selected]}
                  onPress={() => {
                    if (tab === "Calendar" && date === (day || today.day))
                      return;
                    setBlocks([]);
                    setDay(date);
                    setTab("Calendar");
                  }}
                >
                  <Label>{Number(date.slice(-2))}</Label>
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
        <Button
          key={task.id}
          title={(task.status === "COMPLETED" ? "☑  " : "☐  ") + task.title}
          disabled={busy || task.status === "COMPLETED"}
          onPress={() => void change("/tasks/" + task.id + "/complete")}
        />
      ))
    ) : (
      <Label>No tasks here yet.</Label>
    );
  }
  return (
    <View style={s.screen}>
      <View style={s.header}>
        <Text style={s.heading}>almostflow.</Text>
        {tab === "Today" && (
          <Button
            title={customize ? "Done" : "Customize"}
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
            <Clock value={time.format(clock)} />
            <Label>{today?.day ?? "Loading Today…"}</Label>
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
              <Label>
                {next
                  ? time.format(new Date(next.startsAt)) + " · " + next.title
                  : (priority[0]?.title ?? "No upcoming block.")}
              </Label>
              <Button
                accent
                title={timer ? "Stop focus" : "▶ Start focus"}
                disabled={busy}
                onPress={() =>
                  void (timer
                    ? change(`/focus-sessions/${timer.id}/stop`)
                    : change("/focus-sessions", {
                        id: randomUUID(),
                        taskId: next ? next.taskId : (priority[0]?.id ?? null),
                      }))
                }
              />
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
              </Card>
            )}
            <Button
              title="Plan tomorrow"
              onPress={() => navigate("Plan tomorrow")}
            />
            {visible("Calendar") && monthView()}
            {visible("Habit tracker") && (
              <Card title="Habit tracker">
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
            <Card title={day || today?.day || "Calendar"}>
              {blocks.length ? (
                blocks.map((block) => (
                  <Label key={block.id + block.startsAt}>
                    {time.format(new Date(block.startsAt))} · {block.title}
                  </Label>
                ))
              ) : (
                <Label>No time blocks loaded for this date.</Label>
              )}
            </Card>
          </>
        )}
        {tab === "Tasks" && (
          <View style={s.workspace}>
            <Workspace
              owner={owner}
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
        <View style={s.capture}>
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
            style={s.input}
            placeholder="What’s on your mind?"
            placeholderTextColor="#b8b4ae"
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
        </View>
      )}
      <View style={s.dock}>
        {["Today", "Calendar", "+", "Tasks", "More"].map((name) => (
          <Button
            key={name}
            title={name}
            selected={tab === name}
            accent={name === "+"}
            onPress={() =>
              name === "+"
                ? setCapture((current) => (current ? null : "Task"))
                : navigate(name)
            }
          />
        ))}
      </View>
    </View>
  );
}
const s = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#111112",
    paddingTop: 36,
    paddingBottom: 20,
  },
  header: {
    paddingHorizontal: 16,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingBottom: 8,
  },
  content: { padding: 12, gap: 10 },
  card: {
    backgroundColor: "#19191a",
    borderColor: "#3a393a",
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 7,
  },
  text: { color: "#f5efe3", fontSize: 14 },
  heading: { color: "#f5efe3", fontSize: 20, fontWeight: "800" },
  clock: { flexDirection: "row", gap: 9, paddingVertical: 6 },
  dotColumn: { gap: 3 },
  dotRow: { flexDirection: "row", gap: 3 },
  dot: { width: 5, height: 5, borderRadius: 3 },
  lit: { backgroundColor: "#f5efe3" },
  button: {
    minHeight: 44,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#3a393a",
  },
  accent: { backgroundColor: "#c8321b", borderColor: "#c8321b" },
  selected: { backgroundColor: "#47211b", borderColor: "#e75641" },
  disabled: { opacity: 0.65 },
  dock: {
    flexDirection: "row",
    justifyContent: "space-around",
    marginHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: "#3a393a",
    backgroundColor: "#19191a",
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
    width: "14.28%",
    color: "#bdb8b1",
    textAlign: "center",
    alignItems: "center",
    justifyContent: "center",
    minHeight: 44,
  },
  heat: { flexDirection: "row", gap: 2 },
  square: {
    width: 10,
    height: 10,
    borderRadius: 2,
    backgroundColor: "#414042",
  },
  checked: { backgroundColor: "#ce5e4c" },
  track: {
    height: 6,
    borderRadius: 3,
    backgroundColor: "#424042",
    marginBottom: 8,
  },
  bar: { height: 6, borderRadius: 3, backgroundColor: "#f5efe3" },
  quote: { fontSize: 30, fontWeight: "800", color: "#f5efe3" },
  capture: {
    margin: 10,
    padding: 10,
    gap: 6,
    borderRadius: 12,
    backgroundColor: "#242425",
  },
  input: {
    minHeight: 44,
    color: "#f5efe3",
    borderWidth: 1,
    borderColor: "#555",
    borderRadius: 8,
    padding: 8,
  },
  workspace: { backgroundColor: "#f9f7f2", borderRadius: 12, padding: 12 },
});
