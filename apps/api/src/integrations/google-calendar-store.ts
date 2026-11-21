import type { Pool, PoolClient } from "pg";
import { transaction } from "../database.js";
import type {
  CalendarSyncSnapshot,
  CalendarSyncStore,
  CalendarSyncUpdate,
} from "./calendar-sync.js";
import type { GoogleCalendarEvent } from "./google-calendar.js";

export const CALENDAR_CONSENT_TTL_SECONDS = 600;

export type CalendarConsent = {
  userId: string;
  sessionId: string;
  stateHash: string;
  bindingHash: string;
  verifier: string;
};

type Grant = CalendarSyncSnapshot & { refreshToken: string };
type ConnectionStatus = { connectedAt: Date; syncedAt: Date | null };

async function lockUser(client: PoolClient, userId: string) {
  await client.query('SELECT "id" FROM "User" WHERE "id" = $1 FOR UPDATE', [
    userId,
  ]);
}

export class GoogleCalendarStore implements CalendarSyncStore {
  constructor(private readonly pool: Pool) {}

  async status(userId: string) {
    const result = await this.pool.query<ConnectionStatus>(
      'SELECT "connectedAt", "syncedAt" FROM "GoogleCalendarConnection" WHERE "userId" = $1',
      [userId],
    );
    return result.rows[0];
  }

  async prepareConsent(attempt: CalendarConsent) {
    return transaction(this.pool, async (client) => {
      const { userId, sessionId, stateHash, bindingHash, verifier } = attempt;
      await lockUser(client, userId);
      const connection = await client.query(
        'SELECT 1 FROM "GoogleCalendarConnection" WHERE "userId" = $1',
        [userId],
      );
      if (connection.rowCount) return false;
      const inserted = await client.query(
        `INSERT INTO "GoogleCalendarConsent"
           ("userId", "sessionId", "stateHash", "bindingHash", "verifier", "expiresAt")
         VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP + make_interval(secs => $6))
         ON CONFLICT ("userId") DO UPDATE SET "sessionId" = EXCLUDED."sessionId",
           "stateHash" = EXCLUDED."stateHash", "bindingHash" = EXCLUDED."bindingHash",
           "verifier" = EXCLUDED."verifier", "expiresAt" = EXCLUDED."expiresAt", "consumedAt" = NULL`,
        [
          userId,
          sessionId,
          stateHash,
          bindingHash,
          verifier,
          CALENDAR_CONSENT_TTL_SECONDS,
        ],
      );
      return inserted.rowCount === 1;
    });
  }

  async consumeConsent(stateHash: string, bindingHash: string) {
    const result = await this.pool.query<CalendarConsent>(
      `UPDATE "GoogleCalendarConsent" AS consent SET "consumedAt" = CURRENT_TIMESTAMP
       FROM "Session" AS session
       WHERE consent."stateHash" = $1 AND consent."bindingHash" = $2
         AND consent."consumedAt" IS NULL AND consent."expiresAt" > CURRENT_TIMESTAMP
         AND session."id" = consent."sessionId" AND session."userId" = consent."userId"
         AND session."revokedAt" IS NULL AND session."expiresAt" > CURRENT_TIMESTAMP
       RETURNING consent."userId", consent."sessionId", consent."stateHash",
         consent."bindingHash", consent."verifier"`,
      [stateHash, bindingHash],
    );
    return result.rows[0];
  }

  async finishConsent(
    attempt: CalendarConsent,
    generation: string,
    refreshToken: string,
  ) {
    return transaction(this.pool, async (client) => {
      await lockUser(client, attempt.userId);
      const consumed = await client.query(
        `DELETE FROM "GoogleCalendarConsent" AS consent USING "Session" AS session
         WHERE consent."userId" = $1 AND consent."stateHash" = $2
           AND consent."consumedAt" IS NOT NULL AND consent."expiresAt" > CLOCK_TIMESTAMP()
           AND session."id" = consent."sessionId" AND session."userId" = consent."userId"
           AND session."revokedAt" IS NULL AND session."expiresAt" > CLOCK_TIMESTAMP()`,
        [attempt.userId, attempt.stateHash],
      );
      if (consumed.rowCount !== 1) return false;
      const inserted = await client.query(
        `INSERT INTO "GoogleCalendarConnection" ("userId", "generation", "refreshToken")
         VALUES ($1, $2, $3) ON CONFLICT ("userId") DO NOTHING`,
        [attempt.userId, generation, refreshToken],
      );
      return inserted.rowCount === 1;
    });
  }

