import { randomUUID } from "node:crypto";
import type {
  RegisterRequest,
  LoginRequest,
  SessionSummary,
  ProfileUpdate,
} from "@almostflow/contracts";
import { Pool, type PoolClient } from "pg";
import {
  digestRefresh,
  newRefreshToken,
  SESSION_TTL_SECONDS,
} from "./policy.js";

export type Channel = "web" | "native";
type Device = LoginRequest["device"];
type Platform = Device["platform"];
export type NativePlatform = Exclude<Platform, "WEB">;

export interface UserProfile {
  id: string;
  email: string;
  displayName: string | null;
  timezone: string | null;
  onboardingCompletedAt: Date | null;
  emailVerifiedAt: Date | null;
}

interface PasswordRecord extends UserProfile {
  passwordHash: string | null;
}

export interface SessionRecord {
  id: string;
  userId: string;
  deviceId: string;
  platform: Platform;
  expiresAt: Date;
}

export interface SessionGrant {
  session: SessionRecord;
  user: UserProfile;
  refreshToken: string;
  now: Date;
}

interface SessionRow extends SessionRecord {
  revokedAt: Date | null;
}

export function sessionChannel(platform: Platform): Channel {
  return platform === "WEB" ? "web" : "native";
}

function profile(user: UserProfile): UserProfile {
  const {
    id,
    email,
    displayName,
    emailVerifiedAt,
    timezone,
    onboardingCompletedAt,
  } = user;
  return {
    id,
    email,
    displayName,
    emailVerifiedAt,
    timezone,
    onboardingCompletedAt,
  };
}

export class AuthStore {
  private readonly pool: Pool;
  private googleSweepAfter = 0;
  private nativeGoogleSweepAfter = 0;

