import type { TodayRecord } from "@almostflow/contracts/execution";

export type Project = { id: string; title: string; description: string | null };
export type Task = {
  id: string;
  title: string;
  status: "OPEN" | "COMPLETED";
  projectId: string | null;
};
export type Page<T> = { items: T[]; nextCursor: string | null };
export type TaskChange =
  | {
      kind: "create";
      id: string;
      title: string;
      plannedDay?: string;
      blocked?: true;
    }
  | {
      kind: "complete";
      id: string;
      title: string;
      projectId: string | null;
      blocked?: true;
    };
export type WorkspaceState = {
  tasks: Page<Task>;
  projects: Page<Project>;
  queue: TaskChange[];
  home?: TodayRecord;
};

export const MAX_PENDING_TASKS = 200;
const MAX_CACHED_ITEMS = 200;

export function emptyWorkspace(): WorkspaceState {
  return {
    tasks: { items: [], nextCursor: null },
    projects: { items: [], nextCursor: null },
    queue: [],
  };
}

export function taskPreviews(page: Page<Task>): Page<Task> {
  return {
    ...page,
    items: page.items.map(({ id, title, status, projectId }) => ({
      id,
      title,
      status,
      projectId,
    })),
  };
}

export function projectPreviews(page: Page<Project>): Page<Project> {
  return {
    ...page,
    items: page.items.map(({ id, title, description }) => ({
      id,
      title,
      description:
        description && description.length > 500
          ? description.slice(0, 499) + "…"
          : description,
    })),
  };
}

export function append<T extends { id: string }>(
  existing: Page<T>,
  incoming: Page<T>,
): Page<T> {
  const items = new Map(existing.items.map((item) => [item.id, item]));
  for (const item of incoming.items) items.set(item.id, item);
  return {
    items: [...items.values()].slice(-MAX_CACHED_ITEMS),
    nextCursor: incoming.nextCursor,
  };
}

export function visibleTasks(state: WorkspaceState): Task[] {
  const tasks = new Map(state.tasks.items.map((task) => [task.id, task]));
  const rejectedCreates = new Set<string>();
  const queued = new Set<string>();
  for (const change of state.queue) {
    if (change.blocked) {
      if (change.kind === "create") rejectedCreates.add(change.id);
      continue;
    }
    if (rejectedCreates.has(change.id)) continue;
    queued.add(change.id);
    if (change.kind === "create" && !tasks.has(change.id)) {
      tasks.set(change.id, {
        id: change.id,
        title: change.title,
        status: "OPEN",
        projectId: null,
      });
    } else if (change.kind === "complete") {
      const task = tasks.get(change.id);
      tasks.set(change.id, {
        id: change.id,
        title: task?.title ?? change.title,
        projectId: task ? task.projectId : change.projectId,
        status: "COMPLETED",
      });
    }
  }
  return Array.from(tasks.values()).sort(
    (a, b) => Number(queued.has(b.id)) - Number(queued.has(a.id)),
  );
}

export function acknowledgeChange(
  state: WorkspaceState,
  change: TaskChange,
  task: Task,
): WorkspaceState {
  if (
    !state.queue.some(
      (entry) => entry.kind === change.kind && entry.id === change.id,
    )
  )
    return state;
  // Select display fields only. The signed-in workspace does not persist extra task data.
  const { id, title, status, projectId } = task;
  const items = [
    { id, title, status, projectId },
    ...state.tasks.items.filter((item) => item.id !== id),
  ];
  return {
    ...state,
    tasks: { ...state.tasks, items: items.slice(0, MAX_CACHED_ITEMS) },
    queue: state.queue.filter(
      (entry) => entry.kind !== change.kind || entry.id !== change.id,
    ),
  };
}

export function discardBlockedChange(state: WorkspaceState): WorkspaceState {
  const blocked = state.queue[0];
  if (!blocked?.blocked) return state;
  return {
    ...state,
    queue: state.queue
      .slice(1)
      .filter((entry) => blocked.kind !== "create" || entry.id !== blocked.id),
  };
}
