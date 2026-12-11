import { useState, useRef } from "react";
import { Text, TextInput, View } from "react-native";
import { randomUUID } from "expo-crypto";
import type { GoalRecord, MilestoneRecord } from "@almostflow/contracts/goals";
import type { ExecutionPage } from "@almostflow/contracts/execution";
import { palette } from "@almostflow/design-tokens";
import { authenticated } from "./identity";
import { useMobileRead } from "./PlannerCalendar";
import { CheckButton } from "./PlannerTasks";
import { PlannerButton, PlannerCard, s } from "./PlannerUI";
import { Progress } from "./PlannerWellbeing";

const periods = {
  WEEKLY: "Weekly",
  MONTHLY: "Monthly",
  YEARLY: "Yearly",
} as const;
type Horizon = keyof typeof periods;

export function MobileGoals({ owner }: { owner: string }) {
  const [period, setPeriod] = useState<Horizon>("MONTHLY");
  const [selected, setSelected] = useState<string>();
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState("");
  const [milestone, setMilestone] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [refresh, setRefresh] = useState(0);
  const id = useRef<string | undefined>(undefined);
  const goals = useMobileRead<ExecutionPage<GoalRecord>>(
    owner,
    "/goals?limit=100",
    refresh,
  );
  const groups =
    goals.data?.items.filter(
      (goal) => (goal.horizon ?? "MONTHLY") === period,
    ) ?? [];
  const view = groups.find((goal) => goal.id === selected) ?? groups[0];
  const parent =
    view?.parentGoalId &&
    goals.data?.items.find((goal) => goal.id === view.parentGoalId);
  const children =
    goals.data?.items.filter((goal) => view && goal.parentGoalId === view.id) ??
    [];
  const milestones = useMobileRead<ExecutionPage<MilestoneRecord>>(
    owner,
    view ? "/goals/" + view.id + "/milestones?limit=100" : "",
    refresh,
  );
  async function post(path: string, data?: object, version?: string) {
    if (busy) return false;
    setBusy(true);
    setNotice("");
    try {
      await authenticated(
        path,
        "POST",
        data,
        undefined,
        owner,
        version ? { "If-Match": '"' + version + '"' } : undefined,
      );
      id.current = undefined;
      setRefresh((value) => value + 1);
      return true;
    } catch {
      setNotice("Couldn’t save that goal change. Try again.");
      return false;
    } finally {
      setBusy(false);
    }
  }
  function open(goal: GoalRecord) {
    setPeriod(goal.horizon ?? "MONTHLY");
    setSelected(goal.id);
  }
  return (
    <>
      <View style={s.wrap}>
        {Object.entries(periods).map(([key, label]) => (
          <PlannerButton
            key={key}
            label={label}
            selected={period === key}
            onPress={() => {
              setPeriod(key as Horizon);
              id.current = undefined;
            }}
          />
        ))}
        <PlannerButton
          label="New goal"
          primary
          onPress={() => {
            setCreating(!creating);
            id.current = undefined;
          }}
        />
      </View>
      {creating && (
        <PlannerCard title="New goal">
          <TextInput
            style={s.field}
            accessibilityLabel="Goal title"
            placeholder="Goal title"
            placeholderTextColor={palette.muted}
            maxLength={200}
            value={title}
            onChangeText={(value) => {
              setTitle(value);
              id.current = undefined;
            }}
          />
          <PlannerButton
            label="Add goal"
            disabled={!title.trim() || busy}
            primary
            onPress={() => {
              id.current ??= randomUUID();
              const selected = id.current;
              void post("/goals", {
                id: selected,
                title: title.trim(),
                horizon: period,
              }).then((saved) => {
                if (saved) {
                  setSelected(selected);
                  setCreating(false);
                  setTitle("");
                }
              });
            }}
          />
        </PlannerCard>
      )}
      <PlannerCard title={periods[period] + " goals"}>
        {groups.map((item) => (
          <View key={item.id}>
            <PlannerButton
              label={item.title}
              selected={view?.id === item.id}
              onPress={() => open(item)}
            />
            <Progress
              fraction={
                item.completedMilestoneCount / Math.max(1, item.milestoneCount)
              }
            />
          </View>
        ))}
        {!groups.length && (
          <Text style={s.muted}>
            {goals.data ? "No goals for this period." : "Loading goals…"}
          </Text>
        )}
      </PlannerCard>
      {view && (
        <PlannerCard title={view.title}>
          {view.targetDate && <Text style={s.muted}>{view.targetDate}</Text>}
          {parent && (
            <PlannerButton
              label={
                periods[parent.horizon ?? "MONTHLY"] + " goal · " + parent.title
              }
              onPress={() => open(parent)}
            />
          )}
          <Text style={s.text}>
            {view.completedMilestoneCount} of {view.milestoneCount} milestones
          </Text>
          {milestones.data?.items.map((item) => (
            <View style={s.row} key={item.id}>
              <CheckButton
                label={"Complete " + item.title}
                checked={item.status === "COMPLETED"}
                disabled={busy || item.status === "COMPLETED"}
                onPress={() =>
                  void post(
                    "/goals/" +
                      view.id +
                      "/milestones/" +
                      item.id +
                      "/complete",
                    undefined,
                    item.version,
                  )
                }
              />
              <Text style={s.text}>{item.title}</Text>
            </View>
          ))}
          <TextInput
            accessibilityLabel="Milestone title"
            style={s.field}
            value={milestone}
            placeholder="Milestone title"
            placeholderTextColor={palette.muted}
            maxLength={200}
            onChangeText={(value) => {
              setMilestone(value);
              id.current = undefined;
            }}
          />
          <PlannerButton
            label="Add milestone"
            disabled={!milestone.trim() || busy}
            onPress={() => {
              id.current ??= randomUUID();
              void post("/goals/" + view.id + "/milestones", {
                id: id.current,
                title: milestone.trim(),
              }).then((saved) => {
                if (saved) setMilestone("");
              });
            }}
          />
          {children.map((goal) => (
            <PlannerButton
              key={goal.id}
              label={goal.title}
              onPress={() => open(goal)}
            />
          ))}
        </PlannerCard>
      )}
      {(goals.error || milestones.error) && (
        <PlannerButton
          label="Retry goals"
          onPress={() => setRefresh((value) => value + 1)}
        />
      )}
      {notice && (
        <Text style={s.error} accessibilityLiveRegion="polite">
          {notice}
        </Text>
      )}
    </>
  );
}
