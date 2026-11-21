import type { ExecutionPage } from "@almostflow/contracts/execution";
import { api } from "../identity-api";

export async function readAll<T>(
  path: string,
  owner: string,
  signal: AbortSignal,
) {
  const records: T[] = [];
  let cursor: string | null = null;
  do {
    const query = new URLSearchParams({ limit: "50" });
    if (cursor) query.set("cursor", cursor);
    const response = await api(path + "?" + query, {
      signal,
      headers: { "X-Almostflow-Account": owner },
    });
    if (!response.ok) throw new Error("Goal records unavailable");
    const { data }: { data: ExecutionPage<T> } = await response.json();
    records.push(...data.items);
    cursor = data.nextCursor;
  } while (cursor);
  return records;
}
