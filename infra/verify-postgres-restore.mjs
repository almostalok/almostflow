import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import {
  appendFile,
  mkdtemp,
  readFile,
  realpath,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const databasePackage = fileURLToPath(
  new URL("../packages/database/", import.meta.url),
);
const tempRoot = await realpath(tmpdir());
const workspace = await mkdtemp(join(tempRoot, "almostflow-restore-"));
const data = join(workspace, "data");
const archive = join(workspace, "fixture.dump");
const passwordFile = join(workspace, "password");
const password = randomBytes(24).toString("hex");
const owner = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const project = "00000000-0000-4000-8000-000000000011";
const task = "00000000-0000-4000-8000-000000000012";
const note = "00000000-0000-4000-8000-000000000013";

const env = Object.fromEntries(
  Object.entries(process.env).filter(
    ([key]) => !/^PG/i.test(key) && key.toUpperCase() !== "DATABASE_URL",
  ),
);
const binaryFolder = process.env.ALMOSTFLOW_PG_BIN;
function run(tool, args, options = {}) {
  const filename = process.platform === "win32" ? tool + ".exe" : tool;
  return (
    execFileSync(binaryFolder ? join(binaryFolder, filename) : filename, args, {
      encoding: "utf8",
      env,
      windowsHide: true,
      ...options,
    })?.trim() ?? ""
  );
}

let startAttempted = false;
try {
  const revision = run("pg_dump", ["--version"]);
  assert.match(
    revision,
    /PostgreSQL\) 17\./,
    "Use PostgreSQL 17 client and server binaries.",
  );
  await writeFile(passwordFile, password, { mode: 0o600, flag: "wx" });
  run("initdb", [
    "-D",
    data,
    "--username=restore_drill",
    "--auth=scram-sha-256",
    "--encoding=UTF8",
    "--locale=C",
    "--pwfile=" + passwordFile,
  ]);
  await rm(passwordFile);

  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const { port } = socket.address();
  await new Promise((resolve, reject) =>
    socket.close((error) => (error ? reject(error) : resolve())),
  );
  await appendFile(
    join(data, "postgresql.conf"),
    `\nlisten_addresses = '127.0.0.1'\nport = ${port}\nunix_socket_directories = ''\n`,
  );
  startAttempted = true;
  // PostgreSQL can inherit piped handles from pg_ctl on Windows.
  run(
    "pg_ctl",
    [
      "-D",
      data,
      "-l",
      join(workspace, "postgres.log"),
      "-w",
      "-t",
      "30",
      "start",
    ],
    { stdio: ["ignore", "inherit", "inherit"] },
  );

  const connection = [
    "-h",
    "127.0.0.1",
    "-p",
    String(port),
    "-U",
    "restore_drill",
  ];
  const clientEnv = { ...env, PGPASSWORD: password, PGCONNECT_TIMEOUT: "5" };
  const psql = (db, query) =>
    run(
      "psql",
      [
        "-X",
        "-qAt",
        "-v",
        "ON_ERROR_STOP=1",
        ...connection,
        "-d",
        db,
        "-c",
        query,
      ],
      { env: clientEnv },
    );
  const source = "almostflow_fixture_source";
  const target = "almostflow_fixture_restored";
  psql("postgres", "CREATE DATABASE " + source + " TEMPLATE template0");
  psql("postgres", "CREATE DATABASE " + target + " TEMPLATE template0");
  const prismaCli = join(
    databasePackage,
    "node_modules",
    "prisma",
    "build",
    "index.js",
  );
  const migrate = (db) =>
    execFileSync(process.execPath, [prismaCli, "migrate", "deploy"], {
      cwd: databasePackage,
      env: {
        ...env,
        DATABASE_URL: `postgresql://restore_drill:${password}@127.0.0.1:${port}/${db}`,
      },
      windowsHide: true,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  migrate(source);
  psql(
    source,
    `
    INSERT INTO "User" ("id","email","updatedAt") VALUES
      ('${owner}','source@example.test',now()), ('${other}','other@example.test',now());
    INSERT INTO "Project" ("userId","id","title","creationFingerprint")
      VALUES ('${owner}','${project}','Fixture project','fixture');
    INSERT INTO "Task" ("userId","id","projectId","title","creationFingerprint")
      VALUES ('${owner}','${task}','${project}','Fixture task','fixture');
    INSERT INTO "Note" ("userId","id","title","body","creationFingerprint")
      VALUES ('${owner}','${note}','Fixture note','Fixture contents','fixture');
    INSERT INTO "NoteRevision" ("userId","noteId","version","title","body","savedAt")
      VALUES ('${owner}','${note}',1,'Fixture note','Fixture contents',now());
  `,
  );

  const inventory = `SELECT jsonb_build_object(
    'migrations',(SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL),
    'owners',(SELECT jsonb_agg(email ORDER BY email) FROM "User"),
    'task',(SELECT jsonb_build_array(t."title",p."title",u.email,t."version")
      FROM "Task" t JOIN "Project" p ON (p."userId",p."id")=(t."userId",t."projectId")
      JOIN "User" u ON u.id=t."userId"),
    'note',(SELECT jsonb_build_array(n."title",r."body",r."version")
      FROM "Note" n JOIN "NoteRevision" r ON (r."userId",r."noteId")=(n."userId",n."id"))
  )`;
  const original = JSON.parse(psql(source, inventory));
  assert.deepEqual(original.owners, [
    "other@example.test",
    "source@example.test",
  ]);
  assert.deepEqual(original.task, [
    "Fixture task",
    "Fixture project",
    "source@example.test",
    1,
  ]);
  assert.deepEqual(original.note, ["Fixture note", "Fixture contents", 1]);

  run(
    "pg_dump",
    [
      ...connection,
      "--format=custom",
      "--no-owner",
      "--no-privileges",
      "--file=" + archive,
      source,
    ],
    { env: clientEnv },
  );
  const archiveBytes = await readFile(archive);
  assert.equal(archiveBytes.subarray(0, 5).toString("ascii"), "PGDMP");
  run(
    "pg_restore",
    [
      ...connection,
      "--exit-on-error",
      "--single-transaction",
      "--no-owner",
      "--no-privileges",
      "--dbname=" + target,
      archive,
    ],
    { env: clientEnv },
  );
  assert.deepEqual(JSON.parse(psql(target, inventory)), original);
  migrate(target);

  psql(
    target,
    `DO $drill$
    BEGIN
      BEGIN
        SET CONSTRAINTS "Task_userId_projectId_fkey" IMMEDIATE;
        INSERT INTO "Task" ("userId","id","projectId","title","creationFingerprint")
          VALUES ('${other}','${task}','${project}','Cross-owner fixture','fixture');
        RAISE EXCEPTION 'Restored database accepted a cross-owner project';
      EXCEPTION WHEN foreign_key_violation THEN NULL;
      END;
      BEGIN
        UPDATE "NoteRevision" SET "body"='Forbidden edit' WHERE "userId"='${owner}' AND "noteId"='${note}';
        RAISE EXCEPTION 'Restored database allowed an immutable revision to change';
      EXCEPTION WHEN check_violation THEN NULL;
      END;
    END $drill$;`,
  );
  assert.deepEqual(JSON.parse(psql(target, inventory)), original);
  console.log(
    `Verified ${revision}: ${original.migrations} migrations, fixture records, ownership constraint and note revision trigger.`,
  );
  console.log(
    `Archive: ${archiveBytes.length} bytes, SHA-256 ${createHash("sha256").update(archiveBytes).digest("hex")}`,
  );
} finally {
  if (startAttempted) {
    try {
      run("pg_ctl", ["-D", data, "-m", "fast", "-w", "-t", "30", "stop"]);
    } catch (error) {
      const hasPidFile = await stat(join(data, "postmaster.pid")).then(
        () => true,
        (statusError) => {
          if (statusError.code === "ENOENT") return false;
          throw statusError;
        },
      );
      if (hasPidFile)
        throw new Error(
          "Temporary PostgreSQL did not stop. Inspect " + workspace,
          { cause: error },
        );
    }
  }
  const resolved = await realpath(workspace);
  assert.equal(dirname(resolved), tempRoot);
  assert.ok(basename(resolved).startsWith("almostflow-restore-"));
  await rm(resolved, { recursive: true, force: true, maxRetries: 3 });
}
