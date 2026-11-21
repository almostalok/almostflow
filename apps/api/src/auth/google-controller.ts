import {
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Optional,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import type { IncomingMessage, ServerResponse } from "node:http";
import { AUTH_CONFIG } from "./controller.js";
import { GOOGLE_NATIVE_FLOW } from "./google-native-controller.js";
import { isNativeGoogleState, type GoogleNativeFlow } from "./google-native.js";
import {
  readCookie,
  serializeCookie,
  sessionCookieHeaders,
  type CookieSpec,
} from "./cookies.js";
import {
  GOOGLE_ATTEMPT_TTL_SECONDS,
  GOOGLE_WEB_CALLBACK_PATH,
  type GoogleWebFlow,
} from "./google.js";
import {
  authError,
  forbidden,
  invalidRequest,
  AuthAttemptLimiter,
  type AuthConfig,
} from "./policy.js";

export const GOOGLE_WEB_FLOW = Symbol("GOOGLE_WEB_FLOW");

@Controller("v1/auth/google")
export class GoogleWebController {
  private readonly limiter = new AuthAttemptLimiter();
  private readonly bindingCookie: CookieSpec;

  constructor(
    @Inject(AUTH_CONFIG) private readonly config: AuthConfig,
    @Inject(GOOGLE_WEB_FLOW) private readonly flow: GoogleWebFlow | null,
    @Optional()
    @Inject(GOOGLE_NATIVE_FLOW)
    private readonly nativeFlow?: GoogleNativeFlow | null,
  ) {
    this.bindingCookie = config.secureCookies
      ? { name: "__Host-af_google_flow", path: "/" }
      : { name: "af_google_flow", path: GOOGLE_WEB_CALLBACK_PATH };
  }

  private enabledFlow(): GoogleWebFlow {
    if (!this.flow)
      throw authError(404, "NOT_FOUND", "Google sign-in is unavailable.");
    return this.flow;
  }

  @Post("start")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  @Header("Referrer-Policy", "no-referrer")
  async start(
    @Req() request: IncomingMessage,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    const flow = this.enabledFlow();
    if (
      request.headers.origin !== flow.config.webOrigin ||
      request.headers.authorization !== undefined
    ) {
      throw forbidden();
    }

    const { authorizationUrl, binding } = await this.limiter.run(
      request.socket.remoteAddress ?? "unknown",
      () => flow.start(),
    );
    response.setHeader(
      "Set-Cookie",
      serializeCookie(
        this.bindingCookie,
        binding,
        GOOGLE_ATTEMPT_TTL_SECONDS,
        this.config.secureCookies,
        "Lax",
      ),
    );
    return { data: { authorizationUrl } };
  }

  @Get("callback")
  @HttpCode(303)
  @Header("Cache-Control", "no-store")
  @Header("Referrer-Policy", "no-referrer")
  async callback(
    @Query() query: Record<string, unknown>,
    @Req() request: IncomingMessage,
    @Res({ passthrough: true }) response: ServerResponse,
  ): Promise<void> {
    if (request.method !== "GET")
      throw authError(
        405,
        "METHOD_NOT_ALLOWED",
        "Use GET for the Google callback.",
      );
    if (isNativeGoogleState(query.state)) {
      const destination = await this.nativeFlow?.complete({
        state: query.state,
        code: query.code,
        error: query.error,
      });
      if (!destination) throw invalidRequest();
      response.setHeader("Location", destination);
      return;
    }

    const flow = this.enabledFlow();
    const result = await flow.complete({
      binding: readCookie(request, this.bindingCookie, false),
      state: query.state,
      code: query.code,
      error: query.error,
    });
    const destination = new URL(flow.config.returnUrl);
    const cookies = [];
    if (result.kind !== "invalid-state") {
      cookies.push(
        serializeCookie(
          this.bindingCookie,
          "",
          0,
          this.config.secureCookies,
          "Lax",
        ),
      );
    }
    if (result.kind === "authenticated") {
      cookies.push(...sessionCookieHeaders(result.grant, this.config));
    } else {
      destination.searchParams.set("google", "failed");
    }
    if (cookies.length) response.setHeader("Set-Cookie", cookies);
    response.setHeader("Location", destination.href);
  }
}
