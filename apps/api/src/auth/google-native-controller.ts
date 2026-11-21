import {
  Body,
  Controller,
  Header,
  HttpCode,
  Inject,
  Post,
  Req,
} from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { AUTH_CONFIG } from "./controller.js";
import {
  isNativePlatform,
  validCodeVerifier,
  type GoogleNativeFlow,
} from "./google-native.js";
import {
  AuthAttemptLimiter,
  authError,
  forbidden,
  invalidRequest,
  issueAccessToken,
  unauthorized,
  validRefreshToken,
  type AuthConfig,
} from "./policy.js";

export const GOOGLE_NATIVE_FLOW = Symbol("GOOGLE_NATIVE_FLOW");

function nativeBody(
  request: IncomingMessage,
  body: unknown,
): Record<string, unknown> {
  if (
    request.headers.origin !== undefined ||
    request.headers.cookie !== undefined ||
    request.headers.authorization !== undefined
  )
    throw forbidden();
  if (
    request.headers["content-type"]?.split(";")[0]?.trim().toLowerCase() !==
      "application/json" ||
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.keys(body).length !== 3
  )
    throw invalidRequest();
  return body as Record<string, unknown>;
}

@Controller("v1/auth/google/native")
export class GoogleNativeController {
  private readonly limiter = new AuthAttemptLimiter();

  constructor(
    @Inject(AUTH_CONFIG) private readonly config: AuthConfig,
    @Inject(GOOGLE_NATIVE_FLOW) private readonly flow: GoogleNativeFlow | null,
  ) {}

  private enabledFlow(platform: unknown): GoogleNativeFlow {
    if (!isNativePlatform(platform)) throw invalidRequest();
    if (!this.flow?.supports(platform))
      throw authError(404, "NOT_FOUND", "Google sign-in is unavailable.");
    return this.flow;
  }

  @Post("start")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async start(@Req() request: IncomingMessage, @Body() body: unknown) {
    const { platform, codeChallenge, clientState } = nativeBody(request, body);
    if (
      !isNativePlatform(platform) ||
      !validRefreshToken(codeChallenge) ||
      !validRefreshToken(clientState)
    )
      throw invalidRequest();
    const flow = this.enabledFlow(platform);
    const authorizationUrl = await this.limiter.run(
      request.socket.remoteAddress ?? "unknown",
      () => flow.start(platform, codeChallenge, clientState),
    );
    return { data: { authorizationUrl } };
  }

  @Post("redeem")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async redeem(@Req() request: IncomingMessage, @Body() body: unknown) {
    const { platform, code, codeVerifier } = nativeBody(request, body);
    if (
      !isNativePlatform(platform) ||
      !validRefreshToken(code) ||
      !validCodeVerifier(codeVerifier)
    )
      throw invalidRequest();
    const flow = this.enabledFlow(platform);
    const grant = await this.limiter.run(
      request.socket.remoteAddress ?? "unknown",
      () => flow.redeem(platform, code, codeVerifier),
    );
    if (!grant) throw unauthorized();
    const { session, user, now, refreshToken } = grant;
    const accessToken = issueAccessToken(
      session.id,
      now,
      session.expiresAt,
      this.config.accessSecret,
    ).token;
    return { data: { user, accessToken, refreshToken } };
  }
}
