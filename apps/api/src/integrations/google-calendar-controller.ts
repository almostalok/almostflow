import {
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import type { IncomingMessage, ServerResponse } from "node:http";
import { AUTH_CONFIG } from "../auth/controller.js";
import {
  readCookie,
  serializeCookie,
  type CookieSpec,
} from "../auth/cookies.js";
import {
  AuthAttemptLimiter,
  authError,
  type AuthConfig,
} from "../auth/policy.js";
import { AuthenticatedRequests } from "../auth/requests.js";
import { AuthStore } from "../auth/store.js";
import { requireExpectedOwner } from "../execution/controller.js";
import { GoogleCalendarError } from "./google-calendar.js";
import {
  CALENDAR_CALLBACK_PATH,
  GoogleCalendarService,
} from "./google-calendar-service.js";
import {
  CALENDAR_CONSENT_TTL_SECONDS,
  GoogleCalendarStore,
} from "./google-calendar-store.js";

export const GOOGLE_CALENDAR_RUNTIME = Symbol("GOOGLE_CALENDAR_RUNTIME");
export type CalendarRuntime = {
  service: GoogleCalendarService;
  store: GoogleCalendarStore;
  webOrigin: string;
};

@Controller("v1/integrations/google-calendar")
export class GoogleCalendarController {
  private readonly auth: AuthenticatedRequests;
  private readonly limiter = new AuthAttemptLimiter();
  private readonly bindingCookie: CookieSpec;

  constructor(
    @Inject(AUTH_CONFIG) private readonly config: AuthConfig,
    authStore: AuthStore,
    @Inject(GOOGLE_CALENDAR_RUNTIME)
    private readonly runtime: CalendarRuntime | null,
  ) {
    this.auth = new AuthenticatedRequests(config, authStore);
    this.bindingCookie = config.secureCookies
      ? { name: "__Host-af_calendar_flow", path: "/" }
      : { name: "af_calendar_flow", path: CALENDAR_CALLBACK_PATH };
  }

  private async identity(request: IncomingMessage, mutation = false) {
    const identity = await this.auth.authenticated(request, mutation);
    requireExpectedOwner(request, identity.user.id);
    return identity;
  }

  private enabled() {
    if (!this.runtime)
      throw authError(404, "NOT_FOUND", "Google Calendar is unavailable.");
    return this.runtime;
  }

  @Get()
  @Header("Cache-Control", "no-store")
  async status(@Req() request: IncomingMessage) {
    const { user } = await this.identity(request);
    const connection = await this.runtime?.store.status(user.id);
    return {
      data: {
        enabled: this.runtime !== null,
        connected: Boolean(connection),
        syncedAt: connection?.syncedAt?.toISOString() ?? null,
      },
    };
  }

  @Post("start")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @Header("Referrer-Policy", "no-referrer")
  async start(
    @Req() request: IncomingMessage,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    const { user, session, channel } = await this.identity(request, true);
    const runtime = this.enabled();
    if (channel !== "web" || request.headers.origin !== runtime.webOrigin)
      throw authError(
        403,
        "FORBIDDEN",
        "Open Google Calendar consent from the web workspace.",
      );
    const start = await this.limiter.run("calendar.start." + user.id, () =>
      runtime.service.begin(user.id, session.id),
    );
    if (!start)
      throw authError(
        409,
        "ALREADY_CONNECTED",
        "Google Calendar is already connected.",
      );
    response.setHeader(
      "Set-Cookie",
      serializeCookie(
        this.bindingCookie,
        start.binding,
        CALENDAR_CONSENT_TTL_SECONDS,
        this.config.secureCookies,
        "Lax",
      ),
    );
    return { data: { authorizationUrl: start.authorizationUrl } };
  }

  @Get("callback")
  @HttpCode(303)
  @Header("Cache-Control", "no-store")
  @Header("Referrer-Policy", "no-referrer")
  async callback(
    @Query() query: Record<string, unknown>,
    @Req() request: IncomingMessage,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    if (request.method !== "GET")
      throw authError(
        405,
        "METHOD_NOT_ALLOWED",
        "Use GET for calendar consent.",
      );
    const runtime = this.enabled();
    const outcome = await runtime.service.complete({
      binding: readCookie(request, this.bindingCookie, false),
      state: query.state,
      code: query.code,
      error: query.error,
    });
    if (outcome !== "invalid") {
      response.setHeader(
        "Set-Cookie",
        serializeCookie(
          this.bindingCookie,
          "",
          0,
          this.config.secureCookies,
          "Lax",
        ),
      );
    }
    const target = new URL("/calendar", runtime.webOrigin);
    target.searchParams.set("google-calendar", outcome);
    response.setHeader("Location", target.href);
  }

  @Get("events")
  @Header("Cache-Control", "no-store")
  async events(@Req() request: IncomingMessage) {
    const { user } = await this.identity(request);
    return { data: await this.enabled().store.events(user.id) };
  }

  @Post("sync")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async sync(
    @Req() request: IncomingMessage,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    const { user } = await this.identity(request, true);
    const runtime = this.enabled();
    try {
      const outcome = await this.limiter.run("calendar.sync." + user.id, () =>
        runtime.service.sync(user.id),
      );
      return { data: { outcome } };
    } catch (error) {
      if (error instanceof GoogleCalendarError) {
        if (error.retryAfterMs !== null)
          response.setHeader(
            "Retry-After",
            Math.ceil(error.retryAfterMs / 1000),
          );
        if (error.code === "RATE_LIMITED")
          throw authError(
            429,
            "TOO_MANY_REQUESTS",
            "Google Calendar is limiting requests. Try again later.",
          );
        throw authError(
          503,
          "CALENDAR_UNAVAILABLE",
          "Google Calendar could not sync. Try again later.",
        );
      }
      throw error;
    }
  }

  @Delete()
  @Header("Cache-Control", "no-store")
  async disconnect(@Req() request: IncomingMessage) {
    const { user } = await this.identity(request, true);
    const revocationConfirmed = await this.enabled().service.disconnect(
      user.id,
    );
    return { data: { revocationConfirmed } };
  }
}
