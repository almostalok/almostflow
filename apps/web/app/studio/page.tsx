"use client";
import { useEffect, useState, type FormEvent } from "react";
import { Motivation } from "./motivation";
import Link from "next/link";
import {
  creationStages,
  studioWriteSchema,
  type StudioEntry,
  type StudioData,
} from "@almostflow/contracts/analytics";
import {
  calendarDay,
  calendarWeek,
  shiftCalendarDay,
} from "@almostflow/contracts/planner";
import { session, type Account } from "../identity-api";
import { plannerRequest } from "../planner-client";
import { WorkspaceHeader } from "../workspace-header";
import { PlannerDialog } from "../planner-dialog";
import { CalendarEditor } from "../calendar/calendar-editor";
import ui from "../tasks/workspace.module.css";
import s from "./studio.module.css";

type Idea = Extract<StudioData, { kind: "idea" }>;
type Output = Idea["outputs"][number];
const newOutput = (deadline: string): Output => ({
  platform: "",
  stage: "Idea",
  deadline,
  published: null,
  link: "",
  views: 0,
  followers: 0,
});
const labels = {
  mission: "90-day mission",
  idea: "Content idea",
  reflection: "Daily reflection",
  reminder: "Reminder",
};
type Save = (payload: StudioData | null) => void;

