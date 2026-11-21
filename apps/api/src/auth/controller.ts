import { randomUUID } from "node:crypto";
import { hash, verify } from "@node-rs/argon2";
import {
  ArgumentsHost,
  Body,
  Catch,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpException,
  Inject,
  Param,
  Post,
  Req,
  Res,
  type ExceptionFilter,
} from "@nestjs/common";
import {
  loginRequestSchema,
  registerRequestSchema,
} from "@almostflow/contracts";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  type AuthConfig,
  argonOptions,
  dummyVerifier,
  forbidden,
  invalidRequest,
  issueAccessToken,
  notFound,
  PasswordLimiter,
  unauthorized,
  validRefreshToken,
  validSessionId,
  verifyAccessToken,
} from "./policy.js";
import {
  AuthStore,
  type Channel,
  type SessionGrant,
  sessionChannel,
} from "./store.js";

export const AUTH_CONFIG = Symbol("AUTH_CONFIG");

@Catch()
export class AuthErrorFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<ServerResponse>();
    const status =
      exception instanceof HttpException ? exception.getStatus() : 500;
    const result =
      exception instanceof HttpException ? exception.getResponse() : undefined;
    const known =
      result &&
      typeof result === "object" &&
      "code" in result &&
      "message" in result;
    const error = known
      ? { code: result.code, message: result.message }
      : {
          code: status >= 500 ? "INTERNAL_ERROR" : "HTTP_ERROR",
          message:
            status >= 500
              ? "Request temporarily unavailable."
              : "Request could not be processed.",
        };
    const requestId = randomUUID();
    if (status >= 500)
      console.error("Authentication request failed.", requestId);
    response.writeHead(status, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "X-Request-Id": requestId,
    });
    response.end(JSON.stringify({ error: { ...error, requestId } }));
  }
}

interface CookieSpec {
  name: string;
  path: string;
}

function readCookie(
  request: IncomingMessage,
  { name }: CookieSpec,
): string | undefined {
  const matches =
    request.headers.cookie
      ?.split(";")
      .map((part) => part.trim())
      .filter((part) => part.startsWith(`${name}=`)) ?? [];
  if (matches.length > 1) throw unauthorized();
  return matches[0]?.slice(name.length + 1);
}

function requireJson(request: IncomingMessage): void {
  if (
    request.headers["content-type"]?.split(";")[0]?.trim().toLowerCase() !==
    "application/json"
  ) {
    throw invalidRequest();
  }
}

function refreshBodyToken(body: unknown): unknown {
  if (
    !body ||
    typeof body !== "object" ||
    Object.keys(body).length !== 1 ||
    !("refreshToken" in body)
  )
    return;
  return body.refreshToken;
}

@Controller("v1")
export class AuthController {
  private readonly limiter = new PasswordLimiter();
  private readonly accessCookie: CookieSpec;
  private readonly refreshCookie: CookieSpec;

  constructor(
    @Inject(AUTH_CONFIG) private readonly config: AuthConfig,
    private readonly store: AuthStore,
  ) {
    this.accessCookie = config.secureCookies
      ? { name: "__Host-af_access", path: "/" }
      : { name: "af_access", path: "/v1" };
    this.refreshCookie = config.secureCookies
      ? { name: "__Host-af_refresh", path: "/" }
      : { name: "af_refresh", path: "/v1/auth" };
  }

  private hasApprovedOrigin(request: IncomingMessage): boolean {
    const { origin } = request.headers;
    return origin !== undefined && this.config.webOrigins.includes(origin);
  }

  private hasAuthCookie(request: IncomingMessage): boolean {
    return (
      readCookie(request, this.accessCookie) !== undefined ||
      readCookie(request, this.refreshCookie) !== undefined
    );
  }

