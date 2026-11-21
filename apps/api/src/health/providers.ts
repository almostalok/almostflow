import {
  Body,
  Controller,
  Get,
  Header,
  HttpException,
  Inject,
  Param,
  Put,
  Req,
} from "@nestjs/common";
import {
  healthProviderConsentSchema,
  healthProviderReadScopeSchema,
  healthProviderSchema,
  type HealthProvider,
  type HealthProviderCapabilities,
  type HealthProviderCapability,
  type HealthProviderConsent,
} from "@almostflow/contracts/health";
import type { IncomingMessage } from "node:http";
import type { Pool, PoolClient } from "pg";
import { AUTH_CONFIG } from "../auth/controller.js";
import {
  authError,
  invalidRequest,
  unauthorized,
  type AuthConfig,
} from "../auth/policy.js";
import { AuthenticatedRequests } from "../auth/requests.js";
import { AuthStore, type SessionRecord } from "../auth/store.js";
import { DATABASE_POOL, transaction } from "../database.js";
import { requireExpectedOwner, requireJson } from "../execution/controller.js";

export const HEALTH_PROVIDER_FIXTURES = Symbol("HEALTH_PROVIDER_FIXTURES");
const ecosystems = {
  APPLE_HEALTHKIT: "IOS",
  ANDROID_HEALTH_CONNECT: "ANDROID",
} as const;
type Platform = HealthProviderCapability["platform"];
type FixtureState = "AVAILABLE" | "UNAVAILABLE" | "DENIED";
type Fixtures = Partial<Record<HealthProvider, FixtureState>>;
type ConsentRow = HealthProviderConsent & { provider: HealthProvider };
const fields = '"provider", "version", "scopes"::text[] AS "scopes"';

export function readHealthProviderFixtures(env: NodeJS.ProcessEnv): Fixtures {
  if (env.NODE_ENV === "production") return {};
  const fixtures: Fixtures = {};
  for (const provider of healthProviderSchema.options) {
    const setting = `HEALTH_${provider}_FIXTURE`;
    if (env[setting] !== "true") continue;
    const state = env[setting + "_STATE"] ?? "AVAILABLE";
    if (
      state !== "AVAILABLE" &&
      state !== "UNAVAILABLE" &&
      !(provider === "ANDROID_HEALTH_CONNECT" && state === "DENIED")
    ) {
      throw new Error(`Invalid ${setting}_STATE.`);
    }
    fixtures[provider] = state;
  }
  return fixtures;
}

function capability(
  provider: HealthProvider,
  fixture: FixtureState | undefined,
  devicePlatform: Platform | null,
  consent: HealthProviderConsent = { version: "0", scopes: [] },
): HealthProviderCapability {
  const platform = ecosystems[provider];
  const availability = !fixture
    ? "DISABLED"
    : devicePlatform !== platform
      ? "PLATFORM_UNSUPPORTED"
      : fixture === "UNAVAILABLE"
        ? "FIXTURE_UNAVAILABLE"
        : "FIXTURE_AVAILABLE";
  const osReadPermission =
    provider === "APPLE_HEALTHKIT"
      ? "NOT_OBSERVABLE"
      : availability !== "FIXTURE_AVAILABLE"
        ? "NOT_CHECKED"
        : fixture === "DENIED"
          ? "FIXTURE_DENIED"
          : "RUNTIME_CHECK_REQUIRED";
  return {
    provider,
    platform,
    availability,
    osReadPermission,
    supportedReadScopes: [...healthProviderReadScopeSchema.options],
    importEnabled: false,
    consent: { version: consent.version, scopes: consent.scopes },
  };
}

async function devicePlatform(
  db: Pool | PoolClient,
  session: SessionRecord,
  lock: boolean,
): Promise<Platform | null> {
  if (session.platform !== "MOBILE") return null;
  const { rows } = await db.query<{ healthPlatform: Platform | null }>(
    `SELECT d."healthPlatform" FROM "Device" d
     JOIN "Session" s ON s."deviceId" = d."id" AND s."userId" = d."userId"
     WHERE d."userId" = $1 AND d."id" = $2 AND d."platform" = 'MOBILE'
       AND s."id" = $3 AND s."revokedAt" IS NULL AND s."expiresAt" > CURRENT_TIMESTAMP
     ${lock ? "FOR SHARE OF d, s" : ""}`,
    [session.userId, session.deviceId, session.id],
  );
  if (!rows[0]) throw unauthorized();
  return rows[0].healthPlatform;
}

