import { z } from "zod";
import {
  dailyPlanRecordSchema,
  planDateSchema,
  taskRecordSchema,
} from "./execution.js";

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

export const PROPOSAL_SLOT_MINUTES = 30;
export const MIN_PROPOSAL_BUDGET_MINUTES = 15;
export const MAX_PROPOSAL_BUDGET_MINUTES = 720;
export const MAX_PROPOSAL_ITEMS =
  MAX_PROPOSAL_BUDGET_MINUTES / PROPOSAL_SLOT_MINUTES;
const budgetMinutes = z
  .int()
  .min(MIN_PROPOSAL_BUDGET_MINUTES)
  .max(MAX_PROPOSAL_BUDGET_MINUTES);
export const dailyPlanProposalCreateSchema = z.strictObject({
  id,
  day: planDateSchema,
  budgetMinutes,
});
export const dailyPlanProposalItemSchema = z.strictObject({
  taskId: id,
  title: taskRecordSchema.shape.title,
  taskVersion: taskRecordSchema.shape.version,
  plannedMinutes: z.int().min(1).max(PROPOSAL_SLOT_MINUTES),
});
export const dailyPlanProposalReceiptSchema = z.strictObject({
  appliedAt: z.iso.datetime(),
  plan: dailyPlanRecordSchema,
});
export const dailyPlanProposalApprovalSchema = z.strictObject({
  approvedAt: z.iso.datetime(),
  receipt: dailyPlanProposalReceiptSchema.nullable(),
});
export type DailyPlanProposalReceipt = z.output<
  typeof dailyPlanProposalReceiptSchema
>;
export type DailyPlanProposalApproval = z.output<
  typeof dailyPlanProposalApprovalSchema
>;

export const dailyPlanProposalSchema = z.strictObject({
  ...dailyPlanProposalCreateSchema.shape,
  timezone: z.string().min(1),
  basePlanVersion: z.int().nonnegative(),
  basePlanApprovedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  items: z.array(dailyPlanProposalItemSchema).max(MAX_PROPOSAL_ITEMS),
  approval: dailyPlanProposalApprovalSchema.nullable(),
});
export const dailyPlanProposalsPageSchema = z.strictObject({
  items: z.array(dailyPlanProposalSchema).max(50),
  nextCursor: z.string().nullable(),
});
export type DailyPlanProposalItem = z.output<
  typeof dailyPlanProposalItemSchema
>;
export type DailyPlanProposal = z.output<typeof dailyPlanProposalSchema>;
export type DailyPlanProposalsPage = z.output<
  typeof dailyPlanProposalsPageSchema
>;

export const dailyPlanProposalAuditReasons = [
  "PROPOSAL_APPROVAL_REQUIRED",
  "PROPOSAL_EXPIRED",
  "PROPOSAL_EMPTY",
  "PROPOSAL_PLAN_STALE",
  "PROPOSAL_TASKS_STALE",
  "PROPOSAL_OPERATION_FAILED",
] as const;
const auditFields = {
  id,
  action: z.enum(["APPROVE", "APPLY"]),
  createdAt: z.iso.datetime(),
};
export const dailyPlanProposalAuditEventSchema = z.discriminatedUnion(
  "outcome",
  [
    z.strictObject({
      ...auditFields,
      outcome: z.literal("SUCCEEDED"),
      reason: z.null(),
    }),
    z.strictObject({
      ...auditFields,
      outcome: z.literal("REJECTED"),
      reason: z.enum(dailyPlanProposalAuditReasons),
    }),
  ],
);
export const dailyPlanProposalAuditPageSchema = z.strictObject({
  items: z.array(dailyPlanProposalAuditEventSchema).max(50),
  nextCursor: z.string().nullable(),
});
export type DailyPlanProposalAuditEvent = z.output<
  typeof dailyPlanProposalAuditEventSchema
>;
export type DailyPlanProposalAuditPage = z.output<
  typeof dailyPlanProposalAuditPageSchema
>;
