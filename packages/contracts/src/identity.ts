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

export const profileUpdateSchema = z.discriminatedUnion("step", [
  z.strictObject({
    step: z.literal("name"),
    displayName: z.string().trim().min(1).max(80),
  }),
  z.strictObject({
    step: z.literal("timezone"),
    timezone: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .refine((value) => {
        if (
          !/^[A-Za-z_]+(?:\/[A-Za-z0-9_+\-]+)+$/.test(value) &&
          value !== "UTC"
        )
          return false;
        try {
          new Intl.DateTimeFormat("en", { timeZone: value });
          return true;
        } catch {
          return false;
        }
      }),
  }),
]);

export type ProfileUpdate = z.infer<typeof profileUpdateSchema>;
