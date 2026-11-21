import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import {
  analyticsPeriodSchema,
  analyticsRebuildSchema,
} from "@almostflow/contracts/analytics";
import { planDateSchema } from "@almostflow/contracts/execution";
import type { IncomingMessage } from "node:http";
import { AUTH_CONFIG } from "../auth/controller.js";
import { invalidRequest, type AuthConfig } from "../auth/policy.js";
import { AuthenticatedRequests } from "../auth/requests.js";
import { AuthStore } from "../auth/store.js";
import { seriesLocalDay } from "../execution/calendar-recurrence.js";
import { requireExpectedOwner, requireJson } from "../execution/controller.js";
import { AnalyticsStore } from "./store.js";

@Controller("v1/analytics")
export class AnalyticsController {
  private readonly auth: AuthenticatedRequests;

  constructor(
    @Inject(AUTH_CONFIG) config: AuthConfig,
    authStore: AuthStore,
    private readonly analytics: AnalyticsStore,
  ) {
    this.auth = new AuthenticatedRequests(config, authStore);
  }

  private async account(request: IncomingMessage, mutation = false) {
    const { user } = await this.auth.authenticated(request, mutation);
    requireExpectedOwner(request, user.id);
    return { owner: user.id, timezone: user.timezone ?? "UTC" };
  }

  @Get(":period")
  @Header("Cache-Control", "no-store")
  async report(
    @Req() request: IncomingMessage,
    @Param("period") period: string,
    @Query() query: Record<string, unknown>,
  ) {
    const account = await this.account(request);
    const selected = analyticsPeriodSchema.safeParse(period);
    const day = planDateSchema.optional().safeParse(query.day);
    if (
      !selected.success ||
      !day.success ||
      Object.keys(query).some((key) => key !== "day")
    )
      throw invalidRequest();
    return {
      data: await this.analytics.report({
        ...account,
        period: selected.data,
        day: day.data ?? seriesLocalDay(new Date(), account.timezone),
      }),
    };
  }

  @Post("rebuild")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async rebuild(@Req() request: IncomingMessage, @Body() body: unknown) {
    const account = await this.account(request, true);
    requireJson(request);
    const input = analyticsRebuildSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    return {
      data: await this.analytics.rebuild({ ...account, ...input.data }),
    };
  }
}
