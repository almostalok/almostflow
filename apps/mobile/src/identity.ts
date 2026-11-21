import {
  CryptoDigestAlgorithm,
  CryptoEncoding,
  digestStringAsync,
  getRandomBytesAsync,
} from "expo-crypto";
import { openAuthSessionAsync } from "expo-web-browser";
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
  if (!/^https?:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?$/.test(value))
    throw new Error("Invalid identity API origin");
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
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(`${origin()}/v1${path}`, {
    method,
    signal,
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

export const googleSignInEnabled =
  process.env.EXPO_PUBLIC_ALMOSTFLOW_GOOGLE_SIGN_IN === "true";
const googleReturnUri = "dev.almostflow.mobile://google-callback";

function base64Url(value: string) {
  return value.replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

async function randomProof() {
  const bytes = await getRandomBytesAsync(32);
  const hex = Array.from(bytes, (value) =>
    value.toString(16).padStart(2, "0"),
  ).join("");
  return base64Url(
    await digestStringAsync(CryptoDigestAlgorithm.SHA256, hex, {
      encoding: CryptoEncoding.BASE64,
    }),
  );
}

export async function signInWithGoogle() {
  const [codeVerifier, clientState] = await Promise.all([
    randomProof(),
    randomProof(),
  ]);
  const codeChallenge = base64Url(
    await digestStringAsync(CryptoDigestAlgorithm.SHA256, codeVerifier, {
      encoding: CryptoEncoding.BASE64,
    }),
  );
  const { authorizationUrl } = await request<{ authorizationUrl: string }>(
    "/auth/google/native/start",
    "POST",
    { platform: "MOBILE", clientState, codeChallenge },
  );
  const authorization = new URL(authorizationUrl);
  if (authorization.origin !== "https://accounts.google.com") {
    throw new Error("Unexpected Google authorization origin");
  }

  const result = await openAuthSessionAsync(
    authorization.href,
    googleReturnUri,
  );
  if (result.type !== "success") throw new Error("Google sign-in cancelled");
  const prefix = `${googleReturnUri}?`;
  if (!result.url.startsWith(prefix) || result.url.includes("#")) {
    throw new Error("Invalid Google callback");
  }
  const params = new URLSearchParams(result.url.slice(prefix.length));
  if (
    params.has("error") ||
    params.getAll("state").length !== 1 ||
    params.get("state") !== clientState ||
    params.getAll("code").length !== 1
  ) {
    throw new Error("Invalid Google callback");
  }
  const code = params.get("code");
  if (!code || !/^[A-Za-z0-9_-]{43}$/.test(code))
    throw new Error("Invalid exchange code");

  return saveGrant(
    await request<Grant>("/auth/google/native/redeem", "POST", {
      platform: "MOBILE",
      code,
      codeVerifier,
    }),
  );
}

export async function authenticated<T>(
  path: string,
  method: string,
  body?: object,
  signal?: AbortSignal,
) {
  if (signal?.aborted) throw new Error("Request cancelled");
  if (accessToken) {
    try {
      return await request<T>(path, method, body, accessToken, signal);
    } catch (error) {
      if (!(error instanceof IdentityError) || error.status !== 401)
        throw error;
    }
  }
  if (signal?.aborted) throw new Error("Request cancelled");
  if (!(await restoreSession()) || !accessToken) throw new IdentityError(401);
  if (signal?.aborted) throw new Error("Request cancelled");
  return request<T>(path, method, body, accessToken, signal);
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
