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
  goalCreateSchema,
  goalLinkCreateSchema,
  goalUpdateSchema,
  milestoneCreateSchema,
  milestoneUpdateSchema,
} from "@almostflow/contracts/goals";
import type { IncomingMessage, ServerResponse } from "node:http";
import { AUTH_CONFIG } from "../auth/controller.js";
import { invalidRequest, type AuthConfig } from "../auth/policy.js";
import { AuthenticatedRequests } from "../auth/requests.js";
import { AuthStore } from "../auth/store.js";
import {
  readPage,
  readVersion,
  recordId,
  requireExpectedOwner,
  requireJson,
} from "../execution/controller.js";
import { GoalStore, type GoalKey, type MilestonePage } from "./store.js";
import { GoalLinkStore } from "./link-store.js";

function milestonePage(query: Record<string, unknown>): MilestonePage {
  const { limit = "50", cursor } = query;
  if (
    Object.keys(query).some((key) => key !== "limit" && key !== "cursor") ||
    typeof limit !== "string" ||
    !/^(?:[1-9]|[1-9][0-9]|100)$/.test(limit)
  )
    throw invalidRequest();
  if (cursor === undefined) return { limit: Number(limit) };
  if (
    typeof cursor !== "string" ||
    !/^[1-9][0-9]{0,9}$/.test(cursor) ||
    Number(cursor) > 2_147_483_647
  )
    throw invalidRequest();
  return { limit: Number(limit), cursor: Number(cursor) };
}

function optionalVersion(request: IncomingMessage) {
  return request.headers["if-match"] === undefined
    ? undefined
    : readVersion(request);
}

@Controller("v1/goals")
export class GoalController {
  private readonly auth: AuthenticatedRequests;

  constructor(
    @Inject(AUTH_CONFIG) config: AuthConfig,
    authStore: AuthStore,
    private readonly goals: GoalStore,
    private readonly links: GoalLinkStore,
  ) {
    this.auth = new AuthenticatedRequests(config, authStore);
  }

  private async owner(request: IncomingMessage, mutation = false) {
    const { user } = await this.auth.authenticated(request, mutation);
    requireExpectedOwner(request, user.id);
    return user.id;
  }

  private async goal(
    request: IncomingMessage,
    id: string,
    mutation = false,
  ): Promise<GoalKey> {
    return [await this.owner(request, mutation), recordId(id)];
  }

  @Get()
  @Header("Cache-Control", "no-store")
  async listGoals(
    @Req() request: IncomingMessage,
    @Query() query: Record<string, unknown>,
  ) {
    return {
      data: await this.goals.listGoals(
        await this.owner(request),
        readPage(query),
      ),
    };
  }

  @Post()
  @Header("Cache-Control", "no-store")
  async createGoal(
    @Req() request: IncomingMessage,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    const owner = await this.owner(request, true);
    requireJson(request);
    const input = goalCreateSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    const { record, created } = await this.goals.createGoal(owner, input.data);
    response.statusCode = created ? 201 : 200;
    return { data: record };
  }

  @Get(":goalId")
  @Header("Cache-Control", "no-store")
  async getGoal(
    @Req() request: IncomingMessage,
    @Param("goalId") goalId: string,
  ) {
    return { data: await this.goals.getGoal(await this.goal(request, goalId)) };
  }

  @Patch(":goalId")
  @Header("Cache-Control", "no-store")
  async updateGoal(
    @Req() request: IncomingMessage,
    @Param("goalId") goalId: string,
    @Body() body: unknown,
  ) {
    const key = await this.goal(request, goalId, true);
    requireJson(request);
    const input = goalUpdateSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    return {
      data: await this.goals.update(
        "Goal",
        key,
        readVersion(request),
        input.data,
      ),
    };
  }

  @Delete(":goalId")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  async deleteGoal(
    @Req() request: IncomingMessage,
    @Param("goalId") goalId: string,
  ) {
    await this.goals.remove(
      "Goal",
      await this.goal(request, goalId, true),
      readVersion(request),
    );
  }

