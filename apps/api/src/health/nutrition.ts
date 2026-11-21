import { createHash } from "node:crypto";
import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpException,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import {
  foodCreateSchema,
  foodUpdateSchema,
  mealCreateSchema,
  nutrientFields,
  nutritionDayQuerySchema,
  type FoodHistory,
  type FoodRecord,
  type MealRecord,
  type Nutrients,
  type NutritionDayRecord,
} from "@almostflow/contracts/health";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Pool, PoolClient } from "pg";
import { AUTH_CONFIG } from "../auth/controller.js";
import {
  authError,
  invalidRequest,
  validSessionId,
  type AuthConfig,
} from "../auth/policy.js";
import { AuthenticatedRequests } from "../auth/requests.js";
import { AuthStore } from "../auth/store.js";
import { DATABASE_POOL, transaction } from "../database.js";
import {
  readVersion,
  requireExpectedOwner,
  requireJson,
} from "../execution/controller.js";

type DecimalNutrients = Record<keyof Nutrients, string>;
type BaseFields = Pick<
  FoodRecord,
  "id" | "title" | "servingDescription" | "version"
> &
  DecimalNutrients;
type FoodRow = BaseFields & { createdAt: Date; creationFingerprint: string };
type MealRow = BaseFields & {
  foodId: string;
  day: string;
  mealType: MealRecord["mealType"];
  servings: string;
  deletedAt: Date | null;
};
type Key = [string, string];

const maxMealsPerDay = 200;
const nutritionColumns = nutrientFields
  .map((field) => '"' + field + '"')
  .join(", ");
const snapshotColumns = '"title", "servingDescription", ' + nutritionColumns;
const foodColumns =
  '"id", "version", "createdAt", "creationFingerprint", ' + snapshotColumns;
const mealColumns =
  '"id", "version", "foodId", to_char("day", \'YYYY-MM-DD\') AS "day", "mealType", "servings", "deletedAt", ' +
  snapshotColumns;

function missing(detail: "Food" | "Meal") {
  return authError(404, "NOT_FOUND", detail + " not found.");
}
function conflict() {
  return authError(409, "CREATION_CONFLICT", "This ID is already in use.");
}
function verifyVersion(current: string, expected: string) {
  if (current !== expected) {
    throw new HttpException(
      {
        code: "VERSION_CONFLICT",
        message: "Record was updated.",
        details: { currentVersion: current },
      },
      409,
    );
  }
}

function nutrients(map: (field: keyof Nutrients) => number): Nutrients {
  return Object.fromEntries(
    nutrientFields.map((field) => [field, map(field)]),
  ) as Nutrients;
}

function snapshot(row: BaseFields): MealRecord["snapshot"] {
  return {
    title: row.title,
    servingDescription: row.servingDescription,
    nutrients: nutrients((field) => Number(row[field])),
  };
}
function foodRecord(row: FoodRow): FoodRecord {
  return { id: row.id, version: row.version, ...snapshot(row) };
}

// PostgreSQL returns these DECIMAL(…,3) columns as strings. Use exact thousandths
// for operands and millionths for products. The 200-portion cap keeps even worst-case
// daily totals (200 * 10^13) within JavaScript's safe integer range.
function thousandths(value: string): number {
  const [whole, fraction = ""] = value.split(".");
  return Number(whole) * 1000 + Number(fraction.padEnd(3, "0"));
}
function portion(row: MealRow) {
  const servings = thousandths(row.servings);
  const scaled = nutrients((field) => thousandths(row[field]) * servings);
  const result: MealRecord = {
    id: row.id,
    foodId: row.foodId,
    day: row.day,
    mealType: row.mealType,
    servings: servings / 1000,
    version: row.version,
    snapshot: snapshot(row),
    totals: nutrients((field) => scaled[field] / 1_000_000),
  };
  return { result, scaled };
}

function foodPage(query: Record<string, unknown>) {
  const { limit = "50", cursor } = query;
  if (
    Object.keys(query).some((key) => key !== "limit" && key !== "cursor") ||
    typeof limit !== "string" ||
    !/^(?:[1-9][0-9]?|100)$/.test(limit)
  ) {
    throw invalidRequest();
  }
  const page = {
    limit: Number(limit),
    date: null as string | null,
    id: null as string | null,
  };
  if (cursor === undefined) return page;
  if (typeof cursor !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(cursor))
    throw invalidRequest();
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    throw invalidRequest();
  }
  if (!Array.isArray(decoded) || decoded.length !== 2) throw invalidRequest();
  const [date, id] = decoded;
  if (
    typeof date !== "string" ||
    !/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z$/.test(date) ||
    date.startsWith("0000") ||
    !Number.isFinite(Date.parse(date)) ||
    new Date(date).toISOString() !== date ||
    typeof id !== "string" ||
    !validSessionId(id)
  )
    throw invalidRequest();
  return { ...page, date, id };
}

