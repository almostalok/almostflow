import { Controller, Get, Header, Inject, Req } from "@nestjs/common";
import type { TodayRecord } from "@almostflow/contracts/execution";
import type { IncomingMessage } from "node:http";
import type { Pool } from "pg";
import { AUTH_CONFIG } from "../auth/controller.js";
import type { AuthConfig } from "../auth/policy.js";
import { AuthenticatedRequests } from "../auth/requests.js";
import { AuthStore } from "../auth/store.js";
import { DATABASE_POOL, transaction } from "../database.js";
import { requireExpectedOwner } from "./controller.js";
import { readDailyPlan } from "./plans.js";
import { readDueTasks } from "./store.js";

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
      const date = await client.query<{ day: string }>(
        "SELECT to_char((CURRENT_TIMESTAMP AT TIME ZONE $1)::date, 'YYYY-MM-DD') AS day",
        [timezone],
      );
      const { day } = date.rows[0];
      const plan = await readDailyPlan(client, [user.id, day], true);
      const { dueTasks, hasMoreDueTasks } = await readDueTasks(
        client,
        user.id,
        day,
        timezone,
      );
      return { data: { day, timezone, plan, dueTasks, hasMoreDueTasks } };
    });
  }
}
