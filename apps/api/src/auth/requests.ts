import type { IncomingMessage } from "node:http";
import { readCookie, sessionCookieSpecs, type CookieSpec } from "./cookies.js";
import {
  forbidden,
  unauthorized,
  verifyAccessToken,
  type AuthConfig,
} from "./policy.js";
import type { AuthStore, Channel } from "./store.js";

export class AuthenticatedRequests {
  private readonly accessCookie: CookieSpec;
  private readonly refreshCookie: CookieSpec;

  constructor(
    private readonly config: AuthConfig,
    private readonly store: AuthStore,
  ) {
    const { access, refresh } = sessionCookieSpecs(config.secureCookies);
    this.accessCookie = access;
    this.refreshCookie = refresh;
  }

  private hasApprovedOrigin(request: IncomingMessage): boolean {
    const { origin } = request.headers;
    return origin !== undefined && this.config.webOrigins.includes(origin);
  }

  hasAuthCookie(request: IncomingMessage): boolean {
    return (
      readCookie(request, this.accessCookie) !== undefined ||
      readCookie(request, this.refreshCookie) !== undefined
    );
  }

  enforceChannel(request: IncomingMessage, channel: Channel): void {
    if (channel === "web") {
      if (
        !this.hasApprovedOrigin(request) ||
        request.headers.authorization !== undefined
      )
        throw forbidden();
    } else if (
      request.headers.origin !== undefined ||
      this.hasAuthCookie(request)
    ) {
      throw forbidden();
    }
  }

  async authenticated(request: IncomingMessage, mutation = false) {
    const authorization = request.headers.authorization;
    const channel = authorization === undefined ? "web" : "native";
    if (
      channel === "native" ||
      mutation ||
      request.headers.origin !== undefined
    ) {
      this.enforceChannel(request, channel);
    }
    const token =
      channel === "web"
        ? readCookie(request, this.accessCookie)
        : authorization?.match(/^Bearer ([A-Za-z0-9_.-]+)$/i)?.[1];
    const sessionId =
      token && verifyAccessToken(token, this.config.accessSecret);
    if (!sessionId) throw unauthorized();
    const identity = await this.store.authenticate(sessionId, channel);
    if (!identity) throw unauthorized();
    return { ...identity, channel };
  }
}