async function readMeal(client: PoolClient, key: Key) {
  const result = await client.query<MealRow>(
    `SELECT ${mealColumns} FROM "NutritionMeal" WHERE "userId" = $1 AND "id" = $2`,
    key,
  );
  return result.rows[0];
}

@Controller("v1/nutrition")
export class NutritionController {
  private readonly auth: AuthenticatedRequests;
  constructor(
    @Inject(AUTH_CONFIG) config: AuthConfig,
    authStore: AuthStore,
    @Inject(DATABASE_POOL) private readonly pool: Pool,
  ) {
    this.auth = new AuthenticatedRequests(config, authStore);
  }

  private async owner(
    request: IncomingMessage,
    mutation = false,
    json = mutation,
  ) {
    const { user } = await this.auth.authenticated(request, mutation);
    requireExpectedOwner(request, user.id);
    if (json) requireJson(request);
    return user.id;
  }

  @Get("foods")
  @Header("Cache-Control", "no-store")
  async foods(
    @Req() request: IncomingMessage,
    @Query() query: Record<string, unknown>,
  ): Promise<{ data: FoodHistory }> {
    const owner = await this.owner(request);
    const page = foodPage(query);
    const { rows } = await this.pool.query<FoodRow>(
      `SELECT ${foodColumns} FROM "NutritionFood"
       WHERE "userId" = $1 AND ($2::timestamptz IS NULL OR ("createdAt", "id") > ($2::timestamptz, $3::uuid))
       ORDER BY "createdAt", "id" LIMIT $4`,
      [owner, page.date, page.id, page.limit + 1],
    );
    const seen = rows.slice(0, page.limit);
    const last = seen.at(-1);
    const nextCursor =
      rows.length > page.limit && last
        ? Buffer.from(
            JSON.stringify([last.createdAt.toISOString(), last.id]),
          ).toString("base64url")
        : null;
    return { data: { items: seen.map(foodRecord), nextCursor } };
  }

  @Post("foods")
  @Header("Cache-Control", "no-store")
  async createFood(
    @Req() request: IncomingMessage,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    const owner = await this.owner(request, true);
    const input = foodCreateSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    const { id, title, servingDescription, nutrients: values } = input.data;
    const fields = [
      title,
      servingDescription,
      ...nutrientFields.map((field) => values[field]),
    ];
    const digest = createHash("sha256")
      .update(JSON.stringify(fields))
      .digest("hex");
    return transaction(this.pool, async (client) => {
      const key: Key = [owner, id];
      const created = await client.query<FoodRow>(
        `INSERT INTO "NutritionFood" ("userId", "id", "creationFingerprint", ${snapshotColumns})
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING RETURNING ${foodColumns}`,
        [...key, digest, ...fields],
      );
      if (created.rows[0]) return { data: foodRecord(created.rows[0]) };
      const existing = await client.query<FoodRow>(
        `SELECT ${foodColumns} FROM "NutritionFood" WHERE "userId" = $1 AND "id" = $2`,
        key,
      );
      const current = existing.rows[0];
      if (!current) throw missing("Food");
      if (current.creationFingerprint !== digest) throw conflict();
      response.statusCode = 200;
      return { data: foodRecord(current) };
    });
  }

  @Patch("foods/:id")
  @Header("Cache-Control", "no-store")
  async editFood(
    @Req() request: IncomingMessage,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    const owner = await this.owner(request, true);
    if (!validSessionId(id)) throw missing("Food");
    const expected = readVersion(request);
    const input = foodUpdateSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    return transaction(this.pool, async (client) => {
      const key: Key = [owner, id];
      const result = await client.query<FoodRow>(
        `SELECT ${foodColumns} FROM "NutritionFood" WHERE "userId" = $1 AND "id" = $2 FOR UPDATE`,
        key,
      );
      const current = result.rows[0];
      if (!current) throw missing("Food");
      verifyVersion(current.version, expected);
      const updated = { ...snapshot(current), ...input.data };
      const { rows } = await client.query<FoodRow>(
        `UPDATE "NutritionFood"
         SET "title"=$3, "servingDescription"=$4, "energyKcal"=$5, "proteinGrams"=$6,
             "carbsGrams"=$7, "fatGrams"=$8, "fiberGrams"=$9, "version"="version"+1
         WHERE "userId"=$1 AND "id"=$2 RETURNING ${foodColumns}`,
        [
          ...key,
          updated.title,
          updated.servingDescription,
          ...nutrientFields.map((field) => updated.nutrients[field]),
        ],
      );
      return { data: foodRecord(rows[0]) };
    });
  }

