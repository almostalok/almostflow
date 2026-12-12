import { useRef, useState } from "react";
import { randomUUID } from "expo-crypto";
import { Text, TextInput, View } from "react-native";
import { starterHabits, starterRequest } from "@almostflow/contracts/planner";
import { authenticated, IdentityError } from "./identity";
import { Action } from "./Action";
import { PlannerButton, s } from "./PlannerUI";

export function MobileStarterSetup({
  owner,
  timezone,
  onDone,
  onExpired,
}: {
  owner: string;
  timezone: string;
  onDone: (tomorrow?: boolean) => void;
  onExpired: () => void;
}) {
  const [kind, setKind] = useState<"task" | "habit">("task");
  const [title, setTitle] = useState("");
  const [name, setName] = useState("");
  const [time, setTime] = useState("07:00");
  const [tomorrow, setTomorrow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const submitting = useRef(false);
  const draft = useRef<{ key: string; id: string }>(undefined);

  async function save() {
    if (submitting.current) return;
    if (kind === "habit" && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) {
      setNotice("Enter a daily time in HH:MM format.");
      return;
    }
    submitting.current = true;
    setBusy(true);
    setNotice("");
    try {
      const { path, body } = starterRequest(
        kind === "task" ? { kind, title, tomorrow } : { kind, name, time },
        timezone,
      );
      const key = JSON.stringify([path, body]);
      if (draft.current?.key !== key) draft.current = { key, id: randomUUID() };
      await authenticated(
        path,
        "POST",
        { ...body, id: draft.current.id },
        undefined,
        owner,
      );
      onDone(kind === "task" && tomorrow);
    } catch (error) {
      if (
        error instanceof IdentityError &&
        (error.status === 401 || error.code === "ACCOUNT_CHANGED")
      )
        onExpired();
      else
        setNotice("Couldn’t save your " + kind + ". Your draft is still here.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <Text style={s.muted}>Add one thing you want to get done or repeat.</Text>
      <View style={s.wrap}>
        <PlannerButton
          label="Plan a task"
          selected={kind === "task"}
          disabled={busy}
          onPress={() => {
            setKind("task");
            setNotice("");
          }}
        />
        <PlannerButton
          label="Schedule a habit"
          selected={kind === "habit"}
          disabled={busy}
          onPress={() => {
            setKind("habit");
            setNotice("");
          }}
        />
      </View>
      {kind === "task" ? (
        <>
          <Text style={s.title}>Task name</Text>
          <TextInput
            style={s.field}
            accessibilityLabel="Task name"
            maxLength={200}
            value={title}
            onChangeText={setTitle}
            editable={!busy}
            placeholder="e.g. Outline my next project"
            placeholderTextColor={s.muted.color}
          />
          <Text style={s.title}>Planned for</Text>
          <View style={s.wrap}>
            <PlannerButton
              label="Today"
              selected={!tomorrow}
              disabled={busy}
              onPress={() => setTomorrow(false)}
            />
            <PlannerButton
              label="Tomorrow"
              selected={tomorrow}
              disabled={busy}
              onPress={() => setTomorrow(true)}
            />
          </View>
        </>
      ) : (
        <>
          <Text style={s.title}>Habit name</Text>
          <TextInput
            style={s.field}
            accessibilityLabel="Habit name"
            maxLength={120}
            value={name}
            onChangeText={setName}
            editable={!busy}
          />
          <View style={s.wrap}>
            {starterHabits.map((habit) => (
              <PlannerButton
                key={habit.name}
                label={habit.name}
                disabled={busy}
                onPress={() => {
                  setName(habit.name);
                  setTime(habit.time);
                }}
              />
            ))}
          </View>
          <Text style={s.title}>Daily time (HH:MM)</Text>
          <TextInput
            style={s.field}
            accessibilityLabel="Daily time"
            maxLength={5}
            value={time}
            onChangeText={setTime}
            editable={!busy}
            autoCorrect={false}
          />
        </>
      )}
      {notice && (
        <Text
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={s.error}
        >
          {notice}
        </Text>
      )}
      <Action
        label={
          busy
            ? "Saving…"
            : kind === "task"
              ? "Add task and continue"
              : "Add habit and continue"
        }
        disabled={busy || !(kind === "task" ? title : name).trim()}
        onPress={() => void save()}
      />
      <Action
        label="Skip for now"
        secondary
        disabled={busy}
        onPress={() => onDone()}
      />
    </>
  );
}
