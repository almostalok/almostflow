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

export const EMAIL_DRAFT_MAX_RECIPIENTS = 20;
export const EMAIL_DRAFT_MAX_SUBJECT = 200;
export const EMAIL_DRAFT_MAX_BODY = 16_000;
const draftId = z.uuid().transform((value) => value.toLowerCase());
const draftVersion = version.refine((value) => value !== "0");
const validText = (value: string) =>
  !value.includes("\0") && !/[\uD800-\uDFFF]/u.test(value);
const recipient = z
  .string()
  .trim()
  .pipe(z.email().max(254))
  .transform((address) => {
    const separator = address.lastIndexOf("@");
    return (
      address.slice(0, separator + 1) +
      address.slice(separator + 1).toLowerCase()
    );
  });
const recipients = z
  .array(recipient)
  .max(EMAIL_DRAFT_MAX_RECIPIENTS)
  .refine((values) => new Set(values).size === values.length);
const subject = z
  .string()
  .max(EMAIL_DRAFT_MAX_SUBJECT)
  .refine((value) => validText(value) && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(value));
const draftBody = z.string().max(EMAIL_DRAFT_MAX_BODY).refine(validText);
const draftContent = { recipients, subject, body: draftBody };
export const emailDraftCreateSchema = z.strictObject({
  id: draftId,
  ...draftContent,
});
export const emailDraftUpdateSchema = z
  .strictObject(draftContent)
  .partial()
  .refine((value) => Object.keys(value).length > 0);
const draftSummary = {
  id: draftId,
  recipients,
  subject,
  version: draftVersion,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
};
export const emailDraftSummarySchema = z.strictObject(draftSummary);
export const emailDraftSchema = z.strictObject({
  ...draftSummary,
  body: draftBody,
});
export const emailDraftsPageSchema = z.strictObject({
  items: z.array(emailDraftSummarySchema).max(50),
  nextCursor: z.string().nullable(),
});
export type EmailDraftSummary = z.output<typeof emailDraftSummarySchema>;
export type EmailDraft = z.output<typeof emailDraftSchema>;
export type EmailDraftsPage = z.output<typeof emailDraftsPageSchema>;

const reminderTime = z.iso
  .datetime({ offset: true })
  .transform((value) => new Date(value).toISOString())
  .refine((value) => /^(?!0000)\d{4}-/.test(value));
const reminderStatus = z.enum(["PENDING", "DONE"]);
export const followUpReminderCreateSchema = z.strictObject({
  id: draftId,
  draftId,
  dueAt: reminderTime,
});
export const followUpReminderUpdateSchema = z
  .strictObject({
    dueAt: reminderTime.optional(),
    status: reminderStatus.optional(),
  })
  .refine((value) => Object.keys(value).length > 0);
export const followUpReminderSchema = z.strictObject({
  id: draftId,
  draftId,
  dueAt: z.iso.datetime(),
  status: reminderStatus,
  completedAt: z.iso.datetime().nullable(),
  version: draftVersion,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export const followUpRemindersPageSchema = z.strictObject({
  items: z.array(followUpReminderSchema).max(50),
  nextCursor: z.string().nullable(),
});
export type FollowUpReminder = z.output<typeof followUpReminderSchema>;
export type FollowUpRemindersPage = z.output<
  typeof followUpRemindersPageSchema
>;

export const SIMULATED_SEND_SCOPE = "SIMULATED_SEND";
export const SEND_APPROVAL_TTL_MINUTES = 15;
const sendScope = z.literal(SIMULATED_SEND_SCOPE);
export const emailSendConsentChangeSchema = z.strictObject({
  version,
  scope: sendScope.nullable(),
});
export const emailSendConsentSchema = z.strictObject({
  available: z.boolean(),
  version,
  consent: z
    .strictObject({ scope: sendScope, grantedAt: z.iso.datetime() })
    .nullable(),
});
export const emailSendApprovalSchema = z.strictObject({
  draftVersion,
  approvedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
});
export const emailSendReceiptSchema = z.strictObject({
  id: draftId,
  draftVersion,
  deliveredAt: z.iso.datetime(),
  mode: z.literal("SIMULATED"),
});
export const emailDraftDeliverySchema = z.strictObject({
  ...emailSendConsentSchema.shape,
  draftVersion,
  approval: emailSendApprovalSchema.nullable(),
  receipt: emailSendReceiptSchema.nullable(),
});
export type EmailSendConsent = z.output<typeof emailSendConsentSchema>;
export type EmailSendApproval = z.output<typeof emailSendApprovalSchema>;
export type EmailSendReceipt = z.output<typeof emailSendReceiptSchema>;
export type EmailDraftDelivery = z.output<typeof emailDraftDeliverySchema>;
