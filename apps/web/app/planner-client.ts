import { api } from "./identity-api";

export class PlannerError extends Error {
  constructor(readonly status: number) {
    super(
      status === 409
        ? "This item changed on another device. Refresh and try again."
        : "Couldn’t save or load the planner. Try again.",
    );
  }
}

export async function plannerRequest<T>(
  owner: string,
  path: string,
  options: {
    method?: string;
    body?: object;
    version?: string;
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  const { method, body, version, signal } = options;
  const result = await api(path, {
    method,
    body: body && JSON.stringify(body),
    signal,
    headers: {
      "X-Almostflow-Account": owner,
      ...(body && { "Content-Type": "application/json" }),
      ...(version && { "If-Match": '"' + version + '"' }),
    },
  });
  if (!result.ok) throw new PlannerError(result.status);
  return result.status === 204 ? (undefined as T) : (await result.json()).data;
}
