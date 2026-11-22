import { z } from "zod";

const id = z.uuid().transform((value) => value.toLowerCase());
const validText = (value: string) =>
  !value.includes("\0") && !/[\uD800-\uDFFF]/u.test(value);
const title = z.string().trim().min(1).max(160).refine(validText);
const body = z.string().max(16_000).refine(validText);
export const noteVersionSchema = z
  .string()
  .refine(
    (value) =>
      /^[1-9][0-9]{0,18}$/.test(value) &&
      BigInt(value) <= 9_223_372_036_854_775_807n,
  );
const content = { title, body };
export const noteCreateSchema = z.strictObject({ id, ...content });
export const noteUpdateSchema = z
  .strictObject(content)
  .partial()
  .refine((value) => Object.keys(value).length > 0);

const summary = {
  id,
  title,
  version: noteVersionSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
};
export const noteSummarySchema = z.strictObject(summary);
export const noteRecordSchema = z.strictObject({ ...summary, body });
export const noteRevisionSchema = z.strictObject({
  version: noteVersionSchema,
  title,
  body,
  savedAt: z.iso.datetime(),
  restoredFromVersion: noteVersionSchema.nullable(),
});
export const noteHistorySchema = z.strictObject({
  items: z.array(noteRevisionSchema).max(20),
  nextCursor: z.string().nullable(),
});
export const notesPageSchema = z.strictObject({
  items: z.array(noteSummarySchema).max(100),
  nextCursor: z.string().nullable(),
});
export type NoteSummary = z.output<typeof noteSummarySchema>;
export type NoteRecord = z.output<typeof noteRecordSchema>;
export type NoteRevision = z.output<typeof noteRevisionSchema>;
export type NoteHistory = z.output<typeof noteHistorySchema>;
export type NotesPage = z.output<typeof notesPageSchema>;

export const collectionCreateSchema = z.strictObject({ id, title });
export const collectionUpdateSchema = z.strictObject({ title });
export const collectionRecordSchema = z.strictObject({
  ...summary,
  noteCount: z.int().nonnegative(),
});
export const collectionsPageSchema = z.strictObject({
  items: z.array(collectionRecordSchema).max(100),
  nextCursor: z.string().nullable(),
});
export type CollectionRecord = z.output<typeof collectionRecordSchema>;
export type CollectionsPage = z.output<typeof collectionsPageSchema>;

export const ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024;
export const ATTACHMENT_MAX_PER_NOTE = 20;
export const attachmentMediaTypeSchema = z.enum([
  "image/png",
  "image/jpeg",
  "application/pdf",
]);
export const attachmentFileNameSchema = z
  .string()
  .min(1)
  .max(160)
  .refine(
    (value) =>
      validText(value) &&
      value.trim() === value &&
      !/[\p{Cc}\p{Cf}/\\]/u.test(value) &&
      value !== "." &&
      value !== "..",
  );
export const attachmentRecordSchema = z.strictObject({
  id,
  fileName: attachmentFileNameSchema,
  mediaType: attachmentMediaTypeSchema,
  sizeBytes: z.int().min(1).max(ATTACHMENT_MAX_BYTES),
  createdAt: z.iso.datetime(),
});
export const attachmentsSchema = z.strictObject({
  items: z.array(attachmentRecordSchema).max(ATTACHMENT_MAX_PER_NOTE),
});
export type AttachmentRecord = z.output<typeof attachmentRecordSchema>;

export const noteSearchTextSchema = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .refine((value) => validText(value) && /[\p{L}\p{N}]/u.test(value));
export const noteSearchQuerySchema = z.strictObject({
  q: noteSearchTextSchema,
  limit: z
    .string()
    .regex(/^(?:[1-9]|[1-4][0-9]|50)$/)
    .transform(Number)
    .optional(),
});
export const noteSearchResultSchema = z.strictObject({
  items: z.array(noteSummarySchema).max(50),
  hasMore: z.boolean(),
});
export type NoteSearchResult = z.output<typeof noteSearchResultSchema>;