  @Post(":goalId/complete")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async completeGoal(
    @Req() request: IncomingMessage,
    @Param("goalId") goalId: string,
  ) {
    return {
      data: await this.goals.complete(
        "Goal",
        await this.goal(request, goalId, true),
        optionalVersion(request),
      ),
    };
  }

  @Get(":goalId/milestones")
  @Header("Cache-Control", "no-store")
  async listMilestones(
    @Req() request: IncomingMessage,
    @Param("goalId") goalId: string,
    @Query() query: Record<string, unknown>,
  ) {
    return {
      data: await this.goals.listMilestones(
        await this.goal(request, goalId),
        milestonePage(query),
      ),
    };
  }

  @Get(":goalId/links")
  @Header("Cache-Control", "no-store")
  async listLinks(
    @Req() request: IncomingMessage,
    @Param("goalId") goalId: string,
  ) {
    return {
      data: await this.links.progress(await this.goal(request, goalId)),
    };
  }

  @Post(":goalId/links")
  @Header("Cache-Control", "no-store")
  async createLink(
    @Req() request: IncomingMessage,
    @Param("goalId") goalId: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    const parent = await this.goal(request, goalId, true);
    requireJson(request);
    const input = goalLinkCreateSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    const { record, created } = await this.links.create(parent, input.data);
    response.statusCode = created ? 201 : 200;
    return { data: record };
  }

  @Delete(":goalId/links/:id")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  async deleteLink(
    @Req() request: IncomingMessage,
    @Param("goalId") goalId: string,
    @Param("id") id: string,
  ) {
    const parent = await this.goal(request, goalId, true);
    await this.links.remove([...parent, recordId(id)], readVersion(request));
  }

  @Post(":goalId/milestones")
  @Header("Cache-Control", "no-store")
  async createMilestone(
    @Req() request: IncomingMessage,
    @Param("goalId") goalId: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    const key = await this.goal(request, goalId, true);
    requireJson(request);
    const input = milestoneCreateSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    const { record, created } = await this.goals.createMilestone(
      key,
      input.data,
    );
    response.statusCode = created ? 201 : 200;
    return { data: record };
  }

  @Get(":goalId/milestones/:id")
  @Header("Cache-Control", "no-store")
  async getMilestone(
    @Req() request: IncomingMessage,
    @Param("goalId") goalId: string,
    @Param("id") id: string,
  ) {
    const parent = await this.goal(request, goalId);
    return { data: await this.goals.getMilestone([...parent, recordId(id)]) };
  }

  @Patch(":goalId/milestones/:id")
  @Header("Cache-Control", "no-store")
  async updateMilestone(
    @Req() request: IncomingMessage,
    @Param("goalId") goalId: string,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    const parent = await this.goal(request, goalId, true);
    requireJson(request);
    const input = milestoneUpdateSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    return {
      data: await this.goals.update(
        "GoalMilestone",
        [...parent, recordId(id)],
        readVersion(request),
        input.data,
      ),
    };
  }

  @Delete(":goalId/milestones/:id")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  async deleteMilestone(
    @Req() request: IncomingMessage,
    @Param("goalId") goalId: string,
    @Param("id") id: string,
  ) {
    const parent = await this.goal(request, goalId, true);
    await this.goals.remove(
      "GoalMilestone",
      [...parent, recordId(id)],
      readVersion(request),
    );
  }

  @Post(":goalId/milestones/:id/complete")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async completeMilestone(
    @Req() request: IncomingMessage,
    @Param("goalId") goalId: string,
    @Param("id") id: string,
  ) {
    const parent = await this.goal(request, goalId, true);
    return {
      data: await this.goals.complete(
        "GoalMilestone",
        [...parent, recordId(id)],
        optionalVersion(request),
      ),
    };
  }
}
