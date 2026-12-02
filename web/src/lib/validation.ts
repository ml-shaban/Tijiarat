import { z } from "zod";

// Mirrors the backend DTOs. The server stays the authority.
export const phoneSchema = z.string().trim().regex(/^(\+?92|0)3[\d\s-]{9,11}$/, "Enter a Pakistani mobile number, like 03001234567");
export const codeSchema = z.string().trim().regex(/^\d{4,8}$/);

export const profileSchema = z.object({
  fullName: z.string().trim().min(2, "Enter your full name").max(100),
  bio: z.string().max(500, "Keep it under 500 characters"),
});

export const passwordSchema = z
  .object({
    currentPassword: z.string().max(128),
    newPassword: z.string().min(8, "Use at least 8 characters").max(128).regex(/(?=.*[A-Za-z])(?=.*\d)/, "Include at least one letter and one number"),
    confirm: z.string(),
  })
  .refine((v) => v.newPassword === v.confirm, { path: ["confirm"], message: "The passwords don't match" });

export const AVATAR_MAX_BYTES = 5 * 1024 * 1024;
