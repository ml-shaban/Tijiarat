// Mirrors the backend's response shapes (see backend/src). docs/openapi.json has no response schemas, so these are kept by hand.

export type Role = "USER" | "MODERATOR" | "ADMIN" | "SUPER_ADMIN";
export type AccountStatus = "ACTIVE" | "SUSPENDED" | "BANNED" | "DEACTIVATED";

export interface ApiEnvelope<T> {
  success: true;
  message: string;
  data: T;
  meta: Record<string, unknown>;
}

export interface ApiErrorEnvelope {
  success: false;
  message: string;
  error: { code: string; details: unknown[] };
}

export interface PageMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface SafeUser {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  avatarUrl: string | null;
  role: Role;
  status: AccountStatus;
  emailVerified: boolean;
  phoneVerified: boolean;
  createdAt: string;
}

export interface Me extends SafeUser {
  bio: string | null;
  location: { id: string; city: string; area: string | null; province: string } | null;
  notificationPrefs: Record<"push" | "email" | "sms" | "messages" | "listingUpdates" | "marketing", boolean>;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  tokenType: "Bearer";
  expiresIn: number;
}

export interface AuthResult {
  user: SafeUser;
  tokens: TokenPair;
  phoneVerificationSent?: boolean;
}

/** What the browser receives from this app's own /api/session routes. The refresh token never reaches JavaScript. */
export interface BrowserSession {
  accessToken: string;
  user?: SafeUser;
  phoneVerificationSent?: boolean;
}
