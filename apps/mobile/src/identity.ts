import {
  CryptoDigestAlgorithm,
  CryptoEncoding,
  digestStringAsync,
  getRandomBytesAsync,
} from "expo-crypto";
import { openAuthSessionAsync } from "expo-web-browser";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

const legacyKey = "almostflow.mobile.refresh";
const storage = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

export type Profile = {
  id: string;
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

let access: { token: string; owner: string; origin: string } | undefined;
let refreshing: Promise<Profile | null> | undefined;

export class IdentityError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
  ) {
    super("Identity request failed");
  }
}

export class IdentityConnectionError extends Error {}

export function apiOrigin() {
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
  expectedOwner?: string,
  headers?: Record<string, string>,
): Promise<T> {
  const endpoint = apiOrigin() + "/v1" + path;
  const response = await fetch(endpoint, {
    method,
    signal,
    credentials: "omit",
    redirect: "error",
    headers: {
      ...headers,
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(expectedOwner && { "X-Almostflow-Account": expectedOwner }),
      ...(body && { "Content-Type": "application/json" }),
    },
    body: body && JSON.stringify(body),
  }).catch((error: unknown) => {
    if (signal?.aborted) throw error;
    throw new IdentityConnectionError("Couldn’t reach the API.");
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    throw new IdentityError(response.status, payload?.error?.code);
  }
  if (response.status === 204) return undefined as T;
  const result = await response.json();
  return result.data as T;
}

type SavedSession = { refreshToken: string; profile: Profile };

async function sessionKey(origin = apiOrigin()) {
  const scope = await digestStringAsync(CryptoDigestAlgorithm.SHA256, origin);
  return "almostflow.mobile.session." + scope;
}

async function readSession(key: string): Promise<SavedSession | null> {
  const encoded = await SecureStore.getItemAsync(key, storage);
  return encoded ? (JSON.parse(encoded) as SavedSession) : null;
}

async function saveGrant(grant: Grant, origin = apiOrigin(), key?: string) {
  try {
    await SecureStore.setItemAsync(
      key ?? (await sessionKey(origin)),
      JSON.stringify({ refreshToken: grant.refreshToken, profile: grant.user }),
      storage,
    );
    await SecureStore.deleteItemAsync(legacyKey, storage).catch(
      () => undefined,
    );
  } catch (error) {
    access = undefined;
    await request("/auth/logout", "POST", undefined, grant.accessToken).catch(
      () => undefined,
    );
    throw error;
  }
  access = { token: grant.accessToken, owner: grant.user.id, origin };
  return grant.user;
}

async function restore() {
  const origin = apiOrigin();
  const key = await sessionKey(origin);
  const current = await readSession(key);
  if (!current) return null;
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), 8_000);
  try {
    const grant = await request<Grant>(
      "/auth/refresh",
      "POST",
      { refreshToken: current.refreshToken },
      undefined,
      timeout.signal,
    );
    if (grant.user.id !== current.profile.id) throw new IdentityError(401);
    return await saveGrant(grant, origin, key);
  } catch (error) {
    if (error instanceof IdentityError && error.status === 401) {
      access = undefined;
      await SecureStore.deleteItemAsync(key, storage);
      return null;
    }
    if (timeout.signal.aborted)
      throw new IdentityConnectionError("The API request timed out.");
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export async function restoreAtLaunch() {
  try {
    return await restoreSession();
  } catch (error) {
    if (
      !(error instanceof IdentityConnectionError) &&
      !(error instanceof IdentityError && error.status >= 500)
    )
      throw error;
    const current = await readSession(await sessionKey());
    if (current?.profile.onboardingCompletedAt) return current.profile;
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
  expectedOwner?: string,
  headers?: Record<string, string>,
) {
  const origin = apiOrigin();
  function send() {
    if (signal?.aborted) throw new Error("Request cancelled");
    if (!access || access.origin !== origin) throw new IdentityError(401);
    if (expectedOwner && access.owner !== expectedOwner) {
      throw new IdentityError(409, "ACCOUNT_CHANGED");
    }
    return request<T>(
      path,
      method,
      body,
      access.token,
      signal,
      expectedOwner,
      headers,
    );
  }

  if (access?.origin === origin) {
    try {
      return await send();
    } catch (error) {
      if (!(error instanceof IdentityError) || error.status !== 401)
        throw error;
    }
  }
  if (signal?.aborted) throw new Error("Request cancelled");
  if (!(await restoreSession())) throw new IdentityError(401);
  return send();
}

export async function saveSetup(input: Setup) {
  const profile = await authenticated<Profile>("/me", "PATCH", input);
  const key = await sessionKey();
  const current = await readSession(key);
  if (current?.profile.id === profile.id) {
    await SecureStore.setItemAsync(
      key,
      JSON.stringify({ ...current, profile }),
      storage,
    );
  }
  return profile;
}

export async function signOut() {
  try {
    await authenticated<void>("/auth/logout", "POST");
  } catch (error) {
    if (!(error instanceof IdentityError) || error.status !== 401) throw error;
  }
  access = undefined;
  await SecureStore.deleteItemAsync(await sessionKey(), storage);
  await SecureStore.deleteItemAsync(legacyKey, storage).catch(() => undefined);
}
