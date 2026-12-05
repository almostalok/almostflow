import { Controller, Get, Header, Inject, Req } from "@nestjs/common";
import type { TodayRecord } from "@almostflow/contracts/execution";
import type { IncomingMessage } from "node:http";
import type { Pool } from "pg";
import { AUTH_CONFIG } from "../auth/controller.js";
import type { AuthConfig } from "../auth/policy.js";
import { AuthenticatedRequests } from "../auth/requests.js";
import { AuthStore } from "../auth/store.js";
import { DATABASE_POOL, transaction } from "../database.js";
import { seriesLocalDay } from "./calendar-recurrence.js";
import { requireExpectedOwner } from "./controller.js";
import { readDailyPlan } from "./plans.js";
import { readDueTasks, readPlannedTasks } from "./store.js";

@Controller("v1/home")
export class TodayController {
  private readonly auth: AuthenticatedRequests;

  constructor(
    @Inject(AUTH_CONFIG) config: AuthConfig,
    authStore: AuthStore,
    @Inject(DATABASE_POOL) private readonly pool: Pool,
  ) {
    this.auth = new AuthenticatedRequests(config, authStore);
  }

  @Get("today")
  @Header("Cache-Control", "no-store")
  async get(@Req() request: IncomingMessage): Promise<{ data: TodayRecord }> {
    const { user } = await this.auth.authenticated(request);
    requireExpectedOwner(request, user.id);
    const timezone = user.timezone ?? "UTC";
    return transaction(this.pool, async (client) => {
      const day = seriesLocalDay(new Date(), timezone);
      const plan = await readDailyPlan(client, [user.id, day], true);
      const { dueTasks, hasMoreDueTasks } = await readDueTasks(
        client,
        user.id,
        day,
        timezone,
      );
      const plannedTasks = await readPlannedTasks(client, user.id, day);
      return {
        data: { day, timezone, plan, dueTasks, plannedTasks, hasMoreDueTasks },
      };
    });
  }
}