  private enforceChannel(request: IncomingMessage, channel: Channel): void {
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

  private serializeCookie(
    cookie: CookieSpec,
    value: string,
    maxAge: number,
  ): string {
    const secure = this.config.secureCookies ? "; Secure" : "";
    return `${cookie.name}=${value}; HttpOnly; SameSite=Strict; Path=${cookie.path}; Max-Age=${maxAge}${secure}`;
  }

  private clearCookies(response: ServerResponse): void {
    response.setHeader("Set-Cookie", [
      this.serializeCookie(this.accessCookie, "", 0),
      this.serializeCookie(this.refreshCookie, "", 0),
    ]);
  }

  private grant(
    sessionGrant: SessionGrant,
    channel: Channel,
    response: ServerResponse,
  ) {
    const { session, user, now, refreshToken } = sessionGrant;
    const access = issueAccessToken(
      session.id,
      now,
      session.expiresAt,
      this.config.accessSecret,
    );
    if (channel === "native")
      return { data: { user, accessToken: access.token, refreshToken } };
    response.setHeader("Set-Cookie", [
      this.serializeCookie(
        this.accessCookie,
        access.token,
        Math.max(0, access.expiresAt - Math.floor(now.getTime() / 1000)),
      ),
      this.serializeCookie(
        this.refreshCookie,
        refreshToken,
        Math.max(
          0,
          Math.floor((session.expiresAt.getTime() - now.getTime()) / 1000),
        ),
      ),
    ]);
    return { data: { user } };
  }

  @Post("auth/register")
  @Header("Cache-Control", "no-store")
  async register(
    @Body() body: unknown,
    @Req() request: IncomingMessage,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    requireJson(request);
    const parsed = registerRequestSchema.safeParse(body);
    if (!parsed.success) throw invalidRequest();
    const input = parsed.data;
    const channel = sessionChannel(input.device.platform);
    this.enforceChannel(request, channel);
    const grant = await this.limiter.run(
      request.socket.remoteAddress ?? "unknown",
      async () => {
        const verifier = await hash(input.password, argonOptions);
        return this.store.register(input, verifier);
      },
    );
    if (!grant) throw unauthorized();
    return this.grant(grant, channel, response);
  }

  @Post("auth/login")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async login(
    @Body() body: unknown,
    @Req() request: IncomingMessage,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    requireJson(request);
    const parsed = loginRequestSchema.safeParse(body);
    if (!parsed.success) throw invalidRequest();
    const input = parsed.data;
    const channel = sessionChannel(input.device.platform);
    this.enforceChannel(request, channel);
    const grant = await this.limiter.run(
      request.socket.remoteAddress ?? "unknown",
      async () => {
        const user = await this.store.findPassword(input.email);
        const verified = await verify(
          user?.passwordHash ?? dummyVerifier,
          input.password,
        );
        if (verified && user?.passwordHash)
          return this.store.createLogin(user, input.device);
      },
    );
    if (!grant) throw unauthorized();
    return this.grant(grant, channel, response);
  }

  @Post("auth/refresh")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async refresh(
    @Body() body: unknown,
    @Req() request: IncomingMessage,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    const channel =
      request.headers.origin !== undefined || this.hasAuthCookie(request)
        ? "web"
        : "native";
    this.enforceChannel(request, channel);
    if (channel === "native") requireJson(request);
    const token =
      channel === "web"
        ? readCookie(request, this.refreshCookie)
        : refreshBodyToken(body);
    if (!validRefreshToken(token)) throw unauthorized();
    const grant = await this.store.refresh(token, channel);
    if (!grant) throw unauthorized();
    return this.grant(grant, channel, response);
  }

  private async authenticated(request: IncomingMessage, mutation = false) {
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

  @Get("me")
  @Header("Cache-Control", "no-store")
  async me(@Req() request: IncomingMessage) {
    const { user } = await this.authenticated(request);
    return { data: user };
  }

  @Get("auth/sessions")
  @Header("Cache-Control", "no-store")
  async sessions(@Req() request: IncomingMessage) {
    const { session } = await this.authenticated(request);
    return { data: await this.store.listSessions(session.userId, session.id) };
  }

  @Delete("auth/sessions/:id")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  async revoke(
    @Param("id") id: string,
    @Req() request: IncomingMessage,
    @Res({ passthrough: true }) response: ServerResponse,
  ): Promise<void> {
    const { session, channel } = await this.authenticated(request, true);
    if (!validSessionId(id) || !(await this.store.revoke(id, session.userId)))
      throw notFound();
    if (channel === "web" && id.toLowerCase() === session.id)
      this.clearCookies(response);
  }

  @Post("auth/logout")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  async logout(
    @Req() request: IncomingMessage,
    @Res({ passthrough: true }) response: ServerResponse,
  ): Promise<void> {
    const { session, channel } = await this.authenticated(request, true);
    await this.store.revoke(session.id, session.userId);
    if (channel === "web") this.clearCookies(response);
  }
}
