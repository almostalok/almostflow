import type { GmailThreadMetadata } from "@almostflow/contracts/communications";

export const GMAIL_METADATA_ADAPTER = Symbol("GMAIL_METADATA_ADAPTER");

export interface GmailMetadataAdapter {
  listThreads(accountId: string): Promise<readonly GmailThreadMetadata[]>;
}

const samples: readonly GmailThreadMetadata[] = [
  {
    threadId: "fixture-weekly-review",
    subject: "Weekly review agenda",
    sender: "review@example.test",
    receivedAt: "2026-02-19T14:20:00.000Z",
    messageCount: 3,
    unread: true,
  },
  {
    threadId: "fixture-workshop",
    subject: "Workshop room confirmation",
    sender: "events@example.test",
    receivedAt: "2026-02-18T09:00:00.000Z",
    messageCount: 1,
    unread: false,
  },
  {
    threadId: "fixture-reading-group",
    subject: "Reading group dates",
    sender: "library@example.test",
    receivedAt: "2026-02-16T12:45:00.000Z",
    messageCount: 2,
    unread: true,
  },
];

export function createGmailMetadataAdapter(
  env: NodeJS.ProcessEnv,
): GmailMetadataAdapter | null {
  const host = env.HOST ?? "127.0.0.1";
  const local =
    [undefined, "development", "test"].includes(env.NODE_ENV) &&
    ["127.0.0.1", "::1", "localhost"].includes(host);
  if (!local || env.GMAIL_METADATA_FIXTURE !== "ON") return null;
  return {
    async listThreads() {
      return samples;
    },
  };
}