  async grant(userId: string) {
    const result = await this.pool.query<Grant>(
      `SELECT "userId", "generation", "revision", "cursor", "refreshToken"
       FROM "GoogleCalendarConnection" WHERE "userId" = $1`,
      [userId],
    );
    return result.rows[0];
  }

  async rotateRefresh(
    before: CalendarSyncSnapshot,
    previous: string,
    next: string,
  ) {
    const result = await this.pool.query(
      `UPDATE "GoogleCalendarConnection" SET "refreshToken" = $4
       WHERE "userId" = $1 AND "generation" = $2 AND "refreshToken" = $3`,
      [before.userId, before.generation, previous, next],
    );
    return result.rowCount === 1;
  }

  async commit(
    before: CalendarSyncSnapshot,
    { cursor, replace, events }: CalendarSyncUpdate,
  ) {
    return transaction(this.pool, async (client) => {
      const update = await client.query(
        `UPDATE "GoogleCalendarConnection"
         SET "cursor" = $5, "revision" = "revision" + 1, "syncedAt" = CURRENT_TIMESTAMP
         WHERE "userId" = $1 AND "generation" = $2 AND "revision" = $3
           AND "cursor" IS NOT DISTINCT FROM $4`,
        [
          before.userId,
          before.generation,
          before.revision,
          before.cursor,
          cursor,
        ],
      );
      if (update.rowCount !== 1) return false;
      if (replace)
        await client.query(
          'DELETE FROM "GoogleCalendarEvent" WHERE "userId" = $1',
          [before.userId],
        );
      if (events.length)
        await client.query(
          `INSERT INTO "GoogleCalendarEvent" ("userId", "id", "event")
           SELECT $1, changes.id, changes.event
           FROM unnest($2::text[], $3::jsonb[]) AS changes(id, event)
           ON CONFLICT ("userId", "id") DO UPDATE SET "event" = EXCLUDED."event"`,
          [
            before.userId,
            events.map(({ id }) => id),
            events.map((event) => JSON.stringify(event)),
          ],
        );
      return true;
    });
  }

  async events(userId: string) {
    const result = await this.pool.query<{ event: GoogleCalendarEvent }>(
      `SELECT "event" FROM "GoogleCalendarEvent"
       WHERE "userId" = $1 AND "event"->>'status' <> 'cancelled'
       ORDER BY COALESCE("event" #>> '{start,dateTime}', "event" #>> '{start,date}'), "id" LIMIT 100`,
      [userId],
    );
    return result.rows.map(({ event }) => event);
  }

  async revoke(userId: string, generation: string, expectedToken?: string) {
    const result = await this.pool.query(
      `DELETE FROM "GoogleCalendarConnection" WHERE "userId" = $1 AND "generation" = $2
       AND ($3::text IS NULL OR "refreshToken" = $3)`,
      [userId, generation, expectedToken ?? null],
    );
    return result.rowCount === 1;
  }

  async disconnect(
    userId: string,
    revokeGrant: (grant: Grant) => Promise<boolean>,
  ) {
    return transaction(this.pool, async (client) => {
      await lockUser(client, userId);
      await client.query(
        'DELETE FROM "GoogleCalendarConsent" WHERE "userId" = $1',
        [userId],
      );
      const result = await client.query<Grant>(
        `DELETE FROM "GoogleCalendarConnection" WHERE "userId" = $1
         RETURNING "userId", "generation", "revision", "cursor", "refreshToken"`,
        [userId],
      );
      const grant = result.rows[0];
      return grant ? revokeGrant(grant) : true;
    });
  }
}