  @Get("meals")
  @Header("Cache-Control", "no-store")
  async meals(
    @Req() request: IncomingMessage,
    @Query() raw: Record<string, unknown>,
  ): Promise<{ data: NutritionDayRecord }> {
    const owner = await this.owner(request);
    const query = nutritionDayQuerySchema.safeParse(raw);
    if (!query.success) throw invalidRequest();
    const { day } = query.data;
    const { rows } = await this.pool.query<MealRow>(
      `SELECT ${mealColumns} FROM "NutritionMeal"
       WHERE "userId" = $1 AND "day" = $2 AND "deletedAt" IS NULL
       ORDER BY "mealType", "createdAt", "id"`,
      [owner, day],
    );
    const totals = nutrients(() => 0);
    const items = rows.map((row) => {
      const { result, scaled } = portion(row);
      for (const field of nutrientFields) totals[field] += scaled[field];
      return result;
    });
    return {
      data: {
        day,
        items,
        totals: nutrients((field) => totals[field] / 1_000_000),
      },
    };
  }

  @Post("meals")
  @Header("Cache-Control", "no-store")
  async createMeal(
    @Req() request: IncomingMessage,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    const owner = await this.owner(request, true);
    const input = mealCreateSchema.safeParse(body);
    if (!input.success) throw invalidRequest();
    const { id, foodId, day, mealType, servings } = input.data;
    return transaction(this.pool, async (client) => {
      const key: Key = [owner, id];
      // Serialize portion writes for this account so its per-day limit and ID claims hold under retry.
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        ["nutrition:" + owner],
      );
      const prior = await readMeal(client, key);
      if (prior) {
        if (prior.deletedAt) throw missing("Meal");
        if (
          prior.foodId !== foodId ||
          prior.day !== day ||
          prior.mealType !== mealType ||
          Number(prior.servings) !== servings
        )
          throw conflict();
        response.statusCode = 200;
        return { data: portion(prior).result };
      }
      const count = await client.query<{ count: number }>(
        'SELECT COUNT(*)::int AS count FROM "NutritionMeal" WHERE "userId" = $1 AND "day" = $2 AND "deletedAt" IS NULL',
        [owner, day],
      );
      if (count.rows[0].count >= maxMealsPerDay) {
        throw authError(
          409,
          "MEAL_LIMIT",
          "This day already has 200 food portions.",
        );
      }
      const food = await client.query<BaseFields>(
        `SELECT ${snapshotColumns} FROM "NutritionFood" WHERE "userId" = $1 AND "id" = $2 FOR SHARE`,
        [owner, foodId],
      );
      const saved = food.rows[0];
      if (!saved) throw missing("Food");
      const { rows } = await client.query<MealRow>(
        `INSERT INTO "NutritionMeal" ("userId", "id", "foodId", "day", "mealType", "servings", ${snapshotColumns})
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING ${mealColumns}`,
        [
          ...key,
          foodId,
          day,
          mealType,
          servings,
          saved.title,
          saved.servingDescription,
          ...nutrientFields.map((field) => saved[field]),
        ],
      );
      return { data: portion(rows[0]).result };
    });
  }

  @Delete("meals/:id")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  async removeMeal(
    @Req() request: IncomingMessage,
    @Param("id") id: string,
  ): Promise<void> {
    const owner = await this.owner(request, true, false);
    if (!validSessionId(id)) throw missing("Meal");
    const expected = readVersion(request);
    await transaction(this.pool, async (client) => {
      const key: Key = [owner, id];
      const { rows } = await client.query<
        Pick<MealRow, "version" | "deletedAt">
      >(
        'SELECT "version", "deletedAt" FROM "NutritionMeal" WHERE "userId"=$1 AND "id"=$2 FOR UPDATE',
        key,
      );
      const item = rows[0];
      if (!item) throw missing("Meal");
      if (item.deletedAt) {
        if (BigInt(item.version) === BigInt(expected) + 1n) return;
        throw missing("Meal");
      }
      verifyVersion(item.version, expected);
      await client.query(
        'UPDATE "NutritionMeal" SET "version"="version"+1, "deletedAt"=CURRENT_TIMESTAMP WHERE "userId"=$1 AND "id"=$2',
        key,
      );
    });
  }
}
