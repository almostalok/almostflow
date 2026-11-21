export type Account = {
  id: string;
  email: string;
  displayName: string | null;
  timezone: string | null;
  onboardingCompletedAt: string | null;
};

export function api(path: string, init: RequestInit = {}) {
  const origin =
    process.env.NEXT_PUBLIC_ALMOSTFLOW_API_ORIGIN ??
    (process.env.NODE_ENV === "development"
      ? `http://${window.location.hostname}:3001`
      : "");
  return fetch(`${origin}/v1${path}`, { ...init, credentials: "include" });
}

export async function readAccount(response: Response): Promise<Account> {
  const { data } = await response.json();
  return data.user ?? data;
}

export async function session() {
  let response = await api("/me");
  if (response.status === 401) {
    const refresh = async () => {
      const current = await api("/me");
      if (current.ok || current.status !== 401) return current;
      return api("/auth/refresh", { method: "POST" });
    };
    response = navigator.locks
      ? await navigator.locks.request("almostflow-web-session", refresh)
      : response;
  }
  if (response.status === 401) return null;
  if (!response.ok) throw new Error("Session check failed");
  return readAccount(response);
}
