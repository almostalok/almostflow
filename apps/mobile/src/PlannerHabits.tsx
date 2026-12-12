import { useEffect, useRef, useState, type ComponentRef } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { randomUUID } from "expo-crypto";
import type { HabitTimetable } from "@almostflow/contracts/execution";
import {
  calendarWeek,
  monthAt,
  monthCells,
  shiftCalendarDay,
} from "@almostflow/contracts/planner";
import { palette } from "@almostflow/design-tokens";
import { authenticated } from "./identity";
import { useMobileRead } from "./PlannerCalendar";
import { CheckButton } from "./PlannerTasks";
import { PlannerButton, PlannerCard, s } from "./PlannerUI";

type Habit = HabitTimetable["items"][number];
const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const cellWidth = 119;
const date = (day: string) => new Date(day + "T00:00:00Z");
const dateLabel = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const scheduled = (habit: Habit, day: string) =>
  habit.checkedDays.includes(day) ||
  (habit.createdDay <= day &&
    habit.weekdays.includes(date(day).getUTCDay() || 7));

function useHabits(
  owner: string,
  days: string[],
  revision: number,
  changed?: () => void,
) {
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const data = useMobileRead<HabitTimetable>(
    owner,
    "/habits/timetable?from=" + days[0] + "&to=" + days.at(-1),
    revision + attempt,
  );
  function refresh() {
    setAttempt((value) => value + 1);
    changed?.();
  }
  async function write(path: string, method: string, body: object) {
    if (saving) return false;
    setSaving(true);
    setNotice("");
    try {
      await authenticated(path, method, body, undefined, owner);
      refresh();
      return true;
    } catch {
      setNotice("Couldn’t save habits. Try again.");
      return false;
    } finally {
      setSaving(false);
    }
  }
  return {
    ...data,
    saving,
    notice,
    refresh,
    write,
    check: (habit: Habit, day: string) =>
      write("/habits/" + habit.id + "/completions/" + day, "PUT", {
        completed: !habit.checkedDays.includes(day),
      }),
  };
}

export function MobileHabitsToday({
  owner,
  day,
  revision,
}: {
  owner: string;
  day: string;
  revision: number;
}) {
  const habits = useHabits(owner, [day], revision);
  const list =
    habits.data?.items.filter((habit) => habit.time && scheduled(habit, day)) ??
    [];
  return (
    <>
      {list.length ? (
        <>
          <Text style={s.muted}>
            {list.filter(({ checkedDays }) => checkedDays.includes(day)).length}{" "}
            of {list.length} done
          </Text>
          {list.slice(0, 7).map((habit) => (
            <View key={habit.id} style={s.row}>
              <Text style={s.muted}>{habit.time}</Text>
              <Text style={[s.text, s.fill]}>{habit.name}</Text>
              <CheckButton
                label={"Complete " + habit.name}
                checked={habit.checkedDays.includes(day)}
                disabled={habits.saving}
                onPress={() => void habits.check(habit, day)}
              />
            </View>
          ))}
        </>
      ) : (
        <Text style={s.muted}>
          {habits.data
            ? "No habits scheduled for today."
            : habits.error
              ? "Couldn’t load habits."
              : "Loading habits…"}
        </Text>
      )}
      {habits.error && <PlannerButton label="Retry" onPress={habits.refresh} />}
      {habits.notice && (
        <Text style={s.error} accessibilityLiveRegion="polite">
          {habits.notice}
        </Text>
      )}
    </>
  );
}

