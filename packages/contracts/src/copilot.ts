import { z } from "zod";

export const COPILOT_MAX_TURNS = 100;
export const COPILOT_MAX_TITLE = 120;
export const COPILOT_MAX_PROMPT = 2_000;
const id = z.uuid().transform((value) => value.toLowerCase());
const validText = (value: string) =>
  !value.includes("\0") && !/[\uD800-\uDFFF]/u.test(value);
const title = z.string().trim().min(1).max(COPILOT_MAX_TITLE).refine(validText);
const prompt = z
  .string()
  .trim()
  .min(1)
  .max(COPILOT_MAX_PROMPT)
  .refine(validText);
export const copilotConversationCreateSchema = z.strictObject({ id, title });
export const copilotTurnCreateSchema = z.strictObject({ id, prompt });

const conversation = {
  id,
  title,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
};
export const copilotConversationSummarySchema = z.strictObject(conversation);
export const copilotReplySchema = z
  .string()
  .trim()
  .min(1)
  .max(4_000)
  .refine(validText);
export const copilotTurnSchema = z.strictObject({
  id,
  prompt,
  reply: copilotReplySchema,
  position: z.int().min(1).max(COPILOT_MAX_TURNS),
  createdAt: z.iso.datetime(),
});
export const copilotConversationSchema = z.strictObject({
  ...conversation,
  turns: z.array(copilotTurnSchema).max(COPILOT_MAX_TURNS),
  providerAvailable: z.boolean(),
});
export const copilotConversationsPageSchema = z.strictObject({
  items: z.array(copilotConversationSummarySchema).max(50),
  nextCursor: z.string().nullable(),
});
export type CopilotConversationSummary = z.output<
  typeof copilotConversationSummarySchema
>;
export type CopilotTurn = z.output<typeof copilotTurnSchema>;
export type CopilotConversation = z.output<typeof copilotConversationSchema>;
export type CopilotConversationsPage = z.output<
  typeof copilotConversationsPageSchema
>;
