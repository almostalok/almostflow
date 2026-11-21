import type { IncomingMessage } from "node:http";
import { issueAccessToken, unauthorized, type AuthConfig } from "./policy.js";
import type { SessionGrant } from "./store.js";

export interface CookieSpec {
  name: string;
  path: string;
}

export function sessionCookieSpecs(secure: boolean) {
  return {
    access: secure
      ? { name: "__Host-af_access", path: "/" }
      : { name: "af_access", path: "/v1" },
    refresh: secure
      ? { name: "__Host-af_refresh", path: "/" }
      : { name: "af_refresh", path: "/v1/auth" },
  };
}

export function readCookie(
  request: IncomingMessage,
  { name }: CookieSpec,
  rejectDuplicates = true,
): string | undefined {
  const matches =
    request.headers.cookie
      ?.split(";")
      .map((part) => part.trim())
      .filter((part) => part.startsWith(`${name}=`)) ?? [];
  if (matches.length > 1) {
    if (rejectDuplicates) throw unauthorized();
    return;
  }
  return matches[0]?.slice(name.length + 1);
}

export function serializeCookie(
  { name, path }: CookieSpec,
  value: string,
  maxAge: number,
  secure: boolean,
  sameSite: "Strict" | "Lax" = "Strict",
): string {
  const secureFlag = secure ? "; Secure" : "";
  return `${name}=${value}; HttpOnly; SameSite=${sameSite}; Path=${path}; Max-Age=${maxAge}${secureFlag}`;
}

export function sessionCookieHeaders(
  grant: SessionGrant,
  config: AuthConfig,
): string[] {
  const { session, now, refreshToken } = grant;
  const { access, refresh } = sessionCookieSpecs(config.secureCookies);
  const signed = issueAccessToken(
    session.id,
    now,
    session.expiresAt,
    config.accessSecret,
  );
  return [
    serializeCookie(
      access,
      signed.token,
      Math.max(0, signed.expiresAt - Math.floor(now.getTime() / 1000)),
      config.secureCookies,
    ),
    serializeCookie(
      refresh,
      refreshToken,
      Math.max(
        0,
        Math.floor((session.expiresAt.getTime() - now.getTime()) / 1000),
      ),
      config.secureCookies,
    ),
  ];
}
