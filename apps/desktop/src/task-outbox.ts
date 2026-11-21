import { useEffect, useRef, useState } from "react";
import {
  discardTaskMutation,
  listProjects,
  listTaskOutbox,
  listTasks,
  queueTaskMutation,
  replayTaskOutbox,
  type OutboxEntry,
  type Project,
  type Task,
  type TaskMutation,
} from "./execution";

function updateTask(tasks: Task[], task: Task): Task[] {
  return tasks.some(({ id }) => id === task.id)
    ? tasks.map((current) => (current.id === task.id ? task : current))
    : [task, ...tasks];
}

export function appliedTasks(tasks: Task[], pending: OutboxEntry[]): Task[] {
  return pending.reduce((projected, entry) => {
    if (entry.rejection) return projected;
    const { mutation } = entry;
    if (mutation.kind === "complete") {
      return projected.map((task) =>
        task.id === mutation.id ? { ...task, status: "COMPLETED" } : task,
      );
    }
    if (projected.some(({ id }) => id === mutation.task.id)) return projected;
    return updateTask(projected, {
      ...mutation.task,
      projectId: mutation.task.projectId ?? null,
      status: "OPEN",
    });
  }, tasks);
}

export function useTaskOutbox(owner: string, onExpired: () => void) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [pending, setPending] = useState<OutboxEntry[]>([]);
  const [ready, setReady] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [disconnected, setDisconnected] = useState(false);
  const [syncError, setSyncError] = useState("");
  const refresh = useRef<() => void>(() => {});

  useEffect(() => {
    let active = true;
    let running = false;
    let rerun = false;
    let retryCount = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function syncNow() {
      if (!active) return;
      clearTimeout(timer);
      if (running) rerun = true;
      else void synchronize();
    }

    async function synchronize() {
      running = true;
      let retry = false;
      let remaining = false;
      setSyncing(true);
      setSyncError("");
      try {
        const entries = await listTaskOutbox(owner);
        if (!active) return;
        setReady(true);
        setPending(entries);
        if (!navigator.onLine) {
          setDisconnected(true);
          return;
        }
        if (entries.length && !entries[0].rejection) {
          const replay = await replayTaskOutbox(owner);
          if (!active) return;
          setPending(replay.pending);
          setTasks((current) =>
            replay.acknowledged.reduce(updateTask, current),
          );
          if (replay.waiting) {
            retry = true;
            setDisconnected(true);
            return;
          }
          remaining = replay.pending.length > 0 && !replay.pending[0].rejection;
        }
        const [remoteTasks, remoteProjects] = await Promise.all([
          listTasks(owner),
          listProjects(owner),
        ]);
        if (!active) return;
        setTasks(remoteTasks);
        setProjects(remoteProjects);
        setDisconnected(false);
        retryCount = 0;
      } catch (error) {
        if (!active) return;
        if (error === "unauthorized" || error === "account_changed")
          onExpired();
        else if (
          error === "connection" ||
          error === "unavailable" ||
          error === "rate_limited"
        ) {
          retry = true;
          setDisconnected(true);
        } else {
          setSyncError("Couldn’t open or sync your saved changes. Try again.");
        }
      } finally {
        running = false;
        if (active) {
          setSyncing(false);
          if (rerun || remaining) {
            rerun = false;
            syncNow();
          } else if (retry) {
            const ceiling = Math.min(
              60_000,
              1000 * 2 ** Math.min(retryCount++, 6),
            );
            timer = setTimeout(
              syncNow,
              ceiling / 2 + Math.random() * (ceiling / 2),
            );
          }
        }
      }
    }

    refresh.current = syncNow;
    syncNow();
    window.addEventListener("online", syncNow);
    window.addEventListener("offline", syncNow);
    return () => {
      active = false;
      clearTimeout(timer);
      window.removeEventListener("online", syncNow);
      window.removeEventListener("offline", syncNow);
    };
  }, [owner, onExpired]);

  async function enqueue(mutation: TaskMutation) {
    const entry = await queueTaskMutation(owner, mutation);
    setPending((entries) =>
      entries.some(({ sequence }) => sequence === entry.sequence)
        ? entries
        : [...entries, entry],
    );
    refresh.current();
  }

  async function discard(sequence: string) {
    await discardTaskMutation(owner, sequence);
    setPending((entries) =>
      entries.filter((entry) => entry.sequence !== sequence),
    );
    refresh.current();
  }

  return {
    ready,
    syncing,
    disconnected,
    syncError,
    projects,
    pending,
    tasks: appliedTasks(tasks, pending),
    refresh: () => refresh.current(),
    enqueue,
    discard,
  };
}
