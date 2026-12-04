type QueuedTask = {
  owner: string;
  operationId: string;
  taskId: string;
  body?: {
    id: string;
    title: string;
    projectId: string | null;
    priority: string;
    dueAt?: string | null;
  };
};
type Entry = QueuedTask & { sequence: number; blocked?: true };

function openQueue(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("almostflow-web-task-outbox", 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore("tasks", {
        keyPath: "sequence",
        autoIncrement: true,
      });
      store.createIndex("owner", "owner");
      store.createIndex("operationId", ["owner", "operationId"], {
        unique: true,
      });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const database = await openQueue();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction("tasks", mode);
      const request = action(transaction.objectStore("tasks"));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error ?? request.error);
    });
  } finally {
    database.close();
  }
}

export async function enqueueTask(entry: QueuedTask) {
  try {
    await run("readwrite", (store) => store.add(entry));
  } catch (error) {
    if (!(error instanceof DOMException) || error.name !== "ConstraintError")
      throw error;
  }
}

export async function queuedTasks(owner: string): Promise<Entry[]> {
  return run("readonly", (store) => store.index("owner").getAll(owner));
}

function withQueueLock<T>(owner: string, action: () => Promise<T>) {
  if (navigator.locks)
    return navigator.locks.request(`almostflow-task-outbox:${owner}`, action);
  return action();
}

export async function discardBlockedTask(owner: string, sequence: number) {
  await withQueueLock(owner, async () => {
    const [first] = await queuedTasks(owner);
    if (first?.blocked && first.sequence === sequence)
      await run("readwrite", (store) => store.delete(sequence));
  });
}

export async function replayTaskQueue(
  owner: string,
  send: (entry: Entry) => Promise<boolean>,
) {
  await withQueueLock(owner, async () => {
    for (const entry of await queuedTasks(owner)) {
      if (entry.blocked) return;
      if (!(await send(entry))) {
        await run("readwrite", (store) => {
          const request = store.get(entry.sequence);
          request.onsuccess = () => {
            if (request.result) store.put({ ...entry, blocked: true });
          };
          return request;
        });
        return;
      }
      await run("readwrite", (store) => store.delete(entry.sequence));
    }
  });
}
