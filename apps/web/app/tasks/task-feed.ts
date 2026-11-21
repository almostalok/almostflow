import type { TaskRecord } from "@almostflow/contracts/execution";
import { api } from "../identity-api";

type TaskChange = {
  taskId: string;
  version: string;
  record: TaskRecord | null;
};
type TaskPage = { changes: TaskChange[]; cursor: string; hasMore: boolean };

export class TaskFeed {
  private cursor: string | undefined;
  private records = new Map<string, TaskRecord>();
  private inFlight: Promise<TaskRecord[]> | undefined;

  constructor(readonly owner: string) {}

  pull(): Promise<TaskRecord[]> {
    this.inFlight ??= this.readPages().finally(() => {
      this.inFlight = undefined;
    });
    return this.inFlight;
  }

  async afterWrite() {
    await this.inFlight?.catch(() => undefined);
    return this.pull();
  }

  private async readPages() {
    let cursor = this.cursor;
    const records = new Map(this.records);
    let more: boolean;
    do {
      const params = new URLSearchParams({ limit: "100" });
      if (cursor) params.set("cursor", cursor);
      const response = await api(`/sync/tasks?${params}`);
      if (!response.ok) throw new Error("Task changes unavailable");
      const { data }: { data: TaskPage } = await response.json();
      if (!data.cursor.startsWith(this.owner + "."))
        throw new Error("Task account changed");
      for (const { taskId, record } of data.changes) {
        if (record) records.set(taskId, record);
        else records.delete(taskId);
      }
      if (data.hasMore && data.cursor === cursor)
        throw new Error("Task cursor did not advance");
      cursor = data.cursor;
      more = data.hasMore;
    } while (more);
    this.cursor = cursor;
    this.records = records;
    return [...records.values()].sort(
      (a, b) =>
        a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
    );
  }
}
