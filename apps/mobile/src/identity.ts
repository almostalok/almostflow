import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

const key = "almostflow.mobile.refresh";
const storage = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

export type Profile = {
  email: string;
  displayName: string | null;
  timezone: string | null;
  onboardingCompletedAt: string | null;
};
export type LoginMode = "register" | "login";
export type Setup =
  | { step: "name"; displayName: string }
  | { step: "timezone"; timezone: string };
type Grant = { user: Profile; accessToken: string; refreshToken: string };

let accessToken: string | undefined;
let refreshing: Promise<Profile | null> | undefined;

export class IdentityError extends Error {
  constructor(readonly status: number) {
    super("Identity request failed");
  }
}

function origin() {
  const configured = process.env.EXPO_PUBLIC_ALMOSTFLOW_API_ORIGIN;
  const value =
    configured ??
    (__DEV__
      ? `http://${Platform.OS === "android" ? "10.0.2.2" : "127.0.0.1"}:3001`
      : undefined);
  if (!value) throw new Error("Missing identity API origin");
  const url = new URL(value);
  const local = ["127.0.0.1", "localhost", "10.0.2.2"].includes(url.hostname);
  if (
    url.origin !== value ||
    !(
      url.protocol === "https:" ||
      (__DEV__ && local && url.protocol === "http:")
    )
  ) {
    throw new Error("Invalid identity API origin");
  }
  return url.origin;
}

async function request<T>(
  path: string,
  method: string,
  body?: object,
  token?: string,
): Promise<T> {
  const response = await fetch(`${origin()}/v1${path}`, {
    method,
    credentials: "omit",
    redirect: "error",
    headers: {
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(body && { "Content-Type": "application/json" }),
    },
    body: body && JSON.stringify(body),
  });
  if (!response.ok) throw new IdentityError(response.status);
  if (response.status === 204) return undefined as T;
  const result = await response.json();
  return result.data as T;
}

async function saveGrant(grant: Grant) {
  try {
    await SecureStore.setItemAsync(key, grant.refreshToken, storage);
  } catch (error) {
    accessToken = undefined;
    await request("/auth/logout", "POST", undefined, grant.accessToken).catch(
      () => undefined,
    );
    throw error;
  }
  accessToken = grant.accessToken;
  return grant.user;
}

async function restore() {
  const refreshToken = await SecureStore.getItemAsync(key, storage);
  if (!refreshToken) return null;
  try {
    return await saveGrant(
      await request<Grant>("/auth/refresh", "POST", { refreshToken }),
    );
  } catch (error) {
    if (error instanceof IdentityError && error.status === 401) {
      accessToken = undefined;
      await SecureStore.deleteItemAsync(key, storage);
      return null;
    }
    throw error;
  }
}

export function restoreSession() {
  refreshing ??= restore().finally(() => {
    refreshing = undefined;
  });
  return refreshing;
}

export async function signIn(mode: LoginMode, email: string, password: string) {
  return saveGrant(
    await request<Grant>(`/auth/${mode}`, "POST", {
      email,
      password,
      device: {
        platform: "MOBILE",
        name: Platform.OS === "ios" ? "iOS" : "Android",
      },
    }),
  );
}

async function authenticated<T>(path: string, method: string, body?: object) {
  if (accessToken) {
    try {
      return await request<T>(path, method, body, accessToken);
    } catch (error) {
      if (!(error instanceof IdentityError) || error.status !== 401)
        throw error;
    }
  }
  if (!(await restoreSession()) || !accessToken) throw new IdentityError(401);
  return request<T>(path, method, body, accessToken);
}

export function saveSetup(input: Setup) {
  return authenticated<Profile>("/me", "PATCH", input);
}

export async function signOut() {
  try {
    await authenticated<void>("/auth/logout", "POST");
  } catch (error) {
    if (!(error instanceof IdentityError) || error.status !== 401) throw error;
  }
  accessToken = undefined;
  await SecureStore.deleteItemAsync(key, storage);
}
