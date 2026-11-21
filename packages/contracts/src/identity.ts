import { z } from "zod";

const normalizedEmail = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email());

export const devicePlatformSchema = z.enum(["WEB", "DESKTOP", "MOBILE"]);

const deviceSchema = z.strictObject({
  platform: devicePlatformSchema,
  name: z.string().trim().min(1).max(100).optional(),
});

export const registerRequestSchema = z.strictObject({
  email: normalizedEmail,
  password: z.string().min(12).max(128),
  device: deviceSchema,
});

export const loginRequestSchema = z.strictObject({
  email: normalizedEmail,
  password: z.string().min(1).max(128),
  device: deviceSchema,
});

export const sessionSummarySchema = z.strictObject({
  id: z.uuid(),
  deviceId: z.uuid(),
  platform: devicePlatformSchema,
  deviceName: z.string().nullable(),
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  lastSeenAt: z.iso.datetime(),
  current: z.boolean(),
});

export type RegisterRequest = z.infer<typeof registerRequestSchema>;
export type LoginRequest = z.infer<typeof loginRequestSchema>;
export type SessionSummary = z.infer<typeof sessionSummarySchema>;
