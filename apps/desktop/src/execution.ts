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

async function listAll<T>(command: "list_tasks" | "list_projects") {
  const items: T[] = [];
  const seen = new Set<string>();
  let cursor: string | null = null;
  do {
    const page: ExecutionPage<T> = await invoke(command, { cursor });
    items.push(...page.items);
    cursor = page.nextCursor;
    if (cursor) {
      if (seen.has(cursor)) throw "unavailable";
      seen.add(cursor);
    }
  } while (cursor);
  return items;
}

export const listTasks = () => listAll<Task>("list_tasks");

export const listProjects = () => listAll<Project>("list_projects");

export const createTask = (owner: string, task: NewTask) =>
  invoke<Task>("create_task", { owner, task });

export const completeTask = (owner: string, id: string) =>
  invoke<Task>("complete_task", { owner, id });