function unavailable() {
  return authError(
    409,
    "HEALTH_PROVIDER_UNAVAILABLE",
    "Provider consent is unavailable on this device.",
  );
}

@Controller("v1/health/providers")
export class HealthProviderController {
  private readonly auth: AuthenticatedRequests;
  constructor(
    @Inject(AUTH_CONFIG) config: AuthConfig,
    authStore: AuthStore,
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    @Inject(HEALTH_PROVIDER_FIXTURES) private readonly fixtures: Fixtures,
  ) {
    this.auth = new AuthenticatedRequests(config, authStore);
  }

  @Get()
  @Header("Cache-Control", "no-store")
  async providers(
    @Req() request: IncomingMessage,
  ): Promise<{ data: HealthProviderCapabilities }> {
    const { session } = await this.auth.authenticated(request);
    requireExpectedOwner(request, session.userId);
    const platform = await devicePlatform(this.pool, session, false);
    const consent =
      session.platform === "MOBILE"
        ? await this.pool.query<ConsentRow>(
            `SELECT ${fields} FROM "HealthProviderConsent" WHERE "userId" = $1 AND "deviceId" = $2`,
            [session.userId, session.deviceId],
          )
        : { rows: [] };
    const providers = healthProviderSchema.options.map((provider) =>
      capability(
        provider,
        this.fixtures[provider],
        platform,
        consent.rows.find((row) => row.provider === provider),
      ),
    );
    return { data: { providers } };
  }

  @Put(":provider/consent")
  @Header("Cache-Control", "no-store")
  async putConsent(
    @Req() request: IncomingMessage,
    @Param("provider") value: string,
    @Body() body: unknown,
  ): Promise<{ data: HealthProviderCapability }> {
    const { session } = await this.auth.authenticated(request, true);
    requireExpectedOwner(request, session.userId);
    requireJson(request);
    const parsedProvider = healthProviderSchema.safeParse(value);
    const input = healthProviderConsentSchema.safeParse(body);
    if (!parsedProvider.success || !input.success) throw invalidRequest();
    if (session.platform !== "MOBILE") throw unavailable();
    const provider = parsedProvider.data;
    const fixture = this.fixtures[provider];
    const { version, scopes } = input.data;
    const ordered = healthProviderReadScopeSchema.options.filter((scope) =>
      scopes.includes(scope),
    );
    return transaction(this.pool, async (client) => {
      const platform = await devicePlatform(client, session, true);
      const current = capability(provider, fixture, platform);
      const key = [session.userId, session.deviceId, provider];
      const queryExisting = () =>
        client.query<ConsentRow>(
          `SELECT ${fields} FROM "HealthProviderConsent" WHERE "userId"=$1 AND "deviceId"=$2 AND "provider"=$3`,
          key,
        );
      if (ordered.length && current.availability !== "FIXTURE_AVAILABLE")
        throw unavailable();
      // Existing grants remain revocable by the same device even if availability changes.
      if (
        !ordered.length &&
        platform !== ecosystems[provider] &&
        !(await queryExisting()).rowCount
      )
        throw unavailable();

      const saved =
        version === "0"
          ? await client.query<ConsentRow>(
              `INSERT INTO "HealthProviderConsent" ("userId", "deviceId", "provider", "scopes")
             VALUES ($1,$2,$3,$4::"HealthProviderReadScope"[]) ON CONFLICT DO NOTHING RETURNING ${fields}`,
              [...key, ordered],
            )
          : await client.query<ConsentRow>(
              `UPDATE "HealthProviderConsent" SET "scopes"=$4::"HealthProviderReadScope"[],
                 "version"="version"+1, "updatedAt"=CURRENT_TIMESTAMP
             WHERE "userId"=$1 AND "deviceId"=$2 AND "provider"=$3 AND "version"=$5
             RETURNING ${fields}`,
              [...key, ordered, version],
            );
      if (!saved.rows[0]) {
        const existing = await queryExisting();
        throw new HttpException(
          {
            code: "VERSION_CONFLICT",
            message: "Consent was updated.",
            details: { currentVersion: existing.rows[0]?.version ?? "0" },
          },
          409,
        );
      }
      return { data: capability(provider, fixture, platform, saved.rows[0]) };
    });
  }
}
