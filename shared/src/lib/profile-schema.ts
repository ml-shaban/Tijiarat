import { z } from "zod";

// Mirrors the backend's UpdateProfileDto. The server stays the authority.
export const profileSchema = z.object({
  fullName: z.string().trim().min(2, "Enter your full name").max(100),
  bio: z.string().max(500, "Keep it under 500 characters"),
});

export const AVATAR_MAX_BYTES = 5 * 1024 * 1024;
