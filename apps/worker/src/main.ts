import { Worker } from "bullmq";

async function main(): Promise<void> {
  const port = Number(
    process.env.REDIS_PORT ?? process.env.ALMOSTFLOW_REDIS_PORT ?? 6379,
  );
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("REDIS_PORT must be an integer between 1 and 65535.");
  }

  const worker = new Worker("almostflow", undefined, {
    autorun: false,
    connection: {
      host: process.env.REDIS_HOST ?? "127.0.0.1",
      port,
      maxRetriesPerRequest: null,
    },
  });

  let stopping = false;
  const shutdown = (): void => {
    if (stopping) return;
    stopping = true;
    void worker.close(true).catch(reportFailure);
  };

  worker.on("error", (error) =>
    console.error("Redis connection error:", error.message),
  );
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
