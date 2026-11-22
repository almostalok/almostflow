import type { PoolClient } from "pg";

type AttachmentKey = [ownerId: string, noteId: string, attachmentId: string];

export class AttachmentFixtureStore {
  async write(client: PoolClient, key: AttachmentKey, content: Buffer) {
    await client.query(
      'INSERT INTO "NoteAttachmentFixtureObject" ("userId","noteId","attachmentId","content") VALUES ($1,$2,$3,$4)',
      [...key, content],
    );
  }

  async read(client: PoolClient, key: AttachmentKey) {
    const { rows } = await client.query<{ content: Buffer }>(
      'SELECT "content" FROM "NoteAttachmentFixtureObject" WHERE "userId"=$1 AND "noteId"=$2 AND "attachmentId"=$3',
      key,
    );
    return rows[0]?.content;
  }

  async remove(client: PoolClient, key: AttachmentKey) {
    await client.query(
      'DELETE FROM "NoteAttachmentFixtureObject" WHERE "userId"=$1 AND "noteId"=$2 AND "attachmentId"=$3',
      key,
    );
  }

  async removeForNote(client: PoolClient, key: [string, string]) {
    await client.query(
      'DELETE FROM "NoteAttachmentFixtureObject" WHERE "userId"=$1 AND "noteId"=$2',
      key,
    );
    await client.query(
      'UPDATE "NoteAttachment" SET "deletedAt"=CURRENT_TIMESTAMP WHERE "userId"=$1 AND "noteId"=$2 AND "deletedAt" IS NULL',
      key,
    );
  }
}

export const attachmentFixtureStore = new AttachmentFixtureStore();

export const ATTACHMENT_FIXTURE_ENABLED = Symbol("ATTACHMENT_FIXTURE_ENABLED");

export function attachmentFixtureEnabled(env: NodeJS.ProcessEnv) {
  const host = env.HOST ?? "127.0.0.1";
  return (
    [undefined, "development", "test"].includes(env.NODE_ENV) &&
    ["127.0.0.1", "::1", "localhost"].includes(host)
  );
}