export function MobileHabitPlanner({
  owner,
  day,
  changed,
}: {
  owner: string;
  day: string;
  changed: () => void;
}) {
  const [selected, setSelected] = useState(day);
  const [monthly, setMonthly] = useState(false);
  const [editor, setEditor] = useState<Habit | "new">();
  const [name, setName] = useState("");
  const [time, setTime] = useState("08:00");
  const [repeat, setRepeat] = useState<number[]>([1, 2, 3, 4, 5]);
  const [validation, setValidation] = useState("");
  const draftId = useRef<string | undefined>(undefined);
  const timetable = useRef<ComponentRef<typeof ScrollView>>(null);
  const days = monthly
    ? monthCells(selected).filter((day): day is string => !!day)
    : calendarWeek(selected);
  const habits = useHabits(owner, days, 0, changed);
  const items = habits.data?.items ?? [];
  const slots = [
    ...new Set(items.flatMap(({ time }) => (time ? [time] : []))),
  ].sort();
  const counts = days.map(
    (day) =>
      items.filter(({ checkedDays }) => checkedDays.includes(day)).length,
  );
  const max = Math.max(1, ...counts);
  const current = items.filter((item) => scheduled(item, selected));
  const selectedColumn = days.indexOf(selected);
  useEffect(() => {
    if (!monthly)
      timetable.current?.scrollTo({
        x: Math.max(0, selectedColumn - 1) * cellWidth,
        animated: false,
      });
  }, [monthly, selectedColumn]);
  function open(habit: Habit | "new") {
    setEditor(habit);
    setName("");
    setTime(habit === "new" ? "08:00" : (habit.time ?? "08:00"));
    setRepeat(habit === "new" ? [1, 2, 3, 4, 5] : habit.weekdays);
    setValidation("");
    draftId.current = undefined;
  }
  async function save() {
    if (!editor) return;
    if (
      !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) ||
      !repeat.length ||
      (editor === "new" && !name.trim())
    ) {
      setValidation("Enter a name, valid HH:MM time and at least one weekday.");
      return;
    }
    setValidation("");
    const schedule = { time, weekdays: repeat };
    draftId.current ??= randomUUID();
    const saved =
      editor === "new"
        ? await habits.write("/habits", "POST", {
            id: draftId.current,
            name: name.trim(),
            schedule,
          })
        : await habits.write(
            "/habits/" + editor.id + "/schedule",
            "PUT",
            schedule,
          );
    if (saved) setEditor(undefined);
  }
  const move = (offset: number) =>
    setSelected(
      monthly
        ? monthAt(selected, offset)
        : shiftCalendarDay(selected, offset * 7),
    );
  return (
    <>
      <View style={s.wrap}>
        <PlannerButton
          label="Week"
          selected={!monthly}
          onPress={() => setMonthly(false)}
        />
        <PlannerButton
          label="Month"
          selected={monthly}
          onPress={() => setMonthly(true)}
        />
        <PlannerButton
          label="‹"
          accessibilityLabel="Previous period"
          onPress={() => move(-1)}
        />
        <PlannerButton
          label="›"
          accessibilityLabel="Next period"
          onPress={() => move(1)}
        />
        <PlannerButton label="Add habit" primary onPress={() => open("new")} />
      </View>
      <Text style={s.muted}>
        {dateLabel.format(date(days[0]))} –{" "}
        {dateLabel.format(date(days.at(-1)!))}
      </Text>
      {editor && (
        <PlannerCard title={editor === "new" ? "Add habit" : editor.name}>
          {editor === "new" && (
            <TextInput
              style={s.field}
              accessibilityLabel="Habit name"
              value={name}
              maxLength={120}
              onChangeText={(value) => {
                setName(value);
                draftId.current = undefined;
              }}
            />
          )}
          <Text style={s.muted}>Time (HH:MM)</Text>
          <TextInput
            style={s.field}
            accessibilityLabel="Time"
            value={time}
            maxLength={5}
            onChangeText={(value) => {
              setTime(value);
              draftId.current = undefined;
            }}
          />
          <View style={s.wrap}>
            {weekdays.map((label, index) => (
              <PlannerButton
                key={label}
                label={label}
                selected={repeat.includes(index + 1)}
                onPress={() => {
                  draftId.current = undefined;
                  setRepeat((days) =>
                    days.includes(index + 1)
                      ? days.filter((day) => day !== index + 1)
                      : [...days, index + 1],
                  );
                }}
              />
            ))}
          </View>
          {validation && (
            <Text style={s.error} accessibilityLiveRegion="polite">
              {validation}
            </Text>
          )}
          <View style={s.wrap}>
            <PlannerButton
              label="Save"
              primary
              disabled={habits.saving}
              onPress={() => void save()}
            />
            <PlannerButton
              label="Cancel"
              onPress={() => setEditor(undefined)}
            />
          </View>
        </PlannerCard>
      )}
      {!monthly && (
        <ScrollView
          ref={timetable}
          horizontal
          contentOffset={{
            x: Math.max(0, selectedColumn - 1) * cellWidth,
            y: 0,
          }}
          keyboardShouldPersistTaps="handled"
          showsHorizontalScrollIndicator
        >
          <View>
            <View style={layout.line}>
              <Text style={[s.title, layout.time]}>Time</Text>
              {days.map((day, index) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: day === selected }}
                  key={day}
                  onPress={() => setSelected(day)}
                  style={[layout.cell, day === selected && s.meeting]}
                >
                  <Text style={s.title}>
                    {weekdays[index]} {Number(day.slice(8))}
                  </Text>
                </Pressable>
              ))}
            </View>
            {slots.map((time) => (
              <View style={layout.line} key={time}>
                <Text style={[s.muted, layout.time]}>{time}</Text>
                {days.map((day) => (
                  <View
                    key={day}
                    style={[layout.cell, day === selected && s.meeting]}
                  >
                    {items
                      .filter(
                        (habit) => habit.time === time && scheduled(habit, day),
                      )
                      .map((habit) => (
                        <View style={s.between} key={habit.id}>
                          <CheckButton
                            label={
                              "Complete " +
                              habit.name +
                              " " +
                              dateLabel.format(date(day))
                            }
                            checked={habit.checkedDays.includes(day)}
                            disabled={
                              habits.saving || day > (habits.data?.today ?? "")
                            }
                            onPress={() => void habits.check(habit, day)}
                          />
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={
                              "Edit " + habit.name + " schedule"
                            }
                            style={s.fill}
                            onPress={() => open(habit)}
                          >
                            <Text style={s.text}>{habit.name}</Text>
                          </Pressable>
                        </View>
                      ))}
                  </View>
                ))}
              </View>
            ))}
          </View>
        </ScrollView>
      )}
      {items
        .filter(({ time }) => !time)
        .map((habit) => (
          <View key={habit.id} style={s.row}>
            <Text style={[s.text, s.fill]}>{habit.name}</Text>
            <PlannerButton label="Set schedule" onPress={() => open(habit)} />
          </View>
        ))}
      <PlannerCard title="Habit completions">
        <Text style={s.text}>
          {dateLabel.format(date(selected))} ·{" "}
          {
            current.filter(({ checkedDays }) => checkedDays.includes(selected))
              .length
          }{" "}
          of {current.length} done
        </Text>
        <View style={layout.chart}>
          {days.map((day, index) => (
            <Pressable
              key={day}
              style={layout.column}
              accessibilityRole="button"
              accessibilityState={{ selected: day === selected }}
              accessibilityLabel={
                dateLabel.format(date(day)) +
                ", " +
                counts[index] +
                " completed"
              }
              onPress={() => setSelected(day)}
            >
              <View
                style={{
                  height: (counts[index] / max) * 87,
                  width: "78%",
                  backgroundColor: day === selected ? palette.coral : "#a65848",
                  borderTopLeftRadius: 3,
                  borderTopRightRadius: 3,
                }}
              />
              {(!monthly || index % 5 === 0) && (
                <Text style={s.muted}>
                  {monthly ? index + 1 : weekdays[index][0]}
                </Text>
              )}
            </Pressable>
          ))}
        </View>
      </PlannerCard>
      {habits.error && <PlannerButton label="Retry" onPress={habits.refresh} />}
      {habits.notice && (
        <Text style={s.error} accessibilityLiveRegion="polite">
          {habits.notice}
        </Text>
      )}
    </>
  );
}

const layout = StyleSheet.create({
  line: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderColor: palette.border,
    minHeight: 50,
  },
  time: { width: 52, padding: 5, paddingTop: 14 },
  cell: {
    width: cellWidth,
    padding: 4,
    justifyContent: "center",
    borderLeftWidth: 1,
    borderColor: palette.border,
  },
  chart: {
    height: 104,
    flexDirection: "row",
    alignItems: "stretch",
    borderBottomWidth: 1,
    borderColor: palette.border,
  },
  column: {
    flex: 1,
    alignItems: "center",
    justifyContent: "flex-end",
    paddingBottom: 2,
  },
});