  constructor(databaseUrl: string) {
    // Prisma owns schema and migrations. pg exposes PostgreSQL row locks directly.
    this.pool = new Pool({
      connectionString: databaseUrl,
      connectionTimeoutMillis: 3000,
    });
    this.pool.on("error", () =>
      console.error(
        "An idle authentication database connection was interrupted.",
      ),
    );
  }

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }

  private async transaction<T>(
    operation: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    const client = await this.pool.connect();
    try {
      // Each AFTER-lock read must get a fresh snapshot of credential state.
      await client.query("BEGIN ISOLATION LEVEL READ COMMITTED");
      const result = await operation(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async findPassword(email: string): Promise<PasswordRecord | undefined> {
    const result = await this.pool.query<PasswordRecord>(
      'SELECT "id", "email", "displayName", "emailVerifiedAt", "timezone", "onboardingCompletedAt", "passwordHash" FROM "User" WHERE "email" = $1',
      [email],
    );
    return result.rows[0];
  }

  async register(
    input: RegisterRequest,
    passwordHash: string,
  ): Promise<SessionGrant | undefined> {
    return this.transaction(async (client) => {
      const created = await client.query<UserProfile>(
        `INSERT INTO "User" ("id", "email", "passwordHash", "updatedAt")
         VALUES ($1, $2, $3, CURRENT_TIMESTAMP)
         ON CONFLICT ("email") DO NOTHING
         RETURNING "id", "email", "displayName", "emailVerifiedAt", "timezone", "onboardingCompletedAt"`,
        [randomUUID(), input.email, passwordHash],
      );
      const user = created.rows[0];
      if (user) return this.createSession(client, user, input.device);
    });
  }

  async createLogin(
    user: PasswordRecord,
    device: Device,
  ): Promise<SessionGrant | undefined> {
    return this.transaction(async (client) => {
      // Recheck the verifier inside the session transaction after hashing.
      const current = await client.query(
        'SELECT "id" FROM "User" WHERE "id" = $1 AND "passwordHash" = $2 FOR SHARE',
        [user.id, user.passwordHash],
      );
      if (current.rowCount)
        return this.createSession(client, profile(user), device);
    });
  }

  async createGoogleWebAttempt(input: {
    stateDigest: string;
    bindingDigest: string;
    nonce: string;
    codeVerifier: string;
    ttlSeconds: number;
  }): Promise<void> {
    const now = Date.now();
    if (now >= this.googleSweepAfter) {
      this.googleSweepAfter = now + 60_000;
      await this.pool.query(
        'DELETE FROM "GoogleWebAttempt" WHERE "expiresAt" <= CURRENT_TIMESTAMP',
      );
    }
    await this.pool.query(
      `INSERT INTO "GoogleWebAttempt" ("stateDigest", "bindingDigest", "nonce", "codeVerifier", "expiresAt")
       VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP + $5::integer * INTERVAL '1 second')`,
      [
        input.stateDigest,
        input.bindingDigest,
        input.nonce,
        input.codeVerifier,
        input.ttlSeconds,
      ],
    );
  }

  async consumeGoogleWebAttempt(stateDigest: string, bindingDigest: string) {
    const result = await this.pool.query<{
      nonce: string;
      codeVerifier: string;
    }>(
      `DELETE FROM "GoogleWebAttempt"
       WHERE "stateDigest" = $1 AND "bindingDigest" = $2 AND "expiresAt" > CURRENT_TIMESTAMP
       RETURNING "nonce", "codeVerifier"`,
      [stateDigest, bindingDigest],
    );
    return result.rows[0];
  }

  async createGoogleNativeAttempt(input: {
    stateDigest: string;
    platform: NativePlatform;
    clientState: string;
    clientChallenge: string;
    nonce: string;
    codeVerifier: string;
    ttlSeconds: number;
  }): Promise<void> {
    const now = Date.now();
    if (now >= this.nativeGoogleSweepAfter) {
      this.nativeGoogleSweepAfter = now + 60_000;
      await this.pool.query(
        'DELETE FROM "GoogleNativeAttempt" WHERE "expiresAt" <= CURRENT_TIMESTAMP',
      );
      await this.pool.query(
        'DELETE FROM "GoogleNativeExchange" WHERE "expiresAt" <= CURRENT_TIMESTAMP',
      );
    }
    await this.pool.query(
      `INSERT INTO "GoogleNativeAttempt" ("stateDigest", "platform", "clientState", "clientChallenge", "nonce", "codeVerifier", "expiresAt")
       VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP + $7::integer * INTERVAL '1 second')`,
      [
        input.stateDigest,
        input.platform,
        input.clientState,
        input.clientChallenge,
        input.nonce,
        input.codeVerifier,
        input.ttlSeconds,
      ],
    );
  }

  async consumeGoogleNativeAttempt(stateDigest: string) {
    const result = await this.pool.query<{
      platform: NativePlatform;
      clientState: string;
      clientChallenge: string;
      nonce: string;
      codeVerifier: string;
    }>(
      `DELETE FROM "GoogleNativeAttempt"
       WHERE "stateDigest" = $1 AND "expiresAt" > CURRENT_TIMESTAMP
       RETURNING "platform", "clientState", "clientChallenge", "nonce", "codeVerifier"`,
      [stateDigest],
    );
    return result.rows[0];
  }

  async createGoogleNativeExchange(input: {
    codeDigest: string;
    platform: NativePlatform;
    clientChallenge: string;
    subject: string;
    email: string;
    ttlSeconds: number;
  }): Promise<void> {
    await this.pool.query(
      `INSERT INTO "GoogleNativeExchange" ("codeDigest", "platform", "clientChallenge", "subject", "email", "expiresAt")
       VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP + $6::integer * INTERVAL '1 second')`,
      [
        input.codeDigest,
        input.platform,
        input.clientChallenge,
        input.subject,
        input.email,
        input.ttlSeconds,
      ],
    );
  }

  async redeemGoogleNativeExchange(
    codeDigest: string,
    platform: NativePlatform,
    clientChallenge: string,
  ): Promise<SessionGrant | undefined> {
    return this.transaction(async (client) => {
      const result = await client.query<{ subject: string; email: string }>(
        `DELETE FROM "GoogleNativeExchange"
         WHERE "codeDigest" = $1 AND "platform" = $2 AND "clientChallenge" = $3 AND "expiresAt" > CURRENT_TIMESTAMP
         RETURNING "subject", "email"`,
        [codeDigest, platform, clientChallenge],
      );
      const exchange = result.rows[0];
      if (exchange)
        return this.createGoogleSession(
          client,
          exchange.subject,
          exchange.email,
          { platform },
        );
    });
  }

  async createGoogleLogin(
    subject: string,
    email: string,
  ): Promise<SessionGrant | undefined> {
    return this.transaction((client) =>
      this.createGoogleSession(client, subject, email, { platform: "WEB" }),
    );
  }

  private async createGoogleSession(
    client: PoolClient,
    subject: string,
    email: string,
    device: Device,
  ): Promise<SessionGrant | undefined> {
    // Serialize first sign-in for a subject before deciding whether it needs an account.
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
      ["google:" + subject],
    );
    const linked = await client.query<UserProfile>(
      `SELECT u."id", u."email", u."displayName", u."emailVerifiedAt", u."timezone", u."onboardingCompletedAt"
         FROM "AuthIdentity" i JOIN "User" u ON u."id" = i."userId"
         WHERE i."provider" = 'GOOGLE' AND i."providerSubject" = $1`,
      [subject],
    );
    const existing = linked.rows[0];
    if (existing) return this.createSession(client, existing, device);

    const created = await client.query<UserProfile>(
      `INSERT INTO "User" ("id", "email", "emailVerifiedAt", "updatedAt")
         VALUES ($1, $2, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
         ON CONFLICT ("email") DO NOTHING
         RETURNING "id", "email", "displayName", "emailVerifiedAt", "timezone", "onboardingCompletedAt"`,
      [randomUUID(), email],
    );
    const user = created.rows[0];
    if (!user) return; // Existing email requires authenticated linking in a separate flow.
    await client.query(
      `INSERT INTO "AuthIdentity" ("id", "userId", "provider", "providerSubject")
         VALUES ($1, $2, 'GOOGLE', $3)`,
      [randomUUID(), user.id, subject],
    );
    return this.createSession(client, user, device);
  }

  private async createSession(
    client: PoolClient,
    user: UserProfile,
    device: Device,
  ): Promise<SessionGrant> {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + SESSION_TTL_SECONDS * 1000);
    const session: SessionRecord = {
      id: randomUUID(),
      userId: user.id,
      deviceId: randomUUID(),
      platform: device.platform,
      expiresAt,
    };
    await client.query(
      `INSERT INTO "Device" ("id", "userId", "platform", "name")
       VALUES ($1, $2, $3, $4)`,
      [session.deviceId, session.userId, device.platform, device.name ?? null],
    );
    await client.query(
      'INSERT INTO "Session" ("id", "deviceId", "userId", "expiresAt") VALUES ($1, $2, $3, $4)',
      [session.id, session.deviceId, session.userId, expiresAt],
    );
    const refreshToken = await this.insertRefresh(client, session);
    return { session, user, refreshToken, now };
  }

  private async insertRefresh(
    client: PoolClient,
    session: SessionRecord,
  ): Promise<string> {
    const token = newRefreshToken();
    await client.query(
      'INSERT INTO "RefreshCredential" ("id", "sessionId", "digest", "expiresAt") VALUES ($1, $2, $3, $4)',
      [randomUUID(), session.id, digestRefresh(token), session.expiresAt],
    );
    return token;
  }

  async refresh(
    token: string,
    channel: Channel,
  ): Promise<SessionGrant | undefined> {
    return this.transaction(async (client) => {
      const digest = digestRefresh(token);
      const lookup = await client.query<{ sessionId: string }>(
        'SELECT "sessionId" FROM "RefreshCredential" WHERE "digest" = $1',
        [digest],
      );
      if (!lookup.rows[0]) return;

      // Every refresh and revocation is serialized by the session row.
      const locked = await client.query<SessionRow>(
        `SELECT s."id", s."userId", s."deviceId", s."expiresAt", s."revokedAt", d."platform"
         FROM "Session" s JOIN "Device" d ON d."id" = s."deviceId" AND d."userId" = s."userId"
         WHERE s."id" = $1
         FOR UPDATE OF s`,
        [lookup.rows[0].sessionId],
      );
      const session = locked.rows[0];
      const now = new Date();
      if (
        !session ||
        session.revokedAt ||
        session.expiresAt <= now ||
        sessionChannel(session.platform) !== channel
      )
        return;

      const credential = await client.query<{
        usedAt: Date | null;
        expiresAt: Date;
      }>(
        'SELECT "usedAt", "expiresAt" FROM "RefreshCredential" WHERE "sessionId" = $1 AND "digest" = $2',
        [session.id, digest],
      );
      const persisted = credential.rows[0];
      if (!persisted) return;
      if (persisted.usedAt) {
        await client.query(
          'UPDATE "Session" SET "revokedAt" = $2 WHERE "id" = $1',
          [session.id, now],
        );
        return; // Commit the revocation, then reject the caller in the controller.
      }
      if (persisted.expiresAt <= now) return;

      await client.query(
        'UPDATE "RefreshCredential" SET "usedAt" = $2 WHERE "digest" = $1',
        [digest, now],
      );
      await client.query(
        'UPDATE "Device" SET "lastSeenAt" = $2 WHERE "id" = $1',
        [session.deviceId, now],
      );
      const user = await client.query<UserProfile>(
        'SELECT "id", "email", "displayName", "emailVerifiedAt", "timezone", "onboardingCompletedAt" FROM "User" WHERE "id" = $1',
        [session.userId],
      );
      const refreshToken = await this.insertRefresh(client, session);
      return { session, user: user.rows[0], refreshToken, now };
    });
  }

  async authenticate(
    sessionId: string,
    channel: Channel,
  ): Promise<{ session: SessionRecord; user: UserProfile } | undefined> {
    const result = await this.pool.query<
      SessionRecord & Omit<UserProfile, "id">
    >(
      `SELECT s."id", s."userId", s."deviceId", s."expiresAt", d."platform",
              u."email", u."displayName", u."emailVerifiedAt", u."timezone", u."onboardingCompletedAt"
       FROM "Session" s
       JOIN "Device" d ON d."id" = s."deviceId" AND d."userId" = s."userId"
       JOIN "User" u ON u."id" = s."userId"
       WHERE s."id" = $1 AND s."revokedAt" IS NULL AND s."expiresAt" > CURRENT_TIMESTAMP`,
      [sessionId],
    );
    const row = result.rows[0];
    if (row && sessionChannel(row.platform) === channel) {
      return { session: row, user: profile({ ...row, id: row.userId }) };
    }
  }

  async updateProfile(userId: string, input: ProfileUpdate) {
    const changes =
      input.step === "name"
        ? '"displayName" = $2'
        : '"timezone" = $2, "onboardingCompletedAt" = COALESCE("onboardingCompletedAt", CURRENT_TIMESTAMP)';
    const value = input.step === "name" ? input.displayName : input.timezone;
    const eligibility =
      input.step === "timezone" ? 'AND "displayName" IS NOT NULL' : "";
    const result = await this.pool.query<UserProfile>(
      `UPDATE "User" SET ${changes}, "updatedAt" = CURRENT_TIMESTAMP
       WHERE "id" = $1 ${eligibility}
       RETURNING "id", "email", "displayName", "emailVerifiedAt", "timezone", "onboardingCompletedAt"`,
      [userId, value],
    );
    return result.rows[0];
  }

  async listSessions(
    userId: string,
    currentSessionId: string,
  ): Promise<SessionSummary[]> {
    type SessionDates = "createdAt" | "expiresAt" | "lastSeenAt";
    const result = await this.pool.query<
      Omit<SessionSummary, SessionDates> & Record<SessionDates, Date>
    >(
      `SELECT s."id", s."deviceId", d."platform", d."name" AS "deviceName",
              s."createdAt", s."expiresAt", d."lastSeenAt", s."id" = $2 AS "current"
       FROM "Session" s JOIN "Device" d ON d."id" = s."deviceId" AND d."userId" = s."userId"
       WHERE s."userId" = $1 AND s."revokedAt" IS NULL AND s."expiresAt" > CURRENT_TIMESTAMP
       ORDER BY s."createdAt" DESC, s."id"`,
      [userId, currentSessionId],
    );
    return result.rows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
      lastSeenAt: row.lastSeenAt.toISOString(),
    }));
  }

  async revoke(sessionId: string, userId: string): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE "Session" SET "revokedAt" = COALESCE("revokedAt", CURRENT_TIMESTAMP)
       WHERE "id" = $1 AND "userId" = $2`,
      [sessionId, userId],
    );
    return result.rowCount === 1;
  }
}