function Editor({
  entry,
  today,
  save,
  busy,
}: {
  entry: StudioEntry;
  today: string;
  save: Save;
  busy: boolean;
}) {
  const p = entry.payload;
  const [outputs, setOutputs] = useState(p.kind === "idea" ? p.outputs : []);
  function update(i: number, patch: Partial<Output>) {
    setOutputs(
      outputs.map((out, index) => (index === i ? { ...out, ...patch } : out)),
    );
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const get = (name: string) => String(data.get(name) ?? "").trim();
    const title = get("title");
    switch (p.kind) {
      case "idea":
        return save({ ...p, title, outputs, script: get("script") });
      case "mission":
        return save({
          ...p,
          title,
          why: get("why"),
          start: get("start"),
          weeklyTarget: Number(get("target")),
          evening: get("evening"),
          nudge: data.has("nudge"),
        });
      case "reflection":
        return save({ ...p, win: get("win"), change: get("change") });
      case "reminder":
        return save({
          ...p,
          title,
          time: get("time"),
          day: get("day"),
          daily: data.has("daily"),
          sound: data.has("sound"),
        });
    }
  }
  return (
    <form onSubmit={submit} className={s.editor}>
      <fieldset disabled={busy}>
        {p.kind !== "reflection" && (
          <label>
            {p.kind === "mission"
              ? "What do you want to achieve?"
              : p.kind === "idea"
                ? "Core idea"
                : "Remind me to"}
            <input
              name="title"
              required
              maxLength={160}
              defaultValue={p.title}
            />
          </label>
        )}
        {p.kind === "mission" && (
          <>
            <label>
              Why it matters
              <textarea name="why" maxLength={600} defaultValue={p.why} />
            </label>
            <div className={s.pair}>
              <label>
                First day
                <input
                  type="date"
                  name="start"
                  required
                  defaultValue={p.start}
                />
              </label>
              <label>
                Posts per week
                <input
                  type="number"
                  name="target"
                  min={1}
                  max={100}
                  required
                  defaultValue={p.weeklyTarget}
                />
              </label>
            </div>
            <label>
              Evening planning time
              <input
                type="time"
                name="evening"
                required
                defaultValue={p.evening}
              />
            </label>
            <label>
              <input type="checkbox" name="nudge" defaultChecked={p.nudge} />{" "}
              Remind me to plan tomorrow
            </label>
          </>
        )}
        {p.kind === "reflection" && (
          <>
            <label>
              What went well today?
              <input name="win" maxLength={160} required defaultValue={p.win} />
            </label>
            <label>
              One change for tomorrow
              <input
                name="change"
                required
                maxLength={160}
                defaultValue={p.change}
              />
            </label>
          </>
        )}
        {p.kind === "reminder" && (
          <>
            <div className={s.pair}>
              <label>
                First day
                <input type="date" name="day" required defaultValue={p.day} />
              </label>
              <label>
                Time
                <input type="time" name="time" required defaultValue={p.time} />
              </label>
            </div>
            <label>
              <input type="checkbox" name="daily" defaultChecked={p.daily} />{" "}
              Repeat daily
            </label>
            <label>
              <input type="checkbox" name="sound" defaultChecked={p.sound} />{" "}
              Play a chime if the browser allows audio
            </label>
            <small>
              Keep Almostflow open. Sleeping tabs may deliver reminders late.
            </small>
          </>
        )}
        {p.kind === "idea" && (
          <>
            <label>
              Outline or script
              <textarea
                name="script"
                maxLength={12000}
                rows={5}
                defaultValue={p.script}
              />
            </label>
            {outputs.map((out, i) => (
              <fieldset className={s.output} key={i}>
                <legend>Version {i + 1}</legend>
                <div className={s.pair}>
                  <label>
                    Platform or format
                    <input
                      required
                      placeholder="e.g. YouTube Short"
                      maxLength={160}
                      value={out.platform}
                      onChange={(e) => update(i, { platform: e.target.value })}
                    />
                  </label>
                  <label>
                    Stage
                    <select
                      value={out.stage}
                      onChange={(e) => {
                        const stage = e.target.value as Output["stage"];
                        update(i, {
                          stage,
                          published:
                            stage === "Published"
                              ? (out.published ?? today)
                              : null,
                        });
                      }}
                    >
                      {creationStages.map((stage) => (
                        <option key={stage}>{stage}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Publish by
                    <input
                      type="date"
                      required
                      value={out.deadline}
                      onChange={(e) => update(i, { deadline: e.target.value })}
                    />
                  </label>
                  {out.stage === "Published" && (
                    <>
                      <label>
                        Published on
                        <input
                          type="date"
                          required
                          max={today}
                          value={out.published ?? ""}
                          onChange={(e) =>
                            update(i, { published: e.target.value })
                          }
                        />
                      </label>
                      <label>
                        Views
                        <input
                          type="number"
                          min={0}
                          value={out.views || ""}
                          placeholder="0"
                          onChange={(e) =>
                            update(i, { views: Number(e.target.value) })
                          }
                        />
                      </label>
                      <label>
                        New followers
                        <input
                          type="number"
                          min={0}
                          value={out.followers || ""}
                          placeholder="0"
                          onChange={(e) =>
                            update(i, { followers: Number(e.target.value) })
                          }
                        />
                      </label>
                    </>
                  )}
                </div>
                <label>
                  Draft or published URL
                  <input
                    type="url"
                    placeholder="https://"
                    maxLength={1500}
                    value={out.link}
                    onChange={(e) => update(i, { link: e.target.value })}
                  />
                </label>
                {outputs.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setOutputs(outputs.filter((_, index) => index !== i))
                    }
                  >
                    Remove version
                  </button>
                )}
              </fieldset>
            ))}
            {outputs.length < 12 && (
              <button
                type="button"
                onClick={() =>
                  setOutputs([
                    ...outputs,
                    newOutput(outputs.at(-1)?.deadline ?? today),
                  ])
                }
              >
                + Add another platform
              </button>
            )}
          </>
        )}
        <div className={ui.controls}>
          <button className={ui.primary} type="submit">
            Save {labels[p.kind].toLowerCase()}
          </button>
          {entry.version > 0 && p.kind !== "mission" && (
            <button
              type="button"
              onClick={() => {
                if (confirm("Delete this entry and its details?")) save(null);
              }}
            >
              Delete
            </button>
          )}
        </div>
      </fieldset>
    </form>
  );
}

export default function Studio() {
  const [account, setAccount] = useState<Account | null>();
  const [entries, setEntries] = useState<StudioEntry[]>();
  const [editing, edit] = useState<StudioEntry>();
  const [block, setBlock] = useState<{ title: string; start: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [filter, setFilter] = useState("Open");
  const [section, select] = useState("Content");
  useEffect(() => {
    const tab = location.hash.slice(1);
    if (["Reflection", "Reminders", "Motivation"].includes(tab)) select(tab);
  }, []);
  const [today, setToday] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let tick: number | undefined;
    void session()
      .then(async (a) => {
        if (signal.aborted) return;
        setAccount(a);
        if (!a) return;
        const refresh = () =>
          setToday(calendarDay(new Date(), a.timezone ?? "UTC"));
        refresh();
        tick = window.setInterval(refresh, 60000);
        const data = await plannerRequest<StudioEntry[]>(
          a.id,
          "/insights/studio",
          { signal },
        );
        if (!signal.aborted) setEntries(data);
      })
      .catch(() => {
        if (!signal.aborted)
          setError("Couldn’t load Studio. Refresh to try again.");
      });
    return () => {
      controller.abort();
      window.clearInterval(tick);
    };
  }, []);
  async function save(payload: StudioData | null) {
    if (!account || !entries || !editing || busy) return;
    const result = studioWriteSchema.safeParse({ ...editing, payload });
    if (!result.success) {
      setError("Check the required fields and use http or https for links.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const saved = await plannerRequest<StudioEntry | null>(
        account.id,
        "/insights/studio",
        { method: "PUT", body: result.data },
      );
      const rest = entries.filter((e) => e.id !== editing.id);
      setEntries(saved ? [saved, ...rest] : rest);
      window.dispatchEvent(new Event("almostflow:studio"));
      if (saved?.payload.kind === "idea")
        setFilter(
          saved.payload.outputs.every((o) => o.published)
            ? "Published"
            : "Open",
        );
      edit(undefined);
      setMessage(saved ? "Saved to Studio." : "Entry deleted.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t save. Try again.");
    } finally {
      setBusy(false);
    }
  }
  function open(payload: StudioData, existing?: StudioEntry) {
    setError("");
    setMessage("");
    edit(
      existing ?? {
        id: payload.kind === "mission" ? "mission" : crypto.randomUUID(),
        version: 0,
        payload,
      },
    );
  }
  const settings = entries?.find((e) => e.id === "mission");
  const mission: Extract<StudioData, { kind: "mission" }> =
    settings?.payload.kind === "mission"
      ? settings.payload
      : {
          kind: "mission",
          title: "Publish consistently and grow my audience",
          why: "",
          weeklyTarget: 3,
          start: today,
          evening: "21:00",
          nudge: true,
        };
  const week = today ? calendarWeek(today) : [];
  const ideas = (entries ?? []).flatMap((e) =>
    e.payload.kind === "idea" ? [{ entry: e, ...e.payload }] : [],
  );
  const all = ideas.flatMap((i) => i.outputs);
  const published = all.filter(
    (o) => o.published && week.includes(o.published),
  );
  const visible = ideas.filter(
    (i) =>
      filter === "All" ||
      i.outputs.some((o) =>
        filter === "Published" ? !!o.published : !o.published,
      ),
  );
  const due = (idea: Idea) =>
    idea.outputs
      .filter((o) => !o.published)
      .map((o) => o.deadline)
      .sort()[0] ?? "9999-12-31";
  const reflection = entries?.find(
    (e) => e.payload.kind === "reflection" && e.payload.day === today,
  );
  return (
    <main className={ui.shell}>
      <WorkspaceHeader />
      <div id="workspace-content" tabIndex={-1} className={s.content}>
        <div className={s.studioHeading}>
          <h1>Creator Studio</h1>
          <Link href="/plan">Plan tomorrow</Link>
        </div>
        {!editing && error && <p role="alert">{error}</p>}
        {account === null ? (
          <p>
            <Link href="/signin">Sign in</Link> to open Studio.
          </p>
        ) : !entries || !account ? (
          !error && <p role="status">Loading Studio…</p>
        ) : (
          <>
            <section className={s.banner}>
              <div>
                <small>
                  {settings
                    ? "90 days · " +
                      mission.start +
                      " – " +
                      shiftCalendarDay(mission.start, 89)
                    : "Suggested 90-day mission"}
                </small>
                <h2>{mission.title}</h2>
                {mission.why && <p>{mission.why}</p>}
                <button onClick={() => open(mission, settings)}>
                  {settings ? "Edit mission" : "Set my mission"}
                </button>
              </div>
              <div className={s.stats}>
                <small>This week</small>
                <strong>
                  {published.length} / {mission.weeklyTarget} posts
                </strong>
                <progress
                  value={published.length}
                  max={mission.weeklyTarget}
                  aria-label="Weekly publications"
                />
                <span>
                  {published.reduce((n, o) => n + (o.views ?? 0), 0)} views ·{" "}
                  {published.reduce((n, o) => n + (o.followers ?? 0), 0)} new
                  followers
                </span>
              </div>
            </section>
            <div className={s.tabs}>
              {["Content", "Reflection", "Motivation", "Reminders"].map(
                (name) => (
                  <button
                    key={name}
                    aria-pressed={section === name}
                    onClick={() => {
                      select(name);
                      setMessage("");
                    }}
                  >
                    {name}
                  </button>
                ),
              )}
            </div>
            {message && <div role="status">{message}</div>}
            {section === "Motivation" ? (
              <Motivation owner={account.id} today={today} />
            ) : section === "Content" ? (
              <>
                <div className={ui.heading}>
                  <h2>Publishing queue</h2>
                  <div className={ui.controls}>
                    <select
                      aria-label="Show ideas"
                      value={filter}
                      onChange={(e) => setFilter(e.target.value)}
                    >
                      <option>Open</option>
                      <option>Published</option>
                      <option>All</option>
                    </select>
                    <button
                      className={ui.primary}
                      onClick={() =>
                        open({
                          kind: "idea",
                          title: "",
                          script: "",
                          outputs: [newOutput(today)],
                        })
                      }
                    >
                      + New idea
                    </button>
                  </div>
                </div>
                {!visible.length && (
                  <p className={ui.card}>
                    {ideas.length
                      ? "No matching ideas."
                      : "Start with one idea. Turn it into a post, a short video or a longer piece with its own deadline."}
                  </p>
                )}
                {visible
                  .sort((a, b) => due(a).localeCompare(due(b)))
                  .map((idea) => (
                    <article key={idea.entry.id} className={ui.card}>
                      <div className={ui.heading}>
                        <h2>{idea.title}</h2>
                        <button
                          onClick={() => open(idea.entry.payload, idea.entry)}
                        >
                          Edit idea
                        </button>
                      </div>
                      {idea.script && (
                        <details>
                          <summary>Read script</summary>
                          <p className={s.script}>{idea.script}</p>
                        </details>
                      )}
                      {idea.outputs.map((o, i) => (
                        <div key={i} className={s.row}>
                          <strong>{o.platform}</strong>
                          <span>{o.stage}</span>
                          <span>
                            {o.published
                              ? o.published + " · " + (o.views ?? 0) + " views"
                              : (o.deadline < today ? "Overdue · " : "Due ") +
                                o.deadline}
                          </span>
                          {o.link && (
                            <a href={o.link} target="_blank" rel="noreferrer">
                              Open link
                            </a>
                          )}
                          {!o.published && (
                            <button
                              onClick={() =>
                                setBlock({
                                  title: (
                                    o.platform +
                                    " · " +
                                    idea.title
                                  ).slice(0, 200),
                                  start:
                                    (o.deadline < today ? today : o.deadline) +
                                    "T09:00",
                                })
                              }
                            >
                              Block time
                            </button>
                          )}
                        </div>
                      ))}
                    </article>
                  ))}
              </>
            ) : (
              <>
                <div className={ui.heading}>
                  <h2>
                    {section === "Reflection"
                      ? "Daily reflection"
                      : "Reminders"}
                  </h2>
                  {section === "Reflection" ? (
                    <button
                      className={ui.primary}
                      onClick={() =>
                        open(
                          {
                            kind: "reflection",
                            day: today,
                            win: "",
                            change: "",
                          },
                          reflection,
                        )
                      }
                    >
                      {reflection ? "Edit today" : "Reflect on today"}
                    </button>
                  ) : (
                    <button
                      className={ui.primary}
                      onClick={() =>
                        open({
                          kind: "reminder",
                          day: today,
                          title: "",
                          time: "21:00",
                          daily: false,
                          sound: false,
                        })
                      }
                    >
                      + New reminder
                    </button>
                  )}
                </div>
                {section === "Reflection" ? (
                  <p>
                    Record one win and one adjustment, then{" "}
                    <Link href="/insights">review your week</Link>.
                  </p>
                ) : (
                  <p>
                    Times use {account.timezone ?? "UTC"}. Keep the app open for
                    alerts.{" "}
                    <button onClick={() => open(mission, settings)}>
                      Evening planning ·{" "}
                      {mission.nudge ? mission.evening : "Off"}
                    </button>
                  </p>
                )}
                {[...entries]
                  .filter(
                    ({ payload: p }) =>
                      p.kind ===
                      (section === "Reflection" ? "reflection" : "reminder"),
                  )
                  .sort((a, b) =>
                    ("day" in b.payload ? b.payload.day : "").localeCompare(
                      "day" in a.payload ? a.payload.day : "",
                    ),
                  )
                  .map((e) => (
                    <article key={e.id} className={ui.card}>
                      <div className={ui.heading}>
                        {e.payload.kind === "reflection" && (
                          <div>
                            <strong>
                              {e.payload.day} · {e.payload.win}
                            </strong>
                            <p>Tomorrow · {e.payload.change}</p>
                          </div>
                        )}
                        {e.payload.kind === "reminder" && (
                          <div>
                            <strong>
                              {e.payload.time} · {e.payload.title}
                            </strong>
                            <p>
                              {e.payload.daily ? "Daily from " : ""}
                              {e.payload.day}
                              {e.payload.sound ? " · Chime" : ""}
                            </p>
                          </div>
                        )}
                        <button onClick={() => open(e.payload, e)}>Edit</button>
                      </div>
                    </article>
                  ))}
              </>
            )}
            {editing && (
              <PlannerDialog
                wide={editing.payload.kind === "idea"}
                title={labels[editing.payload.kind]}
                onClose={() => {
                  if (!busy) {
                    edit(undefined);
                    setError("");
                  }
                }}
              >
                <Editor entry={editing} today={today} save={save} busy={busy} />
                {error && <p role="alert">{error}</p>}
              </PlannerDialog>
            )}
            {block && (
              <PlannerDialog
                title="Block creation time"
                wide
                onClose={() => setBlock(undefined)}
              >
                <CalendarEditor
                  owner={account.id}
                  timezone={account.timezone ?? "UTC"}
                  tasks={[]}
                  initialTitle={block.title}
                  initialStart={block.start}
                  onClose={() => setBlock(undefined)}
                  onSaved={(message) => {
                    setMessage(message);
                    setBlock(undefined);
                  }}
                />
              </PlannerDialog>
            )}
          </>
        )}
      </div>
    </main>
  );
}
