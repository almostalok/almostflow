import {
  aesDecryptAsync,
  aesEncryptAsync,
  AESEncryptionKey,
  AESKeySize,
  AESSealedData,
  CryptoDigestAlgorithm,
  digestStringAsync,
} from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { openDatabaseAsync, type SQLiteDatabase } from "expo-sqlite";
import { emptyWorkspace, type WorkspaceState } from "./task-model";

const keyOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

let opening: Promise<SQLiteDatabase> | undefined;
let diskTail: Promise<unknown> = Promise.resolve();

function database() {
  opening ??= (async () => {
    const connection = await openDatabaseAsync("almostflow-task-outbox.db");
    try {
      await connection.execAsync(`
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = FULL;
        CREATE TABLE IF NOT EXISTS task_workspace (
          scope TEXT PRIMARY KEY NOT NULL,
          payload TEXT NOT NULL
        );
      `);
      return connection;
    } catch (error) {
      await connection.closeAsync().catch(() => undefined);
      throw error;
    }
  })().catch((error: unknown) => {
    opening = undefined;
    throw error;
  });
  return opening;
}

export async function workspaceScope(
  origin: string,
  owner: string,
): Promise<string> {
  return digestStringAsync(
    CryptoDigestAlgorithm.SHA256,
    JSON.stringify([origin, owner]),
  );
}

function serialized<T>(action: () => Promise<T>): Promise<T> {
  const operation = diskTail.then(action);
  diskTail = operation.catch(() => undefined);
  return operation;
}

async function read(scope: string) {
  const connection = await database();
  const row = await connection.getFirstAsync<{ payload: string }>(
    "SELECT payload FROM task_workspace WHERE scope = ?",
    [scope],
  );
  const keyName = "almostflow.mobile.tasks." + scope;
  const encoded = await SecureStore.getItemAsync(keyName, keyOptions);
  if (!row) return { connection, keyName, encoded, state: emptyWorkspace() };
  if (!encoded)
    throw new Error("The key for this offline workspace is unavailable.");
  const key = await AESEncryptionKey.import(encoded, "base64");
  const plaintext = await aesDecryptAsync(
    AESSealedData.fromCombined(row.payload),
    key,
    {
      additionalData: encoder.encode(scope),
    },
  );
  return {
    connection,
    keyName,
    encoded,
    state: JSON.parse(decoder.decode(plaintext)) as WorkspaceState,
  };
}

export function readWorkspace(scope: string) {
  return serialized(async () => (await read(scope)).state);
}

export function changeWorkspace(
  scope: string,
  update: (state: WorkspaceState) => WorkspaceState,
) {
  return serialized(async () => {
    const entry = await read(scope);
    const state = update(entry.state);
    if (state === entry.state) return state;
    const key = entry.encoded
      ? await AESEncryptionKey.import(entry.encoded, "base64")
      : await AESEncryptionKey.generate(AESKeySize.AES256);
    if (!entry.encoded) {
      await SecureStore.setItemAsync(
        entry.keyName,
        await key.encoded("base64"),
        keyOptions,
      );
    }
    const cipher = await aesEncryptAsync(
      encoder.encode(JSON.stringify(state)),
      key,
      {
        additionalData: encoder.encode(scope),
      },
    );
    await entry.connection.runAsync(
      `INSERT INTO task_workspace (scope, payload) VALUES (?, ?)
       ON CONFLICT(scope) DO UPDATE SET payload = excluded.payload`,
      [scope, await cipher.combined("base64")],
    );
    return state;
  });
}
