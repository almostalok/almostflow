import { useEffect, useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { randomUUID } from "expo-crypto";
import type {
  CalendarDayRecord,
  DailyPlanRecord,
  ExecutionPage,
  TaskRecord,
  TodayRecord,
} from "@almostflow/contracts/execution";
import { planDateSchema } from "@almostflow/contracts/execution";
import {
  availableSlot,
  shiftCalendarDay,
  todayTasks,
} from "@almostflow/contracts/planner";
import { palette } from "@almostflow/design-tokens";
import { authenticated, IdentityError } from "./identity";
import { Glyph, PlannerButton, PlannerCard, s } from "./PlannerUI";
import { localTime, useMobileRead } from "./PlannerCalendar";

export function CheckButton({
  label,
  checked,
  onPress,
  disabled,
}: {
  label: string;
  checked: boolean;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      style={s.check}
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={onPress}
    >
      <View style={[s.box, checked && s.checked]}>
        {checked && <Text style={s.text}>✓</Text>}
      </View>
    </Pressable>
  );
}
export function MobileTaskRows({
  tasks,
  onCheck,
  onEdit,
}: {
  tasks: TaskRecord[];
  onCheck: (task: TaskRecord) => void;
  onEdit?: (task: TaskRecord) => void;
}) {
  return tasks.map((task) => (
    <View key={task.id} style={s.row}>
      <CheckButton
        label={"Complete " + task.title}
        checked={task.status === "COMPLETED"}
        disabled={task.status === "COMPLETED"}
        onPress={() => onCheck(task)}
      />
      <Text style={[s.text, s.fill, task.status === "COMPLETED" && s.strike]}>
        {task.title}
      </Text>
      {onEdit && <PlannerButton label="Plan" onPress={() => onEdit(task)} />}
    </View>
  ));
}

export function MobileAddTask({
  onAdd,
}: {
  onAdd: (title: string) => Promise<boolean>;
}) {
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  async function save() {
    if (!title.trim() || busy) return;
    setBusy(true);
    try {
      if (await onAdd(title.trim())) setTitle("");
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={s.wrap}>
      <TextInput
        style={[s.field, s.fill]}
        maxLength={200}
        value={title}
        onChangeText={setTitle}
        placeholder="Add a task"
        accessibilityLabel="Add a task"
        placeholderTextColor={palette.muted}
        onSubmitEditing={() => void save()}
      />
      <PlannerButton
        label="Add"
        primary
        disabled={busy || !title.trim()}
        onPress={() => void save()}
      />
    </View>
  );
}

export function MobileTaskPlanner({
  owner,
  today,
  onChange,
  onCheck,
  onAdd,
  manage,
  startInAllTasks = false,
}: {
  owner: string;
  today: TodayRecord;
  onChange: () => void;
  onCheck: (task: TaskRecord) => void;
  onAdd: (title: string) => Promise<boolean>;
  manage: () => void;
  startInAllTasks?: boolean;
}) {
  const [tab, setTab] = useState<"Today" | "Inbox" | "All tasks">(
    startInAllTasks ? "All tasks" : "Today",
  );
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<TaskRecord>();
  const [day, setDay] = useState("");
  const [estimate, setEstimate] = useState("");
  const [slot, setSlot] = useState<{
    startsAt: string;
    endsAt: string;
  } | null>();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [nextCursor, setNextCursor] = useState<string>();
  const [records, setRecords] = useState<TaskRecord[]>([]);
  const [more, setMore] = useState<string | null>(null);
  const request =
    tab === "Today"
      ? ""
      : "/tasks?" +
        new URLSearchParams({
          limit: "100",
          ...(tab === "Inbox" && { planned: "inbox" }),
          ...(nextCursor && { cursor: nextCursor }),
        });
  const remote = useMobileRead<ExecutionPage<TaskRecord>>(
    owner,
    request,
    refresh,
  );
  const retry = useRef<string | undefined>(undefined);
  useEffect(() => {
    const data = remote.data;
    if (!data) return;
    setRecords((previous) =>
      nextCursor
        ? [
            ...new Map(
              [...previous, ...data.items].map((item) => [item.id, item]),
            ).values(),
          ]
        : data.items,
    );
    setMore(data.nextCursor);
  }, [remote.data, nextCursor]);
  const { priorities, anytime } = todayTasks(today);
  const matching = (items: TaskRecord[]) =>
    items.filter(({ title }) =>
      title.toLowerCase().includes(query.trim().toLowerCase()),
    );
  function updated() {
    setNextCursor(undefined);
    setRefresh((value) => value + 1);
    onChange();
  }
  async function act(operation: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setNotice("");
    try {
      await operation();
    } catch (error) {
      setNotice(
        error instanceof IdentityError && error.status === 409
          ? "This task changed. Review it and try again."
          : "Couldn’t save the change. Try again.",
      );
      if (selected)
        await authenticated<TaskRecord>(
          "/tasks/" + selected.id,
          "GET",
          undefined,
          undefined,
          owner,
        )
          .then(setSelected)
          .catch(() => {});
      updated();
    } finally {
      setBusy(false);
    }
  }
  function pick(task: TaskRecord) {
    setSelected(task);
    setDay(task.plannedDay ?? today.day);
    setSlot(undefined);
    retry.current = undefined;
    setEstimate(String(task.estimatedMinutes ?? 30));
  }
  function plan(plannedDay: string | null) {
    if (!selected) return;
    if (plannedDay && !planDateSchema.safeParse(plannedDay).success) {
      setNotice("Enter a date as YYYY-MM-DD.");
      return;
    }
    void act(async () => {
      const result = await authenticated<TaskRecord>(
        "/tasks/" + selected.id,
        "PATCH",
        { plannedDay },
        undefined,
        owner,
        { "If-Match": '"' + selected.version + '"' },
      );
      pick(result);
      updated();
      setNotice(plannedDay ? "Date saved." : "Moved to Inbox.");
    });
  }
  function findSlot() {
    if (!selected?.plannedDay) return;
    const target = selected.plannedDay;
    void act(async () => {
      const schedule = await authenticated<CalendarDayRecord>(
        "/events?day=" + target,
        "GET",
        undefined,
        undefined,
        owner,
      );
      retry.current = undefined;
      setSlot(availableSlot(target, today.timezone, selected, schedule.items));
    });
  }
  function reserve() {
    if (!selected?.plannedDay || !slot) return;
    void act(async () => {
      const schedule = await authenticated<CalendarDayRecord>(
        "/events?day=" + selected.plannedDay,
        "GET",
        undefined,
        undefined,
        owner,
      );
      const overlap = schedule.items.find(
        (item) => item.startsAt < slot.endsAt && item.endsAt > slot.startsAt,
      );
      if (overlap && overlap.id !== retry.current) {
        setSlot(undefined);
        setNotice("That time is now occupied by " + overlap.title + ".");
        return;
      }
      retry.current ??= randomUUID();
      if (!overlap)
        await authenticated(
          "/events",
          "POST",
          {
            id: retry.current,
            ...slot,
            title: selected.title,
            taskId: selected.id,
          },
          undefined,
          owner,
        );
      setSlot(undefined);
      retry.current = undefined;
      onChange();
      setNotice("Time block reserved.");
    });
  }
  return (
    <>
      <View style={s.wrap}>
        {(["Today", "Inbox", "All tasks"] as const).map((value) => (
          <PlannerButton
            key={value}
            label={value}
            selected={value === tab}
            onPress={() => {
              if (value !== tab) {
                setTab(value);
                setNextCursor(undefined);
                setRecords([]);
                setMore(null);
                setQuery("");
              }
            }}
          />
        ))}
      </View>
      <TextInput
        style={s.field}
        value={query}
        onChangeText={setQuery}
        placeholder="Search tasks"
        placeholderTextColor={palette.muted}
        accessibilityLabel="Search tasks"
      />
      {tab === "Today" ? (
        <>
          <PlannerCard title="Priorities">
            <MobileTaskRows
              tasks={matching(priorities)}
              onCheck={onCheck}
              onEdit={pick}
            />
            {!priorities.length && (
              <Text style={s.muted}>No priorities for today.</Text>
            )}
          </PlannerCard>
          <PlannerCard title="Anytime today">
            <MobileTaskRows
              tasks={matching(anytime)}
              onCheck={onCheck}
              onEdit={pick}
            />
            {!anytime.length && <Text style={s.muted}>No anytime tasks.</Text>}
          </PlannerCard>
        </>
      ) : (
        <PlannerCard title={tab}>
          <MobileTaskRows
            tasks={matching(records)}
            onCheck={(task) => {
              onCheck(task);
              setRecords((items) =>
                items.map((entry) =>
                  entry.id === task.id
                    ? { ...entry, status: "COMPLETED" }
                    : entry,
                ),
              );
            }}
            onEdit={pick}
          />
          {remote.error ? (
            <PlannerButton label="Retry tasks" onPress={updated} />
          ) : !remote.data ? (
            <Text style={s.muted}>Loading tasks…</Text>
          ) : (
            !matching(records).length && (
              <Text style={s.muted}>No matching tasks.</Text>
            )
          )}
          {more && (
            <PlannerButton
              label="Load more"
              onPress={() => setNextCursor(more)}
            />
          )}
        </PlannerCard>
      )}
      {selected && (
        <PlannerCard title={selected.title}>
          <Text style={s.muted}>
            {selected.plannedDay
              ? "Planned " + selected.plannedDay
              : "Unplanned"}
            {selected.dueAt && " · Has a deadline"}
          </Text>
          <Text style={s.muted}>Estimate (min)</Text>
          <View style={s.wrap}>
            <TextInput
              style={[s.field, s.fill]}
              value={estimate}
              onChangeText={setEstimate}
              accessibilityLabel="Estimate in minutes"
              inputMode="numeric"
            />
            <PlannerButton
              label="Save estimate"
              disabled={busy}
              onPress={() => {
                const minutes = Number(estimate);
                if (
                  !Number.isInteger(minutes) ||
                  minutes < 1 ||
                  minutes > 1440
                ) {
                  setNotice("Enter an estimate from 1 to 1440 minutes.");
                  return;
                }
                void act(async () => {
                  const result = await authenticated<TaskRecord>(
                    "/tasks/" + selected.id,
                    "PATCH",
                    { estimatedMinutes: minutes },
                    undefined,
                    owner,
                    { "If-Match": '"' + selected.version + '"' },
                  );
                  pick(result);
                  updated();
                  setNotice("Estimate saved.");
                });
              }}
            />
          </View>
          <View style={s.wrap}>
            <PlannerButton
              label="Today"
              disabled={busy}
              onPress={() => plan(today.day)}
            />
            <PlannerButton
              label="Tomorrow"
              disabled={busy}
              onPress={() => plan(shiftCalendarDay(today.day, 1))}
            />
            <PlannerButton
              label="Move to Inbox"
              disabled={busy}
              onPress={() => plan(null)}
            />
          </View>
          <View style={s.wrap}>
            <TextInput
              style={[s.field, s.fill]}
              value={day}
              onChangeText={setDay}
              accessibilityLabel="Planned date"
              placeholder="YYYY-MM-DD"
              placeholderTextColor={palette.muted}
            />
            <PlannerButton
              label="Set date"
              disabled={busy}
              onPress={() => plan(day)}
            />
          </View>
          <PlannerButton
            label="Find a slot"
            disabled={
              busy || !selected.plannedDay || selected.status === "COMPLETED"
            }
            onPress={findSlot}
          />
          {!selected.plannedDay && (
            <Text style={s.muted}>Pick a planned date to find a slot.</Text>
          )}
          {slot === null ? (
            <Text style={s.muted}>
              No free time fits between 08:00 and 22:00.
            </Text>
          ) : (
            slot && (
              <PlannerButton
                label={
                  "Reserve " +
                  localTime(slot.startsAt, today.timezone) +
                  "–" +
                  localTime(slot.endsAt, today.timezone)
                }
                primary
                disabled={busy}
                onPress={reserve}
              />
            )
          )}
        </PlannerCard>
      )}
      {notice && (
        <Text style={s.muted} accessibilityLiveRegion="polite">
          {notice}
        </Text>
      )}
      <MobileAddTask onAdd={onAdd} />
      <PlannerButton label="Manage tasks and projects" onPress={manage} />
    </>
  );
}

export function MobileTomorrow({
  owner,
  today,
  onChanged,
}: {
  owner: string;
  today: string;
  onChanged: () => void;
}) {
  const tomorrow = shiftCalendarDay(today, 1);
  const path = "/daily-plans/" + tomorrow;
  const [attempt, setAttempt] = useState(0);
  const plan = useMobileRead<DailyPlanRecord>(owner, path, attempt);
  const tasks = useMobileRead<ExecutionPage<TaskRecord>>(
    owner,
    "/tasks?limit=100",
    attempt,
  );
  const [draft, setDraft] = useState<DailyPlanRecord["items"]>();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const items = draft ?? plan.data?.items ?? [];
  function move(index: number, direction: number) {
    const copy = [...items];
    [copy[index], copy[index + direction]] = [
      copy[index + direction],
      copy[index],
    ];
    setDraft(copy);
  }
  async function save(approve: boolean) {
    if (!plan.data || busy) return;
    if (
      items.some(
        ({ plannedMinutes }) => plannedMinutes < 1 || plannedMinutes > 1440,
      )
    ) {
      setNotice("Use estimates from 1 to 1440 minutes.");
      return;
    }
    setBusy(true);
    setNotice("");
    try {
      const saved =
        draft || !plan.data.version
          ? await authenticated<DailyPlanRecord>(
              path,
              "PUT",
              {
                version: plan.data.version,
                items: items.map(({ taskId, plannedMinutes }) => ({
                  taskId,
                  plannedMinutes,
                })),
              },
              undefined,
              owner,
            )
          : plan.data;
      if (approve)
        await authenticated(
          path + "/approve",
          "POST",
          { version: saved.version },
          undefined,
          owner,
        );
      setDraft(undefined);
      setAttempt(attempt + 1);
      onChanged();
      setNotice(approve ? "Plan approved." : "Draft saved.");
    } catch {
      setNotice("Couldn’t save the plan. Refresh and try again.");
      setAttempt(attempt + 1);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Text style={s.title}>{tomorrow}</Text>
      {notice && (
        <Text style={s.muted} accessibilityLiveRegion="polite">
          {notice}
        </Text>
      )}
      {plan.error || tasks.error ? (
        <PlannerButton
          label="Retry plan"
          onPress={() => setAttempt(attempt + 1)}
        />
      ) : !plan.data ? (
        <Text style={s.muted}>Loading tomorrow’s plan…</Text>
      ) : (
        <>
          <PlannerCard
            title={plan.data.approvedAt ? "Approved plan" : "Tomorrow’s tasks"}
          >
            {items.map((item, index) => (
              <View key={item.taskId} style={s.row}>
                <Text style={[s.text, s.fill]}>{item.title}</Text>
                {plan.data?.approvedAt ? (
                  <Text style={s.muted}>{item.plannedMinutes} min</Text>
                ) : (
                  <>
                    <TextInput
                      accessibilityLabel={"Minutes for " + item.title}
                      keyboardType="number-pad"
                      value={
                        item.plannedMinutes ? String(item.plannedMinutes) : ""
                      }
                      style={[s.field, { width: 56 }]}
                      onChangeText={(value) =>
                        setDraft(
                          items.map((entry) =>
                            entry.taskId === item.taskId
                              ? { ...entry, plannedMinutes: Number(value) || 0 }
                              : entry,
                          ),
                        )
                      }
                    />
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={"Move " + item.title + " up"}
                      disabled={index === 0}
                      style={[s.icon, index === 0 && s.pressed]}
                      onPress={() => move(index, -1)}
                    >
                      <Glyph name="previous" />
                    </Pressable>
                  </>
                )}
              </View>
            ))}
            {!items.length && (
              <Text style={s.muted}>Choose tasks for tomorrow below.</Text>
            )}
          </PlannerCard>
          {!plan.data.approvedAt && (
            <PlannerCard title="Choose tasks">
              {tasks.data?.items
                .filter((task) => task.status === "OPEN")
                .map((task) => (
                  <View key={task.id} style={s.row}>
                    <CheckButton
                      label={task.title}
                      checked={items.some(({ taskId }) => taskId === task.id)}
                      onPress={() =>
                        setDraft(
                          items.some(({ taskId }) => taskId === task.id)
                            ? items.filter(({ taskId }) => taskId !== task.id)
                            : [
                                ...items,
                                {
                                  taskId: task.id,
                                  title: task.title,
                                  plannedMinutes: task.estimatedMinutes ?? 30,
                                },
                              ],
                        )
                      }
                    />
                    <Text style={s.text}>{task.title}</Text>
                  </View>
                ))}
              <PlannerButton
                label="Save draft"
                disabled={busy}
                onPress={() => void save(false)}
              />
              <PlannerButton
                label="Approve plan"
                primary
                disabled={busy || !items.length}
                onPress={() => void save(true)}
              />
            </PlannerCard>
          )}
        </>
      )}
    </>
  );
}
