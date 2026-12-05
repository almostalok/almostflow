import {
  authenticated,
  IdentityConnectionError,
  IdentityError,
} from "./identity";
import { acknowledgeChange, type Task } from "./task-model";
import { changeWorkspace, readWorkspace } from "./task-store";

export function syncUnavailable(error: unknown) {
  return (
    error instanceof IdentityConnectionError ||
    (error instanceof IdentityError &&
      (error.status >= 500 || error.status === 429))
  );
}

// Home and the task workspace share the durable queue and one replay at a time.
const active = new Map<string, Promise<boolean>>();

export function replayNativeTasks(
  owner: string,
  scope: string,
  signal: AbortSignal,
): Promise<boolean> {
  const existing = active.get(scope);
  if (existing) return existing;
  const operation = replay(owner, scope, signal).finally(() =>
    active.delete(scope),
  );
  active.set(scope, operation);
  return operation;
}

async function replay(owner: string, scope: string, signal: AbortSignal) {
  let state = await readWorkspace(scope);
  while (!signal.aborted) {
    const entry = state.queue[0];
    if (!entry || entry.blocked) return true;
    let task: Task;
    try {
      task =
        entry.kind === "create"
          ? await authenticated<Task>(
              "/tasks",
              "POST",
              {
                id: entry.id,
                title: entry.title,
                plannedDay: entry.plannedDay,
              },
              signal,
              owner,
            )
          : await authenticated<Task>(
              "/tasks/" + encodeURIComponent(entry.id) + "/complete",
              "POST",
              undefined,
              signal,
              owner,
            );
    } catch (error) {
      if (signal.aborted || syncUnavailable(error)) return false;
      if (
        !(error instanceof IdentityError) ||
        error.code === "ACCOUNT_CHANGED" ||
        ![400, 403, 404, 409, 422].includes(error.status)
      )
        throw error;
      await changeWorkspace(scope, (current) => ({
        ...current,
        queue: current.queue.map((candidate) =>
          candidate.kind === entry.kind && candidate.id === entry.id
            ? { ...candidate, blocked: true }
            : candidate,
        ),
      }));
      return true;
    }
    state = await changeWorkspace(scope, (current) =>
      acknowledgeChange(current, entry, task),
    );
  }
  return false;
}
