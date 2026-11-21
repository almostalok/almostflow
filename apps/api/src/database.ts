import { Pool, type PoolClient } from "pg";

export const DATABASE_POOL = Symbol("DATABASE_POOL");

export function createDatabasePool(databaseUrl: string): Pool {
  const pool = new Pool({
    connectionString: databaseUrl,
    connectionTimeoutMillis: 3000,
  });
  pool.on("error", () =>
    console.error("An idle database connection was interrupted."),
  );
  return pool;
}

export async function transaction<T>(
  pool: Pool,
  operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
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
