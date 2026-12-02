import { z } from "zod";

// Mirrors the backend DTOs (auth/dto/auth.dto.ts). The server stays the authority.
export const loginSchema = z.object({
  identifier: z.string().trim().min(3, "Enter your email or phone number").max(254),
  password: z.string().min(1, "Enter your password").max(128),
});

export const registerSchema = z
  .object({
    fullName: z.string().trim().min(2, "Enter your full name").max(100),
    email: z.union([z.literal(""), z.email("Enter a valid email address").max(254)]),
    phone: z.union([z.literal(""), z.string().trim().regex(/^(\+?92|0)3[\d\s-]{9,11}$/, "Enter a Pakistani mobile number, like 03001234567")]),
    password: z
      .string()
      .min(8, "Use at least 8 characters")
      .max(128)
      .regex(/(?=.*[A-Za-z])(?=.*\d)/, "Include at least one letter and one number"),
  })
  .refine((v) => v.email || v.phone, { path: ["email"], message: "Add an email address, a phone number, or both" });

export type LoginValues = z.infer<typeof loginSchema>;
export type RegisterValues = z.infer<typeof registerSchema>;
