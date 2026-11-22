import { z } from "zod";

export const GMAIL_METADATA_SCOPE = "THREAD_METADATA";
export const GMAIL_METADATA_MAX_THREADS = 50;
const version = z
  .string()
  .refine(
    (value) =>
      /^(?:0|[1-9][0-9]{0,18})$/.test(value) &&
      BigInt(value) <= 9_223_372_036_854_775_807n,
  );
const scope = z.literal(GMAIL_METADATA_SCOPE);
export const gmailMetadataConsentChangeSchema = z.strictObject({
  version,
  scope: scope.nullable(),
});
export const gmailThreadMetadataSchema = z.strictObject({
  threadId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  subject: z.string().min(1).max(300),
  sender: z.email().max(254),
  receivedAt: z.iso.datetime(),
  messageCount: z.int().min(1).max(1000),
  unread: z.boolean(),
});
export const gmailThreadsSchema = z
  .array(gmailThreadMetadataSchema)
  .max(GMAIL_METADATA_MAX_THREADS)
  .refine(
    (threads) =>
      new Set(threads.map(({ threadId }) => threadId)).size === threads.length,
  );
export const gmailMetadataMailboxSchema = z.strictObject({
  available: z.boolean(),
  version,
  consent: z.strictObject({ scope, grantedAt: z.iso.datetime() }).nullable(),
  lastRefreshedAt: z.iso.datetime().nullable(),
  threads: gmailThreadsSchema,
});
export type GmailMetadataMailbox = z.output<typeof gmailMetadataMailboxSchema>;
export type GmailThreadMetadata = z.output<typeof gmailThreadMetadataSchema>;
