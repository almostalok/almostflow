import { useEffect, useRef, useState, type ComponentRef } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import { randomUUID } from "expo-crypto";
import type {
  CalendarDayRecord,
  CalendarEventRecord as Block,
  CalendarRangeRecord,
  ExecutionPage,
  TaskRecord,
} from "@almostflow/contracts/execution";
import {
  blockKey,
  calendarDateTime,
  calendarDay,
  calendarInstant,
  calendarKinds,
  calendarOverlaps,
  calendarSources,
  monthAt,
  monthCells,
  shiftCalendarDay,
  timeline,
} from "@almostflow/contracts/planner";
import { palette } from "@almostflow/design-tokens";
import { authenticated, IdentityError } from "./identity";
import { PlannerButton, PlannerCard, PlannerModal, s } from "./PlannerUI";

const dayLabel = new Intl.DateTimeFormat(undefined, {
  weekday: "long",
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const monthLabel = new Intl.DateTimeFormat(undefined, {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const hours = Array.from({ length: 24 }, (_, value) =>
  String(value).padStart(2, "0"),
);
const date = (value: string) => new Date(value + "T00:00:00Z");
const hourHeight = 61;
type Mode = "Day" | "Week" | "Schedule";
type Editor = { day: string; time: string; block?: Block };

export function useMobileRead<T>(owner: string, path: string, refresh: number) {
  const [value, setValue] = useState<{
    owner: string;
    path: string;
    data: T;
  }>();
  const [error, setError] = useState<"offline" | "expired">();
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    setError(undefined);
    void authenticated<T>(path, "GET", undefined, controller.signal, owner)
      .then((data) => {
        if (!controller.signal.aborted) setValue({ owner, path, data });
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted)
          setError(
            cause instanceof IdentityError &&
              (cause.status === 401 || cause.code === "ACCOUNT_CHANGED")
              ? "expired"
              : "offline",
          );
      });
    return () => controller.abort();
  }, [owner, path, refresh]);
  return {
    data:
      value?.owner === owner && value.path === path ? value.data : undefined,
    error,
  };
}

export function MobileMonth({
  month,
  day,
  onSelect,
  onMonth,
  days,
}: {
  month: string;
  day: string;
  days: CalendarDayRecord[];
  onSelect: (day: string) => void;
  onMonth: (month: string) => void;
}) {
  const cells = monthCells(month);
  const title = monthLabel.format(date(month));
  return (
    <>
      <View style={s.between}>
        <PlannerButton
          label="‹"
          accessibilityLabel="Previous month"
          onPress={() => onMonth(monthAt(month, -1))}
        />
        <Text style={s.title}>{title}</Text>
        <PlannerButton
          label="›"
          accessibilityLabel="Next month"
          onPress={() => onMonth(monthAt(month, 1))}
        />
      </View>
      <View style={grid.weekRow}>
        {weekdays.map((name) => (
          <Text key={name} style={[s.muted, grid.weekday]}>
            {name}
          </Text>
        ))}
      </View>
      {Array.from({ length: cells.length / 7 }, (_, row) => (
        <View style={grid.weekRow} key={row}>
          {cells.slice(row * 7, row * 7 + 7).map((value, column) => {
            if (!value) return <View style={s.day} key={column} />;
            const events =
              days.find((entry) => entry.day === value)?.items ?? [];
            const meeting = events.some(({ kind }) => kind === "MEETING");
            const appointment = events.some(
              ({ kind }) => kind === "APPOINTMENT",
            );
            return (
              <Pressable
                style={[s.day, value === day && s.selected]}
                key={value}
                accessibilityRole="button"
                accessibilityLabel={
                  dayLabel.format(date(value)) +
                  (meeting ? ", meeting" : "") +
                  (appointment ? ", appointment" : "")
                }
                accessibilityState={{ selected: value === day }}
                onPress={() => onSelect(value)}
              >
                <Text style={s.text}>{Number(value.slice(-2))}</Text>
                <View style={s.dots}>
                  {meeting && <View style={s.dot} />}
                  {appointment && <View style={[s.dot, s.amber]} />}
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
    </>
  );
}

export function localTime(instant: string, timezone: string) {
  return calendarDateTime(new Date(instant), timezone).slice(11);
}

function BlockEditor({
  owner,
  timezone,
  selection,
  onClose,
  onSaved,
}: {
  owner: string;
  timezone: string;
  selection: Editor;
  onClose: () => void;
  onSaved: (day?: string) => void;
}) {
  const block = selection.block;
  const suggestedStart = selection.day + "T" + selection.time;
  const startInstant = calendarInstant(suggestedStart, timezone);
  const [title, setTitle] = useState(block?.title ?? "");
  const [start, setStart] = useState(
    block
      ? calendarDateTime(new Date(block.startsAt), timezone)
      : suggestedStart,
  );
  const [end, setEnd] = useState(
    block
      ? calendarDateTime(new Date(block.endsAt), timezone)
      : startInstant
        ? calendarDateTime(
            new Date(Date.parse(startInstant) + 30 * 60_000),
            timezone,
          )
        : "",
  );
  const [source, setSource] = useState<Block["source"]>(
    block?.source ?? "PERSONAL",
  );
  const [kind, setKind] = useState<Block["kind"]>(block?.kind ?? "BLOCK");
  const [taskId, setTaskId] = useState<string | null>(block?.taskId ?? null);
  const [chooseTask, setChooseTask] = useState(false);
  const [repeat, setRepeat] = useState<"" | "DAILY" | "WEEKLY">("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const overlap = useRef("");
  const retry = useRef<{ body: string; id: string } | null>(null);
  const tasks = useMobileRead<ExecutionPage<TaskRecord>>(
    owner,
    chooseTask ? "/tasks?limit=100" : "",
    0,
  );
  async function save(remove = false) {
    if (busy) return;
    const from =
      block && start === calendarDateTime(new Date(block.startsAt), timezone)
        ? block.startsAt
        : calendarInstant(start.trim().replace(" ", "T"), timezone);
    const to =
      block && end === calendarDateTime(new Date(block.endsAt), timezone)
        ? block.endsAt
        : calendarInstant(end.trim().replace(" ", "T"), timezone);
    if (!remove && (!title.trim() || !from || !to || from >= to)) {
      setNotice("Enter a title and valid start and end times.");
      return;
    }
    setBusy(true);
    setNotice("");
    try {
      if (!remove && from && to) {
        const conflicts = await calendarOverlaps(
          from,
          to,
          timezone,
          block,
          (query) =>
            authenticated(
              "/events?" + query,
              "GET",
              undefined,
              undefined,
              owner,
            ),
        );
        const marker = JSON.stringify([from, to, [...conflicts]]);
        if (conflicts.size && overlap.current !== marker) {
          overlap.current = marker;
          setNotice(
            "Overlaps " +
              [...conflicts.values()].join(", ") +
              ". Save again to keep both.",
          );
          return;
        }
      }
      const body = {
        title: title.trim(),
        startsAt: from,
        endsAt: to,
        source,
        kind,
        taskId,
        ...(repeat && { repeat: { frequency: repeat, until: null } }),
      };
      const fingerprint = JSON.stringify(body);
      if (retry.current?.body !== fingerprint)
        retry.current = { body: fingerprint, id: randomUUID() };
      const path = block
        ? "/events/" +
          block.id +
          (block.recurrence ? "/occurrences/" + block.recurrence.day : "")
        : "/events";
      await authenticated(
        path,
        remove ? "DELETE" : block ? "PATCH" : "POST",
        remove ? undefined : block ? body : { ...body, id: retry.current.id },
        undefined,
        owner,
        block ? { "If-Match": '"' + block.version + '"' } : undefined,
      );
      onSaved(
        remove || !from ? undefined : calendarDay(new Date(from), timezone),
      );
    } catch (error) {
      setNotice(
        error instanceof IdentityError && error.status === 409
          ? "This block changed. Close and reopen it to see the latest version."
          : "Couldn’t save the block. Check the time and connection.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <PlannerModal
      title={block ? "Edit block" : "Add block"}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      {notice && (
        <Text style={s.error} accessibilityLiveRegion="polite">
          {notice}
        </Text>
      )}
      <Text style={s.title}>Title</Text>
      <TextInput
        style={s.field}
        value={title}
        onChangeText={setTitle}
        maxLength={200}
        accessibilityLabel="Event title"
      />
      <Text style={s.title}>Start and end · {timezone}</Text>
      <TextInput
        style={s.field}
        value={start}
        onChangeText={setStart}
        accessibilityLabel="Start date and time"
        autoCapitalize="none"
        placeholder="YYYY-MM-DDTHH:MM"
        placeholderTextColor={palette.muted}
      />
      <TextInput
        style={s.field}
        value={end}
        onChangeText={setEnd}
        accessibilityLabel="End date and time"
        autoCapitalize="none"
        placeholder="YYYY-MM-DDTHH:MM"
        placeholderTextColor={palette.muted}
      />
      <Text style={s.title}>Calendar</Text>
      <View style={s.wrap}>
        {(Object.keys(calendarSources) as Block["source"][]).map((value) => (
          <PlannerButton
            key={value}
            label={calendarSources[value]}
            selected={source === value}
            onPress={() => setSource(value)}
          />
        ))}
      </View>
      <Text style={s.title}>Event type</Text>
      <View style={s.wrap}>
        {(Object.keys(calendarKinds) as Block["kind"][]).map((value) => (
          <PlannerButton
            key={value}
            label={calendarKinds[value]}
            selected={kind === value}
            onPress={() => setKind(value)}
          />
        ))}
      </View>
      {!block && (
        <View style={s.wrap}>
          {(["", "DAILY", "WEEKLY"] as const).map((value) => (
            <PlannerButton
              key={value}
              label={
                value === "" ? "Once" : value === "DAILY" ? "Daily" : "Weekly"
              }
              selected={repeat === value}
              onPress={() => setRepeat(value)}
            />
          ))}
        </View>
      )}
      <PlannerButton
        label={taskId ? "Change linked task" : "Link a task"}
        onPress={() => setChooseTask(!chooseTask)}
      />
      {chooseTask && (
        <PlannerCard title="Linked task">
          <PlannerButton
            label="No linked task"
            onPress={() => {
              setTaskId(null);
              setChooseTask(false);
            }}
          />
          {tasks.data?.items.map((task) => (
            <PlannerButton
              key={task.id}
              label={task.title}
              selected={taskId === task.id}
              onPress={() => {
                setTaskId(task.id);
                setChooseTask(false);
              }}
            />
          ))}
          {!tasks.data && (
            <Text style={s.muted}>
              {tasks.error ? "Couldn’t load tasks." : "Loading tasks…"}
            </Text>
          )}
        </PlannerCard>
      )}
      <PlannerButton
        label="Save block"
        primary
        disabled={busy}
        onPress={() => void save()}
      />
      {block && (
        <PlannerButton
          label={block.recurrence ? "Cancel this occurrence" : "Delete block"}
          disabled={busy}
          onPress={() => {
            if (notice === "Tap again to remove this block.") void save(true);
            else setNotice("Tap again to remove this block.");
          }}
        />
      )}
    </PlannerModal>
  );
}

export function MobileCalendar({
  owner,
  timezone,
  initialDay,
  onChanged,
}: {
  owner: string;
  timezone: string;
  initialDay: string;
  onChanged: () => void;
}) {
  const [day, setDay] = useState(initialDay);
  const [month, setMonth] = useState(monthAt(initialDay));
  const [mode, setMode] = useState<Mode>("Week");
  const [sources, setSources] = useState({ WORK: true, PERSONAL: true });
  const [editor, setEditor] = useState<Editor>();
  const [refresh, setRefresh] = useState(0);
  const [showMonth, setShowMonth] = useState(false);
  const week = useMobileRead<CalendarRangeRecord>(
    owner,
    "/events?weekOf=" + day,
    refresh,
  );
  const markers = useMobileRead<CalendarRangeRecord>(
    owner,
    showMonth ? "/events?monthOf=" + month : "",
    refresh,
  );
  const today = calendarDay(new Date(), timezone);
  const screen = useWindowDimensions();
  const width = screen.width - 78;
  const columnWidth = mode === "Day" ? width : Math.max(72, width / 3);
  const horizontal = useRef<ComponentRef<typeof ScrollView>>(null);
  const vertical = useRef<ComponentRef<typeof ScrollView>>(null);
  const days = (week.data?.days ?? []).map((value) => ({
    ...value,
    items: value.items.filter((block) => sources[block.source] ?? true),
  }));
  const visible =
    mode === "Day" ? days.filter((value) => value.day === day) : days;
  const targetIndex = days.findIndex((entry) => entry.day === day);
  const didScroll = useRef(false);
  const localNow = calendarDateTime(new Date(), timezone);
  const minuteNow =
    Number(localNow.slice(11, 13)) * 60 + Number(localNow.slice(14));
  function select(value: string) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(value) && value >= "0001-01-01") {
      setDay(value);
      setMonth(monthAt(value));
    }
  }
  useEffect(() => {
    if (targetIndex >= 0 && mode === "Week")
      horizontal.current?.scrollTo({
        x: Math.max(0, targetIndex - 1) * columnWidth,
        animated: false,
      });
    if (targetIndex >= 0 && mode !== "Schedule" && !didScroll.current) {
      didScroll.current = true;
      vertical.current?.scrollTo({
        y: Math.max(0, Math.floor(minuteNow / 60) - 1) * hourHeight,
        animated: false,
      });
    }
  }, [targetIndex, mode, columnWidth, minuteNow]);
  return (
    <>
      <View style={s.wrap}>
        {(["Day", "Week", "Schedule"] as const).map((value) => (
          <PlannerButton
            key={value}
            label={value}
            selected={mode === value}
            onPress={() => {
              didScroll.current = false;
              setMode(value);
            }}
          />
        ))}
      </View>
      <View style={s.wrap}>
        <PlannerButton
          label="Previous"
          onPress={() =>
            select(shiftCalendarDay(day, mode === "Day" ? -1 : -7))
          }
        />
        <PlannerButton label="Today" onPress={() => select(today)} />
        <PlannerButton
          label="Next"
          onPress={() => select(shiftCalendarDay(day, mode === "Day" ? 1 : 7))}
        />
        <PlannerButton
          label="Add block"
          primary
          onPress={() => setEditor({ day, time: "09:00" })}
        />
      </View>
      <Text style={s.muted}>{timezone}</Text>
      <View style={s.wrap}>
        <PlannerButton
          label="Work"
          selected={sources.WORK}
          onPress={() => setSources({ ...sources, WORK: !sources.WORK })}
        />
        <PlannerButton
          label="Personal"
          selected={sources.PERSONAL}
          onPress={() =>
            setSources({ ...sources, PERSONAL: !sources.PERSONAL })
          }
        />
        <PlannerButton
          label="Choose date"
          selected={showMonth}
          onPress={() => setShowMonth(!showMonth)}
        />
      </View>
      {showMonth && (
        <PlannerCard title="Calendar month">
          <MobileMonth
            month={month}
            day={day}
            days={markers.data?.days ?? []}
            onMonth={setMonth}
            onSelect={(value) => {
              select(value);
              setShowMonth(false);
            }}
          />
        </PlannerCard>
      )}
      {week.error ? (
        <PlannerButton
          label="Retry loading calendar"
          onPress={() => setRefresh(refresh + 1)}
        />
      ) : !week.data ? (
        <Text style={s.muted}>Loading calendar…</Text>
      ) : (
        <>
          <View style={grid.weekRow}>
            {days.map((entry, index) => (
              <Pressable
                key={entry.day}
                style={[s.day, entry.day === day && s.selected]}
                accessibilityRole="button"
                accessibilityLabel={dayLabel.format(date(entry.day))}
                accessibilityState={{ selected: entry.day === day }}
                onPress={() => select(entry.day)}
              >
                <Text style={s.muted}>{weekdays[index]}</Text>
                <Text style={s.text}>{Number(entry.day.slice(-2))}</Text>
              </Pressable>
            ))}
          </View>
          {mode === "Schedule" ? (
            days.some(({ items }) => items.length) ? (
              days
                .filter(({ items }) => items.length)
                .map((entry) => (
                  <PlannerCard
                    key={entry.day}
                    title={dayLabel.format(date(entry.day))}
                  >
                    {entry.items.map((block) => (
                      <Pressable
                        accessibilityRole="button"
                        style={[
                          s.row,
                          block.kind === "MEETING" && s.meeting,
                          block.kind === "APPOINTMENT" && s.appointment,
                        ]}
                        key={blockKey(block)}
                        onPress={() =>
                          setEditor({ day: entry.day, time: "09:00", block })
                        }
                      >
                        <Text style={s.muted}>
                          {localTime(block.startsAt, timezone)}–
                          {localTime(block.endsAt, timezone)}
                        </Text>
                        <View style={s.fill}>
                          <Text style={s.text}>{block.title}</Text>
                          <Text style={s.muted}>
                            {calendarKinds[block.kind]} ·{" "}
                            {calendarSources[block.source]}
                          </Text>
                        </View>
                      </Pressable>
                    ))}
                  </PlannerCard>
                ))
            ) : (
              <Text style={s.muted}>
                No events for these calendars this week.
              </Text>
            )
          ) : (
            <ScrollView
              nestedScrollEnabled
              ref={vertical}
              style={grid.viewport}
            >
              <View style={grid.weekRow}>
                <View style={grid.hourColumn}>
                  <View style={grid.gridHead} />
                  {hours.map((hour) => (
                    <Text key={hour} style={[s.muted, grid.hour]}>
                      {hour}:00
                    </Text>
                  ))}
                </View>
                <ScrollView
                  horizontal
                  nestedScrollEnabled
                  ref={horizontal}
                  showsHorizontalScrollIndicator
                >
                  {visible.map((entry) => (
                    <View
                      key={entry.day}
                      style={[grid.column, { width: columnWidth }]}
                    >
                      <Text style={[s.title, grid.gridHead]}>
                        {entry.day.slice(5)}
                      </Text>
                      <View style={{ height: hourHeight * 24 }}>
                        {hours.map((hour) => (
                          <Pressable
                            key={hour}
                            accessibilityRole="button"
                            accessibilityLabel={
                              "Add block " +
                              hour +
                              ":00, " +
                              dayLabel.format(date(entry.day))
                            }
                            style={grid.hour}
                            onPress={() =>
                              setEditor({ day: entry.day, time: hour + ":00" })
                            }
                          />
                        ))}
                        {entry.day === today && (
                          <View
                            pointerEvents="none"
                            style={[
                              grid.now,
                              { top: (minuteNow / 60) * hourHeight },
                            ]}
                          />
                        )}
                        {timeline(entry.items, entry.day, timezone).map(
                          ({ block, start, end, lane, lanes }) => (
                            <Pressable
                              key={blockKey(block)}
                              accessibilityRole="button"
                              accessibilityLabel={
                                block.title +
                                ", " +
                                localTime(block.startsAt, timezone) +
                                " to " +
                                localTime(block.endsAt, timezone)
                              }
                              onPress={() =>
                                setEditor({
                                  day: entry.day,
                                  time: "09:00",
                                  block,
                                })
                              }
                              style={[
                                grid.event,
                                end - start < 48 && grid.compact,
                                block.kind === "MEETING" && s.meeting,
                                block.kind === "APPOINTMENT" && s.appointment,
                                {
                                  top: (start / 60) * hourHeight,
                                  height: Math.max(
                                    20,
                                    ((end - start) / 60) * hourHeight,
                                  ),
                                  left: (lane * columnWidth) / lanes,
                                  width: columnWidth / lanes,
                                },
                              ]}
                            >
                              <Text style={s.text} numberOfLines={1}>
                                {block.title}
                              </Text>
                              {end - start >= 48 && (
                                <Text style={s.muted} numberOfLines={1}>
                                  {localTime(block.startsAt, timezone)}
                                </Text>
                              )}
                            </Pressable>
                          ),
                        )}
                      </View>
                    </View>
                  ))}
                </ScrollView>
              </View>
            </ScrollView>
          )}
        </>
      )}
      {editor && (
        <BlockEditor
          owner={owner}
          timezone={timezone}
          selection={editor}
          onClose={() => setEditor(undefined)}
          onSaved={(savedDay) => {
            if (savedDay) select(savedDay);
            setEditor(undefined);
            setRefresh(refresh + 1);
            onChanged();
          }}
        />
      )}
    </>
  );
}

const grid = StyleSheet.create({
  weekRow: { flexDirection: "row", alignItems: "flex-start" },
  weekday: { flex: 1, textAlign: "center" },
  viewport: {
    height: 420,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 9,
  },
  hourColumn: { width: 48 },
  hour: {
    height: hourHeight,
    borderTopWidth: 1,
    borderColor: palette.border,
    padding: 3,
  },
  gridHead: {
    height: 35,
    backgroundColor: palette.panel,
    textAlign: "center",
    paddingTop: 7,
  },
  column: { borderLeftWidth: 1, borderColor: palette.border },
  event: {
    position: "absolute",
    paddingHorizontal: 3,
    backgroundColor: palette.panel,
    borderWidth: 1,
    borderColor: palette.controlBorder,
    borderRadius: 5,
    overflow: "hidden",
  },
  compact: { justifyContent: "center" },
  now: {
    position: "absolute",
    width: "100%",
    borderTopWidth: 2,
    borderColor: palette.accent,
    zIndex: 1,
  },
});
