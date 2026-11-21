BEGIN;
LOCK TABLE "Task" IN SHARE ROW EXCLUSIVE MODE;

CREATE TABLE "TaskSyncHead" (
  "userId" UUID PRIMARY KEY REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "sequence" BIGINT NOT NULL
);

CREATE TABLE "TaskSyncChange" (
  "userId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "sequence" BIGINT NOT NULL,
  "taskId" UUID NOT NULL,
  "version" BIGINT NOT NULL,
  "record" JSONB,
  CONSTRAINT "TaskSyncChange_pkey" PRIMARY KEY ("userId", "sequence")
);

CREATE FUNCTION task_sync_timestamp(value TIMESTAMPTZ) RETURNS text
LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT to_char(value AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
$$;

CREATE FUNCTION task_sync_record(task "Task") RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN task."deletedAt" IS NULL THEN jsonb_build_object(
    'id', task."id", 'projectId', task."projectId", 'title', task."title",
    'description', task."description", 'priority', task."priority", 'status', task."status",
    'createdAt', task_sync_timestamp(task."createdAt"), 'updatedAt', task_sync_timestamp(task."updatedAt"),
    'dueAt', task_sync_timestamp(task."dueAt"), 'completedAt', task_sync_timestamp(task."completedAt"),
    'version', task."version"::text
  ) END
$$;

INSERT INTO "TaskSyncChange" ("userId", "sequence", "taskId", "version", "record")
SELECT t."userId", row_number() OVER (PARTITION BY t."userId" ORDER BY t."createdAt", t."id"),
       t."id", t."version", task_sync_record(t)
FROM "Task" t;

INSERT INTO "TaskSyncHead" ("userId", "sequence")
SELECT "userId", max("sequence") FROM "TaskSyncChange" GROUP BY "userId";

CREATE FUNCTION task_sync_publish() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  next_sequence bigint;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD."version" = NEW."version" THEN
    RETURN NEW;
  END IF;

  INSERT INTO "TaskSyncHead" ("userId", "sequence") VALUES (NEW."userId", 1)
  ON CONFLICT ("userId") DO UPDATE SET "sequence" = "TaskSyncHead"."sequence" + 1
  RETURNING "sequence" INTO next_sequence;

  INSERT INTO "TaskSyncChange" ("userId", "sequence", "taskId", "version", "record")
  VALUES (NEW."userId", next_sequence, NEW."id", NEW."version", task_sync_record(NEW));
  RETURN NEW;
END
$$;

CREATE TRIGGER task_sync_on_write
AFTER INSERT OR UPDATE ON "Task"
FOR EACH ROW EXECUTE FUNCTION task_sync_publish();
COMMIT;
