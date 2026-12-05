import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import {
  projectCreateSchema,
  projectUpdateSchema,
  taskCreateSchema,
  taskUpdateSchema,
  planDateSchema,
} from "@almostflow/contracts/execution";
import type { IncomingMessage, ServerResponse } from "node:http";
import { AUTH_CONFIG } from "../auth/controller.js";
import {
  authError,
  invalidRequest,
  validSessionId,
  type AuthConfig,
} from "../auth/policy.js";
import { AuthenticatedRequests } from "../auth/requests.js";
import { AuthStore } from "../auth/store.js";
import { ExecutionStore, type PageOptions } from "./store.js";

export function recordId(id: string): string {
  if (!validSessionId(id))
    throw authError(404, "NOT_FOUND", "Record not found.");
  return id;
}

export function requireJson(request: IncomingMessage): void {
  if (
    request.headers["content-type"]?.split(";")[0]?.trim().toLowerCase() !==
    "application/json"
  ) {
    throw invalidRequest();
  }
}

export function readVersion(request: IncomingMessage): string {
  const header = request.headers["if-match"];
  if (header === undefined)
    throw authError(428, "VERSION_REQUIRED", "If-Match version is required.");
  const value = header.match(/^"([1-9][0-9]{0,18})"$/)?.[1];
  if (!value || BigInt(value) > 9_223_372_036_854_775_807n)
    throw invalidRequest();
  return value;
}

export function readPage(query: Record<string, unknown>): PageOptions {
  const { limit = "50", cursor } = query;
  if (
    Object.keys(query).some((key) => key !== "limit" && key !== "cursor") ||
    typeof limit !== "string" ||
    !/^(?:[1-9]|[1-9][0-9]|100)$/.test(limit)
  ) {
    throw invalidRequest();
  }
  const options = { limit: Number(limit) };
  if (cursor === undefined) return options;
  if (typeof cursor !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(cursor))
    throw invalidRequest();
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    throw invalidRequest();
  }
  if (!Array.isArray(decoded) || decoded.length !== 2) throw invalidRequest();
  const [createdAt, id] = decoded;
  if (
    typeof createdAt !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(createdAt) ||
    !Number.isFinite(Date.parse(createdAt)) ||
    new Date(createdAt).toISOString() !== createdAt ||
    typeof id !== "string" ||
    !validSessionId(id)
  )
    throw invalidRequest();
  return { ...options, cursor: { createdAt, id } };
}

@Controller("v1/projects")
export class ProjectController {
  private readonly auth: AuthenticatedRequests;

  constructor(
    @Inject(AUTH_CONFIG) config: AuthConfig,
    authStore: AuthStore,
    private readonly store: ExecutionStore,
  ) {
    this.auth = new AuthenticatedRequests(config, authStore);
  }

  @Get()
  @Header("Cache-Control", "no-store")
  async list(
    @Req() request: IncomingMessage,
    @Query() query: Record<string, unknown>,
  ) {
    const { user } = await this.auth.authenticated(request);
    requireExpectedOwner(request, user.id);
    return { data: await this.store.list("Project", user.id, readPage(query)) };
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  async get(@Req() request: IncomingMessage, @Param("id") id: string) {
    const { user } = await this.auth.authenticated(request);
    requireExpectedOwner(request, user.id);
    return { data: await this.store.get("Project", user.id, recordId(id)) };
  }

  @Post()
  @Header("Cache-Control", "no-store")
  async create(
    @Req() request: IncomingMessage,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    const { user } = await this.auth.authenticated(request, true);
    requireExpectedOwner(request, user.id);
    requireJson(request);
    const input = projectCreateSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    const { record, created } = await this.store.createProject(
      user.id,
      input.data,
    );
    response.statusCode = created ? 201 : 200;
    return { data: record };
  }

  @Patch(":id")
  @Header("Cache-Control", "no-store")
  async update(
    @Req() request: IncomingMessage,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    const { user } = await this.auth.authenticated(request, true);
    requireExpectedOwner(request, user.id);
    requireJson(request);
    const input = projectUpdateSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    const record = await this.store.updateProject(
      user.id,
      recordId(id),
      readVersion(request),
      input.data,
    );
    return { data: record };
  }

  @Delete(":id")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  async remove(@Req() request: IncomingMessage, @Param("id") id: string) {
    const { user } = await this.auth.authenticated(request, true);
    requireExpectedOwner(request, user.id);
    await this.store.delete(
      "Project",
      user.id,
      recordId(id),
      readVersion(request),
    );
  }
}

export function requireExpectedOwner(request: IncomingMessage, userId: string) {
  const owner = request.headers["x-almostflow-account"];
  if (owner !== undefined && owner !== userId)
    throw authError(
      409,
      "ACCOUNT_CHANGED",
      "This change belongs to another account.",
    );
}

@Controller("v1/tasks")
export class TaskController {
  private readonly auth: AuthenticatedRequests;

  constructor(
    @Inject(AUTH_CONFIG) config: AuthConfig,
    authStore: AuthStore,
    private readonly store: ExecutionStore,
  ) {
    this.auth = new AuthenticatedRequests(config, authStore);
  }

  @Get()
  @Header("Cache-Control", "no-store")
  async list(
    @Req() request: IncomingMessage,
    @Query() query: Record<string, unknown>,
  ) {
    const { user } = await this.auth.authenticated(request);
    requireExpectedOwner(request, user.id);
    const { planned, ...page } = query;
    const day = planDateSchema.optional().safeParse(planned);
    if (planned !== "inbox" && !day.success) throw invalidRequest();
    const options = {
      ...readPage(page),
      planned: planned === "inbox" ? planned : day.data,
    };
    return { data: await this.store.list("Task", user.id, options) };
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  async get(@Req() request: IncomingMessage, @Param("id") id: string) {
    const { user } = await this.auth.authenticated(request);
    requireExpectedOwner(request, user.id);
    return { data: await this.store.get("Task", user.id, recordId(id)) };
  }

  @Post()
  @Header("Cache-Control", "no-store")
  async create(
    @Req() request: IncomingMessage,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    const { user } = await this.auth.authenticated(request, true);
    requireExpectedOwner(request, user.id);
    requireJson(request);
    const input = taskCreateSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    const { record, created } = await this.store.createTask(
      user.id,
      input.data,
    );
    response.statusCode = created ? 201 : 200;
    return { data: record };
  }

  @Patch(":id")
  @Header("Cache-Control", "no-store")
  async update(
    @Req() request: IncomingMessage,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    const { user } = await this.auth.authenticated(request, true);
    requireExpectedOwner(request, user.id);
    requireJson(request);
    const input = taskUpdateSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    const record = await this.store.updateTask(
      user.id,
      recordId(id),
      readVersion(request),
      input.data,
    );
    return { data: record };
  }

  @Delete(":id")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  async remove(@Req() request: IncomingMessage, @Param("id") id: string) {
    const { user } = await this.auth.authenticated(request, true);
    requireExpectedOwner(request, user.id);
    await this.store.delete(
      "Task",
      user.id,
      recordId(id),
      readVersion(request),
    );
  }

  @Post(":id/complete")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async complete(@Req() request: IncomingMessage, @Param("id") id: string) {
    const { user } = await this.auth.authenticated(request, true);
    requireExpectedOwner(request, user.id);
    return { data: await this.store.complete(user.id, recordId(id)) };
  }
}
