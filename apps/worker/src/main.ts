import { Worker, type ConnectionOptions } from "bullmq";
import { isIP } from "node:net";

function redisConnection(env: NodeJS.ProcessEnv): ConnectionOptions {
  const configured = env.REDIS_URL;
  if (configured !== undefined) {
    const url = URL.parse(configured);
    if (
      !url ||
      !["redis:", "rediss:"].includes(url.protocol) ||
      !url.hostname ||
      url.search ||
      url.hash ||
      !/^(?:\/[0-9]{0,3})?$/.test(url.pathname) ||
      url.port === "0"
    ) {
      throw new Error(
        "REDIS_URL must identify a Redis server and optional database.",
      );
    }
    const host = url.hostname.replace(/^\[(.*)\]$/, "$1");
    return {
      host,
      port: url.port ? Number(url.port) : 6379,
      username: decodeURIComponent(url.username) || undefined,
      password: decodeURIComponent(url.password) || undefined,
      db: Number(url.pathname.slice(1)),
      tls:
        url.protocol === "rediss:"
          ? { servername: isIP(host) ? undefined : host }
          : undefined,
      maxRetriesPerRequest: null,
    };
  }
  const port = Number(env.REDIS_PORT ?? env.ALMOSTFLOW_REDIS_PORT ?? 6379);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("REDIS_PORT must be an integer between 1 and 65535.");
  }
  return {
    host: env.REDIS_HOST ?? "127.0.0.1",
    port,
    maxRetriesPerRequest: null,
  };
}

async function main(): Promise<void> {
  const worker = new Worker("almostflow", undefined, {
    autorun: false,
    connection: redisConnection(process.env),
  });

  let stopping = false;
  const shutdown = (): void => {
    if (stopping) return;
    stopping = true;
    void worker.close(true).catch(reportFailure);
  };

  worker.on("error", () => console.error("Redis connection interrupted."));
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);

  try {
    await worker.waitUntilReady();
    if (!stopping) console.log("Worker connected to Redis.");
  } catch (error) {
    if (!stopping) {
      await worker.close(true);
      throw error;
    }
  }
}

function reportFailure(error: unknown): void {
  console.error(error);
  process.exitCode = 1;
}

void main().catch(reportFailure);
