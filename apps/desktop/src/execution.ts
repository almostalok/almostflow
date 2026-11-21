import type {
  ExecutionPage,
  ProjectRecord,
  TaskCreate,
  TaskRecord,
} from "@almostflow/contracts/execution";
import { invoke } from "./identity";

export type Project = Pick<ProjectRecord, "id" | "title">;
export type Task = Pick<
  TaskRecord,
  "id" | "title" | "projectId" | "priority" | "status"
>;
export type NewTask = Pick<
  TaskCreate,
  "id" | "title" | "projectId" | "priority"
>;

export type TaskMutation =
  { kind: "create"; task: NewTask } | { kind: "complete"; id: string };

export type OutboxEntry = {
  sequence: string;
  mutation: TaskMutation;
  rejection: "conflict" | "not_found" | "invalid_input" | null;
};

type Replay = {
  acknowledged: Task[];
  pending: OutboxEntry[];
  waiting: boolean;
};

async function listAll<T>(
  command: "list_tasks" | "list_projects",
  owner: string,
) {
  const items: T[] = [];
  const seen = new Set<string>();
  let cursor: string | null = null;
  do {
    const page: ExecutionPage<T> = await invoke(command, { owner, cursor });
    items.push(...page.items);
    cursor = page.nextCursor;
    if (cursor) {
      if (seen.has(cursor)) throw "unavailable";
      seen.add(cursor);
    }
  } while (cursor);
  return items;
}

export const listTasks = (owner: string) => listAll<Task>("list_tasks", owner);

export const listProjects = (owner: string) =>
  listAll<Project>("list_projects", owner);

export const listTaskOutbox = (owner: string) =>
  invoke<OutboxEntry[]>("list_task_outbox", { owner });

export const queueTaskMutation = (owner: string, mutation: TaskMutation) =>
  invoke<OutboxEntry>("queue_task_mutation", { owner, mutation });

export const replayTaskOutbox = (owner: string) =>
  invoke<Replay>("replay_task_outbox", { owner });

export const discardTaskMutation = (owner: string, sequence: string) =>
  invoke<void>("discard_task_mutation", { owner, sequence });
