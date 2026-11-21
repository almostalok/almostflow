import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { isIP } from "node:net";
import { HttpException } from "@nestjs/common";
import { Algorithm } from "@node-rs/argon2";

export const ACCESS_TTL_SECONDS = 15 * 60;
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
const LOCAL_DATABASE_URL =
  "postgresql://almostflow:almostflow_local@127.0.0.1:5432/almostflow";
const DEVELOPMENT_ORIGINS = ["http://localhost:3000", "http://127.0.0.1:3000"];

export const argonOptions = {
  algorithm: Algorithm.Argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
};

// This verifier is used only to equalize work for missing accounts.
export const dummyVerifier =
  "$argon2id$v=19$m=19456,t=2,p=1$aoP2yUAQK+qLmv8KiY5uHg$JUiY6E3TfFpjDfrlLmWHpCL6PoU46EwBwi7c/DIRT84";

export function readAuthConfig(env: NodeJS.ProcessEnv) {
  const production = env.NODE_ENV === "production";
  const databaseUrl = env.DATABASE_URL?.trim() || LOCAL_DATABASE_URL;
  const accessSecret =
    env.AUTH_ACCESS_SECRET || randomBytes(32).toString("base64url");
  const webOrigins = env.AUTH_WEB_ORIGIN
    ? [env.AUTH_WEB_ORIGIN]
    : DEVELOPMENT_ORIGINS;

  if (
    production &&
    (!env.DATABASE_URL?.trim() ||
      databaseUrl === LOCAL_DATABASE_URL ||
      Buffer.byteLength(env.AUTH_ACCESS_SECRET?.trim() ?? "") < 32 ||
      !env.AUTH_WEB_ORIGIN)
  ) {
    throw new Error(
      "Production authentication requires explicit DATABASE_URL, AUTH_ACCESS_SECRET, and AUTH_WEB_ORIGIN.",
    );
  }

  const databaseProtocol = URL.parse(databaseUrl)?.protocol;
  if (databaseProtocol !== "postgresql:" && databaseProtocol !== "postgres:") {
    throw new Error("DATABASE_URL must identify a PostgreSQL database.");
  }
  for (const origin of webOrigins) {
    const url = URL.parse(origin);
    if (
      !url ||
      url.origin !== origin ||
      !["http:", "https:"].includes(url.protocol) ||
      (production && url.protocol !== "https:")
    ) {
      throw new Error(
        "AUTH_WEB_ORIGIN must be an exact HTTP origin and use HTTPS in production.",
      );
    }
  }
  return { databaseUrl, accessSecret, webOrigins, secureCookies: production };
}

export type AuthConfig = ReturnType<typeof readAuthConfig>;

export const authError = (status: number, code: string, message: string) =>
  new HttpException({ code, message }, status);
export const unauthorized = () =>
  authError(401, "UNAUTHORIZED", "Authentication failed.");
export const forbidden = () =>
  authError(403, "FORBIDDEN", "Request origin or credentials are not allowed.");
export const invalidRequest = () =>
  authError(400, "INVALID_REQUEST", "Invalid request.");
export const notFound = () => authError(404, "NOT_FOUND", "Session not found.");
const throttled = () => authError(429, "TOO_MANY_REQUESTS", "Try again later.");

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
export const validSessionId = (value: string) => uuidPattern.test(value);
export const validRefreshToken = (value: unknown): value is string =>
  typeof value === "string" && tokenPattern.test(value);
export const newRefreshToken = () => randomBytes(32).toString("base64url");
export const digestRefresh = (token: string) =>
  createHash("sha256").update(token).digest("hex");

export function issueAccessToken(
  sessionId: string,
  now: Date,
  sessionExpiry: Date,
  secret: string,
) {
  const expiresAt = Math.min(
    Math.floor(now.getTime() / 1000) + ACCESS_TTL_SECONDS,
    Math.floor(sessionExpiry.getTime() / 1000),
  );
  const payload = `${sessionId}.${expiresAt}`;
  const signature = createHmac("sha256", secret)
    .update(payload)
    .digest("base64url");
  return { token: `${payload}.${signature}`, expiresAt };
}

export function verifyAccessToken(
  token: string,
  secret: string,
): string | undefined {
  const [id, expiry, signature, ...rest] = token.split(".");
  if (
    rest.length ||
    !id ||
    !validSessionId(id) ||
    !expiry ||
    !/^\d{1,12}$/.test(expiry) ||
    Number(expiry) <= Math.floor(Date.now() / 1000) ||
    !signature ||
    !tokenPattern.test(signature)
  )
    return;
  const expected = createHmac("sha256", secret)
    .update(`${id}.${expiry}`)
    .digest("base64url");
  if (timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return id;
}

const LIMIT_WINDOW_MS = 60_000;
const ATTEMPTS_PER_WINDOW = 20;
const MAX_TRACKED_ADDRESSES = 10_000;
const MAX_PASSWORD_OPERATIONS = 4;

export class PasswordLimiter {
  private readonly windows = new Map<
    string,
    { expiresAt: number; requests: number }
  >();
  private active = 0;
  private nextSweep = 0;

  async run<T>(address: string, operation: () => Promise<T>): Promise<T> {
    const now = Date.now();
    if (now >= this.nextSweep) {
      for (const [key, value] of this.windows) {
        if (now >= value.expiresAt) this.windows.delete(key);
      }
      this.nextSweep = now + LIMIT_WINDOW_MS;
    }

    // Use the transport peer address, never a caller-supplied forwarding header.
    const withoutMappedPrefix = address.replace(/^::ffff:/i, "");
    const key = isIP(withoutMappedPrefix) === 4 ? withoutMappedPrefix : address;
    let window = this.windows.get(key);
    if (!window || now >= window.expiresAt) {
      if (!window && this.windows.size >= MAX_TRACKED_ADDRESSES)
        throw throttled();
      window = { expiresAt: now + LIMIT_WINDOW_MS, requests: 0 };
      this.windows.set(key, window);
    }
    if (
      ++window.requests > ATTEMPTS_PER_WINDOW ||
      this.active >= MAX_PASSWORD_OPERATIONS
    ) {
      throw throttled();
    }

    this.active++;
    try {
      return await operation();
    } finally {
      this.active--;
    }
  }
}
